// @ts-check
import { onFrame, requestFrame, setScripted } from '/js/frame-motion.js?v=0f77b7c2';
import { createGlass } from '/js/glass-backdrop.js?v=f23253a3';
import { createGlassContext } from '/js/glass-gpu.js?v=b76eb9ed';
import { loadSamplingImage } from '/js/label-contrast.js?v=4c71668c';

/** The dashboard's glass surfaces, for the glass layer.
    @type {import('/js/glass-backdrop.js?v=f23253a3').GlassSite} */
export const DASHBOARD_GLASS = {
  /* Keep in step with the rim list in dashboard.css. */
  surfaces:
    '.glass-surface, #dock, #dots, #mob-search-pill, .widget[data-card="translucent"], .mob-widget-card[data-card="translucent"], html[data-clear] :is(.widget, .mob-widget-card)[data-clears], .empty-state-btn, .api-error-btn',
  overlays: '.folder-overlay, .folder-overlay-mobile',
  kind(el) {
    const cl = el.classList;
    const clearMode = el.ownerDocument?.documentElement.hasAttribute('data-clear') === true;
    if (cl.contains('dyn-fold-wrap') || cl.contains('folder-icon-grid')) return 'tile';
    if (clearMode && cl.contains('plate-clear')) return 'plate';
    if (el.id === 'dock') return 'dock';
    if (el.id === 'mob-search-pill') return 'pill';
    const card = cl.contains('widget') || cl.contains('mob-widget-card');
    if (card && (el.dataset.card === 'translucent' || (clearMode && 'clears' in el.dataset))) return 'card';
    return undefined;
  },
  inset: el => Number.parseFloat(el.style.getPropertyValue('--pill-inset')) || 0,
  vars: {
    bend: '--glass-bend',
    dispersion: '--glass-dispersion',
    brightness: '--bg-brightness',
    folderBend: '--glass-folder-bend',
    folderTint: '--glass-folder',
    folderFrost: '--glass-folder-frost',
    folderDim: '--folder-dim',
    folderBlur: '--folder-blur',
  },
  canvas: { base: 'glass-canvas', folder: 'glass-folder-canvas' },
  /* dashboard.css clears the folder panel's fill only while this is set. */
  drawn: 'data-glass-drawn',
  solid: doc => doc.documentElement.dataset.transparency === 'reduce',
  solidAttribute: 'data-transparency',
  surfaceAttributes: ['data-clear'],
  compact: doc => doc.body.classList.contains('is-mob'),
  cssOnly: ov => ov.classList.contains('folder-overlay-mobile'),
};

/** @type {ReturnType<typeof createGlass>|null} */
let glass = null;
/** @type {ReturnType<typeof createGlassContext>|undefined} */
let gpu;

export function startGlass() {
  glass = createGlass({
    doc: document,
    win: window,
    createRenderer: (canvas, options) => {
      if (gpu === undefined) gpu = createGlassContext();
      return gpu?.layer(canvas, options) ?? null;
    },
    onFrame,
    requestFrame,
    setScripted,
    corsCopy: loadSamplingImage,
    log: (...args) => console.warn('[glass]', ...args),
    site: DASHBOARD_GLASS,
  });
  glass.start();
}

/** @param {HTMLImageElement|null} img decoded @param {string} size as --bg-size */
export const glassWallpaper = (img, size) => glass?.setWallpaper(img, size);
/** @param {HTMLElement} ov @param {HTMLElement} el @param {DOMRect} rest the panel's rect at rest
    @returns {HTMLCanvasElement|null} the panel's glass canvas */
export const openFolderGlass = (ov, el, rest) => glass?.openFolder(ov, el, rest) ?? null;
