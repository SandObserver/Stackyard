// @ts-check
import { PORTRAIT_QUERY } from '/js/layout.js?v=165f6c8c';
import { pageTheme } from '/js/palette.js?v=8406ec36';
import { cssColor, sanitizeCssUrl } from '/js/utils.js?v=0382af3e';
import {
  loadWallpaper,
  saveBootHint,
  saveWallpaper,
  sizedWallpaperUrl,
  validCredit,
} from '/js/wallpaper-cache.js?v=dfced102';

export const BACKDROP = '#0d1117';

const DEFAULT_BRIGHTNESS = 0.62;

/** @typedef {{ name: string, profile: string, site: string }} PhotoCredit */
/** @typedef {{ image: string, color: string, brightness: string, size: string,
                url: string|null, fit: 'fit'|'fill', credit: PhotoCredit|null }} Background */

/** @param {any} bg @param {string|null} [wallpaperUrl] @param {PhotoCredit|null} [credit]
    @returns {Background|null} */
export function backgroundFor(bg, wallpaperUrl = null, credit = null) {
  const s = bg || {};
  if (s.type === 'color' && s.color) {
    return {
      image: 'none',
      color: cssColor(s.color, BACKDROP),
      brightness: '1',
      size: 'cover',
      url: null,
      fit: 'fill',
      credit: null,
    };
  }
  const url = s.type === 'url' ? s.url : s.type === 'unsplash' ? wallpaperUrl : null;
  if (!url) return null;
  const fit = s.type === 'url' && s.fit === 'fit' ? 'fit' : 'fill';
  const brightness = Number(s.brightness ?? DEFAULT_BRIGHTNESS);
  return {
    image: `url('${sanitizeCssUrl(url)}')`,
    color: BACKDROP,
    brightness: String(Number.isFinite(brightness) ? brightness : DEFAULT_BRIGHTNESS),
    size: fit === 'fit' ? 'contain' : 'cover',
    url: sanitizeCssUrl(url),
    fit,
    credit: s.type === 'unsplash' ? credit : null,
  };
}

/* Keep the names in step with ui/js/boot-hints.js. */
const DEFAULT_WALLPAPER = '/default-wallpaper-';
const DEFAULT_COLOR = { light: '#f6eedf', dark: '#0e1f2b' };

let shape = { width: -1, phone: false };

/** A page that only gets shorter keeps the phone wallpaper. */
function phoneShape() {
  const width = globalThis.innerWidth;
  const portrait = !!globalThis.matchMedia?.(PORTRAIT_QUERY).matches;
  shape = { width, phone: portrait || (shape.phone && shape.width === width) };
  return shape.phone;
}

/** @param {string} [theme] light or dark; the page's own when left out */
export function defaultWallpaperUrl(theme = pageTheme()) {
  const phone = phoneShape();
  return `${DEFAULT_WALLPAPER}${phone ? 'phone-' : ''}${theme}.avif`;
}

/** Whether these settings show the default wallpaper without fetching anything.
    @param {any} bg */
export function usesDefaultWallpaper(bg) {
  const s = bg || {};
  return !s.type || (s.type === 'url' && !s.url);
}

/** The wallpaper of a dashboard that has none set. @returns {Background} */
export function defaultBackground() {
  const url = defaultWallpaperUrl();
  return {
    image: `url('${url}')`,
    color: DEFAULT_COLOR[pageTheme()],
    brightness: '1',
    size: 'cover',
    url,
    fit: 'fill',
    credit: null,
  };
}

/** Applies the wallpaper again when the default one no longer matches the theme
    or the shape of the page.
    @param {() => unknown} applyBg */
export function watchDefaultWallpaper(applyBg) {
  const root = document.documentElement;
  const recheck = () => {
    const shown = root.style.getPropertyValue('--bg-image');
    if (shown.includes(DEFAULT_WALLPAPER) && !shown.includes(defaultWallpaperUrl())) applyBg();
  };
  matchMedia(PORTRAIT_QUERY).addEventListener('change', recheck);
  window.addEventListener('resize', () => {
    if (innerWidth !== shape.width) recheck();
  });
  new MutationObserver(recheck).observe(root, { attributeFilter: ['data-theme'] });
}

