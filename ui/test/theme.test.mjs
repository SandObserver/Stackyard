import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

register('./js-root-hooks.mjs', import.meta.url);
const { applyTheme, followsSystem, normaliseMode, resolveTheme, STYLE_KEY, THEME_KEY, THEME_MODES, themeColor } =
  await import('../js/theme.js');

const read = rel => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const preload = read('../js/admin-theme.js');
const adminHtml = read('../admin/index.html');
const adminCss = read('../css/admin.css');
const tokensCss = read('../css/tokens.css');

test('an unknown or missing mode falls back to the system', () => {
  for (const value of [null, undefined, '', 'sepia', 'System']) assert.equal(normaliseMode(value), 'system');
  for (const mode of THEME_MODES) assert.equal(normaliseMode(mode), mode);
});

test('an explicit mode ignores the device', () => {
  for (const prefersDark of [true, false]) {
    assert.equal(resolveTheme('light', prefersDark), 'light');
    assert.equal(resolveTheme('dark', prefersDark), 'dark');
  }
});

test('only the system mode follows the device', () => {
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
  assert.ok(followsSystem('system'));
  assert.ok(!followsSystem('light'));
  assert.ok(!followsSystem('dark'));
});

/* A value written by a later version, or by hand. Anything unrecognised has to
   land on a theme rather than leave the attribute unset, which paints the light
   markup with no light tokens. */
test('an unrecognised mode still resolves to a theme', () => {
  for (const prefersDark of [true, false]) {
    assert.ok(['light', 'dark'].includes(resolveTheme('sepia', prefersDark)));
  }
});

test('applying a theme writes the attribute and the chrome colour', () => {
  const meta = {
    content: '#0d1117',
    setAttribute(k, v) {
      this[k] = v;
    },
    getAttribute: () => null,
  };
  const root = {
    setAttribute(k, v) {
      this[k] = v;
    },
    toggleAttribute(k, on) {
      this[k] = on ? '' : undefined;
    },
  };
  const doc = { documentElement: root, querySelector: () => meta };
  applyTheme('light', /** @type {any} */ (doc), true);
  assert.equal(root['data-theme'], 'light');
  assert.equal(root['data-clear'], '');
  assert.equal(meta.content, themeColor('light'));
  applyTheme('dark', /** @type {any} */ (doc));
  assert.equal(root['data-theme'], 'dark');
  assert.equal(root['data-clear'], undefined);
  assert.equal(meta.content, themeColor('dark'));
});

/* The preload script cannot import the module, so it repeats what the module
   decides. The two drifting apart shows as a flash of the wrong theme, or as a
   stored choice the preload does not recognise. */
test('the preload script repeats the module exactly', () => {
  assert.ok(preload.includes(`'${THEME_KEY}'`), `admin-theme.js no longer uses the ${THEME_KEY} key`);
  assert.ok(preload.includes(`['${THEME_MODES.join("', '")}']`), 'admin-theme.js no longer lists the same modes');
  assert.ok(preload.includes("'(prefers-color-scheme: dark)'"));
  assert.ok(preload.includes("setAttribute('data-clear', '')"), 'admin-theme.js no longer marks the Clear mode');
  assert.ok(
    preload.includes(`localStorage.getItem('${STYLE_KEY}') === 'clear'`),
    `admin-theme.js no longer reads the ${STYLE_KEY} key`,
  );
  for (const theme of ['light', 'dark']) assert.ok(preload.includes(`'${themeColor(theme)}'`));
});

