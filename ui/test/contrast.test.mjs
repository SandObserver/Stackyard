import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { toneForLuminances } from '../js/label-contrast.js';
import { readInlined, themed } from './css-source.mjs';

/* WCAG contrast for the admin greys, computed from the stylesheets. A ratio
   measured by hand goes stale when the palette moves under it.

   Only the pairs that carry a requirement are listed. A decorative separator is
   not a UI component under 1.4.11. */

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'css');
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');

const tokens = read('tokens.css');
const admin = readInlined('admin.css');
const dashboard = readInlined('dashboard.css');

/* ── resolving a token to a hex value ─────────────────────────────────────── */

/* Every rule in these two files, with the at-rule it is nested in. A
   declaration only means something read with the selector and media query it
   sits under. One level of nesting is all either file has. */
function rules(src) {
  const s = src.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  let i = 0;
  let media = null;
  while (i < s.length) {
    const open = s.indexOf('{', i);
    if (open < 0) break;
    const prelude = s.slice(i, open).trim();
    if (prelude.startsWith('@')) {
      media = prelude;
      i = open + 1;
      continue;
    }
    let depth = 1;
    let j = open + 1;
    while (j < s.length && depth > 0) {
      if (s[j] === '{') depth++;
      else if (s[j] === '}') depth--;
      j++;
    }
    out.push({ media, selectors: prelude.split(',').map(x => x.trim()), body: s.slice(open + 1, j - 1) });
    while (/\s/.test(s[j] || '')) j++;
    /* The next brace to close is the at-rule's own. */
    if (s[j] === '}') {
      media = null;
      j++;
    }
    i = j;
  }
  return out;
}

/* Declarations from the rules a theme selects, in file order, last one
   winning. */
function declarations(src, wanted) {
  const out = new Map();
  for (const rule of rules(src)) {
    if (!wanted(rule)) continue;
    /* Not anchored to the line start: tokens.css writes two declarations per
       line, a grey and its -hi partner. */
    for (const m of rule.body.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)) out.set(m[1], m[2].trim());
  }
  return out;
}

const RAISED = '@media (prefers-contrast: more)';
const LIGHT = 'html[data-theme="light"]';

/* Four resolvers: each theme, and what each becomes after someone asks their
   system for more contrast. A theme layers its own rules over the defaults, and
   the raised block layers over both. */
function resolver({ raised = false, light = false, extra = [] } = {}) {
  const wants = rule => {
    if (rule.media && rule.media !== RAISED) return false;
    if (rule.media === RAISED && !raised) return false;
    const isLight = rule.selectors.includes(LIGHT);
    const isBase = rule.selectors.includes(':root');
    /* The light theme inherits every :root default and overrides some of them.
       The dark theme never reads a light-only rule. */
    return light ? isBase || isLight : isBase;
  };
  const sources = [tokens, admin, ...extra];
  const base = new Map(sources.flatMap(src => [...declarations(src, wants)]));
  function resolve(name, seen = new Set()) {
    assert.ok(!seen.has(name), `${name} resolves in a cycle`);
    seen.add(name);
    const value = base.get(name);
    assert.ok(value, `${name} is not declared`);
    const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value);
    if (ref) return resolve(ref[1], seen);
    const mix = MIX.exec(value);
    if (mix) {
      const [, colour, pct, other] = mix;
      const a = hexOf(resolve, colour, seen);
      /* A tint over nothing is not a colour yet. Only the opaque form resolves
         here; tintOf carries the transparent one to its backdrop. */
      assert.notEqual(other.trim(), 'transparent', `${name} is a tint, not a colour`);
      return blend(a, hexOf(resolve, other, seen), Number(pct) / 100);
    }
    assert.match(value, /^#[0-9a-fA-F]{6}$/, `${name} is not a plain hex value: ${value}`);
    return value;
  }
  /* The declared value, before it is resolved to a colour. */
  resolve.raw = name => {
    const value = base.get(name);
    assert.ok(value, `${name} is not declared`);
    const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value);
    return ref ? resolve.raw(ref[1]) : value;
  };
  resolve.light = light;
  return resolve;
}

const MIX = /^color-mix\(\s*in srgb\s*,\s*(.+?)\s+([\d.]+)%\s*,\s*(.+)\)$/;

