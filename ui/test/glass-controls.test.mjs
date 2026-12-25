import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';

register('./js-root-hooks.mjs', import.meta.url);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(root, 'css/admin.css'), 'utf8');

/** Media features the fake browser reports, read live like a MediaQueryList. */
let media = /** @type {string[]} */ ([]);
globalThis.matchMedia = /** @type {any} */ (
  q => ({
    get matches() {
      return media.some(m => q.includes(m));
    },
  })
);
/** A WebGL2 stand-in where every call succeeds. */
const fakeGl = () =>
  new Proxy(
    {},
    {
      get: (_t, key) =>
        key === 'getProgramParameter' || key === 'getShaderParameter'
          ? () => true
          : key === 'getActiveUniform'
            ? () => null
            : () => ({}),
    },
  );
/** @type {object|null} */
let webgl = null;
const realNow = performance.now.bind(performance);
let skew = 0;
performance.now = () => realNow() + skew;
const fakeEl = (/** @type {string} */ tag) => ({
  tagName: tag.toUpperCase(),
  className: '',
  style: { setProperty() {}, removeProperty() {} },
  dataset: {},
  hidden: false,
  listeners: /** @type {Record<string, Function>} */ ({}),
  setAttribute() {},
  addEventListener(/** @type {string} */ type, /** @type {Function} */ fn) {
    this.listeners[type] = fn;
  },
  getContext: () => webgl,
  append() {},
  prepend() {},
  /** @type {any[]} */
  placedBefore: [],
  before(/** @type {any} */ n) {
    this.placedBefore.push(n);
  },
});
globalThis.document = /** @type {any} */ ({
  documentElement: { dataset: {} },
  createElement: fakeEl,
});
globalThis.window = /** @type {any} */ (globalThis);

const { glassAllowed, tabBarAllowed } = await import('../js/glass-controls.js');
const { ownClick, GlassControl, CLICK_WINDOW_MS, pointOver, releasePointer, lensLook } = await import(
  '../js/glass-control-base.js'
);
const { switchNext } = await import('../js/glass-switch.js');
const { fillEnd, liquidLook } = await import('../js/glass-slider.js');
const { ICONS, ripple, symbol } = await import('../js/icon-set.js');
const { magnet } = await import('../js/frame-motion.js');
const { indexAt, rectAt, edgePull, nearestItem, profileBend, GlassBar, tabBar, segmented } = await import(
  '../js/glass-bar.js'
);
const { pillPath, referencedIds, tabCells } = await import('../js/glass-tabs.js');
const { parseColour, over } = await import('../js/glass-paint.js');
const { lensPicture } = await import('../js/glass-gpu.js');

test('glass is on only with WebGL2 and none of Reduce Transparency, Reduce Motion or forced colours', () => {
  assert.equal(glassAllowed(), false, 'no WebGL2 means no glass');
  webgl = fakeGl();
  skew += 60_000;
  assert.equal(glassAllowed(), true, 'WebGL2 is tried again later');
  document.documentElement.dataset.transparency = 'reduce';
  assert.equal(glassAllowed(), false);
  delete document.documentElement.dataset.transparency;
  media = ['prefers-reduced-motion'];
  assert.equal(glassAllowed(), false);
  media = ['forced-colors'];
  assert.equal(glassAllowed(), false);
  media = [];
  assert.equal(glassAllowed(), true);
});

test('the tab bar keeps its gesture under Reduce Motion, but not under Reduce Transparency or forced colours', () => {
  media = ['prefers-reduced-motion'];
  assert.equal(glassAllowed(), false);
  assert.equal(tabBarAllowed(), true);
  document.documentElement.dataset.transparency = 'reduce';
  assert.equal(tabBarAllowed(), false);
  delete document.documentElement.dataset.transparency;
  media = ['forced-colors'];
  assert.equal(tabBarAllowed(), false);
  media = [];
  assert.equal(tabBarAllowed(), true);
});

test('a switch decides from where the finger ended, not where the knob has got to', () => {
  const base = { cancelled: false, moved: true, was: false };
  assert.equal(switchNext({ ...base, target: 0.9 }), true, 'a fast flick to the right turns it on');
  assert.equal(switchNext({ ...base, target: 0.2 }), false);
  assert.equal(switchNext({ ...base, was: true, target: 0.1 }), false, 'a flick back turns it off');
  assert.equal(switchNext({ ...base, moved: false, target: 0 }), true, 'a tap toggles');
  assert.equal(switchNext({ ...base, moved: false, was: true, target: 1 }), false);
  assert.equal(switchNext({ ...base, cancelled: true, target: 1 }), false, 'a cancel keeps the state');
});

test('the slider fill ends under the thumb and eases to the rail ends', () => {
  const W = 300;
  const K = 38;
  assert.equal(fillEnd(K / 2, W, K), 0, 'thumb all the way left: no fill');
  assert.equal(fillEnd(W - K / 2, W, K), W, 'thumb all the way right: full');
  assert.equal(fillEnd(150, W, K), 150, 'in the middle the fill meets the thumb centre');
  assert.equal(fillEnd(K / 2 + K, W, K), K / 2 + K, 'one thumb width in, it is back under the centre');
  const a = fillEnd(K / 2 + 5, W, K);
  const b = fillEnd(K / 2 + 15, W, K);
  assert.ok(a > 0 && b > a && b < K / 2 + 15, 'near the end it grows smoothly from zero');
  assert.equal(fillEnd(-20, W, K), 0, 'a rubber-band pull past the start stays empty');
});

