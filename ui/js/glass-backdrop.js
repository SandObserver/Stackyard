// @ts-check
import { MAX_SCALE } from '/js/glass-gpu.js?v=32501503';

/** @typedef {import('/js/glass-gpu.js?v=32501503').GlassLook} GlassLook */
/** @typedef {import('/js/glass-gpu.js?v=32501503').GlassItem} GlassItem */
/** @typedef {import('/js/glass-gpu.js?v=32501503').GlassRenderer|null} Renderer */

/** Frames with nothing moving before the layer stops measuring. */
const STILL_FRAMES = 8;
/** The GPU blur radius for a CSS blur radius. It samples a quarter-size copy. */
const GPU_BLUR_SCALE = 0.4;
const RESIZE_SETTLE_MS = 150;
const BOX_STEP = 64;
const SHRINK_AFTER_MS = 1000;

/** @param {number} w @param {number} h @param {string} size @param {number} vw @param {number} vh */
export function wallpaperBox(w, h, size, vw, vh) {
  const s = size === 'contain' ? Math.min(vw / w, vh / h) : Math.max(vw / w, vh / h);
  return [(vw - w * s) / 2, (vh - h * s) / 2, w * s, h * s];
}

/** The bitmap size for a picture shown at coverWidth CSS px: never larger than
    the picture, never larger than the GPU accepts.
    @param {number} w @param {number} h @param {number} coverWidth @param {number} limit
    @returns {[number, number]} */
export function bitmapSize(w, h, coverWidth, limit) {
  const scale = Math.min(1, coverWidth / w, limit / w, limit / h);
  return [Math.max(1, Math.min(limit, Math.round(w * scale))), Math.max(1, Math.min(limit, Math.round(h * scale)))];
}

/** A colour as four numbers from 0 to 1, from rgb(), rgba() or the space form.
    @param {string} text @returns {number[]} */
export function unitColour(text) {
  const [r = 0, g = 0, b = 0, a = 1] = (text.match(/[\d.]+/g) ?? []).map(Number);
  return [r / 255, g / 255, b / 255, a];
}

/** @typedef {{ canvas: HTMLCanvasElement, gl: Renderer, blur: boolean, box: number[], dpr: number, fitted: boolean,
      blurPx: number, last: { items: GlassItem[], look: GlassLook }|null }} Layer */

/** @typedef {{
      doc: Document,
      win: Window & typeof globalThis,
      createRenderer: (canvas: HTMLCanvasElement, options?: { blur?: boolean }) => Renderer,
      onFrame: typeof import('/js/frame-motion.js?v=53045133').onFrame,
      requestFrame: typeof import('/js/frame-motion.js?v=53045133').requestFrame,
      setScripted: typeof import('/js/frame-motion.js?v=53045133').setScripted,
      corsCopy: (url: string) => Promise<HTMLImageElement|null>,
      log: (...args: unknown[]) => void,
      site: GlassSite,
    }} GlassEnv */

/** What a page tells the glass about itself. `surfaces` get glass; surfaces inside an
    `overlays` element are left to that overlay's own layer. `vars` name the custom
    properties read for the look. `drawn` is set on an overlay while its layer draws.
    `solid` turns the glass off; a change to `solidAttribute` on the root rechecks it.
    A change to one of `surfaceAttributes` on the root rescans the surfaces.
    @typedef {{
      surfaces: string,
      overlays: string,
      kind: (el: HTMLElement) => GlassItem['kind'],
      inset: (el: HTMLElement) => number,
      vars: { bend: string, dispersion: string, brightness: string, folderBend: string,
        folderTint: string, folderFrost: string, folderDim: string, folderBlur: string },
      canvas: { base: string, folder: string },
      drawn: string,
      solid: (doc: Document) => boolean,
      solidAttribute: string,
      surfaceAttributes: string[],
      compact: (doc: Document) => boolean,
      cssOnly: (ov: HTMLElement) => boolean,
    }} GlassSite */

