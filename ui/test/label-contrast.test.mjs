import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import {
  addressNamesPicture,
  apcaContrast,
  apcaLuminance,
  applyBrightness,
  applyLabelTones,
  cellsForRect,
  containDestRect,
  contrastRatio,
  coverSourceRect,
  drawPlan,
  gridFromPixels,
  iconFadesOn,
  pillInk,
  readStoredSample,
  relativeLuminance,
  sameSample,
  sampleKey,
  toneForLuminances,
  toneForRect,
  toneUnderLayer,
  writeStoredSample,
} from '../js/label-contrast.js';

test('relative luminance matches the WCAG anchors', () => {
  assert.equal(relativeLuminance(255, 255, 255), 1);
  assert.equal(relativeLuminance(0, 0, 0), 0);
  assert.ok(Math.abs(relativeLuminance(119, 119, 119) - 0.1845) < 0.001);
});

test('contrast ratio spans 1 to 21', () => {
  assert.ok(Math.abs(contrastRatio(1, 0) - 21) < 1e-9);
  assert.equal(contrastRatio(0.5, 0.5), 1);
  assert.equal(contrastRatio(1, 0), contrastRatio(0, 1));
});

test('APCA contrast matches the published anchors', () => {
  const y = hex => apcaLuminance(...[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
  assert.ok(Math.abs(apcaContrast(y('#000000'), y('#FFFFFF')) - 106.04) < 0.01);
  assert.ok(Math.abs(apcaContrast(y('#FFFFFF'), y('#000000')) - 107.88) < 0.01);
  assert.ok(Math.abs(apcaContrast(y('#888888'), y('#FFFFFF')) - 63.06) < 0.01);
  assert.equal(apcaContrast(y('#F2F2F7'), y('#F2F2F7')), 0);
});

test('an icon fades when under a fifth of its pixels reach Lc 15 on the tile', () => {
  const icon = (n, ...colours) => {
    const px = new Uint8ClampedArray(n * 4);
    colours.forEach(([c, share], k) => {
      const from = k ? Math.round(n * colours.slice(0, k).reduce((s, [, w]) => s + w, 0)) : 0;
      for (let i = from; i < from + Math.round(n * share); i++) px.set([...c, 255], i * 4);
    });
    return px;
  };
  const white = [255, 255, 255];
  const black = [0, 0, 0];
  const lightTile = [242, 242, 247];
  const darkTile = [28, 28, 30];
  assert.ok(iconFadesOn(icon(100, [white, 1]), lightTile));
  assert.ok(!iconFadesOn(icon(100, [white, 1]), darkTile));
  assert.ok(iconFadesOn(icon(100, [black, 1]), darkTile));
  assert.ok(!iconFadesOn(icon(100, [black, 1]), lightTile));
  assert.ok(
    iconFadesOn(icon(100, [white, 0.9], [[255, 45, 85], 0.1]), lightTile),
    'a small coloured mark is not enough',
  );
  assert.ok(!iconFadesOn(icon(100, [white, 0.7], [[255, 45, 85], 0.3]), lightTile));
  assert.ok(!iconFadesOn(icon(100, [[52, 199, 89], 1]), lightTile), 'a brand green stays visible');
  assert.ok(!iconFadesOn(new Uint8ClampedArray(400), lightTile), 'a fully transparent file is left alone');
});

test('a light background takes dark labels and a dark one takes light labels', () => {
  assert.equal(toneForLuminances([relativeLuminance(240, 240, 240)]), 'dark');
  assert.equal(toneForLuminances([relativeLuminance(20, 22, 26)]), 'light');
});

test('a patch of mixed brightness takes the tone with the better worst case', () => {
  const mixed = [relativeLuminance(255, 255, 255), relativeLuminance(90, 90, 90)];
  assert.equal(toneForLuminances(mixed), 'dark');
});

test('no samples leaves the labels light', () => {
  assert.equal(toneForLuminances([]), 'light');
});

test('cover crops the long axis and keeps the centre', () => {
  const wide = coverSourceRect(2000, 1000, 1000, 1000);
  assert.deepEqual(wide, { sx: 500, sy: 0, sw: 1000, sh: 1000 });
  const tall = coverSourceRect(1000, 2000, 1000, 1000);
  assert.deepEqual(tall, { sx: 0, sy: 500, sw: 1000, sh: 1000 });
  assert.deepEqual(coverSourceRect(800, 600, 1600, 1200), { sx: 0, sy: 0, sw: 800, sh: 600 });
});

test('brightness multiplies the channel and clamps', () => {
  assert.equal(applyBrightness(100, 0.5), 50);
  assert.equal(applyBrightness(200, 2), 255);
  assert.equal(applyBrightness(10, 0), 0);
});

test('the page brightness is part of the measurement', () => {
  const white = [255, 255, 255, 255];
  assert.equal(toneForLuminances(gridFromPixels(white, 1, 1, 1)), 'dark');
  assert.equal(toneForLuminances(gridFromPixels(white, 1, 1, 0.25)), 'light');
});

test('a rectangle maps to every cell it covers', () => {
  const rect = { left: 0, top: 0, right: 50, bottom: 50 };
  assert.deepEqual(cellsForRect(rect, 100, 100, 2, 2), [0]);
  assert.deepEqual(cellsForRect({ left: 0, top: 0, right: 100, bottom: 100 }, 100, 100, 2, 2), [0, 1, 2, 3]);
});

test('a rectangle off the edge of the viewport still lands on the grid', () => {
  const cells = cellsForRect({ left: -40, top: -40, right: 10, bottom: 10 }, 100, 100, 2, 2);
  assert.deepEqual(cells, [0]);
  assert.deepEqual(cellsForRect({ left: 90, top: 90, right: 400, bottom: 400 }, 100, 100, 2, 2), [3]);
});

test('a rectangle with no viewport to sit in yields no cells', () => {
  assert.deepEqual(cellsForRect({ left: 0, top: 0, right: 1, bottom: 1 }, 0, 0, 2, 2), []);
});

test('two labels on one photo can take different tones', () => {
  /* Left half white, right half near black. */
  const grid = [relativeLuminance(255, 255, 255), relativeLuminance(10, 10, 10)];
  const left = { left: 0, top: 0, right: 40, bottom: 100 };
  const right = { left: 60, top: 0, right: 100, bottom: 100 };
  assert.equal(toneForRect(grid, 2, 1, 100, 100, left), 'dark');
  assert.equal(toneForRect(grid, 2, 1, 100, 100, right), 'light');
});

test('fit shows the whole image, centred, with a band on two edges', () => {
  const wide = containDestRect(2000, 1000, 1000, 1000);
  assert.deepEqual(wide, { dx: 0, dy: 250, dw: 1000, dh: 500 });
  const tall = containDestRect(1000, 2000, 1000, 1000);
  assert.deepEqual(tall, { dx: 250, dy: 0, dw: 500, dh: 1000 });
});

test('an image the shape of the viewport has no band in either mode', () => {
  assert.deepEqual(containDestRect(1600, 900, 800, 450), { dx: 0, dy: 0, dw: 800, dh: 450 });
  assert.deepEqual(coverSourceRect(1600, 900, 800, 450), { sx: 0, sy: 0, sw: 1600, sh: 900 });
});

test('fill crops the source and fills the viewport; fit keeps the source whole', () => {
  const fill = drawPlan(2000, 1000, 1000, 1000, 'fill');
  assert.deepEqual(fill, { sx: 500, sy: 0, sw: 1000, sh: 1000, dx: 0, dy: 0, dw: 1000, dh: 1000 });
  const fit = drawPlan(2000, 1000, 1000, 1000, 'fit');
  assert.deepEqual(fit, { sx: 0, sy: 0, sw: 2000, sh: 1000, dx: 0, dy: 250, dw: 1000, dh: 500 });
});

test('an unknown fit is treated as fill', () => {
  assert.deepEqual(drawPlan(2000, 1000, 1000, 1000, 'stretch'), drawPlan(2000, 1000, 1000, 1000, 'fill'));
});

/* A fake 2D canvas that understands #rrggbb, #rrggbbaa and rgba(), keeps its
   previous fill for anything else, and draws over what is already there, as a
   real one does. */
function fakeCanvasDocument() {
  const calls = { canvases: 0, reads: 0 };
  const parse = v => {
    let m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(v);
    if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16), m[4] ? parseInt(m[4], 16) / 255 : 1];
    m = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(v.replace(/\s/g, ''));
    return m ? [+m[1], +m[2], +m[3], +m[4]] : null;
  };
  globalThis.document = {
    createElement() {
      calls.canvases++;
      let fill = [0, 0, 0, 1];
      let px = [0, 0, 0, 0];
      const ctx = {
        set fillStyle(v) {
          fill = parse(v) || fill;
        },
        clearRect() {
          px = [0, 0, 0, 0];
        },
        fillRect() {
          const a = fill[3];
          const out = px[3] * (1 - a) + a;
          px = [0, 1, 2].map(i => (fill[i] * a + px[i] * px[3] * (1 - a)) / (out || 1)).concat(out);
        },
        getImageData() {
          calls.reads++;
          return { data: [...px.slice(0, 3).map(Math.round), Math.round(px[3] * 255)] };
        },
      };
      return { getContext: () => ctx };
    },
  };
  return calls;
}

