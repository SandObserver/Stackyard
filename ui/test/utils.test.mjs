import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { installDom } from './fake-dom.mjs';

/* utils.js imports a peer by its served path ('/js/icons.js?v=69c2b9bd...'), which Node
   cannot resolve from disk. Register the mapping hook in THIS process, then load
   utils.js dynamically so the hook is active when its imports resolve. Doing it
   here (rather than via --import) keeps it working under the test runner's
   per-file child processes. */
register('./js-root-hooks.mjs', import.meta.url);
const { clr, esc, initial, isolate, returnPath, sanitizeCssUrl, setLiveText, signInUrl } = await import(
  '../js/utils.js'
);
const { safeAllow } = await import('../js/widget-frame.js');

test('clr maps the sentinel color names to concrete hex', () => {
  assert.equal(clr('dark'), '#1C1C1E');
  assert.equal(clr('light'), '#F2F2F7');
});

test('clr treats empty/falsy as dark', () => {
  assert.equal(clr(''), '#1C1C1E');
  assert.equal(clr(null), '#1C1C1E');
  assert.equal(clr(undefined), '#1C1C1E');
});

test('clr passes through any other value unchanged', () => {
  assert.equal(clr('#abcdef'), '#abcdef');
  assert.equal(clr('rebeccapurple'), 'rebeccapurple');
});

test('esc encodes the five HTML-significant characters', () => {
  assert.equal(esc('<a href="x">&\'y\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;y&#39;&lt;/a&gt;');
});

test('esc encodes single quotes so single-quoted attributes stay safe', () => {
  assert.equal(esc("' onmouseover='alert(1)"), '&#39; onmouseover=&#39;alert(1)');
});

test('esc encodes ampersand before other entities (no double-encoding)', () => {
  assert.equal(esc('a & b'), 'a &amp; b');
  assert.equal(esc('&lt;'), '&amp;lt;');
});

test('esc coerces null and undefined to empty string', () => {
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(0), '0');
});

test('sanitizeCssUrl strips characters that could break out of url(...)', () => {
  assert.equal(sanitizeCssUrl(`a'b"c`), 'abc');
  assert.equal(sanitizeCssUrl('a(b)c'), 'abc');
  assert.equal(sanitizeCssUrl('a\\b'), 'ab');
});

test('sanitizeCssUrl leaves a normal URL intact and coerces empties', () => {
  assert.equal(sanitizeCssUrl('https://host/path/img.png?v=2'), 'https://host/path/img.png?v=2');
  assert.equal(sanitizeCssUrl(null), '');
  assert.equal(sanitizeCssUrl(undefined), '');
});

/* ── a colour has to be a colour ──────────────────────────────────────────── */

/* The value is assigned to a background and can have arrived in an imported
   config. A url() there fetches from the host it names; the page's img-src
   refuses it today, and this is so that refusal is not the only thing in the
   way. */

test('clr keeps the colour forms the app and CSS actually use', () => {
  for (const ok of [
    '#fff',
    '#ff0000',
    '#ff0000cc',
    'rgb(255, 0, 0)',
    'rgba(255,0,0,.5)',
    'hsl(210 50% 40%)',
    'rebeccapurple',
  ]) {
    assert.equal(clr(ok), ok, `${ok} should survive`);
  }
});

test('clr refuses anything that could fetch or inject, falling back to dark', () => {
  for (const bad of [
    'url(http://evil.example/a.png)',
    'red; background-image: url(http://evil.example/b.png)',
    'image-set("http://evil.example/c.png" 1x)',
    '#fff;}body{display:none',
    'var(--x)',
    'expression(alert(1))',
  ]) {
    assert.equal(clr(bad), '#1C1C1E', `${bad} should not reach a stylesheet`);
  }
});

/* ── an embedded panel is granted only what a panel needs ─────────────────── */

test('safeAllow keeps presentation features', () => {
  assert.equal(safeAllow('autoplay; fullscreen'), 'autoplay; fullscreen');
  assert.equal(safeAllow('picture-in-picture'), 'picture-in-picture');
});

test('safeAllow drops the capability features whatever the config asks for', () => {
  assert.equal(safeAllow('camera; microphone; geolocation'), 'fullscreen');
  assert.equal(safeAllow('autoplay; camera'), 'autoplay');
  assert.equal(safeAllow("camera 'self'; fullscreen"), 'fullscreen');
  assert.equal(safeAllow('display-capture; usb; serial; midi; payment'), 'fullscreen');
});

test('safeAllow falls back to fullscreen when nothing usable is asked for', () => {
  assert.equal(safeAllow(''), 'fullscreen');
  assert.equal(safeAllow(null), 'fullscreen');
  assert.equal(safeAllow(undefined), 'fullscreen');
});

test('safeAllow withholds fullscreen when the frame may not go fullscreen', () => {
  assert.equal(safeAllow('autoplay; fullscreen', false), 'autoplay');
  assert.equal(safeAllow("fullscreen 'self'", false), '');
  assert.equal(safeAllow('', false), '');
  assert.equal(safeAllow(undefined, false), '');
});

/* ── A card can never clip the widget it holds ────────────────────────────── */

