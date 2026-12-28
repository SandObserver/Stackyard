const fs = require('node:fs');
const path = require('node:path');

const { startApp } = require('../test-support/app');
const api = startApp({
  label: 'scope',
  widgetData: true,
  env: { ALLOW_PRIVATE_IPS: 'true', WIDGETS_PATH: path.join(__dirname, '../../ui/widgets') },
});

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { saveConfig, loadConfig } = require('../src/config');
const { withRev } = require('../test-support/config-rev');

const SECRET_VALUE = 'STORED-CREDENTIAL-DO-NOT-LEAK';

let realSrv, realBase, evilSrv, evilBase;
const realSeen = [];
const evilSeen = [];

function stub(sink) {
  return http.createServer((req, res) => {
    sink.push({ url: req.url, headers: req.headers });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"count":1}');
  });
}
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));
const close = s =>
  new Promise(r => {
    s.closeAllConnections?.();
    s.close(r);
  });

before(async () => {
  realSrv = stub(realSeen);
  realBase = await listen(realSrv);
  evilSrv = stub(evilSeen);
  evilBase = await listen(evilSrv);

  saveConfig({
    items: [
      {
        id: 'app1',
        type: 'app',
        name: 'App',
        badge: {
          enabled: true,
          url: `${realBase}/api`,
          headers: [{ key: 'X-Api-Key', value: SECRET_VALUE, secret: true }],
          params: [{ key: 'mode', value: 'full', secret: false }],
        },
      },
      {
        id: 'app-login',
        type: 'app',
        monitoring: {
          activity: {
            enabled: true,
            url: `${realBase}/login-api`,
            login: { username: 'monitor', password: SECRET_VALUE },
          },
        },
      },
      {
        id: 'w1',
        type: 'widget',
        widgetType: 'books',
        widgetConfig: { provider: 'audiobookshelf', absUrl: realBase, absKey: SECRET_VALUE },
      },
      {
        id: 'w-rows',
        type: 'widget',
        widgetType: 'connections',
        widgetConfig: { view: 'map', services: [{ id: 's1', type: 'netbird', url: realBase, token: SECRET_VALUE }] },
      },
      {
        id: 'w-inherited',
        type: 'widget',
        widgetType: 'books',
        widgetConfig: { provider: 'constructor', absUrl: realBase, absKey: SECRET_VALUE, komgaKey: SECRET_VALUE },
      },
    ],
    settings: { background: { apiKey: SECRET_VALUE } },
  });
});

after(async () => {
  await close(realSrv);
  await close(evilSrv);
});

function request(method, pathname, body, { origin = api.base } = {}) {
  const data =
    body == null ? '' : JSON.stringify(method === 'POST' && pathname === '/api/config' ? withRev(body) : body);
  const u = new URL(api.base + pathname);
  const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) };
  if (origin) headers.Origin = origin;
  return new Promise((resolve, reject) => {
    const r = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method,
        headers,
      },
      res => {
        let b = '';
        res.on('data', c => {
          b += c;
        });
        res.on('end', () => {
          let j = null;
          try {
            j = JSON.parse(b);
          } catch {}
          resolve({ status: res.statusCode, body: j, raw: b });
        });
      },
    );
    r.on('error', reject);
    r.end(data);
  });
}

const post = (pathname, body, opts) => request('POST', pathname, body, opts);
const get = pathname => request('GET', pathname);

const sawSecret = seen => seen.some(r => JSON.stringify(r).includes(SECRET_VALUE));

/* ── badge-proxy ──────────────────────────────────────────────────────────── */

test('badge-proxy sends the stored credential to the saved destination', async () => {
  realSeen.length = 0;
  const r = await post('/api/badge-proxy', {
    itemId: 'app1',
    url: `${realBase}/api`,
    headers: [{ key: 'X-Api-Key', secret: true }],
    params: [{ key: 'mode', value: 'full', secret: false }],
  });
  assert.equal(r.status, 200);
  assert.equal(realSeen[0].headers['x-api-key'], SECRET_VALUE, 'a normal test must still work');
});

