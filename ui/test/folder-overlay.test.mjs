/* The mobile folder overlay.

   A badge sits outside its icon's top-right corner by design, so each page is
   inset by the overhang and clips itself. Pages laid flush in one strip render
   a right-column badge in the next page's space: trimmed while its own page is
   shown, and a sliver at the far edge after a swipe. The inset comes out of the
   box padding, so the icons do not move.

   The overlay takes focus itself. A focus trap falling back to the first
   focusable element lands on the first app link, and WebKit paints its own ring
   for a script-driven focus on an anchor.

   Source-shape tests: the geometry is written in JavaScript against a real
   layout, which is not available here. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { fire, installDom, pageBody } from './fake-dom.mjs';
import { mobileMetrics } from '../js/mobile-metrics.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

const ui = read('js/ui.js');
const css = read('css/dashboard.css');

const overlay = ui.slice(ui.indexOf('export function openFolderMobile('), ui.indexOf('export function buildMobile('));
assert.ok(overlay.length > 0, 'openFolderMobile was renamed or moved');

test('a wide window centres the folder at the home screen scale', () => {
  assert.match(overlay, /const ptScale = mobileMetrics\(vw, true, vh\)\.sc;/);
  assert.match(overlay, /boxW = Math\.round\(F\.boxW \* ptScale\)/);
  assert.match(overlay, /boxLeft = Math\.round\(\(vw - boxW\) \/ 2\)/);
  assert.match(overlay, /'--left': boxLeft \+ 'px'/);
});

test('the title and panel fit the screen upright and sideways', () => {
  const F = folderPt();
  for (const [vw, vh] of [
    [393, 852],
    [430, 932],
    [393, 360],
    [852, 393],
    [932, 430],
    [667, 325],
  ]) {
    const sc = mobileMetrics(vw, true, vh).sc;
    const boxH = F.boxH * sc;
    const lift = F.titleLift * sc;
    const top = Math.max(50 * sc + lift, (vh - boxH) / 2);
    assert.ok(top + boxH <= vh, `${vw}x${vh}: the panel ends at ${top + boxH}`);
    assert.ok(F.boxW * sc <= vw, `${vw}x${vh}: the panel is ${F.boxW * sc} wide`);
  }
});

test('a pointer click on the scrim closes the folder', () => {
  assert.match(overlay, /ov\.onclick = e => \{\s*if \(e\.target === ov\) closeMob\(\);/);
});

/** @returns {Record<string, number>} */
const folderPt = () => {
  const body = /const FOLDER_PT = \{([^}]*)\}/.exec(ui)?.[1];
  assert.ok(body, 'FOLDER_PT not found');
  return Object.fromEntries([...body.matchAll(/(\w+):\s*([\d.]+)/g)].map(([, k, v]) => [k, Number(v)]));
};

test('a phone folder has one iOS size, one page or many', () => {
  const F = folderPt();
  assert.deepEqual([F.boxW, F.boxH], [298, 315]);
  assert.match(overlay, /boxH = Math\.round\(F\.boxH \* ptScale\)/);
  assert.doesNotMatch(overlay, /pages\.length > 1 \? Math\.round/, 'the dots must not change the panel height');
});

test('the icon grid fits the panel with room for a badge on every side', () => {
  const F = folderPt();
  const side = (F.boxW - 3 * F.icon - 2 * F.gap) / 2;
  assert.ok(side >= 11 && F.top >= 11, `a badge sits 11 pt outside its icon: side ${side}, top ${F.top}`);
  assert.ok(F.top + 3 * F.icon + 2 * F.gap + F.dotsFromBottom <= F.boxH, 'the dots sit below the grid');
  assert.match(overlay, /folderIconW = Math\.round\(F\.icon \* ptScale\)/);
  assert.match(css, /\.dyn-page-grid\s*{[^}]*grid-template-columns:repeat\(3,var\(--fiw\)\)/);
});

test('the strip is measured and moved in padded pages', () => {
  assert.match(overlay, /width: pages\.length \* pageW \+ 'px'/);
  assert.match(overlay, /translateX\(\$\{-pageDir\(\) \* curPage \* pageW\}px\)/);
  assert.doesNotMatch(overlay, /curPage \* gridW/, 'a page step shorter than the page leaves the seam visible');
});

test('a page is as wide as the panel, so icons slide out at its edge', () => {
  assert.match(overlay, /const pageW = boxW;/);
  const clip = css.match(/\.dyn-clip\s*{[^}]*}/);
  assert.ok(clip, '.dyn-clip rule not found');
  assert.match(clip[0], /inset:0/);
  assert.match(clip[0], /overflow:hidden/);
  assert.match(clip[0], /border-radius:inherit/);
});