/** @param {HTMLElement} root @param {Background} b */
export function applyBackground(root, b) {
  root.style.setProperty('--bg-image', b.image);
  root.style.setProperty('--bg-color', b.color);
  root.style.setProperty('--bg-brightness', b.brightness);
  root.style.setProperty('--bg-size', b.size);
}

/** @param {HTMLElement} root @param {Background} b
    @param {{ prev: boolean, animate: boolean }} how */
export function showBackground(root, b, { prev, animate }) {
  const style = root.style;
  if (prev) {
    for (const k of ['image', 'size', 'brightness'])
      style.setProperty(`--bg-prev-${k}`, style.getPropertyValue(`--bg-${k}`));
  }
  applyBackground(root, b);
  root.classList.remove('wall-in', 'wall-swap');
  if (!animate) return;
  void root.offsetWidth;
  root.classList.add(prev ? 'wall-swap' : 'wall-in');
  if (prev) setTimeout(() => root.classList.remove('wall-swap'), 450);
}

/** @param {any} bg @returns {Promise<{ url: string, credit: PhotoCredit|null, noKey?: boolean }|null>} */
async function unsplashPhoto(bg) {
  const cached = loadWallpaper(bg);
  if (cached) return cached;
  const r = await fetch('/api/wallpaper', { cache: 'no-store' });
  const d = await r.json();
  if (d.noKey === true) return { url: '', credit: null, noKey: true };
  if (typeof d.url !== 'string' || !d.url) return null;
  const photo = { url: d.url, credit: validCredit(d.credit) };
  saveWallpaper(photo, bg);
  return photo;
}

/** @param {string} url @returns {URL|null} */
export function parseWallpaperUrl(url) {
  try {
    return new URL(url, location.href);
  } catch {
    return null;
  }
}

/** @type {{ href: string, done: Promise<HTMLImageElement|null> }|null} */
let lastDecode = null;

/** Reuses the boot hint's image. One decode per address.
    @param {string} url @returns {Promise<HTMLImageElement|null>} */
export const decoded = url => {
  const href = parseWallpaperUrl(url)?.href;
  if (!href) return Promise.resolve(null);
  if (lastDecode?.href === href) return lastDecode.done;
  const hint = /** @type {any} */ (window).__wallpaperHint;
  /** @type {HTMLImageElement} */
  const img = hint?.src === href ? hint : new Image();
  if (img !== hint) img.src = href;
  const entry = {
    href,
    done: img.decode().then(
      () => img,
      () => {
        if (img.complete && img.naturalWidth) return img;
        if (lastDecode === entry) lastDecode = null;
        return null;
      },
    ),
  };
  lastDecode = entry;
  return entry.done;
};
const thisScreen = () => ({
  width: screen.width,
  height: screen.height,
  dpr: window.devicePixelRatio || 1,
  landscape: screen.orientation ? screen.orientation.type.startsWith('landscape') : innerWidth >= innerHeight,
});

/** @returns {number} milliseconds */
export function firstViewWait() {
  return /** @type {any} */ (window).__wallpaperHint ? 120 : 0;
}

/** @param {any} bg @returns {Promise<Background|null>} */
export async function resolveBackground(bg) {
  const s = bg || {};
  if (usesDefaultWallpaper(s)) return defaultBackground();
  if (s.type === 'unsplash') {
    const photo = await unsplashPhoto(s);
    if (!photo) return null;
    if (photo.noKey) return defaultBackground();
    const url = sizedWallpaperUrl(photo.url, thisScreen());
    if (!(await decoded(url))) return null;
    return backgroundFor(s, url, photo.credit);
  }
  return backgroundFor(s);
}

/** @param {any} settings the background settings @param {Background|null} bg */
export function rememberBackground(settings, bg) {
  if (!bg && settings?.type === 'unsplash') return;
  saveBootHint(bg?.url ? { url: bg.url } : { url: null, color: bg ? bg.color : null });
}