test('a plate colour is read once, however many tiles share it', async () => {
  const calls = fakeCanvasDocument();
  const { toneForColor } = await import('../js/label-contrast.js');
  assert.equal(toneForColor('#f0f0f0'), 'dark');
  assert.equal(calls.canvases, 0, 'a hex colour needs no canvas');
  for (let i = 0; i < 50; i++) assert.equal(toneForColor('rgba(240, 240, 240, 1)'), 'dark');
  assert.equal(toneForColor('rgba(16, 16, 16, 1)'), 'light');
  assert.equal(calls.canvases, 1, 'each read made its own canvas');
  assert.equal(calls.reads, 4, 'a repeated colour was parsed again');
});

test('an unreadable colour still answers null when asked again', async () => {
  fakeCanvasDocument();
  const { toneForColor } = await import('../js/label-contrast.js');
  assert.equal(toneForColor('not-a-colour'), null);
  assert.equal(toneForColor('not-a-colour'), null);
});

test('a translucent colour reads the same after another colour as on its own', async () => {
  fakeCanvasDocument();
  const { toneForColor } = await import('../js/label-contrast.js');
  const alone = toneForColor('rgba(120,120,128,.36)');
  assert.ok(alone, 'the translucent plate did not parse');
  toneForColor('#ffffff');
  assert.equal(toneForColor('rgba(121,120,128,.36)'), alone);
  toneForColor('#000000');
  assert.equal(toneForColor('#7978808c'), alone);
});