/* A literal, a var(), or a nested mix. */
function hexOf(resolve, expr, seen) {
  const e = expr.trim();
  const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(e);
  if (ref) return resolve(ref[1], new Set(seen));
  assert.match(e, /^#[0-9a-fA-F]{6}$/, `not a colour: ${e}`);
  return e;
}

/** `a` at `weight`, the rest `b`. @returns {string} hex */
function blend(a, b, weight) {
  const ch = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16));
  const [x, y] = [ch(a), ch(b)];
  return (
    '#' +
    x
      .map((v, i) =>
        Math.round(v * weight + y[i] * (1 - weight))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

/* A translucent fill is not a colour until it has a backdrop. Both spellings the
   stylesheets use resolve the same way: rgba() and a mix with transparent. */
function tintOver(resolve, name, surface) {
  const value = resolve.raw(name);
  const rgba = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/.exec(value);
  if (rgba) {
    const hex =
      '#' +
      rgba
        .slice(1, 4)
        .map(v => Number(v).toString(16).padStart(2, '0'))
        .join('');
    return blend(hex, resolve(surface), Number(rgba[4]));
  }
  const mix = MIX.exec(value);
  assert.ok(mix, `${name} is not a translucent fill: ${value}`);
  assert.equal(mix[3].trim(), 'transparent', `${name} is already opaque`);
  return blend(hexOf(resolve, mix[1]), resolve(surface), Number(mix[2]) / 100);
}

/* ── WCAG 2.1 relative luminance and contrast ─────────────────────────────── */

function luminance(hex) {
  const c = [1, 3, 5].map(i => parseInt(hex.substr(i, 2), 16) / 255);
  const [r, g, b] = c.map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/* Every surface the admin page puts these on. The card is the worst of the
   three. */
const SURFACES = ['--bg-outer', '--pane', '--cp'];

/* [foreground, minimum, what it is]. 4.5 is 1.4.3 for body text, 3.0 is 1.4.11
   for the boundary of a control. */
const REQUIRED = [
  ['--tx', 4.5, 'primary text'],
  ['--dm', 4.5, 'secondary text, and the placeholder and unset-value text that share it'],
  ['--bd', 3.0, 'the border that delineates a control'],
  ['--danger', 4.5, 'the Delete row text'],
];

/* A pill and an unselected chip are not text on a surface: each sits on a
   translucent fill, and the ink has to clear 4.5 against the fill composited
   over whatever is behind it. The hue's readable variant does not survive that
   composite on its own. The pane and the card are the two backdrops. */
const TINTED = [
  ['--chip-dk-fg', '--chip-dk-bg', 'the dashboard-type pill'],
  ['--chip-text', '--btn-fill', 'an unselected filter chip'],
  ['--btn-danger-ink', '--btn-danger-fill', 'a destructive button'],
];

const TINT_BACKDROPS = ['--pane', '--cp'];

for (const light of [false, true]) {
  test(`every tinted label clears 4.5 on both backdrops: ${light ? 'light' : 'dark'}`, () => {
    const resolve = resolver({ light });
    const failures = [];
    for (const [ink, fill, what] of TINTED) {
      for (const backdrop of TINT_BACKDROPS) {
        const r = ratio(resolve(ink), tintOver(resolve, fill, backdrop));
        if (r < 4.5) failures.push(`${ink} on ${fill} over ${backdrop}: ${r.toFixed(2)}, needs 4.5 (${what})`);
      }
    }
    assert.deepEqual(failures, [], `Below the WCAG minimum:\n  ${failures.join('\n  ')}`);
  });
}

test('the resolver reads both files', () => {
  const resolve = resolver();
  assert.equal(resolve('--dm'), '#A3A3A8');
  assert.equal(resolve('--pane'), '#000000');
  assert.equal(resolve('--cp'), '#1C1C1E');
});

test('the resolver reads the light theme', () => {
  const resolve = resolver({ light: true });
  assert.equal(resolve('--dm'), '#6C6C70');
  assert.equal(resolve('--pane'), '#F2F2F7');
  assert.equal(resolve('--cp'), '#FFFFFF');
});

/* Four combinations, one measurement. The light theme is not exempt from any
   threshold the dark one carries. */
for (const light of [false, true]) {
  for (const raised of [false, true]) {
    const name = `${light ? 'light' : 'dark'}${raised ? ', increased contrast' : ''}`;
    test(`every required pair clears its threshold: ${name}`, () => {
      const resolve = resolver({ raised, light });
      const failures = [];
      for (const [fg, min, what] of REQUIRED) {
        for (const bg of SURFACES) {
          const r = ratio(resolve(fg), resolve(bg));
          if (r < min) failures.push(`${fg} on ${bg}: ${r.toFixed(2)}, needs ${min} (${what})`);
        }
      }
      assert.deepEqual(failures, [], `Below the WCAG minimum (${name}):\n  ${failures.join('\n  ')}`);
    });
  }
}

/* The accent is a link colour and a button fill in both themes, and the light
   hues are drawn for a fill. --accent-strong is what a rule names when the
   accent has to be read as text. */
test('the accent reads as text on every surface it is used on', () => {
  const failures = [];
  for (const light of [false, true]) {
    const resolve = resolver({ light });
    for (const bg of SURFACES) {
      const r = ratio(resolve('--ac2'), resolve(bg));
      if (r < 4.5) failures.push(`${light ? 'light' : 'dark'}: --ac2 on ${bg}: ${r.toFixed(2)}, needs 4.5`);
    }
  }
  assert.deepEqual(failures, [], `Below the WCAG minimum:\n  ${failures.join('\n  ')}`);
});

/* Only pairs within twice their threshold are compared. Primary text is at
   12:1 and dips a fraction in the raised theme, because the surfaces are raised
   alongside the text. Requiring an improvement there would be arithmetic nobody
   can see. */
test('increased contrast improves the pairs that are near their threshold', () => {
  const base = resolver({ raised: false });
  const high = resolver({ raised: true });
  const worse = [];
  for (const [fg, min] of REQUIRED) {
    for (const bg of SURFACES) {
      const b = ratio(base(fg), base(bg));
      if (b >= min * 2) continue;
      const h = ratio(high(fg), high(bg));
      if (h <= b) worse.push(`${fg} on ${bg}: ${h.toFixed(2)} raised, ${b.toFixed(2)} default`);
    }
  }
  assert.deepEqual(worse, [], `Increased contrast has to help where it matters:\n  ${worse.join('\n  ')}`);
});

/* Two greys here are not palette steps, because its neighbours do not land
   where the thresholds are. Restoring one to a palette step is a deliberate
   change with the ratio rechecked, not a consistency tidy-up. */
test('the derived greys are declared with their reason', () => {
  assert.match(tokens, /--sy-a11y-dim:\s*#A3A3A8/);
  assert.match(tokens, /--sy-a11y-border:\s*#838387/);
  const at = tokens.indexOf('--sy-a11y-dim:');
  const note = tokens.slice(Math.max(0, at - 1200), at);
  assert.match(note, /WCAG/, 'the derived greys need the note saying why they are not palette values');
});

/* ── the save toast ───────────────────────────────────────────────────────── */

/* The toast is glass for every tone. The tone is a symbol, so the symbol
   carries 1.4.11 against the page behind the glass. */
function toastSymbols() {
  const src = admin.replace(/\/\*[\s\S]*?\*\//g, '');
  const base = /(?:^|[}\s])\.toast-ico\{[^}]*color:var\((--[\w-]+)\)/.exec(src);
  assert.ok(base, 'expected a .toast-ico rule with a colour');
  const found = [{ cls: 'ok', colour: base[1] }];
  for (const m of src.matchAll(/#toast\.(err|warn) \.toast-ico\{color:var\((--[\w-]+)\)\}/g))
    found.push({ cls: m[1], colour: m[2] });
  assert.deepEqual(
    found.map(r => r.cls),
    ['ok', 'err', 'warn'],
  );
  return found;
}

for (const raised of [false, true]) {
  test(`the toast symbols clear their thresholds${raised ? ' under increased contrast' : ''}`, () => {
    const resolve = resolver({ raised });
    const failures = [];
    for (const { cls, colour } of toastSymbols()) {
      const r = ratio(resolve(colour), resolve('--bg-outer'));
      if (r < 3.0) failures.push(`.${cls}: symbol against the page is ${r.toFixed(2)}, needs 3.0`);
    }
    assert.deepEqual(failures, [], `Below the WCAG minimum:\n  ${failures.join('\n  ')}`);
  });
}

/* ── ink on a filled control ──────────────────────────────────────────────── */

/* A control filled with a role colour carries its own ink. White fails 1.4.3
   on every dark fill, so --on-fill moves with the theme instead. The rules are
   read off the stylesheet, so a new filled control is measured without anyone
   adding it to a list. */
function filledRules() {
  const found = [];
  for (const rule of rules(admin)) {
    if (!/color:\s*var\(--on-fill\)/.test(rule.body)) continue;
    const bg = /background:\s*var\((--[\w-]+)\)/.exec(rule.body);
    if (bg) found.push({ what: rule.selectors.join(','), fill: bg[1] });
  }
  return found;
}

/* Fills declared by a different rule than the ink, so the scan above cannot
   pair them up. [what, ink, fill]. */
const SPLIT_PAIRS = [
  ['the checked credential box', '--on-fill', '--ac'],
  ['the red app badge', '--on-fill', '--badge-red'],
  ['the blue app badge', '--on-fill', '--badge-blue'],
  ['the green app badge', '--on-fill', '--badge-green'],
];

test('every filled control the stylesheet declares is paired with its ink', () => {
  const found = filledRules().map(r => r.what);
  for (const sel of ['.bp', '.login-btn', '.chip.on']) {
    assert.ok(
      found.includes(sel),
      `${sel} is filled with a role colour and no longer names --on-fill: ${found.join(', ')}`,
    );
  }
});

for (const light of [false, true]) {
  for (const raised of [false, true]) {
    const name = `${light ? 'light' : 'dark'}${raised ? ', increased contrast' : ''}`;
    test(`ink on a filled control clears its threshold: ${name}`, () => {
      const resolve = resolver({ raised, light, extra: [dashboard] });
      const failures = [];
      const check = (what, ink, fill, min) => {
        const r = ratio(resolve(ink), resolve(fill));
        if (r < min) failures.push(`${what}: ${ink} on ${fill} is ${r.toFixed(2)}, needs ${min}`);
      };
      for (const { what, fill } of filledRules()) check(what, '--on-fill', fill, 4.5);
      for (const [what, ink, fill] of SPLIT_PAIRS) check(what, ink, fill, 4.5);
      assert.deepEqual(failures, [], `Below the WCAG minimum (${name}):\n  ${failures.join('\n  ')}`);
    });
  }
}

/* --on-tint is the ink on a fill this project does not choose: the colour a
   user picks for an app. No test can measure that pair. It stays white in both
   themes so the ink does not change under the user while the fill does not. */
test('--on-tint is white in both themes', () => {
  assert.equal(resolver()('--on-tint'), '#FFFFFF');
  assert.equal(resolver({ light: true })('--on-tint'), '#FFFFFF');
});

/* ── the dashboard's own text ─────────────────────────────────────────────── */

/* Text on translucent layers is composited over a black and a white wallpaper.
   Blur is not modelled. The two extremes still bound it. A backdrop
   `brightness()` is applied to what is under its layer. */

/** The value a theme gives `prop` on `selector`, last declaration winning. */
function paint(light, selector, prop, optional = false, src = dashboard) {
  const names = light ? [selector, `${LIGHT} ${selector}`] : [selector];
  const re = new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([^;]+)`);
  let value;
  for (const rule of rules(src)) {
    if (rule.media) continue;
    if (!rule.selectors.some(s => names.includes(s))) continue;
    const m = re.exec(rule.body);
    if (m) value = m[1].trim();
  }
  assert.ok(value || optional, `${selector} declares no ${prop}`);
  return value;
}

/** The backdrop a layer paints over, after its own `brightness()` filter. A
    brightness given as a custom property is read from :root, then from body. */
function filtered(light, selector, under, resolve) {
  const filter = paint(light, selector, 'backdrop-filter', true) || '';
  const m = /brightness\(\s*(?:([\d.]+)|var\(\s*(--[\w-]+)\s*\))\s*\)/.exec(filter);
  if (!m) return under;
  let amount = m[1];
  if (!amount) {
    try {
      amount = resolve.raw(m[2]);
    } catch {
      amount = declared('body', m[2]);
    }
  }
  return under.map(c => c * Number(amount));
}

/** [r, g, b, a] for a declared colour. `none` is a layer that paints nothing. */
function rgbaOf(resolve, value) {
  const v = themed(value, resolve.light).trim();
  if (v === 'none' || v === 'transparent') return [0, 0, 0, 0];
  const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(v);
  if (ref) return rgbaOf(resolve, resolve.raw(ref[1]));
  const m = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/.exec(v);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  const spaced = /^rgba?\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\s*\)$/.exec(v);
  if (spaced) return [Number(spaced[1]), Number(spaced[2]), Number(spaced[3]), Number(spaced[4])];
  const hex = v.replace(/^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/, '#$1$1$2$2$3$3');
  assert.match(hex, /^#[0-9a-fA-F]{6}$/, `not a colour the gate can read: ${v}`);
  return [1, 3, 5].map(i => parseInt(hex.substr(i, 2), 16)).concat(1);
}

const toHex = rgb => `#${rgb.map(c => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
const layer = ([r, g, b, a], under) => [r, g, b].map((c, i) => c * a + under[i] * (1 - a));

const WALLPAPERS = [
  [0, 0, 0],
  [255, 255, 255],
];

const SETUP = ['.setup-prompt', '.setup-card'];
const SPOTLIGHT = ['body:not(.is-mob) #spot', 'body:not(.is-mob) #sres'];
const PHONE_SPOTLIGHT = ['body.is-mob #spot[open]::before'];
const PHONE_FIELD = [...PHONE_SPOTLIGHT, 'body.is-mob #spot .spot-bg'];

/* [what, ink selector, layers from the bottom up, backdrop, themes]. A
   backdrop of `wallpaper` is measured over black and over white. An ink given
   as a pair is the dark selector, then the light one. */
const DASHBOARD_TEXT = [
  ['first-run title', '.setup-card', SETUP, 'wallpaper'],
  ['first-run explanation', '.setup-sub', SETUP, 'wallpaper'],
  ['first-run strength hint', '.setup-hint', SETUP, 'wallpaper'],
  ['first-run password', '.setup-pw', [...SETUP, '.setup-pw'], 'wallpaper'],
  ['first-run placeholder', 'input::placeholder', [...SETUP, '.setup-pw'], 'wallpaper'],
  ['first-run Skip label', '.setup-btn-skip', [...SETUP, '.setup-btn-skip'], 'wallpaper'],
  ['first-run mismatch error', '.setup-err', SETUP, 'wallpaper'],
  ['API error title', '.api-error-screen', [], '--bg-base'],
  ['API error explanation', '.api-error-sub', [], '--bg-base'],
  /* Toned like a tile label. With no wallpaper the tone follows the theme, so
     each theme's base is read with the tone it picks. */
  ['empty dashboard title', ['.empty-state-title', '.empty-state-title[data-tone="dark"]'], [], '--bg-base'],
  ['empty dashboard explanation', ['.empty-state-sub', '.empty-state-sub[data-tone="dark"]'], [], '--bg-base'],
  ['empty dashboard import link', ['.empty-state-hint', '.empty-state-hint[data-tone="dark"]'], [], '--bg-base'],
  ['Spotlight result name', '.srn', SPOTLIGHT, 'wallpaper'],
  ['Spotlight result address', '.srh', SPOTLIGHT, 'wallpaper'],
  ['Spotlight selected result address', '.srh', [...SPOTLIGHT, '.sr.sel'], 'wallpaper'],
  ['Spotlight section header', '.sr-section', SPOTLIGHT, 'wallpaper'],
  ['Spotlight no results', '.sr-empty', SPOTLIGHT, 'wallpaper'],
  ['Spotlight external-link arrow', '.sra', SPOTLIGHT, 'wallpaper'],
  ['Spotlight selected external-link arrow', '.sra', [...SPOTLIGHT, '.sr.sel'], 'wallpaper'],
  ['phone Spotlight Cancel', 'body.is-mob #spot-cancel', PHONE_SPOTLIGHT, 'wallpaper'],
  ['phone Spotlight placeholder', 'body.is-mob #spot #sin::placeholder', PHONE_FIELD, 'wallpaper'],
  ['phone Spotlight result name', '.srn', PHONE_SPOTLIGHT, 'wallpaper'],
  ['phone Spotlight result address', 'body.is-mob #sres .srh', PHONE_SPOTLIGHT, 'wallpaper'],
  ['phone Spotlight section header', 'body.is-mob #sres .sr-section', PHONE_SPOTLIGHT, 'wallpaper'],
  ['phone Spotlight Show More', 'body.is-mob #sres .sr-more', PHONE_SPOTLIGHT, 'wallpaper'],
  ['phone Spotlight completion', '.sg-rest', PHONE_FIELD, 'wallpaper'],
  ['phone Spotlight completion hint', '.sg-hint', PHONE_FIELD, 'wallpaper'],
  ['phone Spotlight clear button', '#spot-clear', PHONE_FIELD, 'wallpaper', [false, true], 3],
  ['Spotlight query', '#sin', SPOTLIGHT, 'wallpaper'],
  ['Spotlight Cancel', '#spot-cancel', SPOTLIGHT, 'wallpaper'],
  ['Spotlight placeholder', '#sin::placeholder', SPOTLIGHT, 'wallpaper'],
  ['Spotlight search icon', '.spot-icon', SPOTLIGHT, 'wallpaper', [false, true], 3],
  ['phone Spotlight search icon', '.spot-icon', PHONE_FIELD, 'wallpaper', [false, true], 3],
  ['first-run show-password icon', '.setup-reveal', SETUP, 'wallpaper', [false, true], 3],
  ['badge list value', '.badge-pop', ['.badge-pop'], 'wallpaper'],
  ['badge list name', '.badge-pop-name', ['.badge-pop'], 'wallpaper'],
  /* Light only. The dark title also relies on its text shadow. */
  ['folder title, desktop', '.folder-title-desktop', ['.folder-overlay'], 'wallpaper', [true]],
  [
    'folder title, phone',
    { tone: '.folder-title-mobile' },
    ['body.is-mob .folder-overlay-mobile[open]::before'],
    'wallpaper',
  ],
  [
    'folder app name, phone',
    { tone: '.dyn-fold-inner-label' },
    [
      'body.is-mob .folder-overlay-mobile[open]::before',
      'html:not([data-transparency="reduce"]) .folder-overlay-mobile .dyn-box-mob.glass-surface::after',
    ],
    'wallpaper',
  ],
];

for (const light of [false, true]) {
  test(`the dashboard's text clears 4.5 on its layers: ${light ? 'light' : 'dark'}`, () => {
    const resolve = resolver({ light, extra: [dashboard] });
    const failures = [];
    for (const [what, ink, layers, backdrop, themes = [false, true], min = 4.5] of DASHBOARD_TEXT) {
      if (!themes.includes(light)) continue;
      const bases = backdrop === 'wallpaper' ? WALLPAPERS : [rgbaOf(resolve, resolve(backdrop)).slice(0, 3)];
      for (const base of bases) {
        const surface = layers.reduce(
          (under, sel) =>
            layer(
              rgbaOf(resolve, paint(light, sel, 'background', true) || paint(light, sel, 'background-color')),
              filtered(light, sel, under, resolve),
            ),
          base,
        );
        const toned = ink.tone
          ? `.folder-overlay-mobile ${ink.tone}[data-tone="${toneForLuminances([luminance(toHex(surface))])}"]`
          : null;
        const inkSelector = toned ?? (Array.isArray(ink) ? ink[light ? 1 : 0] : ink);
        const inkColour = rgbaOf(resolve, paint(light, inkSelector, 'color'));
        const r = ratio(toHex(layer(inkColour, surface)), toHex(surface));
        if (r < min) failures.push(`${what} over ${toHex(base)}: ${r.toFixed(2)}, needs ${min}`);
      }
    }
    assert.deepEqual(failures, [], `Below the WCAG minimum:\n  ${failures.join('\n  ')}`);
  });
}

const REDUCE = 'html[data-transparency="reduce"]';

/** The last value a rule with exactly this selector list gives the property. */
function declared(selector, prop) {
  const re = new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*([^;]+)`);
  let value;
  for (const rule of rules(dashboard)) {
    if (rule.media || rule.selectors.join(', ') !== selector) continue;
    const m = re.exec(rule.body);
    if (m) value = m[1].trim();
  }
  assert.ok(value, `${selector} declares no ${prop}`);
  return value;
}

for (const light of [false, true]) {
  test(`reduced transparency inks the solid glass for its fill: ${light ? 'light' : 'dark'}`, () => {
    const resolve = resolver({ light, extra: [dashboard] });
    const reduce = light ? `${REDUCE}[data-theme="light"]` : REDUCE;
    const colour = value => rgbaOf(resolve, value);
    const fill = name => colour(declared(light && name === '--glass-clear' ? reduce : REDUCE, name));
    const pill = colour(declared(`${reduce} #mob-search-pill`, '--pill-ink'));
    const pillVar = /var\((--[\w-]+)\)/.exec(
      rules(dashboard)
        .find(r => r.selectors.join(', ') === '#mob-search-pill' && /(?:^|[;{\s])background\s*:/.test(r.body))
        .body.match(/(?:^|[;{\s])background\s*:\s*([^;]+)/)[1],
    )[1];
    const solid = name => {
      const v = declared(REDUCE, name);
      const link = /^var\((--[\w-]+)\)$/.exec(v);
      return link ? fill(link[1]) : colour(v);
    };
    /* Dark: the reduce rule unsets the tone's ring and ink, so the .dot fallback draws it. */
    const dot = light
      ? colour(declared(`${reduce} #dots`, '--dots-ring'))
      : colour(/var\(--dots-ink,(var\(--[\w-]+\))\)/.exec(declared('.dot', 'border'))[1]);
    const cases = [
      ['search pill label', pill, solid(pillVar), 4.5],
      ['page dot', dot, fill('--glass-clear'), 3],
      ['empty dashboard button, light tone', colour(resolve.raw('--label-color')), fill('--glass-fill-dark'), 4.5],
      ['empty dashboard button, dark tone', colour(resolve.raw('--label-color-dark')), fill('--glass-fill-light'), 4.5],
    ];
    const failures = [];
    for (const [what, inkColour, fillColour, min] of cases) {
      for (const base of WALLPAPERS) {
        const surface = layer(fillColour, base);
        const r = ratio(toHex(layer(inkColour, surface)), toHex(surface));
        if (r < min) failures.push(`${what} over ${toHex(base)}: ${r.toFixed(2)}, needs ${min}`);
      }
    }
    assert.deepEqual(failures, [], `Below the WCAG minimum:\n  ${failures.join('\n  ')}`);
  });
}

test('the empty dashboard button fill follows its tone, not the theme', () => {
  const cases = [
    ['light tone over black', '.empty-state-btn', '--label-color', [0, 0, 0]],
    ['dark tone over white', '.empty-state-btn[data-tone="dark"]', '--label-color-dark', [255, 255, 255]],
  ];
  for (const lightTheme of [false, true]) {
    const resolve = resolver({ light: lightTheme, extra: [dashboard] });
    const colour = value => rgbaOf(resolve, value);
    for (const [what, selector, inkName, base] of cases) {
      const fill = colour(paint(lightTheme, selector, 'background'));
      const surface = layer(fill, base);
      const r = ratio(toHex(layer(colour(resolve.raw(inkName)), surface)), toHex(surface));
      assert.ok(r >= 4.5, `${what}, ${lightTheme ? 'light' : 'dark'} theme: ${r.toFixed(2)}`);
    }
  }
});

test('increased contrast makes the Settings glass controls solid', () => {
  for (const light of [false, true]) {
    const resolve = resolver({ raised: true, light });
    for (const name of ['--glass-bg', '--glass-control', '--glass-fill-dark', '--glass-fill-light'])
      assert.equal(resolve.raw(name), resolve.raw('--cp'), `${name}, ${light ? 'light' : 'dark'}`);
  }
});

test('a stale badge keeps its count at full contrast', () => {
  const stale = rules(dashboard).filter(r => !r.media && r.selectors.includes('.badge.stale'));
  assert.ok(stale.length, '.badge.stale is not declared');
  for (const rule of stale) assert.doesNotMatch(rule.body, /(^|[;\s])(opacity|filter)\s*:/);
});

/* ── Settings text on translucent layers ──────────────────────────────────── */

/* [what, ink, layers from the bottom up]. The first layer is opaque. */
const ADMIN_LAYERED = [
  ['a placeholder in a field on the pane', '--dm-strong', ['--pane', '--btn-fill']],
  ['a placeholder in a field on a card', '--dm-strong', ['--cp', '--btn-fill']],
  ['the sign-in and set-password explanation', '--dm-strong', ['--pane', '--scrim-strong', '--glass-bg']],
  ['the sign-in password placeholder', '--dm-strong', ['--pane', '--scrim-strong', '--glass-bg', '--btn-fill']],
  ['the forgotten password link', '--ac2', ['--pane', '--scrim-strong', '--glass-bg']],
  ['the sidebar version', '--dm-strong', ['--sb']],
  ['the Retry label', '--tx', ['--cp', '--btn-fill']],
  ['the number of a set-up step', '--dm-strong', ['--cp', '--btn-fill']],
];

for (const light of [false, true]) {
  for (const raised of [false, true]) {
    const name = `${light ? 'light' : 'dark'}${raised ? ', increased contrast' : ''}`;
    test(`Settings text on translucent layers clears 4.5: ${name}`, () => {
      const resolve = resolver({ raised, light });
      const failures = [];
      for (const [what, ink, [base, ...layers]] of ADMIN_LAYERED) {
        const surface = layers.reduce(
          (under, token) => layer(rgbaOf(resolve, resolve.raw(token)), under),
          rgbaOf(resolve, resolve(base)).slice(0, 3),
        );
        const r = ratio(toHex(layer(rgbaOf(resolve, resolve.raw(ink)), surface)), toHex(surface));
        if (r < 4.5) failures.push(`${what}: ${ink} is ${r.toFixed(2)}, needs 4.5`);
      }
      assert.deepEqual(failures, [], `Below the WCAG minimum (${name}):\n  ${failures.join('\n  ')}`);
    });
  }
}

test('the measured Settings rules name the measured tokens', () => {
  const uses = [
    ['input::placeholder', 'color', 'var(--dm-strong)'],
    ['.login-sub', 'color', 'var(--dm-strong)'],
    ['.login-forgot', 'color', 'var(--ac2)'],
    ['.sb-ver', 'color', 'var(--dm-strong)'],
    ['.row.drow.is-hidden .rnm', 'color', 'var(--dm)'],
    ['.rhid', 'color', 'var(--dm)'],
    ['.load-fail', 'color', 'var(--dm)'],
    ['.ls-step-n', 'color', 'var(--dm-strong)'],
    ['.ls-step-n', 'background', 'var(--btn-fill)'],
    ['.load-fail .retry-btn', 'color', 'var(--tx)'],
    ['.load-fail .retry-btn', 'background', 'var(--btn-fill)'],
    ['.login-wrap', 'background', 'var(--glass-bg)'],
  ];
  for (const light of [false, true]) {
    for (const [selector, prop, want] of uses) {
      assert.equal(paint(light, selector, prop, false, admin), want, `${selector} ${prop}`);
    }
  }
});

/* ── nothing on the page goes unmeasured ─────────────────────────────────── */

const unthemed = selector => selector.replace(/^html\[data-theme="light"\]\s+/, '');
const themeOf = selector => (selector === unthemed(selector) ? 'dark' : 'light');

/* An ink set by a rule is measured per theme: a light-only entry says nothing
   about the dark rule. Media queries are read by hand; keyframes paint no text
   at rest. */
const AT_REST = rule => !rule.media || !/^@(?:media|keyframes)\b/.test(rule.media);

/* A literal ink is not a token, so no pair above can name it unless its rule
   is measured by selector. ['selector (theme)', why it is not measured]. */
const UNMEASURED_INK = [
  ['.sy-icon.about-ri (dark)', 'an icon on a filled tile, measured with the filled controls'],
  ['.dyn-mob-label (dark)', 'a tile name over the wallpaper; its tone is picked per wallpaper at run time'],
  ['.dyn-fold-label (dark)', 'a tile name over the wallpaper; its tone is picked per wallpaper at run time'],
];

const LITERAL_INK =
  /(?:^|[;{\s])color\s*:\s*(?:#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?|color-mix)\(|(?!var\b|inherit\b|currentcolor\b|transparent\b|unset\b|initial\b)[a-z]+\s*(?:!\s*important\s*)?(?:;|$))/i;

function literalInks() {
  const found = new Set();
  for (const src of [admin, dashboard]) {
    for (const rule of rules(src)) {
      if (!AT_REST(rule)) continue;
      for (const light of [false, true]) {
        const body = themed(rule.body, light);
        if (!LITERAL_INK.test(body)) continue;
        for (const s of rule.selectors) {
          const theme = body === rule.body ? themeOf(s) : light ? 'light' : 'dark';
          found.add(`${unthemed(s)} (${theme})`);
        }
      }
    }
  }
  return found;
}

test('the literal ink check reads every way of writing a colour', () => {
  for (const v of [
    '#fff',
    'rgba(255,255,255,.3)',
    'hsl(0 0% 100% / .3)',
    'gray',
    'white !important',
    'white!important;',
    'color-mix(in srgb,#fff 30%,transparent)',
  ]) {
    assert.match(`color:${v}`, LITERAL_INK, v);
  }
  for (const v of ['var(--dm)', 'inherit', 'currentColor', 'transparent', 'inherit !important'])
    assert.doesNotMatch(`color:${v};`, LITERAL_INK, v);
  assert.doesNotMatch('background-color:#fff', LITERAL_INK);
});

test('every literal text colour is measured or listed with its reason', () => {
  const measured = new Set(
    DASHBOARD_TEXT.flatMap(([, ink, , , themes = [false, true]]) =>
      themes.flatMap(light =>
        (ink.tone
          ? ['light', 'dark'].map(t => `.folder-overlay-mobile ${ink.tone}[data-tone="${t}"]`)
          : [Array.isArray(ink) ? ink[light ? 1 : 0] : ink]
        ).map(sel => `${unthemed(sel)} (${light ? 'light' : 'dark'})`),
      ),
    ),
  );
  const listed = new Set(UNMEASURED_INK.map(([s]) => s));
  const inks = literalInks();
  const unmeasured = [...inks].filter(s => !measured.has(s) && !listed.has(s));
  assert.deepEqual(unmeasured, [], 'add each to DASHBOARD_TEXT, or to UNMEASURED_INK with the reason');
  assert.deepEqual(
    [...listed].filter(s => !inks.has(s)),
    [],
    'UNMEASURED_INK names a rule with no literal colour; remove it',
  );
});

/* Opacity dims everything inside the element, ink included. A state the
   reader passes through (hover, press, drag, disabled, hidden) is not text at
   rest. */
const TRANSIENT = /:hover|:active|:disabled|disabled|aria-busy|dragging|drag-ghost/;
const withoutNot = selector => selector.replace(/:not\([^()]*\)/g, '');

/* The value that wins in the rule: the last opacity, a percentage read as a
   fraction. */
function opacityOf(body) {
  const all = [...body.matchAll(/(?:^|[;{\s])opacity\s*:\s*([\d.]+)(%?)/g)];
  if (!all.length) return null;
  const [, n, pct] = all[all.length - 1];
  return pct ? Number(n) / 100 : Number(n);
}

/* [selector, why it is not measured]. Text or a control dimmed at rest gets a
   grey token instead, which the pairs above measure. */
/** @type {[string, string][]} */
const UNMEASURED_DIM = [
  ['.row.drow.is-hidden .rico', 'the app icon of a hidden item; its name beside it keeps a measured grey'],
];

function dimmedRules() {
  const out = new Set();
  for (const src of [admin, dashboard]) {
    for (const rule of rules(src)) {
      if (!AT_REST(rule)) continue;
      const o = opacityOf(rule.body);
      if (o === null || o === 0 || o >= 1) continue;
      for (const s of rule.selectors) if (!TRANSIENT.test(withoutNot(s))) out.add(s);
    }
  }
  return out;
}

test('the opacity check reads the winning value and sees through :not()', () => {
  assert.equal(opacityOf('opacity:1;opacity:.4'), 0.4);
  assert.equal(opacityOf('opacity:45%'), 0.45);
  assert.equal(opacityOf('transition:opacity .2s'), null);
  assert.equal(TRANSIENT.test(withoutNot('.plant:not(:disabled)')), false);
  assert.equal(TRANSIENT.test(withoutNot('.btn:disabled')), true);
});

test('nothing is dimmed at rest unless listed with its reason', () => {
  const dimmed = dimmedRules();
  const known = new Set(UNMEASURED_DIM.map(([s]) => s));
  assert.deepEqual(
    [...dimmed].filter(s => !known.has(s)),
    [],
    'use a grey token instead, or add it to UNMEASURED_DIM with the reason',
  );
  assert.deepEqual(
    [...known].filter(s => !dimmed.has(s)),
    [],
    'a listed rule is no longer dimmed; remove it',
  );
});

/* A new pill brings its own fill and ink tokens. */
test('every chip fill Settings declares is measured as a tinted label', () => {
  const fills = new Set([...admin.matchAll(/(--chip-[\w-]+-bg)\s*:/g)].map(m => m[1]));
  const measured = new Set(TINTED.map(([, fill]) => fill));
  assert.ok(fills.size >= 1, 'no chip fills found');
  assert.deepEqual(
    [...fills].filter(f => !measured.has(f)),
    [],
    'add the pill to TINTED',
  );
});

/* The filled button's hover fill would sit under the Reorder button's accent text.
   Every header button is glass with a tinted label, Reorder included. */
test('the Reorder button keeps its plain text style in Reorder mode', () => {
  const list = fs.readFileSync(path.join(dir, '..', 'js', 'admin-list.js'), 'utf8');
  const body = list.match(/export function setReordering\([^)]*\) \{[\s\S]*?\n\}/)?.[0] ?? '';
  assert.ok(body, 'setReordering not found');
  assert.doesNotMatch(body, /btn-reorder[\s\S]*?toggle\('(?:bp|bg)'/);
  assert.match(admin, /\.sec-hdr-actions \.btn\.al-reorder\{color:var\(--ac\);/);
  assert.match(admin, /\.sec-hdr-actions \.btn\.bp:hover:not\(:disabled\)\{background:var\(--glass-control\)/);
});

test('tab bar labels stay readable over any page content', () => {
  for (const light of [false, true]) {
    const resolve = resolver({ light });
    const ink = rgbaOf(resolve, resolve.raw('--tx'));
    const fill = rgbaOf(resolve, resolve.raw('--bar-fill'));
    for (const base of [
      [0, 0, 0],
      [255, 255, 255],
    ]) {
      const surface = layer(fill, base);
      const r = ratio(toHex(layer(ink, surface)), toHex(surface));
      assert.ok(r >= 4.5, `${light ? 'light' : 'dark'} theme over ${toHex(base)}: ${r.toFixed(2)}`);
    }
  }
});
