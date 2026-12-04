const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { programs, supervise, DROP } = require('../../scripts/start');

const root = path.join(__dirname, '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

/** A program that runs `body` in node, and a file where it records each start. */
function standIn(name, body, startMs = 200) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starter-'));
  const starts = path.join(dir, 'starts');
  const program = {
    name,
    command: process.execPath,
    args: ['-e', `require('fs').appendFileSync(${JSON.stringify(starts)}, 'x'); ${body}`],
    startMs,
  };
  const count = () => (fs.existsSync(starts) ? fs.readFileSync(starts, 'utf8').length : 0);
  return { program, count };
}

const LONG = 'setInterval(() => {}, 1000); process.on("SIGTERM", () => process.exit(0));';
const FAST = { retries: 3, backoffMs: 10, stopMs: 2000 };

function run(list, opts = {}) {
  const signals = new EventEmitter();
  let resolve;
  const exited = new Promise(r => {
    resolve = r;
  });
  const handle = supervise(list, { ...FAST, ...opts, signals, exit: resolve });
  return { exited, signals, handle };
}

const wait = ms => new Promise(r => setTimeout(r, ms));

/* A stand-in records its start before its signal handler is set. Wait a little
   after, so the handler is in place before a stop arrives. */
async function started(...standIns) {
  const end = Date.now() + 20_000;
  while (!standIns.every(s => s.count() >= 1)) {
    if (Date.now() > end) throw new Error('a stand-in never started');
    await wait(20);
  }
  await wait(100);
}

test('a program that cannot start is tried four times, then the starter exits 1', async () => {
  const broken = standIn('api', 'process.exit(3);', 10_000);
  const healthy = standIn('nginx', LONG);
  const { exited } = run([healthy.program, broken.program]);
  assert.equal(await exited, 1);
  assert.equal(broken.count(), 4);
  assert.equal(healthy.count(), 1, 'the healthy program is stopped, not restarted');
});

test('a program that crashes after it started is restarted', async () => {
  const crashes = standIn('api', 'setTimeout(() => process.exit(1), 80);', 50);
  const { exited, signals } = run([crashes.program]);
  try {
    const end = Date.now() + 20_000;
    while (crashes.count() < 3 && Date.now() < end) await wait(50);
    assert.ok(crashes.count() >= 3, `${crashes.count()} starts`);
  } finally {
    signals.emit('SIGTERM');
  }
  assert.equal(await exited, 0);
});

test('a stop ends every program and exits 0', async () => {
  const a = standIn('nginx', LONG);
  const b = standIn('api', LONG);
  const { exited, signals } = run([a.program, b.program]);
  await started(a, b);
  signals.emit('SIGTERM');
  assert.equal(await exited, 0);
  assert.equal(a.count(), 1);
  assert.equal(b.count(), 1);
});

test('the starter waits for a program to finish shutting down', async () => {
  const slow = standIn(
    'api',
    'setInterval(() => {}, 1000); process.on("SIGTERM", () => setTimeout(() => process.exit(0), 300));',
  );
  const { exited, signals } = run([slow.program]);
  await started(slow);
  const t0 = Date.now();
  signals.emit('SIGTERM');
  signals.emit('SIGINT');
  assert.equal(await exited, 0);
  assert.ok(Date.now() - t0 >= 250, `${Date.now() - t0} ms`);
});

test('a program that ignores the stop is killed after the stop timeout', async () => {
  const stubborn = standIn('api', 'setInterval(() => {}, 1000); process.on("SIGTERM", () => {});');
  const { exited, signals } = run([stubborn.program], { stopMs: 200 });
  await started(stubborn);
  signals.emit('SIGTERM');
  assert.equal(await exited, 0);
});

test('a missing program counts as a failed start', async () => {
  const { exited } = run([{ name: 'nginx', command: '/nonexistent/nginx', args: [], startMs: 100 }]);
  assert.equal(await exited, 1);
});

/* ── what the image runs ─────────────────────────────────────────────────── */

test('nginx runs in the foreground and logs to stderr', () => {
  const nginx = programs(0).find(p => p.name === 'nginx');
  assert.equal(nginx.command, '/usr/sbin/nginx');
  assert.deepEqual(nginx.args, ['-e', 'stderr', '-g', 'daemon off;']);
});

test('the API gets its pinned port and its own temporary folder', () => {
  const api = programs(1000).find(p => p.name === 'api');
  assert.deepEqual(api.args, ['/app/api/src/server.js']);
  assert.equal(api.cwd, '/app/api');
  assert.deepEqual(api.env, { NODE_ENV: 'production', PORT: '3000', HOME: '/home/node', TMPDIR: '/tmp' });
});

test('under root the API drops to node before its first line', () => {
  const api = programs(0).find(p => p.name === 'api');
  assert.deepEqual(api.args.slice(1), [DROP, '/app/api/src/server.js']);
  const src = read('scripts/start.js');
  const at = s => src.indexOf(s);
  assert.ok(at("process.initgroups('node', 'node')") !== -1);
  assert.ok(at("process.initgroups('node', 'node')") < at("process.setgid('node')"), 'groups before gid');
  assert.ok(at("process.setgid('node')") < at("process.setuid('node')"), 'gid before uid');
  assert.match(src, /getgroups\?\.\(\)\.includes\(0\)/, 'the drop is checked');
});

test('the image starts the starter and copies it to the path it names', () => {
  const dockerfile = read('Dockerfile');
  assert.match(dockerfile, /^COPY scripts\/start\.js \/app\/scripts\/start\.js$/m);
  assert.match(dockerfile, /^CMD \["node", "\/app\/scripts\/start\.js"\]$/m);
  assert.match(read('scripts/start.js'), /const API = '\/app\/api\/src\/server\.js';/);
});

/* ── the build context ────────────────────────────────────────────────────── */

test('the starter is not excluded from the build context', () => {
  const ignore = read('.dockerignore');
  assert.match(ignore, /^!scripts\/start\.js$/m);
  assert.match(ignore, /^scripts\/\*\*$/m, 'a bare `scripts` prunes the directory and the re-include is ignored');
  assert.doesNotMatch(ignore, /^scripts$/m);
  const lines = ignore.split('\n').map(l => l.trim());
  assert.ok(lines.indexOf('!scripts/start.js') > lines.indexOf('scripts/**'), 'the exception must come last');
});

test('the rest of scripts/ is still kept out of the build context', () => {
  const exceptions = read('.dockerignore')
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.startsWith('!scripts/'));
  assert.deepEqual(exceptions, [
    '!scripts/start.js',
    '!scripts/bump-cache-busting.js',
    '!scripts/bundle-pages.js',
    '!scripts/bundle/package.json',
    '!scripts/bundle/package-lock.json',
  ]);
});

test('only the starter reaches the runtime image', () => {
  const runtime = read('Dockerfile')
    .split(/^FROM /m)
    .slice(1)
    .filter(stage => !/^\S+ AS (stamped|bundler|assets)$/m.test(stage.split('\n')[0]))
    .join('\n');
  const copied = [...runtime.matchAll(/^COPY (?:--\S+ )*(scripts\/\S+)/gm)].map(m => m[1]);
  assert.deepEqual(copied, ['scripts/start.js']);
});