test('badge-proxy does not send the stored credential to a caller-chosen host', async () => {
  evilSeen.length = 0;
  await post('/api/badge-proxy', {
    itemId: 'app1',
    url: `${evilBase}/collect`,
    headers: [{ key: 'X-Api-Key', secret: true }],
    params: [{ key: 'mode', value: 'full', secret: false }],
  });
  assert.equal(evilSeen.length, 1, 'the request should still go out, just without the secret');
  assert.ok(!sawSecret(evilSeen), `the stored credential leaked: ${JSON.stringify(evilSeen)}`);
});

test('badge-proxy does not leak via a changed non-secret param either', async () => {
  evilSeen.length = 0;
  realSeen.length = 0;
  await post('/api/badge-proxy', {
    itemId: 'app1',
    url: `${realBase}/api`,
    headers: [{ key: 'X-Api-Key', secret: true }],
    params: [{ key: 'mode', value: 'CHANGED', secret: false }],
  });
  assert.equal(realSeen.length, 1, 'the request should still go out, just without the secret');
  assert.ok(!sawSecret(realSeen), 'a config that no longer matches must not reuse the credential');
});

test('badge-proxy does not reuse the stored credential with certificate checking turned off', async () => {
  realSeen.length = 0;
  await post('/api/badge-proxy', {
    itemId: 'app1',
    url: `${realBase}/api`,
    skipTls: true,
    headers: [{ key: 'X-Api-Key', secret: true }],
    params: [{ key: 'mode', value: 'full', secret: false }],
  });
  assert.equal(realSeen.length, 1, 'the request should still go out, just without the secret');
  assert.ok(!sawSecret(realSeen), 'a changed certificate setting must not reuse the credential');
});

const basicPassword = seen => {
  const auth = seen.at(-1)?.headers.authorization || '';
  return Buffer.from(auth.replace(/^Basic /, ''), 'base64')
    .toString()
    .split(':')[1];
};

test('badge-proxy signs in with the stored password at the saved destination', async () => {
  realSeen.length = 0;
  const r = await post('/api/badge-proxy', {
    itemId: 'app-login',
    url: `${realBase}/login-api`,
    login: { username: 'monitor' },
  });
  assert.equal(r.status, 200);
  assert.equal(basicPassword(realSeen), SECRET_VALUE);
});

test('badge-proxy does not send the stored password to a caller-chosen host', async () => {
  evilSeen.length = 0;
  await post('/api/badge-proxy', { itemId: 'app-login', url: `${evilBase}/collect`, login: { username: 'monitor' } });
  assert.equal(evilSeen.length, 1);
  assert.notEqual(basicPassword(evilSeen), SECRET_VALUE);
});

test('badge-proxy does not send the stored password for another username', async () => {
  realSeen.length = 0;
  await post('/api/badge-proxy', { itemId: 'app-login', url: `${realBase}/login-api`, login: { username: 'admin' } });
  assert.equal(realSeen.length, 1);
  assert.notEqual(basicPassword(realSeen), SECRET_VALUE);
});

/* ── widget-options ───────────────────────────────────────────────────────── */

test('widget-options sends the stored credential to the saved destination', async () => {
  realSeen.length = 0;
  await post('/api/widget-options/w1', {
    widgetType: 'books',
    endpoint: 'lists',
    widgetConfig: { provider: 'audiobookshelf', absUrl: realBase },
  });
  assert.ok(sawSecret(realSeen), 'a normal fetch must still use the stored credential');
});

test('widget-options does not send the stored credential to a caller-chosen host', async () => {
  evilSeen.length = 0;
  const r = await post('/api/widget-options/w1', {
    widgetType: 'books',
    endpoint: 'lists',
    widgetConfig: { provider: 'audiobookshelf', absUrl: evilBase },
  });
  assert.equal(r.body.code, 'invalid.retype', 'the widget should run without the stored credential');
  assert.ok(!sawSecret(evilSeen), `the stored credential leaked: ${JSON.stringify(evilSeen)}`);
});

