#!/usr/bin/env node
/* Runs nginx and the API. Restarts a program that stops. Exits 1 when a
   program cannot be started, so the container's restart policy applies. */

const { spawn } = require('node:child_process');

const API = '/app/api/src/server.js';
const DROP = '--as-node';

/** @typedef {{ name: string, command: string, args: string[], cwd?: string,
    env?: Record<string, string>, startMs: number }} Program */

/** @param {number} uid @returns {Program[]} */
function programs(uid) {
  return [
    {
      name: 'nginx',
      command: '/usr/sbin/nginx',
      args: ['-e', 'stderr', '-g', 'daemon off;'],
      startMs: 2000,
    },
    {
      name: 'api',
      command: process.execPath,
      args: uid === 0 ? [__filename, DROP, API] : [API],
      cwd: '/app/api',
      /* PORT is pinned. nginx proxies to 127.0.0.1:3000. */
      env: { NODE_ENV: 'production', PORT: '3000', HOME: '/home/node', TMPDIR: '/tmp' },
      startMs: 3000,
    },
  ];
}

/** @param {string} line */
const say = line => process.stderr.write(`stackyard: ${line}\n`);

/** @param {Program[]} list
    @param {{ retries?: number, backoffMs?: number, stopMs?: number, exit?: (code: number) => void,
    signals?: NodeJS.EventEmitter }} [opts] */
function supervise(list, opts = {}) {
  const {
    retries = 3,
    backoffMs = 1000,
    stopMs = 10_000,
    exit = status => process.exit(status),
    signals = process,
  } = opts;
  /** @type {Map<string, import('node:child_process').ChildProcess>} */
  const running = new Map();
  /** @type {Set<NodeJS.Timeout>} */
  const timers = new Set();
  let stopping = false;
  let code = 0;

  const later = (/** @type {() => void} */ fn, /** @type {number} */ ms) => {
    const t = setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
  };

  const finish = () => {
    if (stopping && running.size === 0) {
      for (const t of timers) clearTimeout(t);
      exit(code);
    }
  };

  const stop = (/** @type {number} */ status) => {
    if (stopping) return;
    stopping = true;
    code = status;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    for (const child of running.values()) child.kill('SIGTERM');
    if (running.size) {
      const kill = setTimeout(() => {
        for (const child of running.values()) child.kill('SIGKILL');
      }, stopMs);
      kill.unref();
    }
    finish();
  };

  const start = (/** @type {Program} */ p, /** @type {number} */ fails) => {
    if (stopping) return;
    const began = Date.now();
    const child = spawn(p.command, p.args, {
      cwd: p.cwd,
      env: { ...process.env, ...p.env },
      stdio: 'inherit',
      /* Own process group. A terminal's Ctrl-C then reaches only this process,
         which stops both programs. Otherwise a program can exit first and be
         restarted during the shutdown. */
      detached: true,
    });
    running.set(p.name, child);
    let ended = false;
    const end = (/** @type {string} */ how) => {
      if (ended) return;
      ended = true;
      running.delete(p.name);
      if (stopping) return finish();
      const failed = Date.now() - began < p.startMs ? fails + 1 : 0;
      if (failed > retries) {
        say(`${p.name} could not be started; exiting so the container is restarted`);
        return stop(1);
      }
      say(`${p.name} ${how}; restarting`);
      later(() => start(p, failed), failed * backoffMs);
    };
    child.once('error', e => end(`failed to start (${e.message})`));
    child.once('exit', (status, signal) => end(signal ? `stopped by ${signal}` : `exited with status ${status}`));
  };

  for (const s of ['SIGTERM', 'SIGINT']) signals.on(s, () => stop(0));
  for (const p of list) start(p, 0);
  return { stop };
}

/* Runs in the API's own process before its first line. Group list first: a
   process keeps root's supplementary groups after setuid otherwise. */
function dropToNode() {
  process.initgroups('node', 'node');
  process.setgid('node');
  process.setuid('node');
  if (process.getuid?.() === 0 || process.getgid?.() === 0 || process.getgroups?.().includes(0)) {
    say('the API could not drop root; not starting it');
    process.exit(1);
  }
}

if (require.main === module) {
  if (process.argv[2] === DROP) {
    dropToNode();
    process.argv.splice(1, 2);
    require(process.argv[1]);
  } else {
    supervise(programs(process.getuid?.() ?? -1));
  }
}

module.exports = { programs, supervise, DROP };
