import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

register('./js-root-hooks.mjs', import.meta.url);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

const { wallpaperBox, bitmapSize, unitColour, createGlass } = await import('../js/glass-backdrop.js');
const { DASHBOARD_GLASS } = await import('../js/dashboard-glass.js');

test('the wallpaper box matches a covering background', () => {
  assert.deepEqual(wallpaperBox(1600, 1600, 'cover', 400, 800), [-200, 0, 800, 800]);
  assert.deepEqual(wallpaperBox(400, 200, 'cover', 400, 800), [-600, 0, 1600, 800]);
});

test('the wallpaper box matches a contained background', () => {
  assert.deepEqual(wallpaperBox(1600, 1600, 'contain', 400, 800), [0, 200, 400, 400]);
});

test('the wallpaper bitmap never exceeds the GPU texture limit', () => {
  assert.deepEqual(bitmapSize(6000, 1000, 5064, 4096), [4096, 683]);
  assert.deepEqual(bitmapSize(6000, 8000, 3840, 4096), [3072, 4096]);
  assert.deepEqual(bitmapSize(1000, 800, 1600, 4096), [1000, 800], 'a small picture is not enlarged');
  assert.deepEqual(bitmapSize(3000, 2000, 1500, 4096), [1500, 1000], 'a large picture shrinks to its shown width');
});

test('the open folder is clear glass with a stronger bend', () => {
  const tokens = fs.readFileSync(path.join(root, 'css/tokens.css'), 'utf8');
  assert.match(tokens, /--glass-folder-frost:\s*\.4;/);
  assert.match(tokens, /--glass-folder-bend:\s*1\.8;/);
});

test('the frost is even across a glass surface', () => {
  const gpu = fs.readFileSync(path.join(root, 'js/glass-gpu.js'), 'utf8');
  assert.match(gpu, /col = mix\(col, uFrost\.rgb, uFrost\.a\);/);
  assert.doesNotMatch(
    gpu,
    /smoothstep\([^)]*min\(uRect\.z, uRect\.w\)/,
    'frost scaled by distance from the edge shows a diamond on a large panel',
  );
});

test('the folder frost is read from the folder fill in either colour syntax', () => {
  assert.deepEqual(unitColour('rgb(102 102 102 / .5)'), [0.4, 0.4, 0.4, 0.5]);
  assert.deepEqual(unitColour('rgba(255,255,255,.55)'), [1, 1, 1, 0.55]);
  assert.deepEqual(unitColour('rgb(0, 0, 0)'), [0, 0, 0, 1]);
});

/* The GPU draws glass where CSS draws it. A selector in one list and not the
   other gives glass with no bend, or a bend with no glass. */
test('the GPU glass list and the CSS rim list name the same elements', () => {
  const js = read('js/dashboard-glass.js');
  const list = /surfaces:\s*'([^']+)'/.exec(js)?.[1];
  assert.ok(list, 'the glass list moved');
  const css = read('css/dashboard.css');
  const rim = /(\.glass-surface::before,[^{]+)\{/.exec(css)?.[1] ?? '';
  const fromCss = rim
    .split(',')
    .map(s => s.trim().replace(/::before$/, ''))
    .filter(Boolean)
    .sort();
  assert.ok(fromCss.length > 0, 'the rim rule moved');
  assert.deepEqual(
    list
      .split(',')
      .map(s => s.trim())
      .sort(),
    fromCss,
  );
});

test('the folder rim lights the folder panel, not the clear icons inside it', () => {
  const css = read('css/dashboard.css');
  assert.match(css, /\.folder-box-desktop\.glass-surface::before \{/);
  assert.match(css, /\.dyn-box-mob\.glass-surface::before \{ background:var\(--folder-rim-mobile\) \}/);
  assert.doesNotMatch(css, /:is\(\.folder-overlay, \.folder-overlay-mobile\) \.glass-surface::before/);
});

test('the GPU layer stays out of reach of the pointer', () => {
  assert.match(read('css/dashboard.css'), /\.glass-canvas, \.glass-folder-canvas \{[^}]*pointer-events:none/);
});

/** A WebGL2 stand-in: every call succeeds, and texImage2D reports the error given.
    `status` counts shader and program status reads and sets their answer. */
function fakeGl(uploadError = 0, status = { reads: 0, ok: true }) {
  let pending = 0;
  const constants = { NO_ERROR: 0, INVALID_VALUE: 0x501, MAX_TEXTURE_SIZE: 0xd33 };
  return new Proxy(constants, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'getParameter') return () => 4096;
      if (key === 'getError') return () => [pending, (pending = 0)][0];
      if (key === 'texImage2D') return () => (pending = uploadError);
      if (key === 'getProgramParameter') return (_p, what) => (what === undefined ? 0 : (status.reads++, status.ok));
      if (key === 'getShaderParameter') return () => (status.reads++, status.ok);
      if (key === 'getActiveUniform') return () => null;
      if (key === 'isContextLost') return () => false;
      if (key === 'getExtension') return () => null;
      return () => ({});
    },
  });
}

