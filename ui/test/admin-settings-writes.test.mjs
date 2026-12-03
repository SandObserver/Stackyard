/* Settings writers share one queue with the list. Each write reads the config
   in its own turn, so the page never refuses its own saves as stale. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./js-root-hooks.mjs', import.meta.url);

function mkEl(props = {}) {
  const attrs = {};
  const classes = new Set();
  const listeners = {};
  return {
    value: '',
    checked: false,
    disabled: false,
    type: '',
    textContent: '',
    isConnected: false,
    style: { setProperty() {}, removeProperty() {} },
    classList: {
      add: c => classes.add(c),
      remove: c => classes.delete(c),
      toggle: (c, on) => ((on ?? !classes.has(c)) ? classes.add(c) : classes.delete(c)),
      contains: c => classes.has(c),
    },
    getAttribute: k => attrs[k] ?? null,
    setAttribute: (k, v) => {
      attrs[k] = String(v);
    },
    removeAttribute: k => {
      delete attrs[k];
    },
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    fire(type) {
      return listeners[type]({ target: this });
    },
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    focus() {},
    ...props,
  };
}

const nodes = {
  'srv-save': mkEl(),
  'set-awake': mkEl({ type: 'checkbox' }),
  'set-type-search': mkEl({ type: 'checkbox' }),
  'bg-type': mkEl(),
  'bg-col-inp': mkEl(),
  'bg-url-inp': mkEl(),
  'bg-color-val': mkEl(),
  'bg-apikey-inp': mkEl(),
};
const pageListeners = [];
globalThis.document = {
  getElementById: id => nodes[id] ?? null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: (type, fn) => pageListeners.push([type, fn]),
  createElement: () => mkEl(),
  documentElement: mkEl(),
};
globalThis.location = /** @type {any} */ ({ host: 'localhost', hostname: 'localhost' });
globalThis.window = /** @type {any} */ ({ setTimeout, clearTimeout });

/* The server's stale-write check, and nothing else. Reads answer a turn late,
   so two writes started together both read before either posts. */
const server = {
  config: { _rev: 1, items: [], settings: { keepAwake: false, background: { type: 'color', color: '#000000' } } },
  posts: [],
};
globalThis.fetch = async (url, opts = {}) => {
  await new Promise(done => setTimeout(done, 5));
  const reply = (status, payload) => ({ ok: status < 400, status, json: async () => structuredClone(payload) });
  if (opts.method !== 'POST') {
    if (url === '/api/config') return reply(200, server.config);
    return reply(200, { configured: false, enabled: false });
  }
  const body = JSON.parse(opts.body);
  if (url !== '/api/config') {
    server.posts.push({ url, status: 200 });
    return reply(200, { ok: true });
  }
  if (server.down) {
    server.posts.push({ url, status: 500 });
    return reply(500, { error: 'down', kind: 'internal' });
  }
  if (body._rev != null && body._rev !== server.config._rev) {
    server.posts.push({ url, status: 409 });
    return reply(409, { error: 'changed somewhere else', kind: 'invalid' });
  }
  server.config = { ...body, _rev: server.config._rev + 1 };
  server.posts.push({ url, status: 200 });
  return reply(200, { ok: true, items: body.items });
};

const { configWrites } = await import('../js/admin-save-logic.js');
const { state } = await import('../js/admin-state.js');
const { loadSettings } = await import('../js/admin-settings.js');

let applied = [];
loadSettings(structuredClone(server.config), {
  applyBg: () => applied.push(structuredClone(state._settings.background)),
});
await new Promise(r => setTimeout(r, 20));

const changeWallpaper = async collection => {
  nodes['bg-type'].value = 'unsplash';
  nodes['bg-col-inp'].value = collection;
  for (const [type, fn] of pageListeners) if (type === 'change') fn({ type });
  for (let i = 0; i < 200 && server.config.settings.background?.collection !== collection; i++)
    await new Promise(r => setTimeout(r, 5));
};

test('a wallpaper save and a switch flipped before it returns both land', async () => {
  server.posts = [];
  const awake = nodes['set-awake'];
  awake.checked = true;
  await Promise.all([changeWallpaper('mountains'), awake.fire('change')]);
  assert.deepEqual(
    server.posts.map(p => p.status),
    [200, 200],
  );
  assert.equal(awake.checked, true, 'the switch is not put back');
  assert.equal(server.config.settings.keepAwake, true);
  assert.equal(server.config.settings.background.collection, 'mountains');
});