test('the Clear end icon gives like a lens and its wave stays with the wallpaper', () => {
  const still = liquidLook(0, 0, 1.5);
  assert.deepEqual(still, { sx: 1, sy: 1, slip: 0, depth: 2 }, 'at rest it is drawn as in the icon set');
  const held = liquidLook(2, 2, 1.5);
  assert.ok(held.sx < 1 && held.sy > 1, 'pushed, it flattens against the rail');
  assert.ok(held.sx >= 0.95, 'by at most 5%');
  assert.ok(held.slip > 0, 'the wave slips back against the push');
  assert.ok(held.slip <= 1.2, 'and stays inside the capsule');
  assert.ok(Math.abs(held.depth - 2.8) < 1e-9, 'the wave deepens by 40% at the full push');
  const after = liquidLook(0, -0.4, 1.5);
  assert.ok(after.depth < 2 && after.slip !== 0, 'after release the wave swings past rest while the glass is home');
});

test('the Glass end icons name the wave the slider moves', () => {
  const wave = symbol('glass-clear', ICONS['glass-clear']).sym.match(/<path [^>]*data-part="wave"[^>]*>/)?.[0];
  assert.ok(wave?.includes(`d="${ripple()}"`), 'the Clear icon draws the ripple as its wave part');
  assert.doesNotMatch(
    symbol('glass-tinted', ICONS['glass-tinted'], 'stroke').sym,
    /fill="none"/,
    'Tinted stays solid in the line style',
  );
  const html = fs.readFileSync(path.join(root, 'admin/index.html'), 'utf8');
  assert.match(html, /data-feel="liquid"[^>]*><use href="#sy-solid-glass-clear"/);
  assert.match(html, /data-feel="solid"[^>]*><use href="#sy-solid-glass-tinted"/);
});

/** Three items, 60 px wide, centres at 30, 90, 150. */
const LTR = [0, 60, 120].map(l => ({ l, w: 60, c: l + 30, t: 2, h: 28 }));
const RTL = [...LTR].reverse();

test('the bar maps a pointer x to an item index in either direction', () => {
  assert.equal(indexAt(LTR, 30), 0);
  assert.equal(indexAt(LTR, 120), 1.5);
  assert.equal(indexAt(LTR, 150), 2);
  assert.equal(indexAt(RTL, 150), 0, 'right to left, the first item is on the right');
  assert.equal(indexAt(RTL, 30), 2);
  assert.equal(indexAt(LTR, 210), 3, 'past the last item it keeps counting, for the rubber band');
  assert.equal(indexAt(LTR.slice(0, 1), 500), 0);
});

test('the pill box follows a fractional index and keeps going past the ends', () => {
  assert.deepEqual(rectAt(LTR, 1), { c: 90, w: 60, t: 2, h: 28 });
  assert.equal(rectAt(LTR, 0.5).c, 60);
  assert.equal(rectAt(LTR, -0.25).c, 15);
  assert.equal(rectAt(LTR, 2.5).c, 180);
  assert.equal(rectAt(RTL, 0.5).c, 120);
});

test('a pill path traces the lens outline: two straight sides and two half circles', () => {
  const m =
    /^M([\d.-]+) ([\d.-]+)H([\d.-]+)A([\d.]+) [\d.]+ 0 0 1 ([\d.-]+) ([\d.-]+)H([\d.-]+)A[\d.]+ [\d.]+ 0 0 1 ([\d.-]+) ([\d.-]+)Z$/.exec(
      pillPath(100, 30, 80, 40),
    );
  assert.ok(m, 'one closed pill');
  assert.deepEqual(m.slice(1).map(Number), [80, 10, 120, 20, 120, 50, 80, 80, 10]);
});

test('an icon copy finds the masks and clips it points at, or it would draw nothing', () => {
  const el = (/** @type {string[]} */ values, /** @type {any[]} */ kids = []) => ({
    attributes: values.map(value => ({ value })),
    querySelectorAll: () => kids,
  });
  const icon = el(['0 0 24 24'], [el(['url(#ic-m)', 'sy-i']), el(['url("#ic-am")']), el(['#ic-part'])]);
  assert.deepEqual([...referencedIds(/** @type {any} */ (icon))].sort(), ['ic-am', 'ic-m', 'ic-part']);
});

test('the tab bar bends its icons and labels on the GPU, not with strips of copies', () => {
  const bar = fs.readFileSync(path.join(root, 'js/glass-bar.js'), 'utf8');
  assert.doesNotMatch(bar, /mtab-bend/, 'strip copies split letters where they meet');
  assert.match(bar, /lensPicture\([\s\S]*?true,\s*\)/, 'the see-through picture is uploaded premultiplied');
  const gpu = fs.readFileSync(path.join(root, 'js/glass-gpu.js'), 'utf8');
  assert.match(gpu, /vec4 k = inkAt\(p - g \* pr, p - g \* inkPull\);/, 'the slab edge reads the scene from inside');
  assert.match(
    gpu,
    /uSqueeze \* 4\.0 \* sx \* \(1\.0 - sx\)/,
    'the squeeze is zero at the rim, so the bar edge joins it',
  );
  assert.match(css, /\.mtabbar > \.glass-lens\{[^}]*inset-inline-start:-24px;top:-24px;[^}]*display:none/);
  assert.match(
    bar,
    /const CW = this\.box\.pw \+ 2 \* PAD;/,
    'right to left, a border-box wide canvas sits off by the borders',
  );
  assert.match(css, /\.mtabbar\.glass-bending > \.glass-lens\{display:block\}/);
});

