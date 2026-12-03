import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { clearCardVeil, clearTileShade, contrastRatio, relativeLuminance, saturated } from '../js/label-contrast.js';

register('./js-root-hooks.mjs', import.meta.url);
const { cardClears, cardPreset } = await import('../js/widget-types.js');

const tokens = readFileSync(new URL('../css/tokens.css', import.meta.url), 'utf8');
/** A colour seen through a CSS rgb() layer laid over it. */
function underLayer(rgb, layer) {
  const [r, g, b, a] = (layer.match(/[\d.]+/g) ?? []).map(Number);
  return rgb.map((c, i) => c * (1 - a) + [r, g, b][i] * a);
}

test('Clear never darkens the wallpaper: Brightness is the only dim', () => {
  const dashboardCss = readFileSync(new URL('../css/dashboard.css', import.meta.url), 'utf8');
  const gpu = readFileSync(new URL('../js/glass-gpu.js', import.meta.url), 'utf8');
  assert.doesNotMatch(tokens + dashboardCss, /--wall-dim/);
  assert.match(gpu, /texture\(uTex, \(p - uImg\.xy\) \/ uImg\.zw\)\.rgb \* uBright/);
});

const card = /--clear-glass:(rgb\([^)]*\))/.exec(tokens)?.[1] ?? '';
const base = (card.match(/[\d.]+/g) ?? []).map(Number);
const grey = c => relativeLuminance(c, c, c);
const greyRgb = c => [c, c, c];
/** A grey patch seen through a veil, as a luminance. */
const through = (veil, c) => {
  const [r, g, b, a] = (veil.match(/[\d.]+/g) ?? []).map(Number);
  return relativeLuminance(c * (1 - a) + r * a, c * (1 - a) + g * a, c * (1 - a) + b * a);
};

test('a Clear card over a dark wallpaper needs only its own material for light text', () => {
  assert.equal(base.length, 4, 'tokens.css has no --clear-glass');
  assert.match(clearCardVeil([greyRgb(0), greyRgb(10)], base, 'light'), new RegExp(`/ ${base[3].toFixed(3)}\\)$`));
});

for (const tone of ['light', 'dark']) {
  test(`a Clear card with ${tone} text adds the least veil that keeps it readable on a mixed wallpaper`, () => {
    const cells = [0, 90, 160, 255];
    const veil = clearCardVeil(cells.map(greyRgb), base, tone);
    assert.ok(Number(veil.match(/([\d.]+)\)$/)[1]) > base[3], 'no veil was added');
    for (const c of cells)
      if (tone === 'light') assert.ok(through(veil, c) <= grey(62) + 1e-3, `patch ${c}`);
      else assert.ok(through(veil, c) >= grey(217) - 1e-3, `patch ${c}`);
  });
}

test('Clear cards take their text tone from the page theme, not the wallpaper', () => {
  const src = readFileSync(new URL('../js/label-contrast.js', import.meta.url), 'utf8');
  assert.match(src, /const tone = document\.documentElement\.dataset\.theme === 'light' \? 'dark' : 'light';/);
});

const grey255 = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const tileVeil = (/rgb\(([\d ]+) \/ ([\d.]+)\)/.exec(/--clear-glass:\s*(rgb\([^)]*\))/.exec(tokens)?.[1] ?? '') ?? [])
  .slice(1)
  .flatMap(v => v.split(' ').map(Number));
/** A grey patch under the tile glass and a shade of alpha k, as a luminance. */
const underTile = (c, k) => {
  const g = c * (1 - tileVeil[3]) + grey255(tileVeil) * tileVeil[3];
  const s = g * (1 - k) + grey255([28, 28, 30]) * k;
  return relativeLuminance(s, s, s);
};

test('a Clear tile over a dark wallpaper needs no shade', () => {
  assert.equal(tileVeil.length, 4, 'tokens.css has no --clear-glass');
  assert.equal(clearTileShade([greyRgb(0), greyRgb(40)], tileVeil), 0);
});