test('the rim bend follows the iOS measurement and stops at the bezel', async () => {
  const { slabProfile } = await import('../js/glass-gpu.js');
  const p = slabProfile(0.9);
  assert.ok(Math.abs(p[0] * 108 - 42) < 2, `edge pull ${p[0] * 108}`);
  assert.equal(p.at(-1), 0);
  for (let i = 2; i < p.length; i++) assert.ok(p[i] <= p[i - 1] + 1e-6, 'the pull never grows inward past the edge');
  assert.ok(slabProfile(1.8)[0] > p[0], 'a stronger bend is thicker glass');
  assert.ok(slabProfile(0).every(v => v === 0));
});

test('each glass bends like the iOS glass it was measured on', async () => {
  const { edgeOf } = await import('../js/glass-gpu.js');
  /* Wallpaper shift in device px at each depth from the edge, on an iPhone at 3x. */
  const fits = [
    { name: 'Dock', side: 110, pulls: { 5: 110, 10: 82, 20: 46, 40: 11 } },
    { name: 'card', side: 170, pulls: { 5: 105, 10: 78.4, 20: 44.9, 30: 23.4, 40: 8.9 } },
    { name: 'folder icon', kind: 'tile', side: 75, pulls: { 5: 87, 10: 65, 20: 37, 40: 8.4 } },
    { name: 'Clear icon', kind: 'plate', side: 75, pulls: { 3: 69, 10: 30, 20: 5.7 } },
    { name: 'search pill', kind: 'pill', side: 30, pulls: { 3: 19, 6: 11.2, 10: 4.9 } },
  ];
  for (const { name, kind, side, pulls } of fits) {
    const { pull, depth } = edgeOf(kind, side, 0.9);
    for (const [px, shift] of Object.entries(pulls)) {
      const t = Math.min(Number(px) / 3 / depth, 1);
      const got = pull * 3 * (1 - Math.sqrt((2 - t) * t));
      assert.ok(Math.abs(got - shift) < 4, `${name}: shift ${got} at ${px} px`);
    }
  }
});

test('a glass edge stops growing at its measured size and shrinks below it', async () => {
  const { edgeOf } = await import('../js/glass-gpu.js');
  const full = edgeOf(undefined, 110, 0.9);
  assert.deepEqual(edgeOf(undefined, 600, 0.9), full);
  const half = edgeOf(undefined, 55, 0.9);
  assert.ok(Math.abs(half.pull - full.pull / 2) < 1e-9 && Math.abs(half.depth - full.depth / 2) < 1e-9);
  assert.ok(Math.abs(edgeOf(undefined, 110, 1.8).pull - full.pull * 2) < 1e-9, 'the bend token scales the pull');
  assert.equal(edgeOf(undefined, 110, 0).pull, 0);
});

/** A stand-in OffscreenCanvas for one test. @param {any} gl @param {(ctx: any) => Promise<void>|void} body */
async function withOffscreen(gl, body) {
  const before = globalThis.OffscreenCanvas;
  const made = [];
  globalThis.OffscreenCanvas = class {
    constructor(w, h) {
      Object.assign(this, { width: w, height: h, listeners: {} });
      made.push(this);
    }
    getContext() {
      return gl;
    }
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    }
    transferToImageBitmap() {
      return { width: this.width, height: this.height };
    }
  };
  try {
    const { createGlassContext } = await import('../js/glass-gpu.js');
    await body({ ctx: createGlassContext(), made });
  } finally {
    globalThis.OffscreenCanvas = before;
  }
}

/** A page canvas that records the frames it shows. */
function pageCanvas() {
  const shown = [];
  const events = [];
  return {
    width: 0,
    height: 0,
    shown,
    events,
    getContext: () => ({ transferFromImageBitmap: b => shown.push(b) }),
    dispatchEvent: e => events.push(e.type),
  };
}

test('the renderer draws at most two canvas pixels per CSS px and frees memory at size 0', async () => {
  await withOffscreen(fakeGl(), ({ ctx }) => {
    const canvas = /** @type {any} */ (pageCanvas());
    const r = ctx?.layer(canvas);
    const before = globalThis.devicePixelRatio;
    try {
      globalThis.devicePixelRatio = 3;
      r?.resize(400, 300, 10, 20);
      assert.deepEqual([canvas.width, canvas.height], [800, 600]);
      globalThis.devicePixelRatio = 1;
      r?.resize(400, 300);
      assert.deepEqual([canvas.width, canvas.height], [400, 300]);
      r?.resize(0, 0);
      assert.deepEqual([canvas.width, canvas.height], [1, 1]);
    } finally {
      globalThis.devicePixelRatio = before;
    }
  });
});