test('a see-through lens picture is uploaded premultiplied, and the setting is put back', () => {
  /** @type {any[]} */
  const calls = [];
  const gl = {
    TEXTURE_2D: 0,
    UNPACK_PREMULTIPLY_ALPHA_WEBGL: 9,
    createTexture: () => ({}),
    bindTexture() {},
    texParameteri() {},
    texImage2D: () => calls.push('upload'),
    pixelStorei: (/** @type {number} */ k, /** @type {boolean} */ v) => calls.push([k, v]),
    deleteTexture() {},
  };
  const slot = /** @type {any} */ ({ gl, pics: new Map() });
  lensPicture(slot, {}, 'ink', () => /** @type {any} */ ({}), true);
  assert.deepEqual(calls, [[9, true], 'upload', [9, false]]);
  calls.length = 0;
  lensPicture(slot, {}, 'opaque', () => /** @type {any} */ ({}));
  assert.deepEqual(calls, ['upload']);
});

test('a control drops only the browser click of its own gesture', () => {
  assert.equal(ownClick({ detail: 1, timeStamp: 100 }, 200), true);
  assert.equal(ownClick({ detail: 1, timeStamp: 300 }, 200), false, 'a later click is a new one');
  assert.equal(ownClick({ detail: 0, timeStamp: 100 }, 200), false, 'keyboard and VoiceOver clicks always pass');

  const el = fakeEl('label');
  const c = new GlassControl(/** @type {any} */ (el));
  const click = (/** @type {number} */ detail, /** @type {number} */ timeStamp) => {
    let stopped = false;
    el.listeners.click({ detail, timeStamp, preventDefault: () => (stopped = true), stopPropagation() {} });
    return stopped;
  };
  c.swallowClick();
  const now = performance.now();
  assert.equal(click(0, now), false, 'a key press right after a gesture still toggles');
  assert.equal(click(1, now), true);
  assert.equal(click(1, now), false, 'only one click is dropped');
  c.swallowClick();
  assert.equal(click(1, now + CLICK_WINDOW_MS + 50), false, 'no gesture blocks a click that comes much later');
});

test('a contact counts as over a box when its area overlaps it', () => {
  const box = { left: 100, top: 100, right: 164, bottom: 144 };
  assert.equal(pointOver({ clientX: 130, clientY: 120 }, box), true);
  assert.equal(pointOver({ clientX: 130, clientY: 220 }, box), false);
  assert.equal(pointOver({ clientX: 130, clientY: 150, width: 20, height: 20 }, box), true, 'a fingertip at the edge');
  assert.equal(pointOver({ clientX: 130, clientY: 160, width: 20, height: 20 }, box), false);
});

test('a tap that lifts off the control is cancelled; a drag or a tap on it is not', () => {
  const el = Object.assign(fakeEl('label'), {
    getBoundingClientRect: () => ({ left: 0, top: 100, right: 64, bottom: 144 }),
  });
  /** @type {boolean[]} */
  const ends = [];
  const c = new GlassControl(/** @type {any} */ (el));
  c.end = cancelled => {
    c.pointer = null;
    ends.push(cancelled);
  };
  const lift = (/** @type {boolean} */ moved, /** @type {number} */ y, type = 'pointerup') => {
    c.pointer = { id: 7, x0: 30, moved };
    c.release(/** @type {any} */ ({ type, pointerId: 7, clientX: 30, clientY: y }));
  };
  lift(false, 120);
  lift(false, 10);
  lift(true, 10);
  lift(false, 120, 'pointercancel');
  assert.deepEqual(ends, [false, true, false, true]);
  c.pointer = { id: 7, x0: 30, moved: false };
  c.release(/** @type {any} */ ({ type: 'pointerup', pointerId: 8, clientX: 30, clientY: 120 }));
  assert.equal(ends.length, 4, 'another finger does not end it');

  const realStyle = globalThis.getComputedStyle;
  globalThis.getComputedStyle = /** @type {any} */ (() => ({ direction: 'ltr' }));
  try {
    c.pointer = { id: 9, x0: 30, moved: false };
    c.hold(/** @type {any} */ ({ pointerId: 9 }), /** @type {any} */ ({ setPointerCapture() {} }));
    releasePointer(/** @type {any} */ ({ type: 'pointerup', pointerId: 9, clientX: 30, clientY: 400 }));
    assert.deepEqual(ends.at(-1), true, 'a release the page catches is judged the same way');
  } finally {
    globalThis.getComputedStyle = realStyle;
  }
});

test('a dropped switch click still reaches outside listeners; a dropped tab bar click does not', () => {
  const stops = (/** @type {GlassControl} */ c, /** @type {any} */ el) => {
    let stopped = false;
    c.swallowClick();
    el.listeners.click({
      detail: 1,
      timeStamp: performance.now(),
      preventDefault() {},
      stopPropagation: () => (stopped = true),
    });
    return stopped;
  };
  const sw = fakeEl('label');
  assert.equal(stops(new GlassControl(/** @type {any} */ (sw)), sw), false, 'an open drop-down still closes');
  const nav = Object.assign(fakeEl('nav'), { querySelector: () => null, querySelectorAll: () => [] });
  const bar = new GlassBar(/** @type {any} */ (nav), {
    ...tabBar(/** @type {any} */ (nav)),
    P: /** @type {any} */ ({}),
  });
  assert.equal(stops(bar, nav), true, 'a tab never gets a second click');
});

test('a tab bar pick arrives as a pointer click, and the current tab can be picked again', () => {
  globalThis.MouseEvent ??= /** @type {any} */ (
    class {
      /** @param {string} type @param {object} init */
      constructor(type, init) {
        Object.assign(this, { type, ...init });
      }
    }
  );
  /** @type {any[]} */
  const got = [];
  const tabs = [0, 1].map(n => ({
    n,
    classList: { contains: () => n === 0 },
    dispatchEvent: (/** @type {any} */ e) => got.push([n, e]),
  }));
  const nav = Object.assign(fakeEl('nav'), { querySelector: () => null, querySelectorAll: () => tabs });
  const kind = tabBar(/** @type {any} */ (nav));
  assert.equal(kind.reselect, true);
  kind.choose(1);
  assert.equal(got[0][0], 1);
  assert.equal(got[0][1].type, 'click');
  assert.equal(got[0][1].detail, 1, 'detail 0 reads as a key press and skips the section fade');
  assert.equal(got[0][1].bubbles, true);
});

