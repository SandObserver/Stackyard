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

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

const ui = read('js/ui.js');
const css = read('css/dashboard.css');

const overlay = ui.slice(ui.indexOf('export function openFolderMobile('), ui.indexOf('export function buildMobile('));
assert.ok(overlay.length > 0, 'openFolderMobile was renamed or moved');

test('a wide window centres a phone-size folder instead of enlarging it', () => {
  assert.match(overlay, /const ptScale = Math\.min\(vw, WIDEST_PHONE\) \/ BASE_VW;/);
  assert.match(overlay, /boxW = Math\.min\(vw, WIDEST_PHONE\) - margin \* 2/);
  assert.match(overlay, /boxLeft = Math\.round\(\(vw - boxW\) \/ 2\)/);
  assert.match(overlay, /'--left': boxLeft \+ 'px'/);
  assert.match(read('js/mobile-metrics.js'), /export const WIDEST_PHONE = 430;/);
});

test('a pointer click on the scrim closes the folder', () => {
  assert.match(overlay, /ov\.onclick = e => \{\s*if \(e\.target === ov\) closeMob\(\);/);
});

test('the page is inset by the badge overhang', () => {
  assert.match(overlay, /badgeOvh = Math\.min\(Math\.ceil\(11 \* sc\)/, 'the inset must follow the badge scale');
  assert.match(overlay, /pageW = gridInnerW \+ badgeOvh \* 2/);
  assert.match(overlay, /pageH = gridH \+ badgeOvh \* 2/);
});

test('the inset comes out of the box padding, so the icons keep their place', () => {
  assert.match(overlay, /'--pt': padVT - badgeOvh/);
  assert.match(overlay, /'--ph': padH - badgeOvh/);
  assert.match(overlay, /'--pb': padVB - badgeOvh/);
});

test('the inset never exceeds the padding it is taken from', () => {
  assert.match(overlay, /Math\.min\(Math\.ceil\(11 \* sc\), padH, padVT, padVB\)/);
});

test('the icon grid itself is unchanged', () => {
  assert.match(overlay, /folderIconW = Math\.min\(Math\.floor\(\(innerW - gap \* 2\) \/ 3\), isz\)/);
  assert.match(css, /\.dyn-page-grid\s*{[^}]*grid-template-columns:repeat\(3,var\(--fiw\)\)/);
});

test('the strip is measured and moved in padded pages', () => {
  assert.match(overlay, /width: pages\.length \* pageW \+ 'px'/);
  assert.match(overlay, /translateX\(\$\{-pageDir\(\) \* curPage \* pageW\}px\)/);
  assert.doesNotMatch(overlay, /curPage \* gridInnerW/, 'a page step shorter than the page leaves the seam visible');
});

test('the viewport is one padded page', () => {
  assert.match(overlay, /css\(clipW, \{ '--gw': pageW \+ 'px', '--gh': pageH \+ 'px' \}\)/);
});

test('a page clips its own overflow', () => {
  const rule = css.match(/\.dyn-page-grid\s*{[^}]*}/);
  assert.ok(rule, '.dyn-page-grid rule not found');
  assert.match(rule[0], /overflow:hidden/, 'without this the badge crosses into the next page');
  assert.match(rule[0], /padding:var\(--ovh,0\)/);
  assert.match(overlay, /'--ovh': badgeOvh \+ 'px'/);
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

test('reduced motion keeps only the fade', () => {
  assert.match(motion, /prefers-reduced-motion: reduce/);
  assert.match(motion, /!still && tile\?\.isConnected/);
  assert.match(motion, /if \(!from\?\.width\) return \[0, 0, 1\];/);
});

/* The dialog closes at once, so focus goes back to the tile and the dashboard
   stops being inert. Only the picture shrinks away. */
test('a closing folder takes no input and shrinks from where it is', () => {
  assert.match(motion, /const now = opening\.map\(folderNow\);/, 'an interrupted open would jump');
  assert.match(ui, /function folderNow\(tr\) \{\s*const cs = getComputedStyle\(tr\.el\);/);
  assert.match(
    css,
    /:is\(\.folder-overlay, \.folder-overlay-mobile\):not\(\[open\]\) \* \{ pointer-events:none !important \}/,
  );
  assert.match(css, /\.folder-overlay-mobile:not\(\[open\]\) \{ display:block \}/);
  assert.match(
    css,
    /:is\(\.folder-overlay, \.folder-overlay-mobile\):not\(\[open\]\) \{\s*background:none !important; backdrop-filter:none !important;/,
    'a fading blur darkens the top edge of the screen',
  );
  assert.match(motion, /stop = playFolder\(\s*parts\.flatMap/, 'only the panel animates the close');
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
      this.style = { setProperty: (k, v) => (this.style[k] = v) };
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
      const a = { el: this, keyframes, cancel() {}, finished: new Promise(() => {}) };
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
    const zoom = animations.find(a => a.el.className === 'folder-outer');
    assert.ok(zoom, 'the folder did not zoom');
    const [x, y, s] = zoom.keyframes.transform[0].match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g).map(Number);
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

test('search opens a phone folder with the same sizes as its tile', () => {
  assert.match(ui, /export function openFolderMobile\(folder, tile\) \{/);
  assert.match(
    ui,
    /const isz = Math\.round\(Math\.min\(cw \* 0\.9, rh \* 0\.8, maxIsz\)\);\s*phoneGrid = \{ isz, sc \};/,
  );
  assert.match(overlay, /const \{ isz, sc \} = phoneGrid;/);
  const spotlight = read('js/spotlight.js');
  assert.match(spotlight, /if \(MOB\(\)\) openFolderMobile\(app\);/);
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
  assert.match(motion, /const faded = phone \? parts : \[ov\];/);
  assert.match(overlay, /shrink = folderMotion\(ov, \[titleEl, box\], tile, box, true\);/);
  assert.match(motion, /\.\.\.faded\.map\(node => \(\{\s*el: node,\s*prop: \/\*\* @type \{const\} \*\/ \('opacity'\)/);
  assert.match(motion, /from: now\[faded\.length \+ i\]/);
  assert.match(
    css,
    /body\.is-mob \.folder-overlay-mobile \{ background:none !important; backdrop-filter:none !important \}/,
  );
  assert.match(
    css,
    /body\.is-mob \.folder-overlay-mobile::before \{\s*content:''; position:fixed; inset:0; z-index:-1; pointer-events:none;\s*background-color:transparent;\s*backdrop-filter:blur\(0px\) brightness\(1\);\s*transition:background-color \.25s cubic-bezier\(\.32,\.72,0,1\), backdrop-filter \.25s cubic-bezier\(\.32,\.72,0,1\);/,
  );
  assert.match(
    css,
    /body\.is-mob \.folder-overlay-mobile\[open\]::before \{\s*background-color:var\(--folder-scrim-mobile\);\s*backdrop-filter:blur\(var\(--folder-blur\)\) brightness\(var\(--folder-dim\)\);\s*transition-duration:\.3s;/,
  );
  assert.match(
    css,
    /@starting-style \{\s*body\.is-mob \.folder-overlay-mobile\[open\]::before \{ background-color:transparent; backdrop-filter:blur\(0px\) brightness\(1\) \}/,
  );
  assert.match(
    css,
    /@starting-style \{\s*html\[data-theme="light"\] body\.is-mob \.folder-overlay-mobile\[open\]::before,/,
  );
});