/* Desktop widget heights are fixed while their widths follow the grid, so a
   card's aspect drifts from the widget's design aspect. Cover crops the
   difference and the card clips what it crops. Contain is identical wherever
   the aspects match. */
test('the widget is contained by its card, not cropped to it', async () => {
  const dom = installDom({ location: 'http://nas.local/' });
  try {
    const { mountScaledWidget, teardownWidgets } = await import('../js/widget-frame.js');
    const card = dom.document.createElement('div');
    Object.defineProperties(card, { clientWidth: { value: 330 }, clientHeight: { value: 150 } });
    mountScaledWidget(card, { src: '/grafana/d/abc', title: 'Grafana', design: [360, 170] });
    const frame = card.querySelector('iframe');
    const scale = Number(/scale\(([\d.]+)\)/.exec(frame.style.transform)?.[1]);
    assert.equal(scale, Math.min(330 / 360, 150 / 170), 'cover lets a card clip its own widget');
    assert.ok(170 * scale <= 150, `the widget renders ${170 * scale} tall in a 150 card`);
    teardownWidgets();
  } finally {
    dom.restore();
  }
});

test('a drifting aspect letterboxes instead of clipping', () => {
  const scale = (w, h, dw, dh) => Math.min(w / dw, h / dh);
  /* The measured desktop case: a medium card at 1440px. */
  const s = scale(330, 150, 360, 170);
  assert.ok(170 * s <= 150 + 1, `the widget renders ${Math.round(170 * s)} tall in a 150 card`);
  /* A matched aspect still fills the card exactly. */
  assert.equal(scale(340, 170, 360, 170) * 360, 340);
});

/* ── A tooltip only where the label is cut ────────────────────────────────── */

/* Tile labels are one line and ellipsise. The anchor's accessible name carries
   the full text either way, so the tooltip is for a pointer. */

test('a truncated label gets a title and an untruncated one does not', async () => {
  const { titleWhenTruncated } = await import('../js/utils.js');
  const make = (text, scrollWidth, clientWidth, tile) => ({
    textContent: text,
    scrollWidth,
    clientWidth,
    closest: () => tile,
  });
  const cut = { title: '', removeAttribute() {} };
  const whole = { title: '', removeAttribute() {} };
  const labels = [make('Backup and Storage', 180, 72, cut), make('Gitea', 40, 72, whole)];
  titleWhenTruncated(/** @type {any} */ ({ querySelectorAll: () => labels }));
  assert.equal(cut.title, 'Backup and Storage');
  assert.equal(whole.title, '', 'a tooltip on every tile is noise');
});

/* Widths change with the layout, so a title set at one size must clear at
   another. */
test('a title this set is removed once the label fits', async () => {
  const { titleWhenTruncated } = await import('../js/utils.js');
  const removed = [];
  const tile = {
    title: 'Backup and Storage',
    removeAttribute(name) {
      removed.push(name);
      this.title = '';
    },
  };
  const label = { textContent: 'Backup and Storage', scrollWidth: 40, clientWidth: 72, closest: () => tile };
  titleWhenTruncated(/** @type {any} */ ({ querySelectorAll: () => [label] }));
  assert.deepEqual(removed, ['title']);
});

/* A title someone else set, such as the one a hidden-label tile carries, is not
   this pass's to clear. */
test('a title it did not set is left alone', async () => {
  const { titleWhenTruncated } = await import('../js/utils.js');
  const tile = { title: 'Something else', removeAttribute: () => assert.fail('removed a title it did not set') };
  const label = { textContent: 'Gitea', scrollWidth: 40, clientWidth: 72, closest: () => tile };
  titleWhenTruncated(/** @type {any} */ ({ querySelectorAll: () => [label] }));
  assert.equal(tile.title, 'Something else');
});

test('the layout runs the pass when it tones the labels', async () => {
  const dom = installDom({ markup: '<a id="t"><div class="ilabel">Backup and Storage</div></a>' });
  try {
    const { createWallpaper } = await import('../js/dashboard-wallpaper.js');
    const { createDashboardState } = await import('../js/dashboard-state.js');
    const label = dom.document.querySelector('.ilabel');
    Object.defineProperties(label, { scrollWidth: { value: 180 }, clientWidth: { value: 72 } });
    createWallpaper(createDashboardState()).retone();
    assert.equal(dom.document.getElementById('t').title, '', 'set before the layout is drawn');
    dom.flushFrames();
    assert.equal(dom.document.getElementById('t').title, 'Backup and Storage', 'nothing re-runs it on a rebuild');
  } finally {
    dom.restore();
  }
});

test('several retones in one frame run one label pass', async () => {
  const dom = installDom({ markup: '<a id="t"><div class="ilabel">Backup and Storage</div></a>' });
  const raf = globalThis.requestAnimationFrame;
  let frames = 0;
  globalThis.requestAnimationFrame = fn => {
    frames++;
    return raf(fn);
  };
  try {
    const { createWallpaper } = await import('../js/dashboard-wallpaper.js');
    const { createDashboardState } = await import('../js/dashboard-state.js');
    const wp = createWallpaper(createDashboardState());
    wp.retone();
    wp.retone();
    globalThis.dispatchEvent(new Event('sy:glass'));
    assert.equal(frames, 1);
    dom.flushFrames();
    wp.retone();
    assert.equal(frames, 2, 'a retone after the pass is dropped');
  } finally {
    globalThis.requestAnimationFrame = raf;
    dom.restore();
  }
});