test('text under a dimming layer takes the tone that clears 4.5 at every grey', () => {
  const css = ['tokens.css', 'dashboard.css']
    .map(f => fs.readFileSync(new URL(`../css/${f}`, import.meta.url), 'utf8'))
    .join('');
  const value = name => new RegExp(`${name}:\\s*([^;}]+)`).exec(css)?.[1].trim() ?? '';
  const layer = (brightness, colour) => {
    const [r, g, b, a] = (colour.match(/[\d.]+/g) ?? []).map(Number);
    assert.ok(a !== undefined, `${colour} is a colour with alpha`);
    return [brightness * (1 - a), (0.2126 * r + 0.7152 * g + 0.0722 * b) * a];
  };
  const [g1, o1] = layer(Number(value('--folder-dim')), value('--folder-scrim-mobile'));
  const [g2, o2] = layer(Number(value('--folder-panel-lift')), value('--folder-panel-mobile'));
  for (const [gain, offset] of [
    [g1, o1],
    [g2 * g1, g2 * o1 + o2],
  ]) {
    for (let v = 0; v <= 255; v += 5) {
      const c = Math.min(255, v * gain + offset);
      const tone = toneUnderLayer([relativeLuminance(v, v, v)], gain, offset);
      const ink = tone === 'light' ? 1 : 0;
      const r = contrastRatio(ink, relativeLuminance(c, c, c));
      assert.ok(r >= 4.5, `grey ${v} under ${gain}x+${offset}: ${tone} ink at ${r.toFixed(2)}`);
    }
  }
});