test('the main shader compiles in the background and is read only when a picture arrives', async () => {
  const status = { reads: 0, ok: true };
  await withOffscreen(fakeGl(0, status), ({ ctx }) => {
    const layer = ctx?.layer(/** @type {any} */ (pageCanvas()));
    assert.ok(layer);
    assert.equal(status.reads, 0, 'making the context and a layer does not wait for the compile');
    assert.equal(layer.setWallpaper(/** @type {any} */ ({ width: 100, height: 100 }), [0, 0, 1, 1], 0), true);
    assert.ok(status.reads > 0);
  });
});

test('a shader that fails to compile leaves the glass to CSS', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    await withOffscreen(fakeGl(0, { reads: 0, ok: false }), ({ ctx }) => {
      const layer = ctx?.layer(/** @type {any} */ (pageCanvas()));
      assert.equal(layer?.setWallpaper(/** @type {any} */ ({ width: 100, height: 100 }), [0, 0, 1, 1], 0), false);
    });
  } finally {
    console.warn = warn;
  }
});

test('the renderer refuses a picture the GPU cannot take', async () => {
  await withOffscreen(fakeGl(), ({ ctx }) => {
    const ok = ctx?.layer(/** @type {any} */ (pageCanvas()));
    assert.ok(ok);
    assert.equal(ok.maxSize, 4096);
    assert.equal(ok.setWallpaper(/** @type {any} */ ({ width: 4096, height: 683 }), [0, 0, 1, 1], 0), true);
    assert.equal(ok.setWallpaper(/** @type {any} */ ({ width: 5064, height: 844 }), [0, 0, 1, 1], 0), false);
    assert.equal(ok.setWallpaper(null, [0, 0, 1, 1], 0), true);
  });
  await withOffscreen(fakeGl(0x501), ({ ctx }) => {
    const refused = ctx?.layer(/** @type {any} */ (pageCanvas()));
    assert.equal(refused?.setWallpaper(/** @type {any} */ ({ width: 100, height: 100 }), [0, 0, 1, 1], 0), false);
  });
});

test('every glass layer draws with one GPU context and shows each frame in its own canvas', async () => {
  await withOffscreen(fakeGl(), ({ ctx, made }) => {
    const a = /** @type {any} */ (pageCanvas());
    const b = /** @type {any} */ (pageCanvas());
    const base = ctx?.layer(a);
    const folder = ctx?.layer(b, { blur: true });
    assert.equal(made.length, 1, 'one context for both layers');
    base?.resize(300, 200);
    folder?.resize(400, 800);
    base?.draw([], /** @type {any} */ ({}));
    folder?.draw([], /** @type {any} */ ({}));
    assert.deepEqual(a.shown, [null, { width: 300, height: 200 }], 'a resize clears the canvas');
    assert.deepEqual(b.shown, [null, { width: 400, height: 800 }]);
  });
});

test('the blur shader compiles in the background before the first blurred layer', async () => {
  await withOffscreen(fakeGl(), ({ ctx }) => {
    const base = ctx?.layer(/** @type {any} */ (pageCanvas()));
    assert.equal(base?.blurReady(), false, 'the first call starts the compile');
    assert.equal(base?.blurReady(), true);
  });
});

test('a lost GPU context reaches every layer, and a restored one too', async () => {
  await withOffscreen(fakeGl(), ({ ctx, made }) => {
    const a = /** @type {any} */ (pageCanvas());
    const b = /** @type {any} */ (pageCanvas());
    ctx?.layer(a);
    ctx?.layer(b, { blur: true });
    made[0].listeners.webglcontextlost({ preventDefault() {} });
    made[0].listeners.webglcontextrestored();
    assert.deepEqual(a.events, ['webglcontextlost', 'webglcontextrestored']);
    assert.deepEqual(b.events, ['webglcontextlost', 'webglcontextrestored']);
  });
});

test('a translucent card turns solid under reduced transparency', () => {
  assert.match(
    read('css/dashboard.css'),
    /html\[data-transparency="reduce"\] :is\(\.widget, \.mob-widget-card\)\[data-card="translucent"\] \{\s*background:var\(--glass-card-solid\); backdrop-filter:none;/,
  );
});

/* ── The glass engine on a stand-in page ─────────────────────────────────── */

class FakeEl {
  constructor(tag = 'div') {
    this.tagName = tag;
    this.attrs = new Map();
    this.children = [];
    this.parentElement = null;
    this.isConnected = false;
    this.hidden = false;
    this.className = '';
    this.classList = Object.assign(new Set(), { contains: c => this.classList.has(c) });
    this.dataset = {};
    this.glass = false;
    this.offsetWidth = 100;
    this.style = { getPropertyValue: () => '' };
    this.listeners = {};
  }
  setAttribute(k, v) {
    this.attrs.set(k, String(v));
  }
  removeAttribute(k) {
    this.attrs.delete(k);
  }
  hasAttribute(k) {
    return this.attrs.has(k);
  }
  addEventListener(type, fn) {
    this.listeners[type] ??= [];
    this.listeners[type].push(fn);
  }
  dispatch(type) {
    for (const fn of this.listeners[type] ?? []) fn({ preventDefault() {} });
  }
  append(child) {
    this.children.push(child);
    child.parentElement = this;
    child.isConnected = this.isConnected;
  }
  prepend(child) {
    this.append(child);
  }
  matches() {
    return this.glass;
  }
  closest() {
    return null;
  }
  querySelectorAll() {
    return this.children.filter(c => c.glass);
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 100, height: 50, right: 100, bottom: 50 };
  }
  checkVisibility() {
    return true;
  }
}