const dupRows = () => ({
  view: 'map',
  services: [
    { id: 's1', type: 'netbird', url: realBase, savedRow: 0 },
    { id: 's1', type: 'netbird', url: evilBase },
  ],
});

test('widget-options refuses rows that share an id and sends nothing', async () => {
  evilSeen.length = 0;
  const r = await post('/api/widget-options/w-rows', { widgetType: 'connections', widgetConfig: dupRows() });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'invalid.duplicate-row-id');
  assert.ok(r.body.detail?.id);
  assert.equal(evilSeen.length, 0);
});

test('a config save refuses rows that share an id and stores nothing', async () => {
  const r = await post('/api/config', {
    items: [{ id: 'w-rows', type: 'widget', widgetType: 'connections', widgetConfig: dupRows() }],
  });
  assert.equal(r.status, 400);
  assert.equal(r.body.kind, 'invalid');
  assert.equal(loadConfig().items.find(i => i.id === 'w-rows').widgetConfig.services.length, 1);
});

test('widget-options reports a plain failure when no stored credential was held back', async () => {
  const r = await post('/api/widget-options/w1', {
    widgetType: 'books',
    endpoint: 'lists',
    widgetConfig: { provider: 'audiobookshelf', absUrl: 'http://127.0.0.1:9', absKey: 'typed-now' },
  });
  assert.notEqual(r.body.code, 'invalid.retype');
  assert.equal(r.body.kind, 'network');
});

test('widget-options sends no stored credential for an id that is not saved', async () => {
  realSeen.length = 0;
  const r = await post('/api/widget-options/__preview__', {
    widgetType: 'books',
    endpoint: 'lists',
    widgetConfig: { provider: 'audiobookshelf', absUrl: realBase },
  });
  assert.match(r.body.error, /API key required/, 'the widget should run without the stored credential');
  assert.ok(!sawSecret(realSeen), `the stored credential leaked: ${JSON.stringify(realSeen)}`);
});

/* ── responses to the browser ─────────────────────────────────────────────── */

for (const pathname of ['/api/config', '/api/config/export']) {
  test(`${pathname} returns the saved items without any stored secret`, async () => {
    const r = await get(pathname);
    assert.equal(r.status, 200);
    const app = r.body.items.find(i => i.id === 'app1');
    assert.equal(app.badge.headers[0].key, 'X-Api-Key');
    assert.equal(r.body.items.find(i => i.id === 'w1').widgetConfig.absUrl, realBase);
    assert.ok(!r.raw.includes(SECRET_VALUE), `a stored secret leaked: ${r.raw}`);
  });
}

test('/api/widget-config returns the saved config without the stored secret', async () => {
  const r = await get('/api/widget-config/w1');
  assert.equal(r.status, 200);
  assert.equal(r.body.widgetConfig.absUrl, realBase);
  assert.ok(!r.raw.includes(SECRET_VALUE), `a stored secret leaked: ${r.raw}`);
});

test('/api/widget-data does not return the config when the provider names an inherited member', async () => {
  realSeen.length = 0;
  const r = await get('/api/widget-data/w-inherited');
  assert.ok(realSeen.length > 0, 'the default provider should run instead');
  assert.ok(!r.raw.includes(SECRET_VALUE), `a stored secret leaked: ${r.raw}`);
});

test('the Unsplash key is reported as set, stored on write and never returned', async () => {
  assert.deepEqual((await get('/api/settings/unsplash-key')).body, { configured: true });
  assert.equal((await post('/api/settings/unsplash-key', { apiKey: 'REFUSED' }, { origin: null })).status, 403);
  assert.equal(loadConfig().settings.background.apiKey, SECRET_VALUE);
  assert.equal((await post('/api/settings/unsplash-key', { apiKey: ' NEW-KEY ' })).status, 200);
  assert.equal(loadConfig().settings.background.apiKey, 'NEW-KEY');
  assert.ok(!(await get('/api/config')).raw.includes('NEW-KEY'));
  assert.equal((await post('/api/settings/unsplash-key', { apiKey: '' })).status, 200);
  assert.deepEqual((await get('/api/settings/unsplash-key')).body, { configured: false });
});