test('a page clips its own overflow', () => {
  const rule = css.match(/\.dyn-page-grid\s*{[^}]*}/);
  assert.ok(rule, '.dyn-page-grid rule not found');
  assert.match(rule[0], /overflow:hidden/, 'without this the badge crosses into the next page');
  assert.match(rule[0], /padding:var\(--pad\)/);
});

/* showModal focuses the first thing it can find, which is the first app in the
   folder. The overlay takes focus itself so a reader is told which folder
   opened before hearing its contents. */
test('the overlay takes focus itself, not the first app', () => {
  assert.match(overlay, /ov\.tabIndex = -1/);
  assert.match(overlay, /ov\.showModal\(\);\s*ov\.focus\(\)/);
});

test('the native focus ring cannot render on a folder app link', () => {
  assert.match(css, /\.folder-overlay-mobile:focus, \.dyn-fold-anchor:focus,/);
  assert.match(css, /\.folder-overlay:focus, \.folder-icon-link:focus \{ outline:none; \}/);
  for (const [reset, visible] of [
    ['.dyn-fold-anchor:focus,', '.dyn-fold-anchor:focus-visible'],
    ['.folder-icon-link:focus ', '.folder-icon-link:focus-visible'],
  ]) {
    assert.ok(
      css.indexOf(visible) > css.indexOf(reset),
      `${visible}: the accent ring must be declared after the reset or it never applies`,
    );
  }
});

/* Desktop WebKit paints the same ring as the phone. */
test('the desktop overlay takes focus itself too', () => {
  const desktop = ui.slice(ui.indexOf('export function openFolderDesktop('), ui.indexOf('function mFolder('));
  assert.match(desktop, /ov\.tabIndex = -1/);
  assert.match(desktop, /ov\.showModal\(\);\s*ov\.focus\(\)/);
});

