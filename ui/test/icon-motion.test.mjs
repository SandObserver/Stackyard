import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';

register('./js-root-hooks.mjs', import.meta.url);
const { ICONS, STYLES, symbol } = await import('../js/icon-set.js');
const { MOTION, PICK } = await import('../js/icon-motion.js');

const WEIGHTS = { light: 1.5, regular: 2, bold: 2.5 };

const moving = id => symbol(id, ICONS[id], 'solid', false, 2, { motion: true });
const stepParts = m => [...m.go, ...m.back].map(([part]) => part);

test('every motion names an icon and parts the moving copy draws', () => {
  for (const [id, m] of Object.entries(MOTION)) {
    assert.ok(ICONS[id], `${id} is not an icon`);
    const { defs, sym } = moving(id);
    for (const part of new Set([...stepParts(m), ...Object.keys(m.origin || {})])) {
      assert.match(defs + sym, new RegExp(`data-part="${part}"`), `${id} has no part ${part}`);
    }
  }
});

test('no part name sits inside a clip path', () => {
  const inClip = /<clipPath[^>]*>(?:(?!<\/clipPath>).)*data-part/;
  for (const id of Object.keys(ICONS)) {
    for (const st of Object.keys(STYLES)) {
      for (const sw of Object.values(WEIGHTS)) {
        for (const opts of [{}, { motion: true }]) {
          const { defs, sym } = symbol(id, ICONS[id], st, false, sw, opts);
          assert.doesNotMatch(defs + sym, inClip, `${id} ${st} ${sw}`);
        }
      }
    }
  }
});

test('the still drawing has no motion-only shapes', () => {
  for (const [id, ic] of Object.entries(ICONS)) {
    for (const st of Object.keys(STYLES)) {
      for (const sharp of [false, true]) {
        for (const sw of Object.values(WEIGHTS)) {
          const { defs, sym } = symbol(id, ic, st, sharp, sw);
          assert.doesNotMatch(defs + sym, /visibility=/, `${id} ${st}`);
          for (const p of ic.shapes.filter(s => s.only === 'motion' && s.d)) {
            assert.ok(!sym.includes(`d="${p.d}"`), `${id} ${st} draws motion path ${p.d}`);
          }
        }
      }
    }
  }
});

test('shapes hidden at rest are shown by their motion', () => {
  for (const [id, m] of Object.entries(MOTION)) {
    const hidden = [...moving(id).sym.matchAll(/data-part="([^"]+)" visibility="hidden"/g)].map(x => x[1]);
    for (const part of hidden) {
      const shows = m.go.some(([p, f]) => p === part && JSON.stringify(f).includes('"visible"'));
      assert.ok(shows, `${id} never shows ${part}`);
    }
  }
});

test('every id in a moving copy carries the icon prefix, so each copy can be renamed', () => {
  for (const id of Object.keys(MOTION)) {
    const { defs, sym } = moving(id);
    for (const [, v] of `${defs}${sym}`.matchAll(/ id="([^"]+)"/g))
      assert.ok(v.startsWith(`sy-solid-${id}`), `${id}: ${v}`);
  }
});

test('the Now Playing morph keeps the path commands of its play shape', () => {
  const cmds = d => d.replace(/[^A-Za-z]/g, '');
  const own = moving('nowplaying').sym.match(/<path d="([^"]+)" data-part="play"/)[1];
  const [, { morph }] = MOTION.nowplaying.go.find(([, f]) => 'morph' in f);
  assert.equal(cmds(morph), cmds(own));
});

function polygons(d) {
  const out = [];
  let at = [0, 0];
  const arc = (r, to) => {
    const [dx, dy] = [to[0] - at[0], to[1] - at[1]];
    const len = Math.hypot(dx, dy);
    const h = Math.sqrt(Math.max(0, r * r - (len * len) / 4));
    const c = [(at[0] + to[0]) / 2 - (dy / len) * h, (at[1] + to[1]) / 2 + (dx / len) * h];
    const a0 = Math.atan2(at[1] - c[1], at[0] - c[0]);
    let turn = Math.atan2(to[1] - c[1], to[0] - c[0]) - a0;
    if (turn < 0) turn += 2 * Math.PI;
    for (let i = 1; i <= 48; i++) {
      const t = a0 + (turn * i) / 48;
      out.at(-1).push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]);
    }
    at = to;
  };
  for (const [, cmd, rest] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = (rest.match(/-?[\d.]+/g) || []).map(Number);
    if (cmd === 'M') out.push([(at = n)]);
    else if (cmd === 'h') out.at(-1).push((at = [at[0] + n[0], at[1]]));
    else if (cmd === 'v') out.at(-1).push((at = [at[0], at[1] + n[0]]));
    else if (cmd === 'A') arc(n[0], [n[5], n[6]]);
    else if (cmd === 'a') arc(n[0], [at[0] + n[5], at[1] + n[6]]);
    else assert.match(cmd, /z/i);
  }
  return out;
}
const inside = (polys, x, y) =>
  polys.reduce((odd, p) => {
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [[ax, ay], [bx, by]] = [p[i], p[j]];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
    }
    return odd;
  }, false);