/** A page, a window and a GPU, all recorded. */
function harness({ webgl = true, accept = () => true, tokens = {}, site = DASHBOARD_GLASS, blurWaits = 0 } = {}) {
  const doc = {
    documentElement: Object.assign(new FakeEl('html'), { clientWidth: 400 }),
    body: Object.assign(new FakeEl('body'), { isConnected: true }),
    createElement: tag => new FakeEl(tag),
    querySelectorAll: sel => doc.body.querySelectorAll(sel),
  };
  const observers = [];
  const watched = [];
  const timers = [];
  const idle = [];
  const winListeners = {};
  const bitmaps = [];
  const renderers = [];
  const media = [];
  const frames = { fn: null };
  const log = [];
  let scripted = false;
  const win = {
    Element: FakeEl,
    innerWidth: 400,
    innerHeight: 800,
    location: { origin: 'http://host' },
    getComputedStyle: () => ({
      getPropertyValue: name =>
        ({ '--glass-folder': 'rgb(107 107 112 / .5)', '--folder-blur': '20', ...tokens })[name] ?? '',
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      borderTopLeftRadius: '20px',
      opacity: '1',
      visibility: 'visible',
    }),
    matchMedia: query => ({
      matches: false,
      addEventListener: (_type, fn) => media.push({ query, fn }),
    }),
    MutationObserver: class {
      constructor(cb) {
        observers.push(cb);
        this.cb = cb;
      }
      observe(target, options) {
        watched.push({ target, options, cb: this.cb });
      }
    },
    addEventListener: (type, fn) => {
      winListeners[type] ??= [];
      winListeners[type].push(fn);
    },
    setTimeout: fn => timers.push(fn) - 1,
    clearTimeout: id => {
      if (id !== undefined) timers[id] = null;
    },
    requestIdleCallback: fn => idle.push(fn),
    createImageBitmap: (_pic, options) =>
      new Promise(resolve => {
        const bitmap = {
          closed: false,
          close() {
            this.closed = true;
          },
        };
        bitmaps.push({ bitmap, options, resolve: () => resolve(bitmap) });
      }),
  };
  const glass = createGlass({
    site,
    doc,
    win,
    createRenderer: canvas => {
      if (!webgl) return null;
      const r = {
        canvas,
        maxSize: 4096,
        wallpapers: [],
        draws: [],
        looks: [],
        boxes: [],
        sizes: [],
        setWallpaper(bitmap) {
          r.wallpapers.push(bitmap);
          return bitmap ? accept(bitmap, r) : true;
        },
        setBox(box) {
          r.boxes.push(box);
        },
        blurReady: () => blurWaits-- <= 0,
        resize(width, height, x = 0, y = 0) {
          r.sizes.push([width, height, x, y]);
        },
        draw(items, look) {
          r.draws.push(items);
          r.looks.push(look);
        },
      };
      renderers.push(r);
      return r;
    },
    onFrame: fn => {
      frames.fn = fn;
    },
    requestFrame: () => {},
    setScripted: on => {
      scripted = on;
    },
    corsCopy: async () => null,
    log: (...args) => log.push(args.join(' ')),
  });
  return {
    glass,
    doc,
    win,
    bitmaps,
    renderers,
    media,
    log,
    flush: () => new Promise(r => setImmediate(r)),
    img: src => ({ src, crossOrigin: null, naturalWidth: 1600, naturalHeight: 1000 }),
    observe: records => observers[0](records),
    rootChange: name => {
      for (const w of watched)
        if (w.target === doc.documentElement && w.options.attributeFilter?.includes(name))
          w.cb([{ type: 'attributes', attributeName: name, target: doc.documentElement }]);
    },
    runTimers: () => {
      for (const fn of timers.splice(0)) fn?.();
    },
    runIdle: () => {
      for (const fn of idle.splice(0)) fn();
    },
    resize: () => {
      for (const fn of winListeners.resize ?? []) fn();
    },
    scroll: () => {
      for (const fn of winListeners.scroll ?? []) fn();
    },
    tick: () => frames.fn?.(),
    get scripted() {
      return scripted;
    },
  };
}

/** Starts the engine and shows one wallpaper. */
async function live(h) {
  h.glass.start();
  h.glass.setWallpaper(h.img('http://host/a.jpg'), 'cover');
  await h.flush();
  h.bitmaps[0].resolve();
  await h.flush();
}