test('a Clear tile over a bright wallpaper takes the least shade that keeps its white icon at 3:1', () => {
  for (const cells of [[255], [200, 255], [120, 180]]) {
    const k = clearTileShade(cells.map(greyRgb), tileVeil);
    assert.ok(k > 0 && k < 1, `no shade for ${cells}`);
    for (const c of cells) assert.ok(contrastRatio(1, underTile(c, k)) >= 3, `${c} at ${k}`);
    const less = Math.round((k - 0.01) * 100) / 100;
    assert.ok(
      cells.some(c => contrastRatio(1, underTile(c, less)) < 3),
      `${less} is enough for ${cells}`,
    );
  }
});

/* Measured in Chromium: #35c759 under the dark Clear card's saturate(3.44) and fill draws rgb(12 78 12). */
test('the backdrop saturation is the one CSS draws', () => {
  const seen = saturated([53, 199, 89], 3.44).map((v, i) => v * (1 - 0.742) + [16, 16, 16][i] * 0.742);
  assert.deepEqual(seen.map(Math.round), [12, 78, 12]);
});

const saturation = side =>
  Number(new RegExp(`${side}[^}]*--clear-glass-blur:[^;]*saturate\\(([\\d.]+)\\)`).exec(tokens)?.[1]);
const SATURATED = [
  [53, 199, 89],
  [195, 210, 0],
  [255, 0, 255],
  [255, 204, 0],
];

test('a Clear tile over a saturated wallpaper keeps its white icon at 3:1', () => {
  const s = saturation(':root');
  assert.ok(s > 1, 'tokens.css has no light --clear-glass-blur saturate()');
  for (const c of SATURATED) {
    const k = clearTileShade([c], tileVeil, s);
    const glass = saturated(c, s).map((v, i) => v * (1 - tileVeil[3]) + tileVeil[i] * tileVeil[3]);
    const shaded = glass.map((v, i) => v * (1 - k) + [28, 28, 30][i] * k);
    assert.ok(contrastRatio(1, relativeLuminance(...shaded)) >= 3, `${c} at ${k}`);
  }
});

test('a dark Clear card over a saturated wallpaper keeps light text in range', () => {
  const darkCard = /data-theme="dark"\] \{ --clear-glass:(rgb\([^)]*\))/.exec(tokens)?.[1] ?? '';
  const darkBase = (darkCard.match(/[\d.]+/g) ?? []).map(Number);
  const s = saturation('data-theme="dark"');
  assert.equal(darkBase.length, 4, 'tokens.css has no dark --clear-glass');
  for (const c of SATURATED) {
    const [r, g, b, a] = (clearCardVeil([c], darkBase, 'light', s).match(/[\d.]+/g) ?? []).map(Number);
    const seen = saturated(c, s).map((v, i) => v * (1 - a) + [r, g, b][i] * a);
    assert.ok(relativeLuminance(...seen) <= relativeLuminance(62, 62, 64) + 1e-3, `${c}`);
  }
});

test('a light Clear card over a saturated wallpaper keeps dark text in range', () => {
  const s = saturation(':root');
  for (const c of SATURATED) {
    const [r, g, b, a] = (clearCardVeil([c], base, 'dark', s).match(/[\d.]+/g) ?? []).map(Number);
    const seen = saturated(c, s).map((v, i) => v * (1 - a) + [r, g, b][i] * a);
    assert.ok(relativeLuminance(...seen) >= relativeLuminance(217, 217, 217) - 1e-3, `${c}`);
  }
});

test('a Clear tile shade sits on the glass and turns off with Reduce Transparency', () => {
  const css = readFileSync(new URL('../css/dashboard.css', import.meta.url), 'utf8');
  assert.match(
    css,
    /html\[data-clear\]:not\(\[data-transparency="reduce"\]\) \.plate-clear \{\s*background-image:linear-gradient\(var\(--tile-shade, transparent\), var\(--tile-shade, transparent\)\);/,
  );
  const contrast = readFileSync(new URL('../js/label-contrast.js', import.meta.url), 'utf8');
  const tiles = /const CLEAR_TILES = '([^']*)'/.exec(contrast)?.[1] ?? '';
  assert.match(tiles, /\.plate-clear$/);
  assert.doesNotMatch(tiles, /folder/, 'a folder tile has no icon of its own to shade for');
});