/** The GPU glass behind every clear glass surface, and the folder panel's own layer.
    @param {GlassEnv} env */
export function createGlass(env) {
  const { doc, win, site } = env;
  const V = site.vars;
  /** @type {MediaQueryList|null} */
  let forcedColors = null;
  const blocked = () => site.solid(doc) || !!forcedColors?.matches;

  /** @type {{ bitmap: ImageBitmap, box: number[], natural: [number, number] }|null} */
  let wallpaper = null;
  /** @type {Layer|null} */
  let base = null;
  /** @type {Layer|null} */
  let folder = null;
  /** @type {Set<Element>} */
  const tracked = new Set();
  /** @type {WeakMap<Element, { radius: number, w: number, h: number }>} */
  const shapes = new WeakMap();
  /** @type {GlassLook} */
  /** @type {GlassLook} */
  let look = { bend: 0, dispersion: 0, brightness: 1, tint: [0, 0, 0, 0], frost: [0, 0, 0, 0] };
  /** @typedef {{ left: number, top: number, width: number, height: number }} Rect */
  /** @type {{ el: HTMLElement, ov: HTMLElement, look: GlassLook, radius: number, rest: Rect, dirty: boolean }|null} */
  let panel = null;
  let lastSig = '';
  let still = 0;
  let uploads = 0;
  let resized = false;
  let source = { img: /** @type {HTMLImageElement|null} */ (null), size: 'cover' };

  const css = (/** @type {Element} */ el) => win.getComputedStyle(el);
  /** @param {Element} el @param {string} name */
  const num = (el, name) => Number.parseFloat(css(el).getPropertyValue(name));
  /** A token that is unset reads as `fallback`; 0 stays 0. @param {Element} el @param {string} name @param {number} fallback */
  const numOr = (el, name, fallback) => {
    const v = num(el, name);
    return Number.isFinite(v) ? v : fallback;
  };

  function dropPanel() {
    if (!panel) return;
    panel.ov.removeAttribute(site.drawn);
    panel = null;
  }

  function loseFolderLayer() {
    if (!folder) return;
    releaseLayer(folder);
    folder.gl = null;
    /* Keep. A restore redraws last over the open folder's CSS fill. */
    folder.last = null;
    folder.canvas.hidden = true;
    dropPanel();
  }

  /** @param {string} className @param {boolean} blur @returns {Layer|null} */
  function makeLayer(className, blur) {
    const canvas = doc.createElement('canvas');
    canvas.className = className;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.hidden = true;
    /** @type {Layer} */
    /** @type {Layer} */
    const layer = {
      canvas,
      gl: env.createRenderer(canvas, { blur }),
      blur,
      box: [0, 0, 0, 0],
      dpr: 0,
      fitted: false,
      blurPx: 0,
      last: null,
    };
    if (!layer.gl) return null;
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      env.log('GPU context lost', className);
      layer.gl = null;
      if (layer === folder) loseFolderLayer();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      layer.gl = env.createRenderer(canvas, { blur });
      layer.gl?.resize(layer.box[2], layer.box[3], layer.box[0], layer.box[1]);
      const ok = layer.gl?.setWallpaper(wallpaper?.bitmap ?? null, wallpaper?.box ?? [0, 0, 1, 1], layer.blurPx);
      if (!ok) layer.gl = null;
      if (layer.last) layer.gl?.draw(layer.last.items, layer.last.look);
    });
    return layer;
  }

  /** @param {Layer} layer @param {GlassItem[]} items @param {GlassLook} itemLook */
  function drawLayer(layer, items, itemLook) {
    layer.canvas.hidden = !items.length;
    layer.last = { items, look: itemLook };
    layer.gl?.draw(items, itemLook);
  }

  /** Returns true when it resized, which clears the canvas. Redraw in the same frame.
      @param {Layer} layer @param {number[]} box @param {boolean} [styled] also move the canvas element */
  function place(layer, box, styled = false) {
    const dpr = win.devicePixelRatio || 1;
    if (dpr === layer.dpr && box.every((v, i) => v === layer.box[i])) return false;
    layer.box = box;
    layer.dpr = dpr;
    layer.gl?.resize(box[2], box[3], box[0], box[1]);
    if (styled) {
      const st = layer.canvas.style;
      st.inset = `${box[1]}px auto auto ${box[0]}px`;
      st.width = `${box[2]}px`;
      st.height = `${box[3]}px`;
    }
    return true;
  }

  /** @param {Layer} layer */
  function releaseLayer(layer) {
    place(layer, [0, 0, 0, 0]);
  }

  /** @param {GlassItem[]} items */
  function boundsOf(items) {
    if (!items.length) return [0, 0, 0, 0];
    let x0 = Number.POSITIVE_INFINITY;
    let y0 = Number.POSITIVE_INFINITY;
    let x1 = Number.NEGATIVE_INFINITY;
    let y1 = Number.NEGATIVE_INFINITY;
    for (const { rect } of items) {
      x0 = Math.min(x0, rect.left);
      y0 = Math.min(y0, rect.top);
      x1 = Math.max(x1, rect.left + rect.width);
      y1 = Math.max(y1, rect.top + rect.height);
    }
    const vw = doc.documentElement.clientWidth;
    const vh = win.innerHeight;
    const left = Math.max(0, Math.floor((x0 - 1) / BOX_STEP) * BOX_STEP);
    const top = Math.max(0, Math.floor((y0 - 1) / BOX_STEP) * BOX_STEP);
    const right = Math.min(vw, Math.ceil((x1 + 1) / BOX_STEP) * BOX_STEP);
    const bottom = Math.min(vh, Math.ceil((y1 + 1) / BOX_STEP) * BOX_STEP);
    return right > left && bottom > top ? [left, top, right - left, bottom - top] : [0, 0, 0, 0];
  }

  function viewportBox() {
    return [0, 0, doc.documentElement.clientWidth, win.innerHeight];
  }

  /** @param {number[]} a @param {number[]} b */
  function unionOf(a, b) {
    if (!a[2] || !a[3]) return b;
    if (!b[2] || !b[3]) return a;
    const left = Math.min(a[0], b[0]);
    const top = Math.min(a[1], b[1]);
    return [left, top, Math.max(a[0] + a[2], b[0] + b[2]) - left, Math.max(a[1] + a[3], b[1] + b[3]) - top];
  }

  function settleBase() {
    if (!base?.last) return;
    if (place(base, boundsOf(base.last.items), true)) base.gl?.draw(base.last.items, base.last.look);
  }

  function readLook() {
    const root = css(doc.documentElement);
    const read = (/** @type {string} */ name) => Number.parseFloat(root.getPropertyValue(name)) || 0;
    look = {
      bend: read(V.bend),
      dispersion: read(V.dispersion),
      brightness: Number.parseFloat(root.getPropertyValue(V.brightness)) || 1,
      tint: [0, 0, 0, 0],
      frost: [0, 0, 0, 0],
    };
  }

  /** @param {number[]} c @param {number} k */
  const frostOf = (c, k) => [c[0], c[1], c[2], c[3] * k];

  /** @param {HTMLElement} ov @returns {GlassLook} */
  function folderLook(ov) {
    const [r, g, b, a] = unitColour(css(ov).backgroundColor);
    return {
      ...look,
      bend: look.bend * numOr(doc.documentElement, V.folderBend, 1),
      brightness: look.brightness * Math.sqrt(num(ov, V.folderDim) || 1),
      tint: [r, g, b, a * 0.5],
      frost: frostOf(
        unitColour(css(doc.documentElement).getPropertyValue(V.folderTint)),
        numOr(doc.documentElement, V.folderFrost, 1),
      ),
    };
  }

  /** @param {Element} el */
  function visible(el) {
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }

  /** @param {Element} el @param {DOMRect} r */
  function radiusOf(el, r) {
    let m = shapes.get(el);
    if (!m || m.w !== r.width || m.h !== r.height) {
      m = { radius: Number.parseFloat(css(el).borderTopLeftRadius) || 0, w: r.width, h: r.height };
      shapes.set(el, m);
    }
    return m.radius;
  }

  /** Returns whether anything moved. */
  function paintBase() {
    if (!base) return false;
    /** @type {GlassItem[]} */
    const items = [];
    let sig = '';
    for (const el of tracked) {
      if (!el.isConnected || !el.matches(site.surfaces)) {
        tracked.delete(el);
        continue;
      }
      const r = el.getBoundingClientRect();
      if (!r.width || r.bottom < 0 || r.right < 0 || r.top > win.innerHeight || r.left > win.innerWidth) continue;
      if (el.closest(site.overlays) || !visible(el)) continue;
      const inset = site.inset(/** @type {HTMLElement} */ (el));
      const rect = { left: r.left + inset, top: r.top, width: r.width - 2 * inset, height: r.height };
      if (rect.width <= 0) continue;
      const radius = radiusOf(el, r);
      items.push({ rect, radius, alpha: 1, kind: site.kind(/** @type {HTMLElement} */ (el)) });
      sig += `${rect.left.toFixed(1)},${rect.top.toFixed(1)},${rect.width.toFixed(1)},${rect.height.toFixed(1)},${radius}|`;
    }
    if (sig === lastSig) return false;
    lastSig = sig;
    const need = boundsOf(items);
    let box = need;
    if (base.fitted) {
      const grown = unionOf(base.box, need);
      box = grown.every((v, i) => v === base.box[i]) ? base.box : viewportBox();
    }
    place(base, box, true);
    base.fitted = true;
    drawLayer(base, items, look);
    return true;
  }

  function paintFolder() {
    if (!folder || !panel) return;
    if (!panel.el.isConnected) {
      drawLayer(folder, [], panel.look);
      releaseLayer(folder);
      dropPanel();
      return;
    }
    if (!panel.dirty) return;
    panel.dirty = false;
    const { rest } = panel;
    place(folder, [rest.left, rest.top, rest.width, rest.height]);
    drawLayer(folder, rest.width ? [{ rect: rest, radius: panel.radius, alpha: 1 }] : [], panel.look);
  }

  /** A resize moves the open panel. Measure it only at rest: a moving panel's rect is scaled. */
  function refitPanel() {
    if (!panel) return;
    const r = panel.el.getBoundingClientRect();
    if (Math.abs(r.width - panel.el.offsetWidth) < 1) panel.rest = r;
    panel.dirty = true;
  }

  /* Call only from frame(). Resizing a canvas clears it. */
  function fitLayers() {
    resized = false;
    if (base) base.fitted = false;
    refitPanel();
    if (!wallpaper) return;
    wallpaper.box = wallpaperBox(...wallpaper.natural, source.size, doc.documentElement.clientWidth, win.innerHeight);
    for (const layer of [base, folder]) layer?.gl?.setBox(wallpaper.box);
    lastSig = '';
  }

  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let shrinkTimer;
  let shrinkDue = false;

  function frame() {
    if (!wallpaper) return;
    if (resized) fitLayers();
    paintFolder();
    if (paintBase()) {
      still = 0;
      shrinkDue = false;
      win.clearTimeout(shrinkTimer);
    } else if (++still === STILL_FRAMES) {
      win.clearTimeout(shrinkTimer);
      shrinkTimer = win.setTimeout(() => {
        shrinkDue = true;
        env.requestFrame();
      }, SHRINK_AFTER_MS);
    }
    if (shrinkDue && still >= STILL_FRAMES) {
      shrinkDue = false;
      settleBase();
    }
    if (still < STILL_FRAMES) env.requestFrame();
  }

  function wake() {
    still = 0;
    shrinkDue = false;
    win.clearTimeout(shrinkTimer);
    env.requestFrame();
  }

  /** @param {ParentNode} root */
  function scan(root) {
    const found = [...root.querySelectorAll(site.surfaces)];
    if (root instanceof win.Element && root.matches(site.surfaces)) found.push(root);
    for (const el of found) tracked.add(el);
    if (found.length) wake();
  }

  function forgetRemoved() {
    for (const el of tracked) if (!el.isConnected) tracked.delete(el);
  }

  /** A cross-origin image shown without CORS cannot be uploaded to the GPU.
      @param {HTMLImageElement} img @returns {Promise<HTMLImageElement|null>} */
  function readable(img) {
    if (new URL(img.src).origin === win.location.origin || img.crossOrigin) return Promise.resolve(img);
    return env.corsCopy(img.src);
  }

  const viewport = () => `${doc.documentElement.clientWidth}x${win.innerHeight}@${win.devicePixelRatio || 1}`;
  let uploadedFor = '';

  async function upload() {
    const call = ++uploads;
    const img = source.img;
    uploadedFor = viewport();
    if (base) base.fitted = false;
    let next = null;
    if (img && !blocked() && base?.gl) {
      const limit = base.gl.maxSize;
      try {
        const pic = await readable(img);
        if (call !== uploads) return;
        if (!pic) throw new Error('no CORS copy of the wallpaper');
        const box = wallpaperBox(
          pic.naturalWidth,
          pic.naturalHeight,
          source.size,
          doc.documentElement.clientWidth,
          win.innerHeight,
        );
        const [resizeWidth, resizeHeight] = bitmapSize(
          pic.naturalWidth,
          pic.naturalHeight,
          box[2] * Math.min(win.devicePixelRatio || 1, MAX_SCALE),
          limit,
        );
        const bitmap = await win.createImageBitmap(pic, { resizeWidth, resizeHeight, resizeQuality: 'high' });
        if (call !== uploads) {
          bitmap.close();
          return;
        }
        next = { bitmap, box, natural: /** @type {[number, number]} */ ([pic.naturalWidth, pic.naturalHeight]) };
      } catch (e) {
        env.log('the glass stays CSS:', e);
      }
    }
    wallpaper?.bitmap.close();
    wallpaper = next;
    if (wallpaper && !base?.gl?.setWallpaper(wallpaper.bitmap, wallpaper.box, base.blurPx)) {
      env.log('the GPU refused the wallpaper; the glass stays CSS');
      wallpaper.bitmap.close();
      wallpaper = null;
    }
    if (folder?.gl && !folder.gl.setWallpaper(wallpaper?.bitmap ?? null, wallpaper?.box ?? [0, 0, 1, 1], folder.blurPx))
      loseFolderLayer();
    if (!wallpaper) base?.gl?.setWallpaper(null, [0, 0, 1, 1], 0);
    env.setScripted(!!wallpaper);
    lastSig = '';
    if (panel) panel.dirty = true;
    if (wallpaper) {
      prepareFolder();
      wake();
      return;
    }
    dropPanel();
    for (const layer of [base, folder]) {
      if (!layer) continue;
      drawLayer(layer, [], look);
      releaseLayer(layer);
    }
  }

  function prepareFolder() {
    if (folder) return;
    const idle = win.requestIdleCallback ?? /** @type {(fn: () => void) => void} */ (fn => win.setTimeout(fn, 200));
    const make = () => {
      if (folder || !wallpaper || site.compact(doc)) return;
      if (base?.gl && !base.gl.blurReady()) {
        idle(make);
        return;
      }
      folder = makeLayer(site.canvas.folder, true);
      if (!folder) return;
      folder.blurPx = num(doc.body, V.folderBlur) * GPU_BLUR_SCALE;
      if (!folder.gl?.setWallpaper(wallpaper.bitmap, wallpaper.box, folder.blurPx)) folder.gl = null;
      doc.body.append(folder.canvas);
    };
    idle(make);
  }

  /** Call again after a theme or brightness change.
      @param {HTMLImageElement|null} img decoded @param {string} size as --bg-size */
  function setWallpaper(img, size) {
    if (!base) return;
    readLook();
    if (img === source.img && size === source.size) {
      if (panel?.ov.isConnected) {
        panel.look = folderLook(panel.ov);
        panel.dirty = true;
      }
      lastSig = '';
      wake();
      return;
    }
    source = { img, size };
    upload();
  }

  /** Draws the panel's glass once, into a canvas inside the panel, so the glass
      moves and scales with it. Returns that canvas, or null when the panel keeps its CSS fill.
      @param {HTMLElement} ov @param {HTMLElement} el @param {Rect} rest the panel's rect at rest
      @returns {HTMLCanvasElement|null} */
  function openFolder(ov, el, rest = el.getBoundingClientRect()) {
    if (site.cssOnly(ov)) return null;
    if (!folder) prepareFolder();
    if (!folder?.gl || !wallpaper) return null;
    const blurPx = num(ov, V.folderBlur) * GPU_BLUR_SCALE;
    if (blurPx !== folder.blurPx) {
      folder.blurPx = blurPx;
      if (!folder.gl.setWallpaper(wallpaper.bitmap, wallpaper.box, blurPx)) {
        loseFolderLayer();
        return null;
      }
    }
    el.prepend(folder.canvas);
    ov.setAttribute(site.drawn, '');
    panel = {
      el,
      ov,
      look: folderLook(ov),
      radius: Number.parseFloat(css(el).borderTopLeftRadius) || 0,
      rest: { left: rest.left, top: rest.top, width: rest.width, height: rest.height },
      dirty: true,
    };
    wake();
    return folder.canvas;
  }

  function start() {
    forcedColors = win.matchMedia('(forced-colors: active)');
    base = makeLayer(site.canvas.base, false);
    if (!base) {
      env.log('no WebGL2 renderer; the glass stays CSS');
      return;
    }
    doc.body.prepend(base.canvas);
    env.onFrame(frame);
    scan(doc);
    new win.MutationObserver(records => {
      let removed = false;
      for (const r of records) {
        if (r.type === 'childList') {
          for (const node of r.addedNodes) if (node instanceof win.Element) scan(node);
          removed ||= r.removedNodes.length > 0;
        } else if (r.attributeName === 'class' || r.attributeName === 'data-card') {
          scan(/** @type {Element} */ (r.target));
        }
      }
      if (removed) forgetRemoved();
      wake();
    }).observe(doc.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'data-card', 'style', 'hidden', 'open'],
    });
    for (const type of ['transitionrun', 'transitionstart', 'animationstart', 'scroll'])
      win.addEventListener(type, wake, { capture: true, passive: true });
    win.addEventListener('scroll', refitPanel, { capture: true, passive: true });
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let resizing;
    win.addEventListener('resize', () => {
      resized = true;
      wake();
      win.clearTimeout(resizing);
      resizing = win.setTimeout(() => {
        if (source.img && viewport() !== uploadedFor) upload();
      }, RESIZE_SETTLE_MS);
    });
    forcedColors.addEventListener('change', upload);
    const watchDensity = () => {
      win.matchMedia(`(resolution: ${win.devicePixelRatio || 1}dppx)`).addEventListener(
        'change',
        () => {
          resized = true;
          wake();
          if (source.img) upload();
          watchDensity();
        },
        { once: true },
      );
    };
    watchDensity();
    new win.MutationObserver(upload).observe(doc.documentElement, { attributeFilter: [site.solidAttribute] });
    new win.MutationObserver(() => {
      scan(doc);
      wake();
    }).observe(doc.documentElement, { attributeFilter: site.surfaceAttributes });
  }

  /** What the glass holds now. For tests and the console. */
  function stats() {
    return { live: !!wallpaper, tracked: tracked.size, folderLayer: !!folder?.gl, panelDrawn: !!panel };
  }

  return { start, setWallpaper, openFolder, stats };
}