const tabNav = () =>
  Object.assign(fakeEl('nav'), {
    querySelector: () => null,
    querySelectorAll: () => [],
    classList: { add() {}, remove() {}, toggle() {} },
  });

const tabLens = (/** @type {number[]} */ chosen = [], /** @type {object} */ more = {}) => {
  const nav = tabNav();
  const tabs = [0, 1, 2].map(() => ({ contains: () => false }));
  let at = 0;
  const bar = new GlassBar(/** @type {any} */ (nav), {
    ...tabBar(/** @type {any} */ (nav)),
    items: () => /** @type {any} */ (tabs),
    selected: () => at,
    choose: i => {
      at = i;
      chosen.push(i);
    },
    still() {},
    cleared() {},
    ...more,
  });
  bar.wake = () => {};
  bar.box = { left: 0, w: 180, h: 32, dx: 0, dy: 0, pw: 180 };
  bar.measure = () => {
    bar.rects = LTR;
  };
  bar.hold = () => {
    bar.swallowUntil = 0;
  };
  bar.render = () => {};
  const press = (/** @type {number} */ x) => bar.down(/** @type {any} */ ({ target: nav, clientX: x, pointerId: 3 }));
  return { bar, press };
};
/** Steps the lens at 60 fps until it stops, on a clock that moves with it. */
const run = (/** @type {GlassBar} */ bar, each = (/** @type {number} */ _ms) => {}) => {
  const real = performance.now;
  const t0 = real.call(performance);
  let ms = 0;
  performance.now = () => t0 + ms;
  globalThis.document.querySelectorAll ??= /** @type {any} */ (() => []);
  try {
    while (ms < 5000) {
      ms += 1000 / 60;
      const more = bar.frame(1 / 60);
      each(ms);
      if (!more) break;
    }
  } finally {
    performance.now = real;
  }
  return ms;
};

test('a tab is picked when the finger lifts, and the browser click that follows is dropped', () => {
  /** @type {number[]} */
  const chosen = [];
  const { bar, press } = tabLens(chosen);
  press(90);
  assert.deepEqual(chosen, [], 'a press alone picks nothing');
  const seen = bar.kind.choose;
  bar.kind.choose = i => {
    assert.equal(bar.swallowUntil, 0, 'the pick click must not be dropped as the gesture click');
    seen(i);
  };
  bar.end(false);
  assert.deepEqual(chosen, [1]);
  assert.ok(bar.swallowUntil > 0);
  press(150);
  bar.end(true);
  assert.deepEqual(chosen, [1], 'a cancelled press picks nothing');
  assert.equal(bar.pos.t, 1, 'and the lens goes back to the picked tab');
});

test('a tapped lens stretches on its way and comes to rest on the tab', () => {
  const { bar, press } = tabLens();
  press(150);
  bar.end(false);
  let flex = 0;
  const ms = run(bar, () => {
    flex = Math.max(flex, Math.abs(bar.flex.v));
  });
  assert.ok(flex > 0.02, `flex ${flex}`);
  assert.ok(ms < 1300, `still drawing after ${ms} ms`);
  for (const s of [bar.flex, bar.lag, bar.wide, bar.grow]) assert.equal(s.v, 0);
  assert.equal(bar.pos.v, 2);
  assert.equal(bar.lifted, false);
});

test('a quick tap travels wide and flat, pinches narrow and tall on landing, then rests at the pill size', () => {
  const { bar, press } = tabLens();
  bar.render = GlassBar.prototype.render;
  /** @type {{ ms: number, w: number, h: number }[]} */
  const boxes = [];
  let now = 0;
  bar.cssLens = (_done, _R, w, h) => void boxes.push({ ms: now, w, h });
  press(150);
  for (let i = 0; i < 4; i++) bar.frame(1 / 60);
  bar.end(false);
  run(bar, ms => {
    now = ms;
  });
  const rest = /** @type {{ w: number, h: number }} */ (boxes.at(-1));
  const wide = boxes.reduce((a, b) => (b.w > a.w ? b : a));
  const narrow = boxes.filter(b => b.ms > wide.ms).reduce((a, b) => (b.w < a.w ? b : a));
  assert.ok(wide.w > rest.w * 1.2, `widest ${wide.w} of ${rest.w}`);
  assert.ok(narrow.w < rest.w, `narrowest ${narrow.w} of ${rest.w}`);
  assert.ok(narrow.h / narrow.w > wide.h / wide.w, 'the narrow lens is the taller shape');
  assert.ok(narrow.ms < 600, `narrowest at ${narrow.ms} ms`);
});

test('a fast tap back the other way never moves the lens the moment the finger lifts', () => {
  const real = performance.now;
  let now = real.call(performance);
  performance.now = () => now;
  try {
    for (let gap = 1; gap < 30; gap += 2) {
      for (let hold = 1; hold < 12; hold += 2) {
        const { bar, press } = tabLens();
        bar.render = GlassBar.prototype.render;
        let c = 0;
        bar.cssLens = (_done, R) => {
          c = R.c;
        };
        const step = (/** @type {number} */ n) => {
          for (let i = 0; i < n; i++) {
            now += 1000 / 60;
            bar.frame(1 / 60);
          }
        };
        press(150);
        step(2);
        bar.end(false);
        step(gap);
        press(30);
        step(hold);
        const before = c;
        bar.end(false);
        bar.frame(1e-7);
        assert.ok(Math.abs(c - before) < 0.5, `gap ${gap}, hold ${hold}: ${before} to ${c}`);
      }
    }
  } finally {
    performance.now = real;
  }
});