test('a view can turn its card to glass, and wins over the manifest', () => {
  const reg = {
    clock: {
      clear: false,
      views: { digital: { src: 'd.html', clear: true }, captain: { src: 'c.html' } },
      viewField: 'v',
    },
    books: { card: 'dark', clear: true },
    disk: { card: 'graphite' },
  };
  assert.equal(cardClears({ widgetType: 'clock', widgetConfig: { v: 'digital' } }, reg), true);
  assert.equal(cardClears({ widgetType: 'clock', widgetConfig: { v: 'captain' } }, reg), false);
  assert.equal(cardClears({ widgetType: 'books' }, reg), true);
  assert.equal(cardClears({ widgetType: 'disk' }, reg), false);
  assert.equal(cardClears({ widgetType: 'gone' }, reg), false);
  assert.equal(cardPreset({ widgetType: 'books' }, reg), 'dark');
});

test('the widgets picked for Clear are the ones that clear', () => {
  const read = name => JSON.parse(readFileSync(new URL(`../widgets/${name}/widget.json`, import.meta.url), 'utf8'));
  const names = [
    'backup',
    'books',
    'clock',
    'connections',
    'dashboard-switch',
    'disk-health',
    'dns',
    'downloads',
    'github',
    'nowplaying',
    'system-summary',
    'upnext',
    'weather',
  ];
  const clears = [];
  for (const name of names) {
    const m = read(name);
    const views = m.views ? Object.entries(m.views) : [['', {}]];
    for (const [view, v] of views) if ((v.clear ?? m.clear) === true) clears.push(view ? `${name}:${view}` : name);
  }
  assert.deepEqual(clears.sort(), [
    'backup:main',
    'books',
    'clock:analog',
    'clock:digital',
    'connections:map',
    'connections:vpn',
    'dns',
    'github:contributions',
    'github:prs',
    'system-summary',
    'upnext',
  ]);
});

test('Reduce Transparency turns Clear tiles into the solid Light or Dark tile', async () => {
  const { installDom } = await import('./fake-dom.mjs');
  const dom = installDom();
  try {
    const { tileLook } = await import('../js/utils.js');
    const html = dom.document.documentElement;
    html.setAttribute('data-theme', 'light');
    html.setAttribute('data-clear', '');
    assert.deepEqual(tileLook(''), { fill: '#FFFFFF', glass: true, ink: 'light' });
    html.setAttribute('data-transparency', 'reduce');
    assert.deepEqual(tileLook(''), { fill: '#FFFFFF', glass: false, ink: 'dark' });
    html.setAttribute('data-theme', 'dark');
    assert.equal(tileLook('').ink, 'light');
  } finally {
    dom.restore();
  }
});

test('a Reduce Transparency change repaints the tiles, and the solid light tile keeps its hairline', () => {
  const css = readFileSync(new URL('../css/dashboard.css', import.meta.url), 'utf8');
  const wiring = readFileSync(new URL('../js/dashboard-theme.js', import.meta.url), 'utf8');
  assert.match(
    wiring,
    /MutationObserver\(\(\) => \{\s*rethemeTiles\(\);[^}]*\}\)\.observe\(document\.documentElement, \{ attributeFilter: \['data-transparency'\] \}\)/,
  );
  assert.match(
    css,
    /html\[data-theme="light"\]:is\(:not\(\[data-clear\]\), \[data-transparency="reduce"\]\) :is\(\.plate, \.folder-mini-bg\)\[data-color=""\]/,
  );
});

test('a Settings tile on the white default fill draws its glyph dark', async () => {
  const { installDom } = await import('./fake-dom.mjs');
  const dom = installDom();
  try {
    const { paintSolidTile } = await import('../js/utils.js');
    const html = dom.document.documentElement;
    const tile = dom.document.createElement('div');
    html.setAttribute('data-theme', 'light');
    paintSolidTile(tile, '');
    assert.equal(tile.style.background.toUpperCase(), '#FFFFFF');
    assert.equal(tile.style.color, 'var(--on-tint-dark)');
    html.setAttribute('data-theme', 'dark');
    paintSolidTile(tile, '');
    assert.equal(tile.style.color, 'var(--on-tint)');
  } finally {
    dom.restore();
  }
});

