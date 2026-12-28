import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';

register('./js-root-hooks.mjs', import.meta.url);

const { backgroundFor, applyBackground, BACKDROP, defaultWallpaperUrl, usesDefaultWallpaper } = await import(
  '../js/background.js'
);

const stubRoot = () => {
  const set = {};
  return { set, style: { setProperty: (k, v) => (set[k] = v) } };
};

test('a colour fills the page and needs no dimming', () => {
  const b = backgroundFor({ type: 'color', color: '#123456' });
  assert.equal(b.color, '#123456');
  assert.equal(b.image, 'none');
  assert.equal(b.brightness, '1');
  assert.equal(b.url, null, 'nothing to sample');
});

/* The allowlist checks a colour's shape, not its contents, so `rgb(0 0 0 / bad)`
   still passes and CSS ignores it. An unusable value must change nothing, never
   paint what is left after the bad characters are deleted. */
test('a malformed colour falls back instead of being repaired', () => {
  const bad = [
    'red; background-image: url(https://evil.example/)',
    'url(https://evil.example/)',
    'expression(alert(1))',
    'var(--x)',
    "a'b",
    '#xyz',
    '!!',
  ];
  for (const c of bad) assert.equal(backgroundFor({ type: 'color', color: c }).color, BACKDROP, c);
});

test('a url wallpaper sits on the backdrop and carries what the sampler needs', () => {
  const b = backgroundFor({ type: 'url', url: 'https://x.test/a.jpg', brightness: 0.4, fit: 'fit' });
  assert.equal(b.color, BACKDROP);
  assert.equal(b.image, "url('https://x.test/a.jpg')");
  assert.equal(b.brightness, '0.4');
  assert.equal(b.size, 'contain');
  assert.equal(b.fit, 'fit');
  assert.equal(b.url, 'https://x.test/a.jpg');
});

test('a wallpaper fills the page unless fit is asked for', () => {
  const fill = backgroundFor({ type: 'url', url: 'https://x.test/a.jpg' });
  assert.equal(fill.size, 'cover');
  assert.equal(fill.fit, 'fill');
});

test('an unsplash wallpaper is never letterboxed', () => {
  const b = backgroundFor({ type: 'unsplash', fit: 'fit' }, 'https://x.test/u.jpg');
  assert.equal(b.fit, 'fill');
  assert.equal(b.size, 'cover');
});

test('the documented default brightness is used when none is set', () => {
  assert.equal(backgroundFor({ type: 'url', url: 'https://x.test/a.jpg' }).brightness, '0.62');
});

test('a brightness that is not a number falls back rather than painting NaN', () => {
  assert.equal(backgroundFor({ type: 'url', url: 'https://x.test/a.jpg', brightness: 'dim' }).brightness, '0.62');
});