/** Four tabs on a phone, drawn by the real render. Returns the last lens box. */
const phoneBar = () => {
  const { bar, press } = tabLens();
  const rects = [0, 1, 2, 3].map(i => ({ c: 48 + i * 84, w: 84, l: 6 + i * 84, t: 4, h: 54 }));
  let at = 0;
  bar.kind.items = () => /** @type {any} */ (rects.map(() => ({ contains: () => false })));
  bar.kind.selected = () => at;
  bar.kind.choose = i => {
    at = i;
  };
  bar.box = { left: 0, w: 351, h: 62, dx: 0, dy: 0, pw: 351 };
  bar.measure = () => {
    bar.rects = rects;
  };
  bar.rects = rects;
  bar.render = GlassBar.prototype.render;
  const box = { c: 48, w: 92, h: 54 };
  bar.cssLens = (_done, R, w, h) => void Object.assign(box, { c: R.c, w, h });
  const slide = (/** @type {number} */ x) => bar.move(/** @type {any} */ ({ pointerId: 3, clientX: x }));
  return { bar, press, slide, box, rects, selected: () => at };
};

test('a tap that slides keeps the quick tap shape: a small overshoot, never tall and thin', () => {
  const real = performance.now;
  let now = real.call(performance);
  performance.now = () => now;
  try {
    const { bar, press, slide, box, rects } = phoneBar();
    let tall = 0;
    let far = 0;
    let thin = 999;
    const step = () => {
      now += 1000 / 60;
      bar.frame(1 / 60);
      tall = Math.max(tall, box.h);
      far = Math.max(far, box.c);
      thin = Math.min(thin, box.w);
    };
    press(rects[3].c);
    for (const x of [310, 325, 340]) {
      step();
      slide(x);
    }
    step();
    bar.end(false);
    for (let i = 0; i < 90; i++) step();
    assert.ok(tall < 70, `height ${tall}`);
    assert.ok(thin > 74, `width ${thin}`);
    assert.ok(far > rects[3].c + 8 && far < rects[3].c + 32, `overshoot ${far - rects[3].c}`);
    assert.ok(Math.abs(box.c - rects[3].c) < 1, `rests at ${box.c}`);
  } finally {
    performance.now = real;
  }
});

test('random presses, slides and lifts never make the lens jump, grow past the bar or stop between tabs', () => {
  const real = performance.now;
  let now = real.call(performance);
  performance.now = () => now;
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  try {
    for (let round = 0; round < 60; round++) {
      const { bar, press, slide, box, rects, selected } = phoneBar();
      const frames = (/** @type {number} */ n) => {
        for (let i = 0; i < n; i++) {
          const late = rnd() < 0.1 ? 2 : 1;
          now += (late * 1000) / 60;
          bar.frame(late / 60);
          assert.ok(box.h <= 54 * 1.6 + 0.01, `round ${round}: height ${box.h}`);
          assert.ok(box.w <= 92 * 1.45 + 0.01, `round ${round}: width ${box.w}`);
        }
      };
      const act = (/** @type {() => void} */ f) => {
        bar.render(false);
        const was = { ...box };
        f();
        bar.frame(1e-7);
        for (const k of /** @type {const} */ (['c', 'w', 'h']))
          assert.ok(Math.abs(box[k] - was[k]) < 0.5, `round ${round}: ${k} ${was[k]} to ${box[k]}`);
      };
      for (let g = 0; g < 8; g++) {
        const from = rects[Math.floor(rnd() * 4)].c;
        act(() => press(from));
        frames(1 + Math.floor(rnd() * 6));
        const to = from + (rnd() - 0.5) * 200;
        const moves = Math.floor(rnd() * 6);
        for (let i = 1; i <= moves; i++) {
          act(() => slide(from + ((to - from) * i) / moves));
          frames(1);
        }
        act(() => bar.end(rnd() < 0.05));
        frames(1 + Math.floor(rnd() * 14));
      }
      frames(240);
      assert.ok(Math.abs(box.c - rects[selected()].c) < 1, `round ${round}: rests at ${box.c}`);
    }
  } finally {
    performance.now = real;
  }
});

test('the round ends stretch with the lens', () => {
  const m = /A([\d.]+) ([\d.]+) /.exec(pillPath(100, 30, 96, 36, [1.2, 0.9]));
  assert.deepEqual(m?.slice(1).map(Number), [24, 18]);
});

test('a pressed tab gets no fill of its own while the lens is up', () => {
  assert.match(css, /\.mtabbar:is\(\.glass-lifted,\.glass-on\) > \.mtab:active\{background:transparent\}/);
  const tab = /html\.is-mobile \.mtab\{[^}]*\}/.exec(css)?.[0] ?? '';
  assert.match(tab, /transition:color/);
  assert.doesNotMatch(tab, /transition:[^;}]*background/, 'a fade that has started outlives the rule that clears it');
});

test('a dragged lens grows wider with speed', () => {
  const { bar, press } = tabLens();
  press(30);
  bar.pointer = { id: 3, x0: 30, moved: true };
  bar.render = () => {};
  for (let i = 0; i < 30; i++) {
    bar.pos.to(i / 15, bar.P.follow);
    bar.frame(1 / 60);
  }
  assert.ok(bar.flex.v > 0.005, `flex ${bar.flex.v}`);
});

test('the lens reports that it cleared the icons after the release, before it stops', () => {
  /** @type {number[]} */
  const cleared = [];
  let now = 0;
  const { bar, press } = tabLens([], { cleared: () => cleared.push(now) });
  press(90);
  for (let i = 0; i < 30; i++) bar.frame(1 / 60);
  assert.equal(cleared.length, 0, 'never under a finger');
  bar.end(false);
  const ms = run(bar, t => {
    now = t;
  });
  assert.ok(cleared.length > 0 && cleared[0] < ms - 100, `cleared at ${cleared[0]} of ${ms}`);
});

