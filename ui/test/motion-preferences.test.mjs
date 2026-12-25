/* Both pages honour reduced motion, reduced transparency and increased
   contrast. A preference honoured on one page and not the other appears to work
   until you open the other one.

   The general rules live in tokens.css, which both pages load. Contrast cannot
   live there: each page's block overrides tokens its own stylesheet defines. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fakeFetch, installDom, pageBody } from './fake-dom.mjs';

register('./js-root-hooks.mjs', import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

const tokens = read('css/tokens.css');
const dashboard = read('css/dashboard.css');
const admin = read('css/admin.css');

/* Which stylesheets each page actually loads, read from the markup rather than
   assumed, since that is what decides whether a rule reaches a page. */
function stylesheetsOf(page) {
  return [...read(page).matchAll(/href="\/css\/([a-z-]+\.css)/g)].map(m => m[1]);
}

/* The contrast block that raises the colour tokens, not one that only adds marks. */
const RAISED = '@media (prefers-contrast: more) {\n  :root';

test('both pages load tokens.css', () => {
  /* The whole approach rests on this. */
  for (const page of ['index.html', 'admin/index.html']) {
    assert.ok(stylesheetsOf(page).includes('tokens.css'), `${page} does not load tokens.css`);
  }
});

test('only the dashboard loads dashboard.css', () => {
  assert.ok(
    !stylesheetsOf('admin/index.html').includes('dashboard.css'),
    'if Admin loaded it, none of this would have been necessary',
  );
});

/* ── every page honours motion and transparency ───────────────────────────── */

test('reduced motion is handled in the shared stylesheet', () => {
  assert.match(tokens, /@media \(prefers-reduced-motion: reduce\)/);
});

/* Safari does not report the system setting, so each device also has its own
   switch. The boot script turns either into one attribute. */
test('reduced transparency is handled in the shared stylesheet', () => {
  assert.match(tokens, /:where\(html\[data-transparency="reduce"\] \*\) \{ backdrop-filter: none !important; \}/);
  const boot = read('js/admin-theme.js');
  assert.match(
    boot,
    /reduce = localStorage\.getItem\('sy-transparency'\) === 'reduce';[\s\S]*reduce = reduce \|\| window\.matchMedia\('\(prefers-reduced-transparency: reduce\), \(prefers-contrast: more\)'\)\.matches;/,
  );
  assert.match(boot, /setAttribute\('data-transparency', 'reduce'\)/);
});

/* Reduced motion asks for less movement, not for no change. A fade is not
   movement, so it keeps its timing; a slide, scale or resize jumps. */
test('reduced motion keeps fades and drops movement', () => {
  const block = tokens.slice(tokens.indexOf('@media (prefers-reduced-motion'));
  const rule = block.slice(0, block.indexOf('}'));
  const props = /transition-property: ([^;!]+) !important/.exec(rule);
  assert.ok(props, 'the transition allowlist is gone');
  const list = props[1].split(',').map(p => p.trim());
  for (const keep of ['opacity', 'color', 'background-color'])
    assert.ok(list.includes(keep), `${keep} no longer fades`);
  for (const drop of [
    'all',
    'transform',
    'translate',
    'scale',
    'rotate',
    'width',
    'height',
    'inset',
    'top',
    'left',
    'clip-path',
    'filter',
  ]) {
    assert.ok(!list.includes(drop), `${drop} still animates under reduced motion`);
  }
  assert.doesNotMatch(rule, /transition-duration/, 'a duration override cuts the fades as well');
  /* Not zero. A duration of exactly 0 skips the animationend event. */
  assert.match(rule, /animation-duration: \.01ms !important/);
  assert.doesNotMatch(rule, /duration: 0s/);
});

/* With the property dropped, transitionend never fires for it. Every listener
   needs a fallback or must not depend on the event. */
test('code that waits on transitionend has a way out under reduced motion', () => {
  const dir = path.join(root, 'js');
  const waiters = fs
    .readdirSync(dir)
    .filter(f => f.endsWith('.js'))
    .filter(f => /'transitionend'/.test(read(`js/${f}`)));
  assert.deepEqual(
    waiters.sort(),
    ['admin-drag.js', 'admin-shared.js', 'listbox.js'],
    'a new transitionend listener needs a fallback',
  );
  assert.match(read('js/admin-shared.js'), /timer = setTimeout\(end, \d+\)/);
  assert.match(read('js/admin-drag.js'), /timer = setTimeout\(done, \d+\)/);
  assert.match(read('js/listbox.js'), /timer = setTimeout\(\(\) => hide\(\), \d+\)/);
  assert.match(
    dashboard.slice(dashboard.indexOf('@media (prefers-reduced-motion')),
    /#pages \{ transition: none !important; \}/,
  );
});

test('a page turn drops will-change once the move is over, unless a drag holds it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dom = installDom({ markup: pageBody('index.html') });
  const { createDashboardState } = await import('../js/dashboard-state.js');
  const { createPager } = await import('../js/dashboard-pager.js');
  const { PAGE_TURN_MS } = await import('../js/dashboard-logic.js');
  const strip = dom.document.getElementById('pages');
  strip.innerHTML = '<div></div><div></div>';
  const dash = createDashboardState();
  dash.totalPages = 2;
  const { goTo } = createPager(dash);
  goTo(1, false);
  assert.equal(strip.style.willChange, 'transform');
  t.mock.timers.tick(PAGE_TURN_MS + 50);
  assert.equal(strip.style.willChange, 'auto', 'will-change would stay on');
  goTo(0, false);
  t.mock.timers.tick(PAGE_TURN_MS);
  goTo(1, false);
  t.mock.timers.tick(PAGE_TURN_MS);
  assert.equal(strip.style.willChange, 'transform', 'an earlier turn ended the later one early');
  strip.classList.add('dragging');
  t.mock.timers.tick(100);
  assert.equal(strip.style.willChange, 'transform', 'a drag lost its layer');
  dom.restore();
});

test('reduced motion keeps the wallpaper crossfade', () => {
  const motion = dashboard.slice(dashboard.indexOf('@media (prefers-reduced-motion'));
  assert.match(motion, /html:is\(\.wall-in, \.wall-swap\) \.glass-canvas \{ animation-duration:\.4s !important; \}/);
  const block = tokens.slice(tokens.indexOf('@media (prefers-reduced-motion'));
  assert.match(
    block,
    /html\.wall-in::before, html\.wall-swap::after \{ animation-duration:\.4s !important; \}/,
    'Settings loses its wallpaper fade',
  );
});

test('reduced motion keeps every keyframe fade at its own duration', () => {
  assert.match(admin, /\.dlg-box\[open\]::backdrop\{animation-duration:\.18s!important\}/);
  assert.match(admin, /\.dlg-box\.closing::backdrop\{animation-duration:\.12s!important\}/);
  assert.match(
    admin,
    /\.swapping > :not\(\.add-new-card,:has\(> \.segr\)\)\{animation-name:swap-in;animation-duration:var\(--t-reveal\)!important\}/,
  );
  assert.match(
    admin,
    /::after\{animation:boot-show \.3s ease 1s forwards,boot-breathe [^;]+;animation-duration:\.3s,1\.6s!important;animation-iteration-count:1,infinite!important;/,
  );
  const motion = dashboard.slice(dashboard.indexOf('@media (prefers-reduced-motion'));
  assert.match(
    motion,
    /body::before \{ animation:boot-show \.3s ease 1s forwards, boot-breathe [^;]+; animation-duration:\.3s, 1\.6s !important; animation-iteration-count:1, infinite !important;/,
  );
});

test('reduced motion keeps the theme crossfade and fades a new badge', async () => {
  const api = { a: { value: 1 } };
  const dom = installDom({
    markup: pageBody('index.html'),
    reduceMotion: true,
    fetch: fakeFetch({ '/api/badges': () => api }),
  });
  const { createDashboardState } = await import('../js/dashboard-state.js');
  const { createBadges } = await import('../js/dashboard-badges.js');
  const { wireThemeChanges } = await import('../js/dashboard-theme.js');
  const { THEME_KEY } = await import('../js/theme.js');
  let views = 0;
  dom.document.startViewTransition = fn => {
    views++;
    fn();
  };
  wireThemeChanges({ refreshBadges() {}, applyBg() {}, retone() {}, prepare: async () => {} });
  dom.window.dispatchEvent({ type: 'storage', key: THEME_KEY });
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.equal(views, 1, 'reduced motion lost the theme crossfade');
  const dash = createDashboardState();
  dash.items = [{ id: 'a', type: 'app', label: 'A', monitoring: { activity: { enabled: true } } }];
  const badges = createBadges(dash);
  const tile = dom.document.createElement('a');
  const badge = dom.document.createElement('div');
  tile.appendChild(badge);
  dom.document.body.appendChild(tile);
  const anims = [];
  badge.animate = (frames, opts) => {
    anims.push({ frames, opts });
    return { cancel() {}, onfinish: null };
  };
  badges.breg('a', badge);
  api.a.value = 0;
  await badges.pollBadges();
  await badges.pollBadges();
  api.a.value = 2;
  await badges.pollBadges();
  assert.deepEqual(anims.at(-1)?.frames, [{ opacity: 0 }, { opacity: 1 }], 'a new badge must still fade in');
  assert.equal(anims.at(-1).opts.duration, 150);
  dom.restore();
});

test('every page ends up honouring all three preferences', () => {
  const forPage = page => {
    const sheets = stylesheetsOf(page)
      .map(f => read(`css/${f}`))
      .join('\n');
    return {
      motion: /@media \(prefers-reduced-motion: reduce\)/.test(sheets),
      transparency: /html\[data-transparency="reduce"\]/.test(sheets),
      contrast: /@media \(prefers-contrast: more\)/.test(sheets),
    };
  };
  for (const page of ['index.html', 'admin/index.html']) {
    assert.deepEqual(
      forPage(page),
      { motion: true, transparency: true, contrast: true },
      `${page} does not honour every preference`,
    );
  }
});

/* ── the split is clean ───────────────────────────────────────────────────── */

/* Rules naming dashboard elements would be inert on Admin, so they stay where
   they mean something. */
test('the shared stylesheet holds no page-specific selectors', () => {
  const blocks = tokens.slice(tokens.indexOf('@media (prefers-reduced-motion'));
  for (const sel of ['#pages', '.icon:hover', '.dot', '.ilabel', '.widget']) {
    assert.ok(!blocks.includes(sel), `${sel} means nothing outside the dashboard`);
  }
});

test('the dashboard keeps its own selectors and token overrides', () => {
  const motion = dashboard.slice(dashboard.indexOf('@media (prefers-reduced-motion'));
  assert.match(motion.slice(0, 300), /#pages/);
  const transparency = dashboard.slice(dashboard.indexOf('html[data-transparency="reduce"] {'));
  assert.match(transparency.slice(0, 200), /--glass-clear:#2C2C2E/);
});

/* The general rules are in one place, so no page can drift from another. */
test('the universal rules are not duplicated', () => {
  const universal = /\*, \*::before, \*::after \{/;
  const motionBlock = css => {
    const at = css.indexOf('@media (prefers-reduced-motion');
    return at === -1 ? '' : css.slice(at, css.indexOf('\n}', at));
  };
  assert.match(motionBlock(tokens), universal);
  assert.doesNotMatch(motionBlock(dashboard), universal, 'a second copy would drift');
  assert.doesNotMatch(motionBlock(admin), universal);
});

/* ── admin contrast ───────────────────────────────────────────────────────── */

test('admin raises its own tokens for increased contrast', () => {
  const block = admin.slice(admin.indexOf(RAISED));
  for (const token of ['--dm', '--bd', '--tx']) {
    assert.ok(block.slice(0, block.indexOf('\n  }')).includes(`${token}:`), `${token} is not raised`);
  }
});

/* Measured against the page's own background rather than chosen by eye. WCAG
   asks 4.5 for body text and 3.0 for a UI border. */
test('the raised colours meet the contrast they are raised for', () => {
  const lin = c => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const lum = hex => {
    const n = parseInt(hex.slice(1), 16);
    return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  /* Tokens point at other tokens now, so measuring means resolving the chain the
     browser would. Declarations outside a contrast block are the base; those
     inside it, from either file, are layered on top; then var() is followed to a
     hex. This is what the page actually computes in increased-contrast mode. */
  const contrastBlock = src => {
    const i = src.indexOf(RAISED);
    return i === -1 ? '' : src.slice(i, src.indexOf('\n}', i));
  };
  const declarations = src => {
    const out = new Map();
    for (const m of src.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) out.set(m[1], m[2].trim());
    return out;
  };
  const withoutContrast = src => src.replace(/@media \(prefers-contrast: more\)[\s\S]*?\n}/g, '');

  const map = new Map([
    ...declarations(withoutContrast(tokens)),
    ...declarations(withoutContrast(admin)),
    ...declarations(contrastBlock(tokens)),
    ...declarations(contrastBlock(admin)),
  ]);
  const resolve = (name, seen = new Set()) => {
    if (seen.has(name)) return null;
    seen.add(name);
    const v = map.get(name);
    if (!v) return null;
    if (/^#[0-9a-f]{6}$/i.test(v)) return v;
    const ref = /^var\(\s*(--[\w-]+)/.exec(v);
    return ref ? resolve(ref[1], seen) : null;
  };

  const pane = resolve('--pane');
  assert.ok(pane, 'the panel background does not resolve to a hex');
  for (const [token, min, what] of [
    ['--dm', 4.5, 'body text'],
    ['--bd', 3, 'a UI border'],
  ]) {
    const value = resolve(token);
    assert.ok(value, `${token} does not resolve to a hex`);
    const got = ratio(value, pane);
    assert.ok(got >= min, `${token} is ${got.toFixed(2)} against ${pane}, below the ${min} for ${what}`);
  }
});

/* The custom controls draw their own focus ring, so a generic rule would miss
   exactly the ones a keyboard user relies on. */
test('increased contrast widens every focus ring, including the custom ones', () => {
  const block = admin.slice(admin.indexOf(RAISED));
  for (const sel of ['button:focus-visible', '.tog input:focus-visible+.tr', '.row-dd-list li:focus-visible']) {
    assert.ok(block.includes(sel), `${sel} keeps a thin ring in high contrast`);
  }
  assert.match(block, /outline-width:3px/);
});

/* ── The boot veil says something is happening ────────────────────────────── */

/* boot() makes five sequential round trips behind an opaque rectangle. An empty
   rectangle for the whole of it reads as hung rather than as loading. */

const dashCss = read('css/dashboard.css');
const bootRule = dashCss.slice(dashCss.indexOf('body::before {'), dashCss.indexOf('body.ready::before'));

test('the indicator is held back so a fast boot stays clean', () => {
  const delay = bootRule.match(/boot-show [\d.]+s ease ([\d.]+)s/);
  assert.ok(delay, 'the reveal is not delayed');
  assert.ok(Number(delay[1]) >= 1, `revealed after ${delay[1]}s, which a normal boot would show`);
});

/* The catalogue is loaded by the boot this covers, so there is no sentence to
   show. See the API-down screen, which had the same problem. */
test('the indicator carries no words', () => {
  assert.match(bootRule, /content:''/);
  assert.doesNotMatch(bootRule, /data-i18n/);
});

test('it is hidden once the page is ready', () => {
  assert.match(dashCss, /body\.ready::before \{[^}]*opacity:0/);
});

test('reduced motion keeps the indicator but drops the spin', () => {
  const at = dashCss.indexOf('@media (prefers-reduced-motion: reduce)');
  const block = dashCss.slice(at, dashCss.indexOf('}\n', dashCss.indexOf('body::before', at)));
  assert.match(block, /body::before/, 'the indicator spins for someone who asked it not to');
  assert.doesNotMatch(block, /boot-wait/, 'the spin survives reduced motion');
  assert.match(block, /boot-show/, 'the indicator disappears entirely under reduced motion');
  assert.match(block, /boot-breathe [^;]*infinite/, 'a still ring looks stuck');
  assert.match(read('css/tokens.css'), /@keyframes boot-breathe \{ from \{ opacity:1 \} to \{ opacity:\.35 \} \}/);
});

test('the Save fill and its label change together', () => {
  const base = admin.match(/\n\.btn\{[^}]*transition:([^;}]*)/);
  assert.match(base[1], /^background /, 'the first duration of .sv-btn no longer belongs to the fill');
  assert.match(admin, /\n\.sv-btn\{[^}]*transition-duration:0s,/, 'the label is unreadable while the fill fades');
  assert.match(admin, /@media \(prefers-reduced-motion: reduce\)\{\.sv-btn\{transition-duration:0s\}/);
});