const inBox = (x, y, b, g = 0) => {
  const [w, h, r] = [b.w / 2 + g, b.h / 2 + g, Math.max(0, b.r + g)];
  const dx = Math.max(0, Math.abs(x - b.x - b.w / 2) - (w - r));
  const dy = Math.max(0, Math.abs(y - b.y - b.h / 2) - (h - r));
  return w > 0 && h > 0 && Math.hypot(dx, dy) <= r;
};
function painted(p, x, y) {
  if (p.t === 'rect') return p.k === 'line' ? inBox(x, y, p, 1) && !inBox(x, y, p, -1) : inBox(x, y, p);
  if (p.t === 'circle') return Math.abs(Math.hypot(x - p.cx, y - p.cy) - p.r) <= 1;
  if (p.d === 'M12 11v5') return inBox(x, y, { x: 11, y: 10, w: 2, h: 7, r: 1 });
  assert.equal(p.d, 'M12 6a6 6 0 0 1 0 12z', 'an icon changed: redraw its pick');
  return x >= 12 && Math.hypot(x - 12, y - 12) <= 6;
}
const grid = Array.from({ length: 48 * 48 }, (_, i) => [(i % 48) / 2 + 0.13, Math.floor(i / 48) / 2 + 0.11]);
const PICK_ICON = { about: 'info', display: 'appearance' };

test('every pick draws its tab icon exactly when it starts', () => {
  for (const [id, shapes] of Object.entries(PICK)) {
    const ic = ICONS[PICK_ICON[id] ?? id];
    assert.equal(ic.shapes.length, shapes(0).length, id);
    for (const role of ['i', 'a']) {
      const polys = shapes(0)
        .filter(([r]) => r === role)
        .map(([, d]) => polygons(d));
      const own = ic.shapes.filter(p => p.role === role);
      const cut = role === 'a' ? (ic.accentCut ?? []) : [];
      const wrong = grid.filter(
        ([x, y]) =>
          polys.some(p => inside(p, x, y)) !== (own.some(p => painted(p, x, y)) && !cut.some(p => painted(p, x, y))),
      );
      assert.ok(wrong.length <= 1, `${id} ${role} differs at ${wrong.length} points`);
    }
  }
});

test('a pick only loses weight and never draws outside the icon', () => {
  for (const [id, shapes] of Object.entries(PICK)) {
    const rest = shapes(0).map(([, d]) => polygons(d));
    for (const k of [0.01, 0.1, 0.5, 1]) {
      const now = shapes(k);
      assert.deepEqual(
        now.map(([r]) => r),
        shapes(0).map(([r]) => r),
      );
      now.forEach(([, d], i) => {
        assert.doesNotMatch(d, /NaN|Infinity|e-/, `${id} ${k}`);
        const polys = polygons(d);
        const out = grid.filter(([x, y]) => inside(polys, x, y) && !inside(rest[i], x, y));
        assert.equal(out.length, 0, `${id} shape ${i} grows at ${k}`);
      });
    }
  }
});

test('every tab bar tab has a pick motion', () => {
  const html = fs.readFileSync(new URL('../admin/index.html', import.meta.url), 'utf8');
  const tabs = [...html.matchAll(/class="mtab" data-sec="([^"]+)"/g)].map(m => m[1]);
  assert.ok(tabs.length > 0);
  for (const sec of tabs) assert.ok(PICK[sec], `${sec} has no pick motion`);
});

const MOTION_KEYS = ['part', 'only', 'hidden', 'clip', 'clipCaps', 'fixedHole'];
const plain = list =>
  list
    ?.filter(p => p.only !== 'motion')
    .map(p => Object.fromEntries(Object.entries(p).filter(([k]) => !MOTION_KEYS.includes(k))));