test('under Reduce Motion a tap keeps the short press and never stretches the pill', () => {
  const { bar, press } = tabLens();
  media = ['prefers-reduced-motion'];
  try {
    press(150);
    bar.end(false);
    let landed = 0;
    run(bar, ms => {
      assert.equal(bar.flex.v, 0);
      assert.equal(bar.grow.v, 0);
      if (!bar.landing) landed ||= ms;
    });
    assert.ok(landed > 0 && landed < 200, `landed after ${landed} ms`);
  } finally {
    media = [];
  }
});

test('a magnified label grows only as far as its part of the bar', () => {
  const inks = [30, 54, 30].map(lw => ({ lw }));
  const cells = tabCells(LTR, inks, 1.17);
  assert.deepEqual(
    cells.map(q => q.c),
    [30, 90, 150],
  );
  assert.equal(cells[0].label, 1.17, 'a short label grows in full');
  assert.ok(cells[1].label >= 1 && cells[1].label * 54 <= 60, 'a long one stops short of its neighbours');
  assert.equal(
    tabCells(
      LTR,
      [30, 90, 30].map(lw => ({ lw })),
      1.17,
    )[1].label,
    1,
    'and never shrinks',
  );
  const rtl = tabCells(RTL, inks, 1.17);
  assert.ok(rtl[0].c < rtl[1].c && rtl[0].to < rtl[1].to, 'right to left, parts still run left to right');
});

test('a press on the lens, which clips the tab under it, still finds that tab', () => {
  assert.equal(nearestItem(LTR, 95), 1);
  assert.equal(nearestItem(LTR, -40), 0, 'never before the first item');
  assert.equal(nearestItem(LTR, 400), 2, 'never past the last item');
  assert.equal(nearestItem(RTL, 150), 0, 'right to left, the first item is on the right');
  const nav = tabNav();
  const tabs = [0, 1, 2].map(() => ({ contains: () => false }));
  const bar = new GlassBar(/** @type {any} */ (nav), {
    ...tabBar(/** @type {any} */ (nav)),
    items: () => /** @type {any} */ (tabs),
    selected: () => 0,
  });
  bar.wake = () => {};
  bar.box = { left: 0, w: 180, h: 32, dx: 0, dy: 0 };
  bar.measure = () => {
    bar.rects = LTR;
  };
  bar.hold = () => {};
  bar.down(/** @type {any} */ ({ target: nav, clientX: 150, pointerId: 4 }));
  assert.equal(bar.hit, 2);
  assert.equal(bar.lifted, true, 'any press lifts the lens onto the pressed tab');
  assert.equal(bar.pos.t, 2);
});

test('a press during the settle lifts the lens again', () => {
  const nav = tabNav();
  const bar = new GlassBar(/** @type {any} */ (nav), tabBar(/** @type {any} */ (nav)));
  bar.wake = () => {};
  bar.lift();
  bar.grow.to(0);
  bar.landing = true;
  bar.lift();
  assert.equal(bar.grow.t, 1, 'a lens on its way down grows again');
  assert.equal(bar.landing, false);
});

test('past an end tab the lens pulls the bar toward the drag, and nowhere else', () => {
  assert.equal(edgePull(LTR, 1, 0.2), 0);
  assert.equal(edgePull(LTR, 0, 0.2), 0);
  assert.equal(edgePull(LTR, 2, 0.2), 0);
  assert.ok(Math.abs(edgePull(LTR, 2.1, 0.2) - 1.2) < 1e-9, 'a tenth of a tab past the end pulls 1.2 px right');
  assert.ok(Math.abs(edgePull(LTR, -0.1, 0.2) + 1.2) < 1e-9);
  assert.ok(edgePull(RTL, 2.1, 0.2) < 0, 'right to left, the last tab is on the left');
  assert.equal(edgePull(LTR.slice(0, 1), 3, 0.2), 0);
});

test('with Reduce Motion the bar does not swell', () => {
  const nav = tabNav();
  const bar = new GlassBar(/** @type {any} */ (nav), tabBar(/** @type {any} */ (nav)));
  bar.wake = () => {};
  media = ['prefers-reduced-motion'];
  bar.lift();
  media = [];
  assert.equal(bar.swell.t, 0);
  bar.stop();
  bar.lift();
  assert.equal(bar.swell.t, 1);
});