test('clr resolves palette names and tile keywords for the page theme', () => {
  const setTheme = t => (globalThis.document = { documentElement: { getAttribute: () => t } });
  const prev = globalThis.document;
  try {
    setTheme('dark');
    assert.equal(clr('red'), '#FF4245');
    assert.equal(clr('auto'), '#1C1C1E');
    setTheme('light');
    assert.equal(clr('red'), '#FF383C');
    assert.equal(clr('auto'), '#F2F2F7');
    assert.equal(clr('#123456'), '#123456');
  } finally {
    globalThis.document = prev;
  }
});

test('focusFirst skips detached, disabled, hidden and unrendered candidates', async () => {
  const { focusFirst } = await import('../js/utils.js');
  const prev = globalThis.document;
  const doc = { activeElement: null };
  globalThis.document = /** @type {any} */ (doc);
  const mkEl = (name, over = {}) => ({
    name,
    isConnected: true,
    disabled: false,
    hidden: false,
    getClientRects: () => [{}],
    focus() {
      doc.activeElement = this;
    },
    ...over,
  });
  try {
    const picked = mkEl('picked');
    const ok = focusFirst(
      null,
      mkEl('detached', { isConnected: false }),
      mkEl('disabled', { disabled: true }),
      mkEl('hidden', { hidden: true }),
      mkEl('display-none', { getClientRects: () => [] }),
      picked,
      mkEl('later'),
    );
    assert.equal(ok, true);
    assert.equal(doc.activeElement, picked);
    assert.equal(focusFirst(mkEl('detached', { isConnected: false })), false);
  } finally {
    globalThis.document = prev;
  }
});

test('initial keeps an emoji or supplementary-plane character whole', () => {
  assert.equal(initial('\u{1F3AC} Movies'), '\u{1F3AC}');
  assert.equal(initial('\u{2000B}\u{2000B}'), '\u{2000B}');
  assert.equal(initial('\u{1F468}\u200D\u{1F469}\u200D\u{1F467} Family'), '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}');
});

test('initial upper-cases a letter and falls back to a question mark', () => {
  assert.equal(initial('plex'), 'P');
  assert.equal(initial(''), '?');
  assert.equal(initial(undefined), '?');
});

test('isolate wraps a name in first-strong isolate marks', () => {
  assert.equal(isolate('Home Assistant (dev)'), '\u2068Home Assistant (dev)\u2069');
});

test('within settles on the work or on the time limit, and never rejects', async t => {
  const { within } = await import('../js/utils.js');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const order = [];
  await within(
    Promise.resolve().then(() => order.push('work')),
    1000,
  );
  assert.deepEqual(order, ['work']);

  let settled = false;
  const stuck = within(new Promise(() => {}), 20).then(() => {
    settled = true;
  });
  t.mock.timers.tick(19);
  await Promise.resolve();
  assert.equal(settled, false, 'settled before the time limit');
  t.mock.timers.tick(1);
  await stuck;

  await within(Promise.reject(new Error('no')), 1000);
});

test('setLiveText clears a repeated message first, so it is read again', async () => {
  const node = { textContent: '' };
  setLiveText(node, 'Incorrect password.');
  assert.equal(node.textContent, 'Incorrect password.');
  setLiveText(node, 'Incorrect password.');
  assert.equal(node.textContent, '');
  await new Promise(r => setTimeout(r, 60));
  assert.equal(node.textContent, 'Incorrect password.');
  setLiveText(node, 'Enter your password.');
  assert.equal(node.textContent, 'Enter your password.');
});

test('setLiveText drops a pending repeat when newer text arrives', async () => {
  const node = { textContent: 'Incorrect password.' };
  setLiveText(node, 'Incorrect password.');
  setLiveText(node, 'Enter your password.');
  setLiveText(node, 'Enter your password.');
  await new Promise(r => setTimeout(r, 60));
  assert.equal(node.textContent, 'Enter your password.');
});

test('signInUrl carries the current page to the sign-in page', () => {
  const here = /** @type {Location} */ ({ pathname: '/', search: '?p=2', hash: '#x' });
  assert.equal(signInUrl(here), '/admin/?next=%2F%3Fp%3D2%23x');
});

test('returnPath returns only a page on this origin outside Settings', () => {
  const origin = 'http://nas.local:8080';
  assert.equal(returnPath(`?next=${encodeURIComponent('/?p=2#x')}`, origin), '/?p=2#x');
  assert.equal(returnPath('', origin), null);
  for (const bad of [
    '//evil.example/',
    '/\\evil.example',
    'https://evil.example/',
    'javascript:alert(1)',
    '/admin/',
    '/admin',
  ]) {
    assert.equal(returnPath(`?next=${encodeURIComponent(bad)}`, origin), null, bad);
  }
});