/* A non-passive touchmove listener holds every scroll on the main thread. */
test('the folder box keeps pinch zoom and pages by touch-action, not by a blocking listener', () => {
  assert.match(css, /\.dyn-box-mob\s+\{[^}]*touch-action:pan-y pinch-zoom/);
  assert.doesNotMatch(
    overlay,
    /passive: false \}\);\s*box\.addEventListener|box\.addEventListener\(\s*'touchmove',[\s\S]{0,200}preventDefault/,
  );
  assert.match(overlay, /swipePager\(box, strip, \{/, 'the folder pages swipe');
});

const motion = ui.slice(ui.indexOf('function folderMotion('), ui.indexOf('let folderOverlay = null;'));

test('a folder grows from the size and place of the tile that opened it', () => {
  assert.match(ui, /`translate\(\$\{v\[0\]\}px, \$\{v\[1\]\}px\) scale\(\$\{v\[2\]\}\)`/);
  assert.match(motion, /p\.style\.transformOrigin = '0 0'/);
  assert.match(motion, /duration: open \? 300 : 250/);
  assert.match(ui, /openFolderDesktop\(item, a\)/);
  assert.match(ui, /openFolderMobile\(item, a\)/);
});

/* Panel size in an iPhone screen recording, as a share of the way open. Both
   are a spring with no bounce: response 341 ms opening, 294 ms closing. */
test('a phone folder panel grows and shrinks on the iOS spring', async () => {
  const { EASE_SPRING } = await import('../js/motion-curve.js');
  const { easing } = await import('../js/frame-motion.js');
  assert.match(motion, /phone\s*\? \{ duration: open \? 400 : 345, delay: open \? 20 : 0, easing: EASE_SPRING \}/);
  const curve = easing(EASE_SPRING);
  for (const [duration, response] of [
    [400, 341],
    [345, 294],
  ])
    for (let ms = 0; ms <= duration; ms += 1000 / 60) {
      const w = (2 * Math.PI * ms) / response;
      const spring = 1 - Math.exp(-w) * (1 + w);
      const got = curve(ms / duration);
      assert.ok(Math.abs(got - spring) < 0.02, `${duration} ms: ${got} at ${ms}, the spring is at ${spring}`);
    }
});

test('reduced motion keeps only the fade', () => {
  assert.match(motion, /still\s*\? \{ duration: 150, delay: 0, easing: EASE_OUT \}/);
  assert.match(motion, /const still = prefersReducedMotion\(\);/);
  assert.match(motion, /!still && tile\?\.isConnected/);
  assert.match(motion, /if \(!from\?\.width\) return \[0, 0, 1\];/);
});

/* The dialog closes at once, so focus goes back to the tile and the dashboard
   stops being inert. Only the picture shrinks away. */
test('a closing folder takes no input and shrinks from where it is', () => {
  assert.match(motion, /const now = opening\.map\(folderNow\);/, 'an interrupted open would jump');
  assert.match(
    ui,
    /function folderNow\(tr\) \{\s*if \(tr\.now\) return tr\.now\(\);\s*const cs = getComputedStyle\(tr\.el\);/,
  );
  assert.match(
    css,
    /:is\(\.folder-overlay, \.folder-overlay-mobile\):not\(\[open\]\) \* \{ pointer-events:none !important \}/,
  );
  assert.match(css, /\.folder-overlay-mobile:not\(\[open\]\) \{ display:block \}/);
  assert.match(
    css,
    /:is\(\.folder-overlay, \.folder-overlay-mobile\):not\(\[open\], \[data-closing\]\) \{\s*background:none !important; backdrop-filter:none !important;/,
    'a fading blur darkens the top edge of the screen',
  );
  assert.match(motion, /stop = playFolder\(\s*opening\.map\(/, 'only the panel animates the close');
});

test('a closing folder does not block the home pager', async () => {
  register('./js-root-hooks.mjs', import.meta.url);
  const dom = installDom({ markup: pageBody('index.html') });
  const { createDashboardState } = await import('../js/dashboard-state.js');
  const { wirePageInput } = await import('../js/dashboard-input.js');
  const turns = [];
  wirePageInput({ dash: createDashboardState(), goTo: n => turns.push(n) });
  for (const cls of ['folder-overlay', 'folder-overlay-mobile']) {
    const ov = dom.document.createElement('dialog');
    ov.className = cls;
    dom.document.body.appendChild(ov);
  }
  fire(dom.document.body, 'keydown', { key: 'ArrowRight' });
  fire(dom.document.body, 'mousedown', { clientX: 300 });
  fire(dom.document.body, 'mousemove', { clientX: 100 });
  fire(dom.document.body, 'mouseup', { clientX: 100 });
  assert.deepEqual(turns, [1, 1], 'a closing folder would block the pager');
  dom.restore();
});

/* A rebuild removes the tile a folder shrinks into and drops the badges its
   apps registered. */
test('every rebuild closes an open folder first', async () => {
  register('./js-root-hooks.mjs', import.meta.url);
  const dom = installDom({ markup: pageBody('index.html') });
  /* fake-dom has no DOMMatrixReadOnly. Identity only. */
  globalThis.DOMMatrixReadOnly ??= class {
    a = 1;
    b = 0;
    c = 0;
    d = 1;
    e = 0;
    f = 0;
    m41 = 0;
    m42 = 0;
  };
  const { createDashboardState } = await import('../js/dashboard-state.js');
  const { createBadges } = await import('../js/dashboard-badges.js');
  const { createDesktopGrid } = await import('../js/dashboard-grid.js');
  const { initUI, openFolderDesktop } = await import('../js/ui.js');
  const dash = createDashboardState();
  dash.items = [{ id: 'f', type: 'folder', label: 'F', children: [] }];
  const badges = createBadges(dash);
  initUI({ items: dash.items, S: dash.S, CB: dash.CB, ...badges, widgetReg: dash.widgetReg });
  const grid = createDesktopGrid({ dash, badges, goTo() {} });
  grid.buildDesktop();
  openFolderDesktop(dash.items[0], dom.document.querySelector('#pages a, #pages button'));
  assert.ok(dom.document.querySelector('.folder-overlay[open]'), 'the folder did not open');
  grid.buildDesktop();
  assert.equal(dom.document.querySelector('.folder-overlay'), null, 'the folder is left over the new page');
  const mobile = ui.slice(ui.indexOf('export function buildMobile('), ui.indexOf('export function resetMobileChrome('));
  assert.match(mobile, /^export function buildMobile\(\) \{\s*closeFolders\(\);/);
  dom.restore();
});

function fakeDom(rects = {}) {
  const animations = [];
  class Node extends EventTarget {
    constructor(tag) {
      super();
      this.tag = tag;
      this.children = [];
      this.parent = null;
      this.dataset = {};
      this.style = { setProperty: (k, v) => (this.style[k] = v), removeProperty: k => delete this.style[k] };
      this.open = false;
    }
    get isConnected() {
      return this === doc.body || Boolean(this.parent?.isConnected);
    }
    setAttribute() {}
    appendChild(c) {
      c.parent = this;
      this.children.push(c);
      return c;
    }
    append(...cs) {
      for (const c of cs) this.appendChild(c);
    }
    prepend(c) {
      this.appendChild(c);
    }
    remove() {
      if (!this.parent) return;
      this.parent.children = this.parent.children.filter(c => c !== this);
      this.parent = null;
    }
    replaceChildren() {}
    contains(n) {
      return n === this || this.children.some(c => c.contains(n));
    }
    querySelectorAll() {
      return [];
    }
    querySelector(sel) {
      for (const c of this.children) {
        const hit = c.className === sel.slice(1) ? c : c.querySelector(sel);
        if (hit) return hit;
      }
      return null;
    }
    focus() {}
    getBoundingClientRect() {
      return rects[this.className] ?? { left: 0, top: 0, width: 100, height: 100 };
    }
    animate(keyframes) {
      const a = { el: this, keyframes, cancel() {}, pause() {}, play() {} };
      a.finished = new Promise((resolve, reject) => Object.assign(a, { resolve, reject }));
      a.finished.catch(() => {});
      animations.push(a);
      return a;
    }
    showModal() {
      this.open = true;
    }
    close() {
      if (!this.open) return;
      this.open = false;
      queueMicrotask(() => this.dispatchEvent(new Event('close')));
    }
    set textContent(_v) {
      this.children = [];
    }
  }
  const doc = { createElement: tag => new Node(tag), addEventListener() {}, activeElement: null };
  doc.body = new Node('body');
  return { doc, animations };
}

test('closing folders for a rebuild removes the folder at once, with no shrink', async () => {
  const { doc, animations } = fakeDom();
  register('./js-root-hooks.mjs', import.meta.url);
  Object.assign(globalThis, {
    window: globalThis,
    document: doc,
    addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ opacity: '1', transform: 'none' }),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  });
  const { initUI, openFolderDesktop, closeFolders } = await import('../js/ui.js');
  initUI({ items: [], S: {}, BEL: new Map(), bupd() {}, breg() {}, bunreg() {} });
  const tile = doc.createElement('button');
  doc.body.appendChild(tile);

  openFolderDesktop({ id: 'f', children: [] }, tile);
  const folder = doc.body.children.find(c => c.tag === 'dialog');
  assert.ok(folder?.open, 'the folder did not open');
  tile.remove();
  const opened = animations.length;

  closeFolders();
  assert.equal(folder.open, false, 'the folder is still open over the new dashboard');
  assert.equal(folder.isConnected, false, 'the folder is left on the page');
  await new Promise(r => setTimeout(r, 0));
  assert.equal(animations.length, opened, 'the folder shrank toward a tile that is gone');

  openFolderDesktop({ id: 'f', children: [] }, tile);
  const again = doc.body.children.find(c => c.tag === 'dialog');
  assert.ok(again?.open, 'the next folder press closed a folder that was already gone');
  closeFolders();
});

test('a desktop folder grows its blur instead of fading, and holds the pressed tile until it has closed', async () => {
  const { doc, animations } = fakeDom();
  register('./js-root-hooks.mjs', import.meta.url);
  const pressed = 'matrix(0.92, 0, 0, 0.92, 0, 0)';
  Object.assign(globalThis, {
    window: globalThis,
    document: doc,
    addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: el => ({
      opacity: '1',
      transform: el?.className === 'dyn-folder-box' ? pressed : 'none',
      filter: el?.className === 'dyn-folder-box' ? 'brightness(0.88)' : 'none',
      backdropFilter: 'blur(24px) brightness(1)',
      backgroundColor: 'rgba(0, 0, 0, 0.45)',
    }),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  });
  const { initUI, openFolderDesktop, closeFolders } = await import('../js/ui.js');
  initUI({ items: [], S: {}, BEL: new Map(), bupd() {}, breg() {}, bunreg() {} });
  const tile = doc.createElement('button');
  tile.className = 'icon';
  const box = tile.appendChild(doc.createElement('div'));
  box.className = 'dyn-folder-box';
  doc.body.appendChild(tile);

  openFolderDesktop({ id: 'f', children: [] }, tile);
  const folder = doc.body.children.find(c => c.tag === 'dialog');
  const own = animations.filter(a => a.el === folder);
  assert.ok(!own.some(a => a.keyframes.some(k => 'opacity' in k)), 'Safari draws no blur on a fading dialog');
  const scrim = own.find(a => a.keyframes[0].backdropFilter);
  assert.deepEqual(
    scrim?.keyframes.map(k => [k.backdropFilter, k.backgroundColor]),
    [
      ['blur(0px) brightness(1)', 'rgba(0, 0, 0, 0)'],
      ['blur(24px) brightness(1)', 'rgba(0, 0, 0, 0.45)'],
    ],
  );
  assert.equal(box.style.transform, pressed, 'the tile springs back under the growing panel');
  assert.equal(box.style.transition, 'none');

  folder.close();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(folder.dataset.closing, '', 'the closing dialog loses its blur at once');
  assert.equal(box.style.transform, pressed, 'the tile lets go before the panel has shrunk into it');

  openFolderDesktop({ id: 'f', children: [] }, tile);
  closeFolders();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(box.style.transform, pressed, 'a folder still shrinking lost its hold on the tile');
});

test('a click anywhere outside the desktop panel closes the folder, beside the title too', async () => {
  const { doc } = fakeDom();
  register('./js-root-hooks.mjs', import.meta.url);
  Object.assign(globalThis, {
    window: globalThis,
    document: doc,
    addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ opacity: '1', transform: 'none' }),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  });
  const { initUI, openFolderDesktop, closeFolders } = await import('../js/ui.js');
  initUI({ items: [], S: {}, BEL: new Map(), bupd() {}, breg() {}, bunreg() {} });
  openFolderDesktop({ id: 'f', children: [] }, undefined);
  const folder = doc.body.children.find(c => c.tag === 'dialog');
  const outer = folder.querySelector('.folder-outer');
  const panel = folder.querySelector('.folder-box-desktop glass-surface');
  folder.onclick({ target: panel.children[0] });
  assert.equal(folder.open, true, 'a click inside the panel closed it');
  folder.onclick({ target: outer });
  assert.equal(folder.open, false, 'the band beside the title takes the click and does nothing');
  closeFolders();
});

test('a closing folder is removed when a newer folder cancels one of its tracks', async () => {
  const { doc, animations } = fakeDom();
  register('./js-root-hooks.mjs', import.meta.url);
  Object.assign(globalThis, {
    window: globalThis,
    document: doc,
    addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ opacity: '1', transform: 'none' }),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  });
  const { initUI, openFolderDesktop } = await import('../js/ui.js');
  initUI({ items: [], S: {}, BEL: new Map(), bupd() {}, breg() {}, bunreg() {} });
  openFolderDesktop({ id: 'f', children: [] }, undefined);
  const folder = doc.body.children.find(c => c.tag === 'dialog');
  const opened = animations.length;
  folder.close();
  await new Promise(r => setTimeout(r, 0));
  const closing = animations.slice(opened);
  assert.ok(closing.length > 1);
  closing[0].reject(new DOMException('cancelled', 'AbortError'));
  for (const a of closing.slice(1)) a.resolve();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(folder.isConnected, false, 'an invisible folder is left over the dashboard');
});