test('without WebGL2 the glass stays CSS and says why', () => {
  const h = harness({ webgl: false });
  h.glass.start();
  assert.equal(h.glass.stats().live, false);
  assert.match(h.log.join('\n'), /no WebGL2/);
});

test('the GPU canvas is hidden from assistive tech', () => {
  const h = harness();
  h.glass.start();
  assert.equal(h.renderers[0].canvas.attrs.get('aria-hidden'), 'true');
});

test('when two wallpapers overlap, the later one wins and the earlier bitmap is released', async () => {
  const h = harness();
  h.glass.start();
  h.glass.setWallpaper(h.img('http://host/a.jpg'), 'cover');
  await h.flush();
  h.glass.setWallpaper(h.img('http://host/b.jpg'), 'cover');
  await h.flush();
  const [a, b] = h.bitmaps;
  b.resolve();
  await h.flush();
  a.resolve();
  await h.flush();
  assert.equal(a.bitmap.closed, true, 'the stale bitmap leaks');
  assert.equal(b.bitmap.closed, false);
  assert.equal(h.renderers[0].wallpapers.at(-1), b.bitmap);
  assert.equal(h.glass.stats().live, true);
  assert.equal(h.scripted, true);
});

test('a wallpaper the GPU refuses leaves the glass to CSS and says so', async () => {
  const h = harness({ accept: () => false });
  await live(h);
  assert.equal(h.glass.stats().live, false);
  assert.equal(h.scripted, false);
  assert.equal(h.bitmaps[0].bitmap.closed, true);
  assert.match(h.log.join('\n'), /refused/);
});

test('reduced transparency never uploads a wallpaper', async () => {
  const h = harness();
  h.doc.documentElement.dataset.transparency = 'reduce';
  h.glass.start();
  h.glass.setWallpaper(h.img('http://host/a.jpg'), 'cover');
  await h.flush();
  assert.equal(h.bitmaps.length, 0);
  assert.equal(h.glass.stats().live, false);
});

test('the wallpaper bitmap has no more pixels than the canvas draws', async () => {
  const widths = [];
  for (const dpr of [1, 2, 3]) {
    const h = harness();
    h.win.devicePixelRatio = dpr;
    h.glass.start();
    h.glass.setWallpaper({ ...h.img('http://host/big.jpg'), naturalWidth: 4000, naturalHeight: 2500 }, 'cover');
    await h.flush();
    widths.push(h.bitmaps[0].options.resizeWidth);
  }
  assert.deepEqual(widths, [1280, 2560, 2560]);
});

test('the folder layer waits for the blur shader instead of blocking on it', async () => {
  const h = harness({ blurWaits: 2 });
  await live(h);
  h.runIdle();
  h.runIdle();
  assert.equal(h.glass.stats().folderLayer, false, 'made while the blur shader still compiles');
  h.runIdle();
  assert.equal(h.glass.stats().folderLayer, true);
});

test('a resize rebuilds the wallpaper once, after it settles', async () => {
  const h = harness();
  await live(h);
  h.win.innerHeight = 700;
  h.resize();
  h.resize();
  h.resize();
  await h.flush();
  assert.equal(h.bitmaps.length, 1, 'rebuilt while still resizing');
  h.runTimers();
  await h.flush();
  assert.equal(h.bitmaps.length, 2);
});

test('a resize event that leaves the size as it was keeps the wallpaper', async () => {
  const h = harness();
  await live(h);
  h.resize();
  h.runTimers();
  await h.flush();
  assert.equal(h.bitmaps.length, 1);
});

test('a folder gets the glass only once its layer is ready, and loses it with the GPU context', async () => {
  const h = harness();
  await live(h);

  const early = new FakeEl();
  h.glass.openFolder(early, new FakeEl());
  assert.equal(early.hasAttribute('data-glass-drawn'), false, 'an early folder keeps its CSS fill');

  h.runIdle();
  const ov = Object.assign(new FakeEl(), { isConnected: true });
  const panel = new FakeEl();
  ov.append(panel);
  h.glass.openFolder(ov, panel);
  assert.equal(ov.hasAttribute('data-glass-drawn'), true);
  assert.equal(h.glass.stats().panelDrawn, true);

  const folderLayer = h.renderers[1];
  h.tick();
  assert.ok(folderLayer.draws.at(-1).length > 0, 'the panel is drawn');
  folderLayer.canvas.dispatch('webglcontextlost');
  assert.equal(ov.hasAttribute('data-glass-drawn'), false, 'the panel must get its CSS fill back');
  assert.equal(folderLayer.canvas.hidden, true);
  const before = h.renderers.length;
  folderLayer.canvas.dispatch('webglcontextrestored');
  const restored = h.renderers.slice(before);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].draws.length, 0, 'a restore must not draw the panel over its CSS fill');
});