test('a list write queued between two Settings writes reads the revision the first one left', async () => {
  server.posts = [];
  const ts = nodes['set-type-search'];
  ts.checked = false;
  const listWrite = configWrites.run(async () => {
    const full = await (await fetch('/api/config')).json();
    full.items = [{ id: 'a', type: 'app', label: 'A' }];
    const r = await fetch('/api/config', { method: 'POST', body: JSON.stringify(full) });
    assert.equal(r.status, 200);
  });
  await Promise.all([ts.fire('change'), listWrite, changeWallpaper('forest')]);
  assert.deepEqual(
    server.posts.map(p => p.status),
    [200, 200, 200],
  );
  assert.equal(server.config.items.length, 1);
  assert.equal(server.config.settings.typeToSearch, false);
  assert.equal(server.config.settings.background.collection, 'forest');
});

test('a wallpaper save updates the shared settings before the background is applied again', async () => {
  applied = [];
  await changeWallpaper('ocean');
  assert.equal(state._settings.background.collection, 'ocean');
  assert.deepEqual(applied, [{ type: 'unsplash', brightness: 0.62, collection: 'ocean' }]);
});

test('a switch save keeps the shared settings in step with the server', async () => {
  const awake = nodes['set-awake'];
  awake.checked = false;
  await awake.fire('change');
  assert.equal(state._settings.keepAwake, false);
  assert.deepEqual(state._settings, server.config.settings);
});

test('a switch save leaves the Save mark to a save in flight or a failed save', async () => {
  globalThis.matchMedia ??= /** @type {any} */ (() => ({ matches: true }));
  const awake = nodes['set-awake'];
  const save = mkEl({
    isConnected: true,
    getClientRects: () => [{}],
    querySelector: () => ({ querySelectorAll: () => [] }),
  });
  awake.closest = () => ({ querySelector: () => save });
  try {
    save.setAttribute('aria-busy', 'true');
    awake.checked = true;
    await awake.fire('change');
    assert.equal(save.classList.contains('saved'), false, 'no check while the Save press is running');
    save.removeAttribute('aria-busy');
    save.classList.add('failed');
    awake.checked = false;
    await awake.fire('change');
    assert.equal(save.classList.contains('saved'), false, 'a failed save keeps its cross');
    assert.equal(save.classList.contains('failed'), true);
    save.classList.remove('failed');
    awake.checked = true;
    await awake.fire('change');
    assert.equal(save.classList.contains('saved'), true, 'a free Save button still shows the switch save');
  } finally {
    awake.closest = () => null;
  }
});

test('the page hands Settings the applyBg that shows the wallpaper', () => {
  const load = fs.readFileSync(new URL('../js/admin-page-load.js', import.meta.url), 'utf8');
  assert.match(load, /loadSettings\(c, \{ applyBg \}\);/);
});

test('a wallpaper save that fails is not retried until the next change', async () => {
  server.posts = [];
  server.down = true;
  await changeWallpaper('desert');
  await new Promise(r => setTimeout(r, 60));
  for (const [type, fn] of pageListeners) if (type === 'click') fn({ type });
  await new Promise(r => setTimeout(r, 60));
  assert.equal(server.posts.length, 1, 'the failed save ran again with no change');
  server.down = false;
  await changeWallpaper('lake');
  assert.equal(server.config.settings.background.collection, 'lake');
});

test('a colour wallpaper saves while the link field still holds a link from another site', async () => {
  nodes['bg-url-inp'].value = 'https://images.example.com/photo.jpg';
  for (const color of ['#112233', '#445566']) {
    nodes['bg-type'].value = 'color';
    nodes['bg-color-val'].value = color;
    for (const [type, fn] of pageListeners) if (type === 'change') fn({ type });
    for (let i = 0; i < 200 && server.config.settings.background?.color !== color; i++)
      await new Promise(r => setTimeout(r, 5));
    assert.equal(server.config.settings.background.color, color);
  }
  nodes['bg-url-inp'].value = '';
});

test('a wallpaper save sends no Unsplash key typed while it runs', async () => {
  server.posts = [];
  const saved = changeWallpaper('forest');
  await new Promise(r => setTimeout(r, 2));
  globalThis.document.activeElement = nodes['bg-apikey-inp'];
  nodes['bg-apikey-inp'].id = 'bg-apikey-inp';
  nodes['bg-apikey-inp'].value = 'half-typ';
  await saved;
  await new Promise(r => setTimeout(r, 30));
  assert.deepEqual(
    server.posts.filter(p => p.url !== '/api/config'),
    [],
  );
  assert.equal(nodes['bg-apikey-inp'].value, 'half-typ');
  globalThis.document.activeElement = null;
  nodes['bg-apikey-inp'].value = '';
});