const unparted = s => s.replace(/ data-part="[^"]*"/g, '');

test('motion options change nothing in the still drawing but the part names', () => {
  for (const [id, ic] of Object.entries(ICONS)) {
    const bare = { ...ic, shapes: plain(ic.shapes), accentCut: plain(ic.accentCut) };
    if (ic.filled) bare.filled = { ...ic.filled, shapes: plain(ic.filled.shapes) };
    for (const st of Object.keys(STYLES)) {
      for (const sharp of [false, true]) {
        for (const sw of Object.values(WEIGHTS)) {
          const a = symbol(id, ic, st, sharp, sw);
          const b = symbol(id, bare, st, sharp, sw);
          assert.equal(unparted(a.defs + a.sym), b.defs + b.sym, `${id} ${st} ${sharp} ${sw}`);
        }
      }
    }
  }
});

test('a moving copy at rest draws the same as the still icon', () => {
  const atRest = s => {
    let out = s;
    for (const [, cid] of s.matchAll(/<clipPath id="([^"]+w)">/g)) {
      out = out
        .replace(new RegExp(`<clipPath id="${cid}">.*?</clipPath>`), '')
        .replace(new RegExp(`<g clip-path="url\\(#${cid}\\)">(<[^>]*/>)</g>`), '$1');
    }
    return unparted(out.replace(/<(?:path|rect|circle)[^>]* visibility="hidden"[^>]*\/>/g, ''));
  };
  for (const id of Object.keys(MOTION)) {
    const still = symbol(id, ICONS[id], 'solid', false, 2);
    const m = moving(id);
    assert.equal(atRest(m.defs + m.sym), unparted(still.defs + still.sym), id);
  }
});

function fakeMedia() {
  const q = { hover: { matches: true }, reduce: { matches: false } };
  for (const m of Object.values(q)) m.addEventListener = (_, fn) => (m.change = fn);
  globalThis.matchMedia = s => (s.includes('reduced') ? q.reduce : q.hover);
  return q;
}
const media = fakeMedia();
const parsed = [];
globalThis.DOMParser = class {
  parseFromString(src) {
    parsed.push(src);
    return { querySelector: () => null, documentElement: { childNodes: [] } };
  }
};

function fakeIcon(id) {
  const made = [];
  const parts = new Map();
  const part = name => ({
    style: {},
    animate(kf, opts) {
      let done;
      let fail;
      const finished = new Promise((res, rej) => {
        done = res;
        fail = rej;
      });
      finished.catch(() => {});
      const a = { name, kf, opts, finished, cancelled: false, finish: () => done(a) };
      a.cancel = () => {
        if (!a.cancelled) fail(new Error('cancelled'));
        a.cancelled = true;
      };
      made.push(a);
      return a;
    },
  });
  const svg = {
    isConnected: true,
    animate() {},
    setAttribute() {},
    replaceChildren() {},
    ownerDocument: { importNode: n => n, adoptNode: n => n },
    querySelector: () => null,
    querySelectorAll(sel) {
      const name = sel.match(/data-part="([^"]+)"/)[1];
      if (!parts.has(name)) parts.set(name, part(name));
      return [parts.get(name)];
    },
  };
  const trigger = new EventTarget();
  const point = (type, pointerType = 'mouse') => trigger.dispatchEvent(Object.assign(new Event(type), { pointerType }));
  animateIcon(svg, id, trigger);
  return { svg, made, enter: t => point('pointerenter', t), leave: () => point('pointerleave') };
}
const { animateIcon, holdIcons, pickIcon, playHeldPick } = await import('../js/icon-motion.js');
const settle = () => new Promise(r => setImmediate(r));

test('a leave during the trip finishes it, plays the way back, then rests', async () => {
  const icon = fakeIcon('dashboard');
  icon.enter();
  icon.leave();
  assert.equal(icon.made.length, 2);
  for (const a of icon.made) a.finish();
  await settle();
  assert.equal(icon.made.length, 4);
  assert.ok(
    icon.made.slice(0, 2).every(a => !a.cancelled),
    'the held pose stays under the way back',
  );
  for (const a of icon.made.slice(2)) a.finish();
  await settle();
  assert.ok(icon.made.every(a => a.cancelled));
});