/* The zoom moves the box that holds the title and the panel. The panel can be
   wider or narrower than that box. The tile button fills its grid cell, so the
   panel lands on the folder glass inside it. */
test('a desktop folder zooms its panel exactly onto the folder glass', async () => {
  const tileRect = { left: 100, top: 300, width: 72, height: 72 };
  for (const panelRect of [
    { left: 394, top: 260, width: 652, height: 440 },
    { left: 412, top: 260, width: 616, height: 476 },
    { left: 440, top: 260, width: 560, height: 300 },
  ]) {
    const { doc, animations } = fakeDom({
      icon: { left: 60, top: 272, width: 152, height: 152 },
      'dyn-folder-box': tileRect,
      'folder-outer': { left: 420, top: 200, width: 600, height: 560 },
      'folder-box-desktop glass-surface': panelRect,
    });
    register('./js-root-hooks.mjs', import.meta.url);
    Object.assign(globalThis, {
      window: globalThis,
      document: doc,
      addEventListener() {},
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      getComputedStyle: () => ({ opacity: '1', transform: 'none' }),
      requestAnimationFrame: () => 0,
      cancelAnimationFrame() {},
      ResizeObserver: class {
        observe() {}
        disconnect() {}
      },
    });
    const { initUI, openFolderDesktop, closeFolders } = await import('../js/ui.js');
    initUI({ items: [], S: {}, BEL: new Map(), bupd() {}, breg() {}, bunreg() {} });
    const tile = doc.createElement('button');
    tile.className = 'icon';
    tile.appendChild(doc.createElement('div')).className = 'dyn-folder-box';
    doc.body.appendChild(tile);
    openFolderDesktop({ id: 'f', children: [] }, tile);
    const zoom = animations.find(a => a.el.className === 'folder-outer' && a.keyframes[0].transform);
    assert.ok(zoom, 'the folder did not zoom');
    const [x, y, s] = zoom.keyframes[0].transform.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g).map(Number);
    const outer = { left: 420, top: 200 };
    const left = outer.left + x + (panelRect.left - outer.left) * s;
    const top = outer.top + y + (panelRect.top - outer.top) * s;
    assert.ok(Math.abs(panelRect.width * s - tileRect.width) < 1e-6, `width ${panelRect.width}: not the tile width`);
    assert.ok(
      Math.abs(left - tileRect.left) < 1e-6,
      `width ${panelRect.width}: starts ${left - tileRect.left}px off the tile`,
    );
    assert.ok(
      Math.abs(top + (panelRect.height * s) / 2 - (tileRect.top + tileRect.height / 2)) < 1e-6,
      `width ${panelRect.width}: not centred on the tile`,
    );
    closeFolders();
  }
});