test('a changed Unsplash key starts a new photo pick', async () => {
  const pick = () => loadConfig().settings.wallpaperPick;
  await post('/api/settings/unsplash-key', { apiKey: 'KEY-A' });
  const first = pick();
  assert.match(first, /^[0-9a-f]{16}$/);
  await post('/api/settings/unsplash-key', { apiKey: 'KEY-A' });
  assert.equal(pick(), first);
  await post('/api/settings/unsplash-key', { apiKey: '' });
  assert.notEqual(pick(), first);
  assert.match(pick(), /^[0-9a-f]{16}$/);
});

test('a key save replies with the current photo pick', async () => {
  const r = await post('/api/settings/unsplash-key', { apiKey: 'KEY-B' });
  assert.match(r.body.pick, /^[0-9a-f]{16}$/);
  assert.equal(r.body.pick, loadConfig().settings.wallpaperPick);
  await post('/api/settings/unsplash-key', { apiKey: '' });
});

test('a config write cannot bring back an older photo pick', async () => {
  await post('/api/settings/unsplash-key', { apiKey: 'KEY-A' });
  const backup = (await get('/api/config')).body;
  await post('/api/settings/unsplash-key', { apiKey: '' });
  const current = loadConfig().settings.wallpaperPick;
  assert.notEqual(current, backup.settings.wallpaperPick);
  const r = await post('/api/config', { ...backup, _rev: loadConfig()._rev });
  assert.equal(r.status, 200);
  assert.equal(loadConfig().settings.wallpaperPick, current);
});

test('a failed Unsplash key save leaves the served config unchanged', async () => {
  const rev = (await get('/api/config')).body._rev;
  const real = fs.renameSync;
  fs.renameSync = () => {
    throw new Error('disk full');
  };
  let status;
  try {
    status = (await post('/api/settings/unsplash-key', { apiKey: 'NOT-SAVED' })).status;
  } finally {
    fs.renameSync = real;
  }
  assert.notEqual(status, 200);
  assert.deepEqual((await get('/api/settings/unsplash-key')).body, { configured: false });
  assert.equal((await get('/api/config')).body._rev, rev);
});

test('a repeated row id already stored does not block a save, and a new one is refused', async () => {
  const initial = loadConfig();
  const rows = [
    { id: 's1', type: 'netbird', url: realBase, token: 'A' },
    { id: 's1', type: 'netbird', url: `${realBase}/b`, token: 'B' },
  ];
  saveConfig({
    ...initial,
    items: [
      ...initial.items,
      { id: 'w-old', type: 'widget', widgetType: 'connections', widgetConfig: { services: rows } },
    ],
  });
  try {
    const current = loadConfig();
    const posted = {
      ...current,
      items: current.items.map(i =>
        i.id === 'w-old' ? { ...i, widgetConfig: { services: rows.map(({ token, ...row }) => row) } } : i,
      ),
    };
    const kept = await post('/api/config', posted);
    assert.equal(kept.status, 200);
    const tokens = loadConfig()
      .items.find(i => i.id === 'w-old')
      .widgetConfig.services.map(row => row.token);
    assert.deepEqual(tokens, ['A', 'B']);
    const added = await post('/api/config', {
      ...loadConfig(),
      items: [
        ...loadConfig().items,
        { id: 'w-new', type: 'widget', widgetType: 'connections', widgetConfig: { services: rows } },
      ],
    });
    assert.equal(added.status, 400);
    assert.equal(added.body.code, 'invalid.duplicate-row-id');
    const options = await post('/api/widget-options/w-old', {
      widgetType: 'connections',
      widgetConfig: { services: rows.map(({ token, ...row }) => row) },
    });
    assert.notEqual(options.body.code, 'invalid.duplicate-row-id');
    assert.notEqual(options.status, 400);
  } finally {
    saveConfig(initial);
  }
});