test('both themes opt out of browser recolouring', () => {
  const tokens = readFileSync(new URL('../css/tokens.css', import.meta.url), 'utf8');
  assert.match(tokens, /:root \{ color-scheme:dark only;/);
  assert.match(tokens, /html\[data-theme="light"\] \{ color-scheme:light only \}/);
});

test('each page names its own light chrome colour, matching its light background', () => {
  const dashboardCss = readFileSync(new URL('../css/dashboard.css', import.meta.url), 'utf8');
  const lightBase = /html\[data-theme="light"\] \{[^}]*--bg-base:\s*(#\w+)/.exec(dashboardCss)?.[1];
  const page = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
  assert.match(
    page('../index.html'),
    new RegExp(`<meta name="theme-color" content="#0d1117" data-light="${lightBase}">`),
  );
  assert.match(page('../admin/index.html'), /<meta name="theme-color" content="#0d1117" data-light="#FFFFFF">/);
  const meta = {
    content: '',
    setAttribute(k, v) {
      this[k] = v;
    },
    getAttribute: k => (k === 'data-light' ? lightBase : null),
  };
  const doc = { documentElement: { setAttribute() {}, toggleAttribute() {} }, querySelector: () => meta };
  applyTheme('light', /** @type {any} */ (doc));
  assert.equal(meta.content, lightBase);
  applyTheme('dark', /** @type {any} */ (doc));
  assert.equal(meta.content, '#0d1117');
});

test('the preload script is not a module', () => {
  assert.ok(!/\b(import|export)\b/.test(preload));
});

test('admin loads the preload script before its stylesheets', () => {
  const script = adminHtml.indexOf('/js/admin-theme.js');
  const stylesheet = adminHtml.indexOf('rel="stylesheet"');
  assert.ok(script > -1, 'admin/index.html does not load admin-theme.js');
  assert.ok(script < stylesheet);
  assert.ok(!/admin-theme\.js[^>]*\b(defer|async|type="module")/.test(adminHtml));
});

/* The script sets the chrome colour by finding the meta tag, so the tag has to
   be parsed already. */
test('the theme colour meta precedes the preload script', () => {
  assert.ok(adminHtml.indexOf('name="theme-color"') < adminHtml.indexOf('/js/admin-theme.js'));
});

test('the dashboard sets the theme before its stylesheets load', () => {
  const dashHtml = read('../index.html');
  const script = dashHtml.indexOf('/js/admin-theme.js');
  assert.ok(script > dashHtml.indexOf('name="theme-color"'));
  assert.ok(script < dashHtml.indexOf('/css/tokens.css'));
  assert.ok(!/admin-theme\.js[^>]*\b(defer|async|type="module")/.test(dashHtml));
});

test('both stylesheets select the light theme the same way', () => {
  for (const [name, src] of [
    ['admin.css', adminCss],
    ['tokens.css', tokensCss],
  ]) {
    assert.ok(src.includes('html[data-theme="light"]'), `${name} declares no light values`);
  }
});

/* The palette moves wholesale under increased contrast. A light hue without its
   partner would resolve to the dark theme's raised value. */
test('the light palette carries an increased-contrast partner for every hue', () => {
  const block = tokensCss.slice(tokensCss.indexOf('html[data-theme="light"] {'));
  const light = block.slice(0, block.indexOf('\n}'));
  const hues = [...light.matchAll(/--sy-([a-z]+\d?):\s*#/g)].map(m => m[1]);
  assert.ok(hues.length >= 18, `expected the twelve hues and six greys, found ${hues.length}`);
  for (const h of hues) assert.match(light, new RegExp(`--sy-${h}-hi:\\s*#`), `--sy-${h} has no -hi partner`);
});

test('a widget held dark in the light theme keeps the dark edge light', () => {
  const css = read('../css/dashboard.css');
  const at = css.indexOf('html[data-theme="light"] .mob-widget-card[data-appearance="dark"] {');
  assert.ok(at > -1, 'the forced-dark block is gone');
  const block = css.slice(at, css.indexOf('}', at));
  assert.match(block, /--card-edge-hi:rgba\(255,255,255,\.16\)/);
  assert.match(block, /--card-edge-lo:rgba\(255,255,255,\.05\)/);
});

test('this device can reduce transparency on its own, and the system can too', async () => {
  const { applyTransparency, readReduceTransparency, writeReduceTransparency, TRANSPARENCY_KEY } = await import(
    '../js/theme.js'
  );
  const items = new Map();
  const store = {
    getItem: k => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    removeItem: k => items.delete(k),
  };
  let attr = null;
  const doc = {
    documentElement: {
      setAttribute: (_, v) => {
        attr = v;
      },
      removeAttribute: () => {
        attr = null;
      },
    },
  };
  let system = false;
  const asked = [];
  globalThis.window = {
    matchMedia: q => {
      asked.push(q);
      return { matches: system };
    },
  };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.document = doc;
  writeReduceTransparency(true, store);
  assert.equal(items.get(TRANSPARENCY_KEY), 'reduce');
  assert.ok(readReduceTransparency(store));
  assert.equal(attr, 'reduce');
  writeReduceTransparency(false, store);
  assert.equal(attr, null);
  system = true;
  applyTransparency(doc);
  assert.equal(attr, 'reduce', 'the system setting is ignored');
  assert.ok(preload.includes(`matchMedia('${asked.at(-1)}')`), 'the boot script asks for other settings');
  assert.match(asked.at(-1), /prefers-contrast: more/);
});

test('the boot script and the module read the same transparency key', () => {
  assert.match(preload, /localStorage\.getItem\('sy-transparency'\) === 'reduce'/);
  assert.match(read('../js/theme.js'), /export const TRANSPARENCY_KEY = 'sy-transparency';/);
  assert.match(
    adminHtml,
    /<input type="checkbox" role="switch" id="dev-transparency" aria-labelledby="rl-dev-transparency">/,
  );
});

for (const setting of ['reduced-transparency', 'prefers-contrast: more'])
  test(`blocked storage does not hide the system setting: ${setting}`, async () => {
    const { runInNewContext } = await import('node:vm');
    const attrs = new Map();
    const context = {
      document: { documentElement: { setAttribute: (k, v) => attrs.set(k, v) }, querySelector: () => null },
      window: { matchMedia: q => ({ matches: q.includes(setting) }) },
    };
    Object.defineProperty(context, 'localStorage', {
      get() {
        throw new Error('SecurityError');
      },
    });
    runInNewContext(preload, context);
    assert.equal(attrs.get('data-transparency'), 'reduce');
  });

test('the transparency watcher applies the setting at once', async () => {
  const { watchTransparency } = await import('../js/theme.js');
  let attr = null;
  globalThis.document = {
    documentElement: {
      setAttribute: (_k, v) => {
        attr = v;
      },
      removeAttribute: () => {
        attr = null;
      },
    },
  };
  globalThis.window = { matchMedia: () => ({ matches: true, addEventListener() {} }) };
  globalThis.localStorage = { getItem: () => null };
  globalThis.addEventListener = () => {};
  watchTransparency();
  assert.equal(attr, 'reduce');
});

/* A native checkbox or radio is drawn in the system blue otherwise. Both themes
   and increased contrast redefine --accent on the root, so one declaration
   follows all of them. */
test('native controls take the accent colour on both pages', () => {
  const bare = tokensCss.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(bare, /(^|\n):root \{[^}]*accent-color:var\(--accent\)/);
  assert.doesNotMatch(adminCss, /accent-color/, 'one declaration in tokens.css covers Settings');
});

test('a theme change crossfades when the browser can', async () => {
  const { fadeTheme } = await import('../js/theme.js');
  const calls = [];
  const doc = { hidden: false, startViewTransition: fn => (calls.push('fade'), fn()) };
  fadeTheme(() => calls.push('apply'), /** @type {any} */ (doc));
  assert.deepEqual(calls, ['fade', 'apply']);
  delete doc.startViewTransition;
  fadeTheme(() => calls.push('apply'), /** @type {any} */ (doc));
  assert.deepEqual(calls, ['fade', 'apply', 'apply'], 'no view transition, no theme change');
});

test('a hidden page fades the latest theme change once it is seen', async () => {
  const { fadeTheme } = await import('../js/theme.js');
  const listeners = [];
  let fades = 0;
  const doc = {
    hidden: true,
    addEventListener: (type, fn) => listeners.push({ type, fn }),
    startViewTransition: fn => (fades++, fn()),
  };
  const applied = [];
  fadeTheme(() => applied.push('dark'), /** @type {any} */ (doc));
  fadeTheme(() => applied.push('light'), /** @type {any} */ (doc));
  assert.deepEqual(applied, []);
  assert.equal(listeners.length, 1, 'each hidden change added a listener');
  assert.equal(listeners[0].type, 'visibilitychange');
  doc.hidden = false;
  listeners[0].fn();
  assert.deepEqual(applied, ['light']);
  assert.equal(fades, 1);
});

test('Settings fades a theme change for as long as the dashboard', () => {
  const rule =
    /::view-transition-old\(root\),\s*::view-transition-new\(root\)\s*\{\s*animation-duration:\.3s;\s*animation-timing-function:ease\s*\}/;
  assert.match(adminCss, rule);
  assert.match(read('../css/dashboard.css'), rule);
});

const glass = await import('../js/theme.js');

/** A store that keeps what it is given. */
const memoryStore = () => {
  const m = new Map();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
};
const blurPx = s => Number(/blur\(([\d.]+)px\)/.exec(s)[1]);

test('Clear leaves the stylesheet glass untouched', () => {
  assert.equal(glass.glassVars(0, 'dark'), null);
});

test('from Clear to Tinted the Dock and pill only blur more, and the tiles stay', () => {
  for (const theme of ['light', 'dark']) {
    const at = l => glass.glassVars(l, theme);
    for (const [veil, blur, grows] of [
      ['--glass-veil-drawn', '--glass-blur-drawn', true],
      ['--glass-pill-veil', '--glass-pill-blur', true],
      ['--glass-tile-veil', '--glass-tile-blur', false],
      ['--clear-folder', '--clear-folder-blur', false],
    ]) {
      let last = -1;
      for (const l of [0.1, 0.5, 0.75, 1]) {
        const v = at(l);
        assert.equal(v[veil], undefined, `${veil} keeps the stylesheet veil at ${l}`);
        if (grows) assert.ok(blurPx(v[blur]) > last, `${blur} at ${l}`);
        else assert.equal(blurPx(v[blur]), 0.3, `${blur} at ${l}`);
        last = blurPx(v[blur]);
      }
    }
  }
});

test('the Dock, pill, tiles and folder panel match iOS over greys', () => {
  const css = read('../css/tokens.css') + read('../css/dashboard.css');
  const token = name => new RegExp(`${name}:\\s*([^;}]+)`).exec(css)?.[1].trim() ?? '';
  const lightRule =
    /html\[data-theme="light"\]:not\(\[data-clear\], \[data-transparency="reduce"\]\) \{([^}]*)\}/.exec(css)?.[1] ?? '';
  const inLight = name => new RegExp(`${name}:\\s*([^;}]+)`).exec(lightRule)?.[1].trim() ?? '';
  const through = (veil, lift, x) => {
    const [r, g, b, a] = (veil.match(/[\d.]+/g) ?? []).map(Number);
    return Math.min(255, lift * x * (1 - a) + (0.2126 * r + 0.7152 * g + 0.0722 * b) * a);
  };
  /* Measured on an iPhone over grey stripes, 2026-12-05. */
  const ios = {
    dark: x => 0.833 * x + 16.9,
    light: x => Math.min(255, 0.906 * x + 31.5),
    tile: x => 0.853 * x + 30,
    panel: x => Math.min(255, 0.951 * x + 32.2),
  };
  const cases = [
    [token('--glass-veil-drawn'), Number(token('--glass-brighten')), ios.dark],
    [token('--glass-pill-veil'), Number(token('--glass-brighten')), ios.dark],
    [inLight('--glass-veil-drawn'), Number(inLight('--glass-brighten')), ios.light],
    [inLight('--glass-pill-veil'), Number(inLight('--glass-brighten')), ios.light],
    [token('--glass-tile-veil'), 1, ios.tile],
    [token('--clear-folder'), 1, ios.tile],
    [token('--folder-panel-mobile'), Number(token('--folder-panel-lift')), ios.panel],
  ];
  for (const [veil, lift, want] of cases) {
    assert.ok(veil && lift, 'a glass token is missing');
    for (let x = 0; x <= 255; x += 17)
      assert.ok(
        Math.abs(through(veil, lift, x) - want(x)) <= 1.5,
        `${veil} x${lift} over ${x}: ${through(veil, lift, x)}`,
      );
  }
});

test('the Glass level is kept per device and read back clamped', () => {
  const store = memoryStore();
  assert.equal(glass.readGlass(store), 0);
  store.setItem(glass.GLASS_KEY, JSON.stringify({ level: 3 }));
  assert.equal(glass.readGlass(store), 1);
  store.setItem(glass.GLASS_KEY, 'not json');
  assert.equal(glass.readGlass(store), 0);
});

test('a Glass slider drag is caught by a mark within 5.3 per cent of the travel', () => {
  assert.deepEqual(glass.GLASS_MARKS, [0, 0.5, 1]);
  assert.equal(glass.glassLevel(0.46, true), 0.5);
  assert.equal(glass.glassLevel(0.54, true), 0.5);
  assert.equal(glass.glassLevel(0.44, true), 0.44);
  assert.equal(glass.glassLevel(0.97, true), 1);
  assert.equal(glass.glassLevel(0.03, true), 0);
});

test('an arrow key moves the Glass slider off a mark', () => {
  for (const v of [0.01, 0.49, 0.51, 0.99]) assert.equal(glass.glassLevel(v, false), v);
});

test('the first paint copies the stored Glass properties for the current theme', async () => {
  const { runInNewContext } = await import('node:vm');
  const firstPaint = (theme, transparency = null) => {
    const store = memoryStore();
    store.setItem(THEME_KEY, theme);
    if (transparency) store.setItem('sy-transparency', transparency);
    store.setItem(
      glass.GLASS_KEY,
      JSON.stringify({ level: 1, light: glass.glassVars(1, 'light'), dark: glass.glassVars(1, 'dark') }),
    );
    const attrs = new Map();
    const props = new Map();
    runInNewContext(preload, {
      localStorage: store,
      window: { matchMedia: () => ({ matches: false }) },
      document: {
        documentElement: {
          setAttribute: (k, v) => attrs.set(k, v),
          getAttribute: k => attrs.get(k) ?? null,
          style: { setProperty: (k, v) => props.set(k, v) },
        },
        querySelector: () => null,
      },
    });
    return Object.fromEntries(props);
  };
  assert.deepEqual(firstPaint('light'), glass.glassVars(1, 'light'));
  assert.deepEqual(firstPaint('dark'), glass.glassVars(1, 'dark'));
  assert.deepEqual(firstPaint('dark', 'reduce'), {});
});

test('the first paint sets only glass and folder properties from the stored copy', async () => {
  const { runInNewContext } = await import('node:vm');
  const store = memoryStore();
  store.setItem(THEME_KEY, 'dark');
  store.setItem(glass.GLASS_KEY, JSON.stringify({ level: 1, dark: { '--bg': 'red', '--glass-tile-veil': 'blue' } }));
  const props = new Map();
  runInNewContext(preload, {
    localStorage: store,
    window: { matchMedia: () => ({ matches: false }) },
    document: {
      documentElement: {
        setAttribute() {},
        getAttribute: () => 'dark',
        style: { setProperty: (k, v) => props.set(k, v) },
      },
      querySelector: () => null,
    },
  });
  assert.deepEqual(Object.fromEntries(props), { '--glass-tile-veil': 'blue' });
});

test('a stored Glass copy from another version is rewritten, a current one is left alone', () => {
  const store = memoryStore();
  let writes = 0;
  const set = store.setItem;
  store.setItem = (k, v) => {
    writes++;
    set(k, v);
  };
  glass.refreshGlassCopy(store);
  assert.equal(writes, 0, 'wrote a copy for Clear');
  set(glass.GLASS_KEY, JSON.stringify({ level: 0.5, light: { '--glass-old': 'x' }, dark: null }));
  glass.refreshGlassCopy(store);
  const fresh = JSON.parse(store.getItem(glass.GLASS_KEY));
  assert.deepEqual(fresh, { level: 0.5, light: glass.glassVars(0.5, 'light'), dark: glass.glassVars(0.5, 'dark') });
  glass.refreshGlassCopy(store);
  assert.equal(writes, 1, 'rewrote a current copy');
});

test('a Glass preview shows a level without storing it', () => {
  const props = new Map();
  const doc = {
    documentElement: {
      getAttribute: k => (k === 'data-theme' ? 'dark' : null),
      style: {
        setProperty: (k, v) => props.set(k, v),
        removeProperty: k => props.delete(k),
        getPropertyValue: k => props.get(k) ?? '',
      },
    },
    defaultView: null,
  };
  const store = memoryStore();
  glass.applyGlass(doc, store, 1);
  assert.equal(props.get('--glass-bar-veil'), glass.glassVars(1, 'dark')['--glass-bar-veil']);
  assert.equal(store.getItem(glass.GLASS_KEY), null);
});

test('applying the Glass level again writes nothing and announces nothing', () => {
  const props = new Map();
  let writes = 0;
  let events = 0;
  const doc = {
    documentElement: {
      getAttribute: k => (k === 'data-theme' ? 'dark' : null),
      style: {
        setProperty: (k, v) => {
          writes++;
          props.set(k, v);
        },
        removeProperty: k => {
          writes++;
          props.delete(k);
        },
        getPropertyValue: k => props.get(k) ?? '',
      },
    },
    defaultView: { dispatchEvent: () => events++ },
  };
  const store = memoryStore();
  glass.applyGlass(doc, store, 1);
  assert.equal(events, 1);
  const first = writes;
  glass.applyGlass(doc, store, 1);
  assert.equal(writes, first, 'rewrote unchanged values');
  assert.equal(events, 1, 'announced an unchanged look');
  glass.applyGlass(doc, store, 0);
  assert.equal(props.size, 0);
  assert.equal(events, 2);
  glass.applyGlass(doc, store, 0);
  assert.equal(events, 2, 'announced Clear twice');
});

test('Settings stores the Glass level when the slider is let go, not on every step', () => {
  const src = read('../js/admin-settings-controls.js');
  const onInput = /glass\.addEventListener\('input', \(\) => \{([\s\S]*?)\n {4}\}\);/.exec(src)?.[1] ?? '';
  assert.ok(onInput.includes('applyGlass('), 'the drag no longer previews');
  assert.ok(!onInput.includes('writeGlass('), 'the drag stores every step');
  assert.match(src, /glass\.addEventListener\('change', \(\) => \{[^}]*writeGlass\(/);
});

test('the Glass snap marks take the system text colour in forced colours', () => {
  const forced = read('../css/admin.css').match(/@media \(forced-colors: ?active\)\{[^@]*/g) ?? [];
  assert.ok(forced.some(b => /\.glass-marks::after\{--range-mark:CanvasText\}/.test(b)));
});

test('the Glass table starts from the stylesheet glass at Clear', () => {
  const css = read('../css/tokens.css') + read('../css/dashboard.css');
  const admin = read('../css/admin.css');
  const lightAdmin = admin.slice(admin.indexOf('html[data-theme="light"] {'));
  const nums = s => (s.match(/[\d.]+/g) ?? []).map(Number);
  const blurOf = s => Number(/([\d.]+)px/.exec(s)?.[1] ?? 0);
  for (const theme of ['light', 'dark']) {
    const clear = glass.glassVars(1e-9, theme);
    const token = name =>
      new RegExp(`${name}:\\s*([^;}]+)`)
        .exec(!name.startsWith('--bar-') ? css : theme === 'light' && name === '--bar-fill' ? lightAdmin : admin)?.[1]
        .trim() ?? '';
    for (const [veil, veilToken, blur, blurToken] of [
      ['--glass-veil-drawn', null, '--glass-blur-drawn', '--glass-blur-drawn'],
      ['--glass-tile-veil', null, '--glass-tile-blur', '--glass-tile-blur'],
      ['--glass-pill-veil', null, '--glass-pill-blur', '--glass-pill-blur'],
      ['--glass-bar-veil', '--bar-fill', '--glass-bar-blur', '--bar-blur'],
      ['--folder-panel-mobile', null, '--folder-panel-blur', '--folder-panel-blur'],
    ]) {
      assert.ok(Math.abs(blurOf(clear[blur]) - blurOf(token(blurToken))) < 0.01, `${theme} ${blur}`);
      if (!veilToken) {
        assert.equal(clear[veil], undefined, `${theme} ${veil} stays the stylesheet's`);
        continue;
      }
      const want = nums(token(veilToken));
      assert.equal(want.length, 4, `${veilToken} is a colour with alpha`);
      nums(clear[veil]).forEach((n, i) => assert.ok(Math.abs(n - want[i]) < 0.01, `${theme} ${veil}: ${clear[veil]}`));
    }
  }
});

test('Settings gives the Glass slider the marks the drag snaps to', () => {
  const src = read('../js/admin-settings-controls.js');
  assert.match(src, /glass\.dataset\.marks = GLASS_MARKS\.join\(','\)/);
  const marks = /\.glass-marks::after\{[^}]*\}/.exec(read('../css/admin.css'))?.[0] ?? '';
  assert.equal((marks.match(/radial-gradient/g) ?? []).length, glass.GLASS_MARKS.length, 'one CSS dot per mark');
});

test('a disabled Glass slider dims as one layer, so the marks stay under the thumb', () => {
  const css = read('../css/admin.css');
  assert.match(css, /\.glass-marks:has\(> \.adm-range:disabled\)\{[^}]*opacity:\.45/);
  assert.doesNotMatch(css, /\.glass-marks:has\(> \.adm-range:disabled\) > \*/);
  assert.match(css, /\.glass-marks > \.adm-range:disabled\{opacity:1\}/, 'iOS fades a disabled input on its own');
});

test('Reduce Transparency keeps its solid surfaces whatever the Glass level', () => {
  const props = new Map();
  const attrs = new Map([
    ['data-theme', 'dark'],
    ['data-transparency', 'reduce'],
  ]);
  const doc = {
    documentElement: {
      getAttribute: k => attrs.get(k) ?? null,
      style: {
        setProperty: (k, v) => props.set(k, v),
        removeProperty: k => props.delete(k),
        getPropertyValue: k => props.get(k) ?? '',
      },
    },
    defaultView: null,
  };
  const store = memoryStore();
  store.setItem(glass.GLASS_KEY, JSON.stringify({ level: 1 }));
  glass.applyGlass(doc, store);
  assert.equal(props.size, 0);
  attrs.delete('data-transparency');
  glass.applyGlass(doc, store);
  assert.ok(props.has('--glass-bar-veil') && props.has('--folder-panel-blur'));
});

test('from the middle to Tinted every surface only moves toward its Tinted look', () => {
  const parse = s => {
    const [r, g, b, a] = s.match(/[\d.]+/g).map(Number);
    return { rgb: [r, g, b], a };
  };
  for (const theme of ['light', 'dark']) {
    const end = glass.glassVars(1, theme);
    for (const key of Object.keys(end).filter(k => !/blur/.test(k))) {
      for (const bg of [0, 255]) {
        const over = s => {
          const { rgb, a } = parse(s);
          return rgb.map(c => c * a + bg * (1 - a));
        };
        const target = over(end[key]);
        let last = Infinity;
        for (let l = 0.5; l <= 1.0001; l += 0.05) {
          const d = Math.hypot(...over(glass.glassVars(l, theme)[key]).map((c, i) => c - target[i]));
          assert.ok(
            d <= last + 0.5,
            `${theme} ${key} over ${bg} at ${l.toFixed(2)}: ${d.toFixed(1)} after ${last.toFixed(1)}`,
          );
          last = d;
        }
      }
    }
  }
});