test('the search text clears 4.5 on every wallpaper, in the colour it is drawn in', () => {
  const css = ['tokens.css', 'dashboard.css']
    .map(f => fs.readFileSync(new URL(`../css/${f}`, import.meta.url), 'utf8'))
    .join('');
  const value = name => new RegExp(`${name}:\\s*([^;}]+)`).exec(css)?.[1].trim() ?? '';
  const light =
    /html\[data-theme="light"\]:not\(\[data-clear\], \[data-transparency="reduce"\]\) \{([^}]*)\}/.exec(css)?.[1] ?? '';
  const inLight = name => new RegExp(`${name}:\\s*([^;}]+)`).exec(light)?.[1].trim() ?? '';
  const hex = /^#(..)(..)(..)$/.exec(value('--pill-ink-light'));
  assert.ok(hex, '--pill-ink-light is a hex colour');
  const inks = { light: 1, dark: relativeLuminance(...hex.slice(1).map(h => Number.parseInt(h, 16))) };
  const numbers = c => (c.match(/[\d.]+/g) ?? []).map(Number);
  const grey = v => [v, v, v];
  const patches = [
    [grey(0), grey(255)],
    [grey(90), grey(170)],
    [[255, 0, 0]],
    [
      [0, 160, 255],
      [240, 200, 40],
    ],
  ];
  for (let v = 0; v <= 255; v += 5) patches.push([grey(v)]);
  for (const [veil, lift] of [
    [value('--glass-pill-veil'), 1],
    [inLight('--glass-pill-veil'), Number(inLight('--glass-brighten'))],
  ]) {
    const base = numbers(veil);
    assert.equal(base.length, 4, `${veil} is a colour with alpha`);
    for (const patch of patches) {
      const { tone, shade } = pillInk(patch, base, lift);
      const s = shade ? numbers(shade) : [0, 0, 0, 0];
      for (const c of patch) {
        const under = c
          .map((v, i) => Math.min(255, v * lift) * (1 - base[3]) + base[i] * base[3])
          .map((v, i) => v * (1 - s[3]) + s[i] * s[3]);
        const r = contrastRatio(inks[tone], relativeLuminance(...under));
        assert.ok(r >= 4.499, `${c} in ${JSON.stringify(patch)}: ${tone} ink at ${r.toFixed(2)}`);
      }
    }
  }
  assert.equal(pillInk([grey(0)], [101, 101, 101, 0.167]).shade, null, 'a dark wallpaper needs no shade');
  assert.equal(pillInk([grey(255)], [101, 101, 101, 0.167]).shade, null, 'a light wallpaper needs no shade');
});