test('under Reduce Motion a press moves a plain pill: no lens growth, no swell, a short highlight', () => {
  const nav = tabNav();
  const tabs = [0, 1, 2].map(() => ({ contains: () => false }));
  const bar = new GlassBar(/** @type {any} */ (nav), {
    ...tabBar(/** @type {any} */ (nav)),
    items: () => /** @type {any} */ (tabs),
    selected: () => 0,
    choose() {},
  });
  bar.wake = () => {};
  bar.box = { left: 0, w: 180, h: 32, dx: 0, dy: 0 };
  bar.measure = () => {
    bar.rects = LTR;
  };
  bar.hold = () => {};
  media = ['prefers-reduced-motion'];
  bar.down(/** @type {any} */ ({ target: nav, clientX: 150, pointerId: 5 }));
  media = [];
  assert.equal(bar.plain, true);
  assert.equal(bar.lifted, true);
  assert.equal(bar.grow.t, 0, 'the pill keeps its size');
  assert.equal(bar.swell.t, 0, 'the bar keeps its size');
  assert.equal(bar.flash.v, 1, 'the pill lights up on the press');
  assert.equal(bar.pos.t, 2);
  bar.end(false);
  assert.equal(bar.flash.t, 0, 'the highlight fades after the release');
  assert.match(
    css,
    /\.mtabbar\.glass-plain > \.mtab-lens::after\{opacity:var\(--hl,0\);/,
    'the highlight fades by opacity, not by repainting the pill colour',
  );
  assert.doesNotMatch(css, /\.mtab-lens::before\{[^}]*color-mix/);
});

test('a segmented control pressed during the shrink keeps shrinking, as before the tab bar lens', () => {
  const nav = tabNav();
  const bar = new GlassBar(/** @type {any} */ (nav), {
    ...segmented(/** @type {any} */ (nav)),
    items: () => [],
    selected: () => 0,
    choose() {},
  });
  bar.wake = () => {};
  bar.rects = LTR;
  bar.lift();
  bar.grow.to(0);
  const liftAt = bar.liftAt;
  bar.pointer = { id: 1, x0: 150, moved: false };
  bar.hit = 2;
  bar.end(false);
  assert.equal(bar.grow.t, 0);
  assert.equal(bar.liftAt, liftAt);
});

test('under Reduce Motion a release after a drag does not light the pill again or restart the landing wait', () => {
  const nav = tabNav();
  const bar = new GlassBar(/** @type {any} */ (nav), {
    ...tabBar(/** @type {any} */ (nav)),
    items: () => [],
    selected: () => 0,
    choose() {},
  });
  bar.wake = () => {};
  bar.rects = LTR;
  bar.plain = true;
  bar.lift();
  bar.flash.snap(0);
  const liftAt = bar.liftAt;
  bar.pointer = { id: 1, x0: 30, moved: true };
  bar.pos.snap(1.9);
  bar.end(false);
  assert.equal(bar.flash.v, 0);
  assert.equal(bar.liftAt, liftAt);
});

test('a resize during a gesture measures the tabs again; at rest it also puts the lens back', () => {
  const nav = tabNav();
  const bar = new GlassBar(/** @type {any} */ (nav), {
    ...tabBar(/** @type {any} */ (nav)),
    items: () => [],
    selected: () => 0,
    choose() {},
  });
  let measured = 0;
  let woke = 0;
  bar.measure = () => {
    measured++;
    bar.rects = LTR;
  };
  bar.wake = () => woke++;
  bar.render = () => {};
  bar.pointer = { id: 1, x0: 30, moved: true };
  bar.pos.snap(1.4);
  bar.resettle();
  assert.equal(measured, 1, 'mid-gesture the old tab places would pick the wrong tab');
  assert.equal(bar.pos.v, 1.4, 'the lens stays under the finger');
  assert.equal(woke, 1);
  bar.pointer = null;
  bar.resettle();
  assert.equal(measured, 2);
  assert.equal(bar.pos.v, 0, 'at rest the lens goes back to the selected tab');
});

test('lens bends come in steps of 0.01, so their profile cache stays small', () => {
  assert.equal(profileBend(0.123456), 0.12);
  assert.equal(profileBend(0.355), 0.36);
  assert.equal(new Set(Array.from({ length: 1000 }, (_, i) => profileBend(i / 1000))).size, 101);
});

test('the lens holds the tab icons still while it is up', () => {
  /** @type {boolean[]} */
  const still = [];
  const nav = tabNav();
  const held = new GlassBar(/** @type {any} */ (nav), {
    ...tabBar(/** @type {any} */ (nav)),
    still: on => still.push(on),
  });
  held.wake = () => {};
  held.lift();
  assert.deepEqual(still, [true]);
  held.stop();
  assert.deepEqual(still, [true, false]);
});

test('the tab bar hands its lens to the pill without a gap, and a long press selects nothing', () => {
  assert.match(css, /\.mtabbar>\.gs-pill\{[^}]*transition:transform [^}]*\}/, 'a pill fading in after the lens blinks');
  assert.doesNotMatch(/\.mtabbar>\.gs-pill\{[^}]*\}/.exec(css)?.[0] ?? '', /opacity/);
  assert.match(css, /\.mtabbar,\.mtabbar > \.mtab\{[^}]*-webkit-user-select:none;[^}]*-webkit-touch-callout:none\}/);
  assert.match(css, /\.mtabbar\.glass-lifted\.glass-bending > \.mtab\.active\{color:var\(--tx\)\}/);
});

test('colours read from computed styles, including color() and translucent layers', () => {
  assert.deepEqual(parseColour('rgb(10, 20, 30)'), [10, 20, 30, 1]);
  assert.deepEqual(parseColour('rgba(10, 20, 30, 0.5)'), [10, 20, 30, 0.5]);
  assert.deepEqual(parseColour('rgb(10 20 30 / 25%)'), [10, 20, 30, 0.25]);
  assert.deepEqual(parseColour('color(srgb 1 0.5 0 / 0.4)'), [255, 127.5, 0, 0.4]);
  assert.deepEqual(parseColour('color(display-p3 0 0 1)'), [0, 0, 255, 1]);
  assert.deepEqual(over([0, 0, 0, 0.5], [255, 255, 255, 1]), [127.5, 127.5, 127.5, 1]);
  assert.deepEqual(over([10, 20, 30, 1], [255, 255, 255, 1]), [10, 20, 30, 1]);
});