test('search opens a phone folder the same way a tap does', () => {
  assert.match(ui, /export function openFolderMobile\(folder, tile\) \{/);
  assert.match(ui, /const isz = Math\.round\(Math\.min\(cw2, rh \* 0\.8, maxIsz\)\);\s*phoneGrid = true;/);
  assert.match(overlay, /if \(!phoneGrid\) return;/, 'search waits for the home grid, as a tap does');
  const spotlight = read('js/spotlight.js');
  assert.match(spotlight, /if \(isMob\(\)\) openFolderMobile\(app\);/);
  assert.doesNotMatch(spotlight, /\b(393|430)\b/, 'search sizes the folder itself again');
});

test('an icon in a desktop folder has the same corner as on the home grid', () => {
  const desktop = ui.slice(ui.indexOf('export function openFolderDesktop('), ui.indexOf('function mFolder('));
  assert.match(desktop, /mkWrap\(child, iw, Math\.round\(iw \* ICON_R\), isz, 'iwrap'\)/);
  /* The home grid's corner is checked by building it in type-scale.test.mjs. */
});

test('a phone folder has its own status-bar strip, so the status bar keeps its tint', () => {
  assert.match(overlay, /ov\.append\(mk\('div', \{ className: 'top-edge', ariaHidden: 'true' \}\), titleEl, box\);/);
});

/* Safari draws no backdrop blur below opacity 1. A backdrop-filter on the
   dialog hides its status-bar strip from iOS. */
test('a phone folder fades its dim and blur on a layer under the dialog, never the overlay opacity', () => {
  assert.match(motion, /const faded = parts;/);
  assert.match(overlay, /shrink = folderMotion\(ov, \[titleEl, box\], tile, box, true\);/);
  assert.match(motion, /\.\.\.faded\.map\(fade\)/);
  assert.match(motion, /from: now\[i\]/);
  assert.match(
    css,
    /body\.is-mob \.folder-overlay-mobile \{ background:none !important; backdrop-filter:none !important \}/,
  );
  assert.match(
    css,
    /body\.is-mob \.folder-overlay-mobile::before \{\s*content:''; position:fixed; inset:0; z-index:-1; pointer-events:none;\s*background-color:transparent;\s*backdrop-filter:blur\(0px\) brightness\(1\);\s*transition:background-color \.155s cubic-bezier\(\.437,\.79,\.577,\.634\), backdrop-filter \.155s cubic-bezier\(\.437,\.79,\.577,\.634\);/,
  );
  assert.match(
    css,
    /body\.is-mob \.folder-overlay-mobile\[open\]::before \{\s*background-color:var\(--folder-scrim-mobile\);\s*backdrop-filter:blur\(var\(--folder-blur\)\) brightness\(var\(--folder-dim\)\);\s*transition-duration:\.2s; transition-timing-function:cubic-bezier\(\.216,0,\.483,\.987\);/,
  );
  assert.match(
    css,
    /@starting-style \{\s*body\.is-mob \.folder-overlay-mobile\[open\]::before \{ background-color:transparent; backdrop-filter:blur\(0px\) brightness\(1\) \}/,
  );
  assert.match(
    css,
    /@starting-style \{\s*html\[data-transparency="reduce"\] body\.is-mob \.folder-overlay-mobile\[open\]::before \{/,
  );
});