test('every Settings tile is painted with its ink', () => {
  for (const f of ['admin-list', 'admin-editor', 'admin-app-form']) {
    const src = readFileSync(new URL(`../js/${f}.js`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\.style\.background = clr\(/, f);
  }
});

/** A grey seen through a veil written as rgb(r g b / a), 0-255. */
const greyThrough = (veil, x) => {
  const [r, g, b, a] = (veil.match(/[\d.]+/g) ?? []).map(Number);
  return x * (1 - a) + grey255([r, g, b]) * a;
};

test('the Clear glasses match iOS Clear Light, Clear Dark and its folders over greys', () => {
  const light = /:root \{\s*--clear-glass:(rgb\([^)]*\))/.exec(tokens)?.[1] ?? '';
  const dark = /html\[data-clear\]\[data-theme="dark"\] \{ --clear-glass:(rgb\([^)]*\))/.exec(tokens)?.[1] ?? '';
  const folder = /--clear-folder:(rgb\([^)]*\))/.exec(tokens)?.[1] ?? '';
  /* Measured on an iPhone over flat grey wallpaper blocks. */
  const measured = [
    [light, 0, 30],
    [light, 144, 128],
    [light, 240, 194],
    [dark, 0, 12],
    [dark, 144, 49],
    [dark, 240, 72],
    [folder, 24, 51],
    [folder, 144, 153],
    [folder, 255, 247],
  ];
  for (const [veil, x, ios] of measured) {
    assert.ok(veil, 'a Clear glass is missing from tokens.css');
    assert.ok(Math.abs(greyThrough(veil, x) - ios) <= 5, `${veil} over ${x}: ${greyThrough(veil, x)} vs ${ios}`);
  }
});

test('Clear tiles and widget cards share the glass, and folder tiles take their own', () => {
  const css = readFileSync(new URL('../css/dashboard.css', import.meta.url), 'utf8');
  assert.match(
    css,
    /html\[data-clear\]:not\(\[data-transparency="reduce"\]\) \.plate-clear \{\s*background-color:var\(--clear-glass\); backdrop-filter:var\(--clear-glass-blur\);/,
  );
  assert.match(
    css,
    /html\[data-clear\]:not\(\[data-transparency="reduce"\]\) :is\(\.folder-icon-grid, \.dyn-fold-wrap\) \{\s*background-color:var\(--clear-folder\); backdrop-filter:var\(--clear-folder-blur\);/,
  );
  assert.match(
    css,
    /background: var\(--clear-veil, var\(--clear-glass\)\);[^}]*backdrop-filter: var\(--clear-glass-blur\);/,
  );
});

test('the phone folder draws its glass beside its tiles, so Safari keeps the tiles glass', () => {
  const css = readFileSync(new URL('../css/dashboard.css', import.meta.url), 'utf8');
  const panel = /\.folder-overlay-mobile \.dyn-box-mob\.glass-surface::after \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(panel, /background:var\(--folder-panel-mobile\)/);
  assert.match(panel, /backdrop-filter:brightness\(var\(--folder-panel-lift\)\)/);
  assert.match(panel, /z-index:0/);
  assert.match(css, /\.folder-overlay-mobile \.dyn-box-mob\.glass-surface \{ background:transparent \}/);
  assert.match(css, /\.dyn-clip\s+\{[^}]*z-index:1/);
  assert.match(css, /\.dyn-dots-row\s+\{[^}]*z-index:1/);
});

test('the Settings tab bar keeps its blur through a theme crossfade', () => {
  const css = readFileSync(new URL('../css/admin.css', import.meta.url), 'utf8');
  assert.match(css, /\.mtabbar\{view-transition-name:mtabbar\}/);
  assert.match(
    css,
    /::view-transition-group\(mtabbar\)\{[^}]*backdrop-filter:var\(--glass-bar-blur,var\(--glass-blur\)\)/,
  );
  assert.match(css, /html\[data-transparency="reduce"\]::view-transition-group\(mtabbar\)\{backdrop-filter:none\}/);
});

test('Clear is a style beside the mode, so it works with every mode', async () => {
  const { installDom } = await import('./fake-dom.mjs');
  const dom = installDom();
  try {
    const { readStyle, writeMode, writeStyle } = await import('../js/theme.js');
    const root = dom.document.documentElement;
    assert.equal(readStyle(), 'default');
    writeStyle('clear');
    assert.equal(dom.storage.get('sy-style'), 'clear');
    for (const mode of ['light', 'dark']) {
      writeMode(mode);
      assert.equal(root.getAttribute('data-theme'), mode);
      assert.ok(root.hasAttribute('data-clear'), `${mode} lost the Clear style`);
    }
    writeStyle('sideways');
    assert.equal(dom.storage.has('sy-style'), false);
    assert.equal(readStyle(), 'default');
    assert.ok(!root.hasAttribute('data-clear'));
  } finally {
    dom.restore();
  }
});

test('the Glass slider moves the Clear glass from its stylesheet look to the iOS Tinted look', async () => {
  const glass = await import('../js/theme.js');
  const darkToken =
    /html\[data-clear\]\[data-theme="dark"\] \{ --clear-glass:(rgb\([^)]*\)); --clear-glass-blur:([^}]*?) \}/.exec(
      tokens,
    );
  const want = {
    light: [/--clear-glass:(rgb\([^)]*\))/.exec(tokens)?.[1], /--clear-glass-blur:([^;]*);/.exec(tokens)?.[1]],
    dark: [darkToken?.[1], darkToken?.[2]],
  };
  const nums = s => (s.match(/[\d.]+/g) ?? []).map(Number);
  for (const theme of ['light', 'dark']) {
    const start = glass.glassVars(1e-9, theme);
    nums(start['--clear-glass']).forEach((n, i) => assert.ok(Math.abs(n - nums(want[theme][0])[i]) < 0.01, theme));
    assert.deepEqual(nums(start['--clear-glass-blur']), nums(want[theme][1]), `${theme} blur at Clear`);
    const end = glass.glassVars(1, theme);
    /* On greys iOS Tinted keeps the Clear tone. Only the blur grows, and it hides the wallpaper's lines. */
    assert.equal(end['--clear-glass'], start['--clear-glass']);
    assert.equal(nums(end['--clear-glass-blur'])[0], 14);
    const folderTop = underLayer([206, 206, 213], end['--clear-folder']);
    folderTop.forEach((c, i) =>
      assert.ok(Math.abs(c - [211, 212, 219][i]) < 3, `${theme} folder at Tinted: ${folderTop}`),
    );
  }
});

test('a folder preview icon takes the tile glass, so it is dark in Clear dark', async () => {
  const { installDom } = await import('./fake-dom.mjs');
  const dom = installDom();
  try {
    dom.document.documentElement.setAttribute('data-clear', '');
    const { miniLook } = await import('../js/utils.js');
    assert.equal(miniLook('clear').fill, 'var(--clear-glass)');
  } finally {
    dom.restore();
  }
});

test('the open folder panel turns near solid at Tinted in both themes, like iOS', async () => {
  const glass = await import('../js/theme.js');
  /* The lifted backdrop under the panel on Armin's grid wallpaper. iOS measured 193 193 198 in Light and Dark Mode. */
  for (const [theme, backdrop] of [
    ['light', 187],
    ['dark', 125],
  ]) {
    const veil = glass.glassVars(1, theme)['--folder-panel-mobile'];
    const out = underLayer([backdrop, backdrop, backdrop], veil);
    out.forEach((c, i) => assert.ok(Math.abs(c - [193, 193, 198][i]) < 4, `${theme} panel at Tinted: ${out}`));
    assert.ok(underLayer([0, 0, 0], veil)[0] > 170, `${theme} panel still shows a black backdrop`);
  }
});