test('the search pill drops its shade when the wallpaper can no longer be read', () => {
  const props = new Map();
  const attrs = new Map();
  const pill = {
    id: 'mob-search-pill',
    closest: () => null,
    getBoundingClientRect: () => ({ left: 150, top: 700, right: 240, bottom: 730 }),
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: k => attrs.delete(k),
    style: { setProperty: (k, v) => props.set(k, v), removeProperty: k => props.delete(k) },
  };
  const root = { querySelectorAll: sel => (sel.includes('#mob-search-pill') ? [pill] : []) };
  const was = {
    document: globalThis.document,
    window: globalThis.window,
    getComputedStyle: globalThis.getComputedStyle,
  };
  globalThis.document = { documentElement: { dataset: {} } };
  globalThis.window = { innerWidth: 390, innerHeight: 844 };
  globalThis.getComputedStyle = () => ({ backdropFilter: 'none', getPropertyValue: () => '' });
  try {
    const colors = Array.from({ length: 32 * 18 }, () => [150, 150, 150]);
    applyLabelTones({ grid: colors.map(c => relativeLuminance(...c)), colors, tone: 'light' }, root);
    assert.match(props.get('--pill-shade') ?? '', /^rgb\(/);
    applyLabelTones({ grid: null, tone: 'dark' }, root);
    assert.equal(props.has('--pill-shade'), false);
    assert.equal(attrs.get('data-tone'), 'dark');
  } finally {
    Object.assign(globalThis, was);
  }
});

const CELLS = 32 * 18;
const sample = () => ({
  grid: Array.from({ length: CELLS }, (_, i) => i / CELLS),
  colors: Array.from({ length: CELLS }, (_, i) => [i % 256, 255 - (i % 256), 128 + (i % 7) / 3]),
});

test('a stored sample comes back unchanged for its own key', () => {
  const key = sampleKey('/icons/wallpaper/a.jpg', 1440, 900, 0.4, 'fill', '#0d1117');
  const s = sample();
  assert.deepEqual(readStoredSample(writeStoredSample(key, s), key), s);
});

test('a stored sample is refused when anything it was read for changes', () => {
  const args = ['/icons/wallpaper/a.jpg', 1440, 900, 0.4, 'fill', '#0d1117'];
  const stored = writeStoredSample(sampleKey(...args), sample());
  for (let i = 0; i < args.length; i++) {
    const changed = [...args];
    changed[i] = i === 4 ? 'fit' : typeof args[i] === 'number' ? args[i] + 1 : `${args[i]}x`;
    assert.equal(readStoredSample(stored, sampleKey(...changed)), null, `argument ${i}`);
  }
});

test('fill and any other non-fit value share a key, fit does not', () => {
  assert.equal(sampleKey('u', 1, 1, 1, 'fill', 'b'), sampleKey('u', 1, 1, 1, 'cover', 'b'));
  assert.notEqual(sampleKey('u', 1, 1, 1, 'fill', 'b'), sampleKey('u', 1, 1, 1, 'fit', 'b'));
});

test('a damaged or short stored sample is refused', () => {
  const key = sampleKey('u', 1, 1, 1, 'fill', 'b');
  const good = sample();
  const bad = [
    null,
    '',
    'not json',
    'null',
    JSON.stringify({ key, grid: good.grid.slice(1), colors: good.colors }),
    JSON.stringify({ key, grid: good.grid, colors: good.colors.slice(1) }),
    JSON.stringify({ key, grid: good.grid.map((v, i) => (i === 3 ? 'x' : v)), colors: good.colors }),
    JSON.stringify({ key, grid: good.grid, colors: good.colors.map((c, i) => (i === 3 ? [1, 2] : c)) }),
    JSON.stringify({ key, grid: good.grid, colors: good.colors.map((c, i) => (i === 3 ? [1, 2, null] : c)) }),
  ];
  for (const stored of bad) assert.equal(readStoredSample(stored, key), null, String(stored).slice(0, 60));
});

test('sameSample compares every cell of both grids', () => {
  const a = sample();
  assert.ok(sameSample(a, sample()));
  const b = sample();
  b.grid[CELLS - 1] += 1e-9;
  assert.ok(!sameSample(a, b));
  const c = sample();
  c.colors[0][2] += 1;
  assert.ok(!sameSample(a, c));
  assert.ok(!sameSample({ grid: null, colors: null }, a));
});

test('only uploads and Unsplash photos count as addresses that name one picture', () => {
  const here = 'http://10.0.0.5:8080';
  const yes = [
    '/icons/wallpaper/wallpaper-mf3k2a1b-0a1b2c3d.jpg',
    'http://10.0.0.5:8080/icons/wallpaper/wallpaper-mf3k2a1b-0a1b2c3d.webp',
    'https://images.unsplash.com/photo-1?ixid=x&w=2880&h=1800&q=75',
  ];
  const no = [
    '/icons/wallpaper/wallpaper.jpg',
    '/icons/wallpaper/wallpaper-mf3k2a1b-0a1b2c3d.jpg/x',
    '/default-wallpaper-dark.avif',
    'http://other.lan/icons/wallpaper/wallpaper-mf3k2a1b-0a1b2c3d.jpg',
    'https://example.com/daily.jpg',
    'http://images.unsplash.com/photo-1',
    'not a url ::',
  ];
  for (const u of yes) assert.ok(addressNamesPicture(u, here), u);
  for (const u of no) assert.ok(!addressNamesPicture(u, here), u);
});

test('the search pill text is picked for the brightness its glass draws', () => {
  const props = new Map();
  const pill = {
    id: 'mob-search-pill',
    closest: () => null,
    getBoundingClientRect: () => ({ left: 150, top: 700, right: 240, bottom: 730 }),
    setAttribute: () => {},
    removeAttribute: () => {},
    style: { setProperty: (k, v) => props.set(k, v), removeProperty: k => props.delete(k) },
  };
  const root = { querySelectorAll: sel => (sel.includes('#mob-search-pill') ? [pill] : []) };
  const was = {
    document: globalThis.document,
    window: globalThis.window,
    getComputedStyle: globalThis.getComputedStyle,
  };
  let filter = '';
  globalThis.document = { documentElement: { dataset: {} } };
  globalThis.window = { innerWidth: 390, innerHeight: 844 };
  globalThis.getComputedStyle = () => ({ backdropFilter: filter, getPropertyValue: () => '' });
  const shadeFor = (grey, f) => {
    filter = f;
    const colors = Array.from({ length: 32 * 18 }, () => [grey, grey, grey]);
    applyLabelTones({ grid: colors.map(c => relativeLuminance(...c)), colors, tone: 'light' }, root);
    return props.get('--pill-shade') ?? null;
  };
  try {
    const grey = Array.from({ length: 256 }, (_, v) => v).find(
      v => pillInk([[v, v, v]], [0, 0, 0, 0], 1.034).shade !== pillInk([[v, v, v]], [0, 0, 0, 0]).shade,
    );
    assert.ok(grey !== undefined, 'no wallpaper tells the two glasses apart');
    assert.equal(shadeFor(grey, 'blur(20px) saturate(1.8)'), pillInk([[grey, grey, grey]], [0, 0, 0, 0], 1, 1.8).shade);
    assert.equal(
      shadeFor(grey, 'brightness(1.034) blur(20px) saturate(1.8)'),
      pillInk([[grey, grey, grey]], [0, 0, 0, 0], 1.034, 1.8).shade,
    );
  } finally {
    Object.assign(globalThis, was);
  }
});