test('glass elements removed from the page are forgotten even without a wallpaper', () => {
  const h = harness();
  h.glass.start();
  const el = Object.assign(new FakeEl(), { glass: true });
  h.doc.body.append(el);
  h.observe([{ type: 'childList', addedNodes: [el], removedNodes: [] }]);
  assert.equal(h.glass.stats().tracked, 1);
  el.isConnected = false;
  h.observe([{ type: 'childList', addedNodes: [], removedNodes: [el] }]);
  assert.equal(h.glass.stats().tracked, 0);
});

test('a surface that starts to match after a root attribute change gets glass', () => {
  const h = harness();
  h.glass.start();
  const card = new FakeEl();
  h.doc.body.append(card);
  h.observe([{ type: 'childList', addedNodes: [card], removedNodes: [] }]);
  assert.equal(h.glass.stats().tracked, 0);
  card.glass = true;
  h.rootChange('data-clear');
  assert.equal(h.glass.stats().tracked, 1);
});

test('a resize fits the glass on the next frame and keeps the old picture until the rebuild', async () => {
  const h = harness();
  await live(h);
  const el = Object.assign(new FakeEl(), { glass: true, isConnected: true });
  h.doc.body.append(el);
  h.observe([{ type: 'childList', addedNodes: [el], removedNodes: [] }]);
  const gpu = h.renderers[0];
  h.doc.documentElement.clientWidth = 300;
  h.win.innerWidth = 300;
  h.resize();
  const drawsBefore = gpu.draws.length;
  h.tick();
  assert.deepEqual(gpu.sizes.at(-1), [128, 64, 0, 0], 'the canvas covers the glass, rounded out to 64 px');
  assert.deepEqual(gpu.boxes.at(-1), wallpaperBox(1600, 1000, 'cover', 300, 800));
  assert.ok(gpu.draws.length > drawsBefore && gpu.draws.at(-1).length > 0, 'the cleared canvas is not redrawn');
  assert.equal(h.bitmaps.length, 1, 'rebuilt while still resizing');
  assert.equal(h.bitmaps[0].bitmap.closed, false);
  h.runTimers();
  await h.flush();
  assert.equal(h.bitmaps.length, 2);
  assert.equal(gpu.wallpapers.at(-1), h.bitmaps[0].bitmap, 'the old picture is dropped before the new one is ready');
});

test('a folder layer that refuses a new wallpaper gives the open folder its CSS fill back', async () => {
  let refuseFolder = false;
  const h = harness({ accept: (_bitmap, r) => !(refuseFolder && r === h.renderers[1]) });
  await live(h);
  h.runIdle();
  const ov = Object.assign(new FakeEl(), { isConnected: true });
  const panel = new FakeEl();
  ov.append(panel);
  h.glass.openFolder(ov, panel);
  assert.equal(ov.hasAttribute('data-glass-drawn'), true);
  refuseFolder = true;
  h.glass.setWallpaper(h.img('http://host/b.jpg'), 'cover');
  await h.flush();
  h.bitmaps[1].resolve();
  await h.flush();
  assert.equal(h.glass.stats().live, true);
  assert.equal(h.glass.stats().folderLayer, false);
  assert.equal(ov.hasAttribute('data-glass-drawn'), false, 'the panel stays clear over a dead layer');
  assert.equal(h.renderers[1].canvas.hidden, true);
});

/** The look the open folder was last drawn with, on a page whose glass bend is 2. */
async function folderLook(tokens) {
  const h = harness({ tokens: { '--glass-bend': '2', ...tokens } });
  await live(h);
  h.runIdle();
  const ov = Object.assign(new FakeEl(), { isConnected: true });
  const panel = new FakeEl();
  ov.append(panel);
  h.glass.openFolder(ov, panel);
  h.tick();
  return h.renderers[1].looks.at(-1);
}

test('the folder tokens scale its bend and frost, and 0 turns either off', async () => {
  const set = await folderLook({ '--glass-folder-bend': '1.8', '--glass-folder-frost': '.4' });
  assert.ok(Math.abs(set.bend - 3.6) < 1e-9);
  assert.ok(Math.abs(set.frost[3] - 0.5 * 0.4) < 1e-9, 'the fill alpha is scaled by the frost token');
  const off = await folderLook({ '--glass-folder-bend': '0', '--glass-folder-frost': '0' });
  assert.equal(off.bend, 0);
  assert.equal(off.frost[3], 0);
  const unset = await folderLook({});
  assert.equal(unset.bend, 2, 'an unset token leaves the bend as it is');
  assert.ok(Math.abs(unset.frost[3] - 0.5) < 1e-9);
});

/** A live page with one glass element at rect. */
async function withGlass(rect) {
  const h = harness();
  await live(h);
  const el = Object.assign(new FakeEl(), { glass: true, isConnected: true });
  el.getBoundingClientRect = () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height });
  h.doc.body.append(el);
  h.observe([{ type: 'childList', addedNodes: [el], removedNodes: [] }]);
  h.tick();
  return { h, el, gpu: h.renderers[0] };
}