/* A quote or a paren closes the url() and starts another declaration. */
test('a wallpaper url cannot break out of the css value', () => {
  const b = backgroundFor({ type: 'url', url: "a.jpg'); background: url('evil" });
  assert.equal(b.image.includes("');"), false, b.image);
  assert.match(b.image, /^url\('[^'()]*'\)$/);
});

test('settings that name no background paint nothing', () => {
  for (const bg of [{}, null, undefined, { type: 'color' }, { type: 'url' }, { type: 'unsplash' }]) {
    assert.equal(backgroundFor(bg), null, JSON.stringify(bg));
  }
});

test('applyBackground sets the four properties the stylesheet reads', () => {
  const root = stubRoot();
  applyBackground(root, backgroundFor({ type: 'color', color: '#abcdef' }));
  assert.deepEqual(root.set, {
    '--bg-image': 'none',
    '--bg-color': '#abcdef',
    '--bg-brightness': '1',
    '--bg-size': 'cover',
  });
});

test('one address is decoded once, and the boot hint image is reused', async () => {
  const made = [];
  globalThis.location = { href: 'http://host/' };
  globalThis.Image = class {
    constructor() {
      made.push(this);
    }
    decode() {
      return Promise.resolve();
    }
  };
  const hint = new globalThis.Image();
  hint.src = 'http://host/wall.jpg';
  globalThis.window = { __wallpaperHint: hint };
  const { decoded } = await import(`../js/background.js?fresh=${Date.now()}`);
  const first = await decoded('/wall.jpg');
  const again = await decoded('http://host/wall.jpg');
  assert.equal(first, hint, 'the hint image was downloaded again');
  assert.equal(again, hint);
  assert.equal(made.length, 1);
  const other = await decoded('/other.jpg');
  assert.notEqual(other, hint);
  assert.equal(made.length, 2);
});

test('a failed decode is not kept', async () => {
  globalThis.location = { href: 'http://host/' };
  let fail = true;
  globalThis.Image = class {
    decode() {
      return fail ? Promise.reject(new Error('bad')) : Promise.resolve();
    }
  };
  globalThis.window = {};
  const { decoded } = await import(`../js/background.js?fresh=${Date.now() + 1}`);
  assert.equal(await decoded('/x.jpg'), null);
  fail = false;
  assert.ok(await decoded('/x.jpg'), 'a failed address stays failed');
});

test('an address the URL parser rejects decodes to nothing instead of throwing', async () => {
  globalThis.location = { href: 'http://host/' };
  globalThis.window = {};
  const { decoded, parseWallpaperUrl } = await import(`../js/background.js?fresh=${Date.now() + 2}`);
  for (const bad of ['https://exa mple.com/a.jpg', 'http://']) {
    assert.equal(parseWallpaperUrl(bad), null);
    assert.equal(await decoded(bad), null);
  }
});

/** A page with a theme and a shape. Change `theme` or `portrait` to switch it. */
async function themedPage({ theme = 'dark', portrait = false, reply = { url: null } } = {}) {
  const keep = {};
  const names = ['document', 'matchMedia', 'MutationObserver', 'fetch', 'localStorage', 'window', 'innerWidth'];
  for (const n of names) keep[n] = Object.getOwnPropertyDescriptor(globalThis, n);
  const set = {};
  const page = { theme, portrait, set, turned: [], themed: [], resized: [], fetched: 0 };
  const define = (n, value) => Object.defineProperty(globalThis, n, { value, configurable: true, writable: true });
  define('document', {
    documentElement: { getAttribute: () => page.theme, style: { getPropertyValue: k => set[k] ?? '' } },
  });
  define('matchMedia', () => ({
    get matches() {
      return page.portrait;
    },
    addEventListener: (_, fn) => page.turned.push(fn),
  }));
  define(
    'MutationObserver',
    class {
      constructor(fn) {
        page.themed.push(fn);
      }
      observe() {}
    },
  );
  define('localStorage', { getItem: () => null, setItem() {} });
  define('window', { addEventListener: (_, fn) => page.resized.push(fn) });
  page.resize = (width, height) => {
    define('innerWidth', width);
    page.portrait = height >= width;
  };
  page.resize(portrait ? 400 : 1200, 800);
  define('fetch', async () => {
    page.fetched++;
    return { json: async () => reply };
  });
  page.restore = () => {
    for (const n of names) {
      if (keep[n]) Object.defineProperty(globalThis, n, keep[n]);
      else delete globalThis[n];
    }
  };
  page.mod = await import(`../js/background.js?page=${Math.random()}`);
  return page;
}

test('a dashboard with no wallpaper set shows the default one for its theme and shape', async () => {
  const page = await themedPage();
  try {
    const shown = async bg => (await page.mod.resolveBackground(bg)).url;
    for (const bg of [undefined, null, {}, { pick: '' }, { type: 'url' }, { type: 'url', url: '', brightness: 0.3 }])
      assert.equal(await shown(bg), '/default-wallpaper-dark.avif', JSON.stringify(bg));
    const dimmed = await page.mod.resolveBackground({ type: 'url', brightness: 0.3 });
    assert.equal(dimmed.brightness, '1');
    assert.equal(dimmed.image, "url('/default-wallpaper-dark.avif')");
    page.resize(400, 800);
    assert.equal(await shown({}), '/default-wallpaper-phone-dark.avif');
    page.theme = 'light';
    assert.equal(await shown({}), '/default-wallpaper-phone-light.avif');
    page.resize(800, 400);
    assert.equal(await shown({}), '/default-wallpaper-light.avif');
    assert.equal(page.fetched, 0, 'the default needs no request to the API');
  } finally {
    page.restore();
  }
});

test('Unsplash without a key shows the default wallpaper, a failed photo does not', async () => {
  const noKey = await themedPage({ reply: { url: null, noKey: true } });
  try {
    assert.equal((await noKey.mod.resolveBackground({ type: 'unsplash' })).url, '/default-wallpaper-dark.avif');
  } finally {
    noKey.restore();
  }
  const failed = await themedPage({ reply: { url: null, error: 'No image returned' } });
  try {
    assert.equal(await failed.mod.resolveBackground({ type: 'unsplash' }), null);
  } finally {
    failed.restore();
  }
});

test('a chosen wallpaper or color never becomes the default one', async () => {
  const page = await themedPage();
  try {
    assert.equal((await page.mod.resolveBackground({ type: 'url', url: '/mine.jpg' })).url, '/mine.jpg');
    const color = await page.mod.resolveBackground({ type: 'color', color: '#123456' });
    assert.equal(color.url, null);
    assert.equal(color.color, '#123456');
  } finally {
    page.restore();
  }
});

test('the default wallpaper follows a theme change and a rotation, and only the default one', async () => {
  const page = await themedPage();
  try {
    let applied = 0;
    page.mod.watchDefaultWallpaper(() => applied++);
    const change = () => {
      for (const fn of [...page.turned, ...page.themed]) fn();
    };
    page.set['--bg-image'] = "url('/default-wallpaper-dark.avif')";
    change();
    assert.equal(applied, 0, 'nothing changed');
    page.theme = 'light';
    page.themed[0]();
    assert.equal(applied, 1);
    page.theme = 'dark';
    page.resize(400, 800);
    page.turned[0]();
    assert.equal(applied, 2);
    page.set['--bg-image'] = "url('/mine.jpg')";
    change();
    assert.equal(applied, 2);
  } finally {
    page.restore();
  }
});

test('a page that only gets shorter keeps the phone wallpaper until its width changes', async () => {
  const page = await themedPage({ portrait: true });
  try {
    let applied = 0;
    page.mod.watchDefaultWallpaper(() => applied++);
    page.set['--bg-image'] = `url('${page.mod.defaultWallpaperUrl()}')`;
    page.resize(400, 300);
    page.turned[0]();
    page.resized[0]();
    assert.equal(applied, 0);
    assert.equal(page.mod.defaultWallpaperUrl(), '/default-wallpaper-phone-dark.avif');
    page.resize(900, 300);
    page.resized[0]();
    assert.equal(applied, 1);
    assert.equal(page.mod.defaultWallpaperUrl(), '/default-wallpaper-dark.avif');
    page.resize(900, 1000);
    assert.equal(page.mod.defaultWallpaperUrl(), '/default-wallpaper-phone-dark.avif');
  } finally {
    page.restore();
  }
});

test('the app ships every default wallpaper it can name', () => {
  for (const name of ['dark', 'light', 'phone-dark', 'phone-light'])
    assert.ok(fs.existsSync(new URL(`../default-wallpaper-${name}.avif`, import.meta.url)), name);
});

test('the default wallpaper is the one a page with no wallpaper or an empty address shows', () => {
  assert.equal(usesDefaultWallpaper(undefined), true);
  assert.equal(usesDefaultWallpaper({}), true);
  assert.equal(usesDefaultWallpaper({ type: 'url', url: '' }), true);
  assert.equal(usesDefaultWallpaper({ type: 'url', url: '/x.jpg' }), false);
  assert.equal(usesDefaultWallpaper({ type: 'color', color: '#000' }), false);
  assert.equal(usesDefaultWallpaper({ type: 'unsplash' }), false);
});

test('each theme names its own default wallpaper', () => {
  assert.match(defaultWallpaperUrl('light'), /^\/default-wallpaper-(phone-)?light\.avif$/);
  assert.match(defaultWallpaperUrl('dark'), /^\/default-wallpaper-(phone-)?dark\.avif$/);
});