test('lens pictures stay on the GPU per owner and key, dropping the least recently used', () => {
  let made = 0;
  const deleted = new Set();
  const gl = {
    TEXTURE_2D: 0,
    createTexture: () => ({ id: made++ }),
    bindTexture() {},
    texParameteri() {},
    texImage2D() {},
    deleteTexture: (/** @type {{ id: number }} */ t) => deleted.add(t.id),
  };
  const slot = /** @type {any} */ ({ gl, pics: new Map() });
  const a = {};
  const b = {};
  let draws = 0;
  const draw = () => {
    draws++;
    return /** @type {any} */ ({});
  };
  const first = lensPicture(slot, a, 'k0', draw);
  assert.equal(lensPicture(slot, a, 'k0', draw), first, 'the same picture is reused');
  assert.notEqual(lensPicture(slot, b, 'k0', draw), first, 'owners never share a key');
  assert.equal(draws, 2);
  for (let i = 1; i < 15; i++) lensPicture(slot, a, `k${i}`, draw);
  assert.equal(slot.pics.size, 16);
  lensPicture(slot, a, 'k0', draw);
  lensPicture(slot, a, 'k15', draw);
  assert.equal(slot.pics.size, 16, 'the GPU keeps a fixed number of pictures');
  assert.ok(!deleted.has(first.id), 'a picture just used stays');
  assert.equal(deleted.size, 1);
});

test('the tab bar lens goes after the sliding pill, which moving-pill takes as the first child', () => {
  /** @type {string[]} */
  const order = ['gs-pill', 'mtab'];
  const tab = {
    before: (/** @type {{ className: string }} */ n) => order.splice(order.indexOf('mtab'), 0, n.className),
  };
  const bar = Object.assign(fakeEl('nav'), {
    querySelector: (/** @type {string} */ q) => (q === ':scope > .mtab' ? tab : null),
    querySelectorAll: () => [],
    prepend: () => assert.fail('nothing goes in front of the pill'),
  });
  const g = new GlassBar(/** @type {any} */ (bar), {
    items: () => [],
    selected: () => 0,
    choose() {},
    pill: () => null,
    pillColour: '--tab-pill',
    P: /** @type {any} */ ({}),
    css: true,
  });
  assert.deepEqual(order, ['gs-pill', 'mtab-lens', 'glass-lens', 'mtab'], 'the pill never covers the picked icon');
  assert.ok(g.lensEl && g.cv);
});

test('the lens shows only while a control is held, and the CSS control stays underneath', () => {
  assert.match(css, /\.tr \.glass-lens\{[^}]*display:none/);
  assert.match(css, /\.tog\.glass-on \.glass-lens\{display:block\}/);
  assert.match(css, /\.slider-wrap > \.glass-lens,\.hsb-track > \.glass-lens\{[^}]*display:none/);
  assert.match(css, /\.segr > \.glass-lens\{[^}]*display:none/);
  assert.match(css, /\.glass-lens\[hidden\]\{display:none!important\}/, 'a lent lens canvas stays hidden');
  assert.match(css, /\.mtab-lens\{[^}]*display:none/);
  assert.match(css, /@media \(forced-colors: active\)\{\.segr\.glass-moving > \.segr-pill\{display:none\}\}/);
});

test('a slider with marks holds on a mark while the finger crosses it, then lets go', () => {
  const marks = [0, 0.5, 1];
  const held = Array.from({ length: 101 }, (_, i) => i / 100).map(f => magnet(f, marks));
  assert.equal(held[44], 0.44, 'free before the mark');
  for (let i = 45; i <= 55; i++) assert.equal(held[i], 0.5, `held at ${i / 100}`);
  assert.equal(held[56], 0.56, 'free after the mark');
  assert.equal(magnet(0.3, []), 0.3, 'a slider without marks is never held');
});

test('only the slider frost reaches the soft rail blur', () => {
  const gpu = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../js/glass-gpu.js'), 'utf8');
  const gate = Number(gpu.match(/uMode == 1 && uBlur > ([\d.]+)\) return railScene/)?.[1]);
  assert.ok(gate > 0, 'the soft rail path has a blur gate');
  for (const dark of [false, true])
    for (let i = 0; i <= 100; i++)
      assert.ok(lensLook(dark, 1, i / 100).blur < gate, `shared lens blur stays below the gate at frost ${i / 100}`);
});

test('slider labels hide only in the phone layout, and each slider keeps an accessible name', () => {
  const hides = css.match(/[^}\n]*\.rl\{display:none\}/g) ?? [];
  assert.ok(
    hides.some(rule => rule.includes('.slider-wrap') && rule.includes('.hsb-row')),
    'a rule hides slider row labels',
  );
  for (const rule of hides.filter(h => h.includes('.slider-wrap') || h.includes('.hsb-row')))
    assert.match(rule, /^html\.is-mobile /, `only phones lose the label: ${rule}`);
  const html = fs.readFileSync(path.join(root, 'admin/index.html'), 'utf8');
  for (const m of html.matchAll(/<input type="range"[^>]*>/g)) assert.match(m[0], /aria-label(ledby)?="/, m[0]);
});

test('a press on any segment lifts the lens over the selection and swells the control; the release moves it', () => {
  const nav = tabNav();
  const opts = [0, 1, 2].map(() => ({ contains: () => false }));
  const bar = new GlassBar(/** @type {any} */ (nav), {
    ...segmented(/** @type {any} */ (nav)),
    items: () => /** @type {any} */ (opts),
    selected: () => 0,
    choose() {},
  });
  bar.wake = () => {};
  bar.render = () => {};
  bar.hold = () => {};
  bar.box = { left: 0, w: 180, h: 32, dx: 0, dy: 0, pw: 180 };
  bar.measure = () => {
    bar.rects = LTR;
  };
  opts[2].contains = () => true;
  bar.down(/** @type {any} */ ({ target: {}, clientX: 150, pointerId: 3 }));
  assert.equal(bar.lifted, true, 'the lens lifts on the press, not only on the selected segment');
  assert.equal(bar.grow.t, 1);
  assert.equal(bar.swell.t, 1, 'the control swells while pressed');
  assert.equal(bar.pos.t, 0, 'the lens stays over the selection until the release');
  bar.end(false);
  assert.equal(bar.pos.t, 2);
  assert.equal(bar.swell.t, 0);
});
