/* `docker stop` sends SIGTERM to the entrypoint, which forwards it to the
   starter. The entrypoint must outlive the starter's shutdown: once PID 1
   exits, the kernel kills every process left in the container.

   Runs the real entrypoint with a stand-in nginx and a stand-in starter that
   takes a moment to shut down. */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const { tmpDir } = require('../../api/test-support/tmp');

const { entrypointArgs } = require('../../api/test-support/entrypoint');

const stub = (dir, name, body) => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, `#!/bin/sh\n${body}\n`);
  fs.chmodSync(p, 0o755);
  return p;
};

const waitFor = async (check, ms = 5000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise(r => setTimeout(r, 20));
  }
};

/* Spawned groups sit outside the terminal's group, so Ctrl-C never reaches
   them. Kill them before this process dies of the signal. */
const groups = new Set();
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, () => {
    for (const pid of groups) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {}
    }
    process.kill(process.pid, sig);
  });
}

/* @returns {Promise<{ code: number|null, stopped: boolean, stderr: string }>}
   `stopped` is whether the stand-in had finished its shutdown when the
   entrypoint exited. */
async function run({ child, signals = ['SIGTERM'] }) {
  const dir = tmpDir('entrypoint-stop');
  const binDir = path.join(dir, 'bin');
  fs.mkdirSync(binDir);
  stub(binDir, 'nginx', 'exit 0');
  const handoff = stub(binDir, 'handoff', child);
  const started = path.join(dir, 'started');
  const done = path.join(dir, 'done');

  const proc = spawn('sh', entrypointArgs(dir, {}, [handoff]), {
    env: {
      PATH: `${binDir}:${process.env.PATH}`,
      SY_STARTED: started,
      SY_DONE: done,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
    detached: true,
  });
  let stderr = '';
  proc.stderr.on('data', d => {
    stderr += d;
  });
  const exited = new Promise(resolve => proc.on('exit', status => resolve(status)));
  groups.add(proc.pid);

  /* Kill the whole group, pass or fail. A stand-in left running keeps this file
     from ever finishing. */
  try {
    await waitFor(() => fs.existsSync(started), 30000);
    for (const [i, sig] of signals.entries()) {
      if (i) await new Promise(r => setTimeout(r, 100));
      proc.kill(sig);
    }
    const code = await Promise.race([
      exited,
      new Promise((_, reject) => setTimeout(() => reject(new Error('the entrypoint did not exit')), 30000).unref()),
    ]);
    return { code, stopped: fs.existsSync(done), stderr };
  } finally {
    groups.delete(proc.pid);
    try {
      process.kill(-proc.pid, 'SIGKILL');
    } catch {}
  }
}

/* Shuts down over 300 ms after SIGTERM, then exits 0 as the starter does. */
const SLOW_STOP = [
  'trap \'sleep 0.3; touch "$SY_DONE"; exit 0\' TERM',
  'touch "$SY_STARTED"',
  'while :; do sleep 0.05; done',
].join('\n');

test('docker stop waits for the starter to finish shutting down', async () => {
  const r = await run({ child: SLOW_STOP });
  assert.ok(r.stopped, 'the entrypoint exited while the starter was still shutting down');
  assert.equal(r.code, 0, "a clean stop must exit with the starter's status");
});

test('Ctrl-C in the foreground waits the same way', async () => {
  const r = await run({ child: SLOW_STOP, signals: ['SIGINT'] });
  assert.ok(r.stopped);
  assert.equal(r.code, 0);
});

test('a second signal during shutdown still waits', async () => {
  const r = await run({ child: SLOW_STOP, signals: ['SIGTERM', 'SIGTERM'] });
  assert.ok(r.stopped, 'the entrypoint exited on the second signal');
  assert.equal(r.code, 0);
});

test('the starter exiting on its own passes its status through', async () => {
  const r = await run({ child: 'touch "$SY_STARTED"; sleep 0.1; exit 3', signals: [] });
  assert.equal(r.code, 3);
});

test('a program that could not be started fails the container', async () => {
  const r = await run({ child: 'touch "$SY_STARTED"; sleep 0.1; exit 1', signals: [] });
  assert.equal(r.code, 1);
});