test('the glass draws any page that describes its own surfaces', async () => {
  const site = {
    ...DASHBOARD_GLASS,
    surfaces: '.pane',
    kind: () => 'pill',
    inset: () => 4,
    vars: { ...DASHBOARD_GLASS.vars, bend: '--pane-bend' },
    canvas: { base: 'pane-canvas', folder: 'pane-folder-canvas' },
    solid: () => false,
  };
  const h = harness({ site, tokens: { '--pane-bend': '3' } });
  await live(h);
  const el = Object.assign(new FakeEl(), { glass: true, isConnected: true });
  h.doc.body.append(el);
  h.observe([{ type: 'childList', addedNodes: [el], removedNodes: [] }]);
  h.tick();
  const gpu = h.renderers[0];
  assert.equal(gpu.canvas.className, 'pane-canvas');
  const [item] = gpu.draws.at(-1);
  assert.equal(item.kind, 'pill');
  assert.equal(item.rect.width, 100 - 2 * 4);
  assert.equal(gpu.looks.at(-1).bend, 3);
});

test('the base canvas covers only the glass and sits over it', async () => {
  const { h, gpu } = await withGlass({ left: 20, top: 700, width: 300, height: 70 });
  assert.deepEqual(gpu.sizes.at(-1), [384, 160, 0, 640], 'rounded out to 64 px, clipped to the viewport');
  const st = gpu.canvas.style;
  assert.deepEqual([st.inset, st.width, st.height], ['640px auto auto 0px', '384px', '160px']);
  assert.ok(h.renderers[0].draws.at(-1).length > 0);
});

test('folder tiles and the search pill each get their own glass', async () => {
  const { h, el, gpu } = await withGlass({ left: 0, top: 0, width: 68, height: 68 });
  assert.equal(gpu.draws.at(-1)[0].kind, undefined);
  el.classList.add('dyn-fold-wrap');
  el.getBoundingClientRect = () => ({ left: 0, top: 1, width: 68, height: 68, right: 68, bottom: 69 });
  h.tick();
  assert.equal(gpu.draws.at(-1)[0].kind, 'tile');
  el.classList.delete('dyn-fold-wrap');
  el.id = 'mob-search-pill';
  el.getBoundingClientRect = () => ({ left: 0, top: 3, width: 68, height: 29, right: 68, bottom: 32 });
  h.tick();
  assert.equal(gpu.draws.at(-1)[0].kind, 'pill');
});

test('in Clear mode a glass icon is the plate material', async () => {
  const { h, el, gpu } = await withGlass({ left: 0, top: 0, width: 68, height: 68 });
  const html = new FakeEl('html');
  el.ownerDocument = { documentElement: html };
  el.classList.add('plate-clear');
  h.tick();
  assert.equal(gpu.draws.at(-1)[0].kind, undefined, 'a clear tile outside Clear mode keeps its own glass');
  html.setAttribute('data-clear', '');
  el.getBoundingClientRect = () => ({ left: 0, top: 1, width: 68, height: 68, right: 68, bottom: 69 });
  h.tick();
  assert.equal(gpu.draws.at(-1)[0].kind, 'plate');
});

test('moving glass grows the base canvas to the viewport once, and it shrinks a second after it stops', async () => {
  const { h, el, gpu } = await withGlass({ left: 0, top: 0, width: 100, height: 50 });
  el.getBoundingClientRect = () => ({ left: 0, top: 300, width: 100, height: 50, right: 100, bottom: 350 });
  h.tick();
  assert.deepEqual(gpu.sizes.at(-1), [400, 800, 0, 0], 'grown to the whole viewport in one step');
  const sized = gpu.sizes.length;
  el.getBoundingClientRect = () => ({ left: 0, top: 500, width: 100, height: 50, right: 100, bottom: 550 });
  h.tick();
  assert.equal(gpu.sizes.length, sized, 'no new size while it keeps moving');
  for (let i = 0; i < 8; i++) h.tick();
  assert.equal(gpu.sizes.length, sized, 'still the same size right after it stops');
  h.runTimers();
  h.tick();
  assert.deepEqual(gpu.sizes.at(-1), [128, 128, 0, 448], 'fitted to where the glass came to rest');
  assert.ok(gpu.draws.at(-1).length > 0, 'the cleared canvas is redrawn');
});

test('movement before the shrink keeps the large canvas', async () => {
  const { h, el, gpu } = await withGlass({ left: 0, top: 0, width: 100, height: 50 });
  el.getBoundingClientRect = () => ({ left: 0, top: 300, width: 100, height: 50, right: 100, bottom: 350 });
  h.tick();
  for (let i = 0; i < 8; i++) h.tick();
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 50, right: 100, bottom: 50 });
  h.runTimers();
  h.tick();
  assert.deepEqual(gpu.sizes.at(-1), [400, 800, 0, 0], 'a shrink planned before the move is dropped');
  for (let i = 0; i < 8; i++) h.tick();
  assert.deepEqual(gpu.sizes.at(-1), [400, 800, 0, 0], 'the next rest waits its own second');
  h.runTimers();
  h.tick();
  assert.deepEqual(gpu.sizes.at(-1), [128, 64, 0, 0], 'then it shrinks');
});