test('a trailing settle plays on under the way back', async () => {
  const icon = fakeIcon('appearance');
  icon.enter();
  icon.leave();
  const [turn, slosh] = icon.made;
  turn.finish();
  await settle();
  assert.equal(icon.made.length, 3, 'the way back waits only for the turn');
  assert.equal(slosh.cancelled, false);
  icon.made[2].finish();
  await settle();
  assert.equal(slosh.cancelled, false, 'the settle is not cut off');
  slosh.finish();
  await settle();
  assert.ok(icon.made.every(a => a.cancelled));
});

test('with reduced motion on, a leave rests the icon without a way back', async () => {
  const icon = fakeIcon('dashboard');
  icon.enter();
  for (const a of icon.made) a.finish();
  await settle();
  media.reduce.matches = true;
  icon.leave();
  await settle();
  media.reduce.matches = false;
  assert.equal(icon.made.length, 2);
  assert.ok(icon.made.every(a => a.cancelled));
});

test('turning on reduced motion stops a trip in progress', async () => {
  const icon = fakeIcon('dashboard');
  icon.enter();
  media.reduce.matches = true;
  media.reduce.change();
  assert.ok(icon.made.every(a => a.cancelled));
  icon.leave();
  await settle();
  assert.equal(icon.made.length, 2);
  media.reduce.matches = false;
  icon.enter();
  assert.equal(icon.made.length, 4, 'the next hover plays again');
});

test('a held icon rests at once and plays no hover until it is let go', async () => {
  const icon = fakeIcon('dashboard');
  const bar = { contains: n => n === icon.svg };
  icon.enter();
  assert.equal(icon.made.length, 2);
  holdIcons(bar, true);
  assert.ok(
    icon.made.every(a => a.cancelled),
    'the icon is back at rest under the lens',
  );
  icon.leave();
  await settle();
  icon.enter();
  await settle();
  assert.equal(icon.made.length, 2, 'no way back and no new hover while held');
  holdIcons(bar, false);
  icon.leave();
  await settle();
  assert.equal(icon.made.length, 2);
  icon.enter();
  assert.equal(icon.made.length, 4, 'the next hover plays again');
});

test('a touch plays nothing', () => {
  const icon = fakeIcon('dashboard');
  icon.enter('touch');
  assert.equal(icon.made.length, 0);
});