test('the folder layer holds memory only while a folder is open', async () => {
  const h = harness();
  await live(h);
  h.runIdle();
  const folderLayer = h.renderers[1];
  assert.equal(folderLayer.sizes.length, 0, 'a closed folder layer is never sized');
  const ov = Object.assign(new FakeEl(), { isConnected: true });
  const panel = new FakeEl();
  ov.append(panel);
  h.glass.openFolder(ov, panel, { left: 30, top: 40, width: 100, height: 50 });
  h.tick();
  assert.deepEqual(folderLayer.sizes.at(-1), [100, 50, 30, 40], 'the canvas covers only the panel');
  panel.isConnected = false;
  h.tick();
  assert.deepEqual(folderLayer.sizes.at(-1), [0, 0, 0, 0]);
});

test('the panel glass is drawn once at rest, inside the panel, so it moves with it', async () => {
  const h = harness();
  await live(h);
  h.runIdle();
  const folderLayer = h.renderers[1];
  const ov = Object.assign(new FakeEl(), { isConnected: true });
  const panel = new FakeEl();
  ov.append(panel);
  const rest = { left: 30, top: 40, width: 100, height: 50 };
  const canvas = h.glass.openFolder(ov, panel, rest);
  assert.equal(canvas, folderLayer.canvas);
  assert.equal(canvas.parentElement, panel, 'a canvas outside the panel trails it while it moves');
  h.tick();
  h.tick();
  h.tick();
  assert.equal(folderLayer.draws.length, 1, 'a redraw every frame overloads the GPU while the folder moves');
  assert.deepEqual(folderLayer.draws[0], [{ rect: rest, radius: 20, alpha: 1 }]);
  h.scroll();
  h.tick();
  assert.equal(folderLayer.draws.length, 2, 'a scrolled panel shows the wallpaper behind its new place');
});

test('a phone folder keeps its CSS glass and no folder layer is made', async () => {
  const h = harness();
  h.doc.body.classList.add('is-mob');
  await live(h);
  h.runIdle();
  assert.equal(h.renderers.length, 1, 'only the base layer');
  const ov = Object.assign(new FakeEl(), { isConnected: true });
  ov.classList.add('folder-overlay-mobile');
  const panel = new FakeEl();
  ov.append(panel);
  h.glass.openFolder(ov, panel);
  assert.equal(ov.hasAttribute('data-glass-drawn'), false);
});

test('a new pixel density refits the glass', async () => {
  const { h, gpu } = await withGlass({ left: 0, top: 0, width: 100, height: 50 });
  const count = gpu.sizes.length;
  const density = h.media.find(m => m.query.startsWith('(resolution:'));
  assert.ok(density, 'the pixel density is watched');
  h.win.devicePixelRatio = 2;
  density.fn();
  h.tick();
  assert.equal(gpu.sizes.length, count + 1);
  assert.ok(h.media.filter(m => m.query.startsWith('(resolution:')).length > 1, 'it keeps watching');
});

test('the glass gives back its canvas memory when it turns off', async () => {
  const off = {
    'removing the wallpaper': h => h.glass.setWallpaper(null, 'cover'),
    'Reduce Transparency': h => {
      h.doc.documentElement.dataset.transparency = 'reduce';
      h.media.find(m => m.query.includes('forced-colors')).fn();
    },
  };
  for (const [name, turnOff] of Object.entries(off)) {
    const { h, gpu } = await withGlass({ left: 0, top: 0, width: 100, height: 50 });
    h.runIdle();
    const ov = Object.assign(new FakeEl(), { isConnected: true });
    const panel = new FakeEl();
    ov.append(panel);
    h.glass.openFolder(ov, panel);
    const folderLayer = h.renderers[1];
    turnOff(h);
    await h.flush();
    assert.equal(h.glass.stats().live, false, name);
    assert.deepEqual(gpu.sizes.at(-1), [0, 0, 0, 0], `${name}: the base canvas keeps its pixels`);
    assert.deepEqual(folderLayer.sizes.at(-1), [0, 0, 0, 0], `${name}: the folder canvas keeps its pixels`);
  }
});

test('a lost folder layer comes back at its smallest size when no folder is open', async () => {
  const h = harness();
  await live(h);
  h.runIdle();
  const ov = Object.assign(new FakeEl(), { isConnected: true });
  const panel = new FakeEl();
  ov.append(panel);
  h.glass.openFolder(ov, panel);
  const folderLayer = h.renderers[1];
  folderLayer.canvas.dispatch('webglcontextlost');
  const before = h.renderers.length;
  folderLayer.canvas.dispatch('webglcontextrestored');
  const [restored] = h.renderers.slice(before);
  assert.deepEqual(restored.sizes, [[0, 0, 0, 0]], 'a restore regrows a full-screen canvas for no folder');
});