test('every inline copy gets its own mask and clip ids', () => {
  parsed.length = 0;
  fakeIcon('app');
  fakeIcon('app');
  const ids = parsed.map(src => [...src.matchAll(/ id="([^"]+)"/g)].map(x => x[1]));
  assert.ok(ids[0].length > 0);
  for (const list of ids) for (const v of list) assert.match(v, /^sy-solid-app-x\d+-/);
  assert.equal(new Set([...ids[0], ...ids[1]]).size, ids[0].length + ids[1].length);
});

let clock = 0;
let frames = new Map();
let frameId = 0;
performance.now = () => clock;
globalThis.requestAnimationFrame = fn => {
  frames.set(++frameId, fn);
  return frameId;
};
globalThis.cancelAnimationFrame = id => frames.delete(id);
function advance(ms) {
  for (const end = clock + ms; clock < end; ) {
    clock += 10;
    const due = frames;
    frames = new Map();
    for (const fn of due.values()) fn(clock);
  }
}
function pickSvg() {
  const node = tag => ({
    tag,
    style: {},
    attrs: {},
    children: [],
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    append(...n) {
      for (const c of n) c.parent = this;
      this.children.push(...n);
    },
    remove() {
      this.parent.children = this.parent.children.filter(c => c !== this);
    },
  });
  const svg = node('svg');
  svg.ownerDocument = { createElementNS: (_, tag) => node(tag) };
  svg.append(node('use'));
  return svg;
}
const still = svg => svg.children[0];
const drawn = svg => svg.children[1]?.children.map(p => p.attrs.d);
const atRest = svg =>
  svg.children.length === 1 && !Object.keys(still(svg).style).length && !Object.keys(still(svg).attrs).length;
const pathsAt = (id, k) => PICK[id](k).map(([, d]) => d);

test('a pick plays once and leaves the icon at rest, on touch screens too', () => {
  media.hover.matches = false;
  const svg = pickSvg();
  pickIcon(svg, 'dashboard');
  media.hover.matches = true;
  assert.ok('data-pick' in svg.children[1].attrs, 'the page hides the still icon by this name');
  assert.deepEqual(drawn(svg), pathsAt('dashboard', 0), 'it starts at full weight');
  assert.deepEqual(
    svg.children[1].children.map(p => p.attrs.class),
    ['sy-i', 'sy-i', 'sy-a'],
  );
  advance(80);
  assert.notDeepEqual(drawn(svg), pathsAt('dashboard', 0));
  advance(200);
  assert.ok(atRest(svg));
  assert.equal(frames.size, 0, 'no frames run at rest');
});

test('the still icon is hidden while a pick is drawn', () => {
  const css = fs.readFileSync(new URL('../css/admin.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.mtab svg:has(> [data-pick]) > :not([data-pick]){visibility:hidden}'));
});

test('with reduced motion on, a pick plays nothing', () => {
  const svg = pickSvg();
  media.reduce.matches = true;
  pickIcon(svg, 'dashboard');
  media.reduce.matches = false;
  assert.equal(svg.children.length, 1);
});

test('turning on reduced motion stops a running pick', () => {
  const svg = pickSvg();
  pickIcon(svg, 'dashboard');
  advance(50);
  media.reduce.matches = true;
  media.reduce.change();
  media.reduce.matches = false;
  assert.ok(atRest(svg));
  assert.equal(frames.size, 0);
});

test('a tab with no pick motion plays nothing', () => {
  const svg = pickSvg();
  pickIcon(svg, 'folder');
  assert.equal(svg.children.length, 1);
});

test('a pick under a held bar waits for the lens to clear, and only the last one plays', () => {
  const first = pickSvg();
  const second = pickSvg();
  const bar = { contains: n => n === first || n === second };
  holdIcons(bar, true);
  pickIcon(first, 'display');
  pickIcon(second, 'dashboard');
  assert.equal(first.children.length + second.children.length, 2, 'nothing plays under the lens');
  playHeldPick({ contains: () => false });
  assert.equal(second.children.length, 1, 'another bar does not release it');
  playHeldPick(bar);
  assert.equal(first.children.length, 1, 'a tab that was left plays nothing');
  assert.equal(second.children.length, 2);
  advance(300);
  playHeldPick(bar);
  holdIcons(bar, false);
  assert.ok(atRest(second), 'it plays once');
});

test('a pick still waiting when the bar is let go plays then', () => {
  const svg = pickSvg();
  const bar = { contains: n => n === svg };
  holdIcons(bar, true);
  pickIcon(svg, 'dashboard');
  holdIcons(bar, false);
  assert.equal(svg.children.length, 2);
  advance(300);
});

test('a new press eases a running pick to rest from where it is', () => {
  const svg = pickSvg();
  const bar = { contains: n => n === svg };
  const inner = () => Number(drawn(svg)[0].match(/^M[^M]*M[\d.]+ ([\d.]+)/)?.[1] ?? 8);
  pickIcon(svg, 'dashboard');
  advance(80);
  const before = inner();
  holdIcons(bar, true);
  advance(10);
  const tops = [before, inner()];
  assert.ok(tops[1] - tops[0] < 0.5, 'it does not jump');
  for (let i = 0; i < 10; i++) {
    advance(10);
    tops.push(inner());
  }
  assert.deepEqual(
    tops,
    tops.toSorted((a, b) => a - b),
    'the hole only closes',
  );
  advance(20);
  assert.ok(atRest(svg));
  holdIcons(bar, false);
});

test('a pick during a running pick of the same icon does not restart it', () => {
  const svg = pickSvg();
  pickIcon(svg, 'dashboard');
  advance(80);
  const at = drawn(svg);
  pickIcon(svg, 'dashboard');
  assert.deepEqual(drawn(svg), at);
  assert.equal(svg.children.length, 2);
  const other = pickSvg();
  pickIcon(other, 'about');
  assert.equal(other.children.length, 2, 'another icon still plays');
  advance(120);
  assert.ok(atRest(svg), 'the first icon settles');
  advance(200);
  assert.ok(atRest(other));
});

test('a pick while the same icon settles starts again with one drawing', () => {
  const svg = pickSvg();
  const bar = { contains: n => n === svg };
  pickIcon(svg, 'dashboard');
  advance(80);
  holdIcons(bar, true);
  advance(30);
  holdIcons(bar, false);
  pickIcon(svg, 'dashboard');
  assert.equal(svg.children.length, 2);
  advance(280);
  assert.ok(atRest(svg));
});
