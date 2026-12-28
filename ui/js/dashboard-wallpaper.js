import {
  applyBackground,
  BACKDROP,
  decoded,
  defaultWallpaperUrl,
  parseWallpaperUrl,
  rememberBackground,
  resolveBackground,
  showBackground,
  usesDefaultWallpaper,
} from '/js/background.js?v=82ac19e9';
import { glassWallpaper } from '/js/dashboard-glass.js?v=d10302ea';
import {
  addressNamesPicture,
  applyLabelTones,
  averageColor,
  loadSamplingImage,
  readStoredSample,
  sameSample,
  sampleImage,
  sampleKey,
  solidColors,
  solidGrid,
  toneForColor,
  writeStoredSample,
} from '/js/label-contrast.js?v=cbe9bac7';
import { t } from '/js/i18n.js?v=6224d6b3';
import { pageTheme } from '/js/palette.js?v=8406ec36';
import { creditPlacement, showPhotoCredit } from '/js/photo-credit.js?v=eab7b82f';
import { el, storeGet, storeSet, titleWhenTruncated } from '/js/utils.js?v=0382af3e';
import { hasBootColour, saveBootHint, wallpaperSettings } from '/js/wallpaper-cache.js?v=dfced102';

const CREDIT_EDGE = 20;
const SAMPLE_STORE = 'sy-label-sample';
const RECHECK_MS = 3000;

const themeTone = () => (pageTheme() === 'light' ? 'dark' : 'light');

function placeCredit() {
  const credit = el('photo-credit');
  if (!credit || credit.hidden) return;
  if (document.body.classList.contains('is-mob')) {
    credit.removeAttribute('data-place');
    credit.style.removeProperty('max-width');
    return;
  }
  const dock = document.body.classList.contains('no-dock') ? null : el('dock').getBoundingClientRect();
  const { place, maxWidth } = creditPlacement(
    window.innerWidth,
    dock,
    document.documentElement.dir === 'rtl',
    CREDIT_EDGE,
  );
  credit.dataset.place = place;
  credit.style.maxWidth = `${maxWidth}px`;
}

/** @param {import('/js/dashboard-state.js?v=41ad5eb2').DashboardState} dash */
export function createWallpaper(dash) {
  /* A sampled wallpaper grid, or one tone for a solid colour. Null on both leaves
     the labels as they are. */
  let bgTone = { grid: null, tone: null };
  /* Held so a resize re-samples without fetching the image again. */
  let _bgSample = null;
  let _shownWallpaper = '';
  let _bgCall = 0;

  let toneFrame = 0;
  function toneNow() {
    toneFrame = 0;
    placeCredit();
    applyLabelTones(bgTone);
    /* Same frame: both need the layout the build produced, and both re-run on a
       rebuild and a resize for the same reason. */
    titleWhenTruncated();
  }

  function retone() {
    if (toneFrame) return;
    toneFrame = requestAnimationFrame(toneNow);
  }

  function flushTone() {
    if (!toneFrame) return;
    cancelAnimationFrame(toneFrame);
    toneNow();
  }
  window.addEventListener('sy:glass', retone);

  async function sampleWallpaper(url, brightness, fit, call) {
    const stored = readStoredSample(
      storeGet(SAMPLE_STORE),
      sampleKey(url, window.innerWidth, window.innerHeight, brightness, fit, BACKDROP),
    );
    const before = bgTone;
    if (stored) {
      bgTone = { ...stored, tone: themeTone() };
      retone();
    }
    const sameOrigin = parseWallpaperUrl(url)?.origin === location.origin;
    const img = await (sameOrigin ? decoded(url) : loadSamplingImage(url));
    if (call !== _bgCall) return;
    _bgSample = img ? { img, url, brightness, fit } : null;
    if (!img && stored) bgTone = before;
    if (!stored || !img) {
      resampleBg();
      if (img) saveBootHint({ color: averageColor(img, brightness) });
      return;
    }
    if (!hasBootColour()) saveBootHint({ color: averageColor(img, brightness) });
    if (addressNamesPicture(url, location.origin)) return;
    /* Keep the recheck. This address can serve a new picture, and the stored
       tones would then stay wrong. */
    setTimeout(() => {
      if (call === _bgCall) resampleBg(true);
    }, RECHECK_MS);
  }

  function resampleBg(recheck = false) {
    if (!_bgSample) return retone();
    const { img, url, brightness, fit } = _bgSample;
    const vw = window.innerWidth,
      vh = window.innerHeight;
    const sample = sampleImage(img, vw, vh, brightness, fit, BACKDROP);
    if (sample) {
      if (recheck && sameSample(bgTone, sample)) return;
      storeSet(SAMPLE_STORE, writeStoredSample(sampleKey(url, vw, vh, brightness, fit, BACKDROP), sample));
      if (recheck) saveBootHint({ color: averageColor(img, brightness) });
    }
    bgTone = { grid: sample?.grid ?? null, colors: sample?.colors ?? null, tone: themeTone() };
    retone();
  }

  /** @param {HTMLElement} root @param {any} bg @param {number} call */
  async function showWallpaper(root, bg, call) {
    const prev = _shownWallpaper;
    await decoded(bg.url);
    if (call !== _bgCall) return;
    _shownWallpaper = bg.url;
    flushTone();
    showBackground(root, bg, { prev: !!prev, animate: !!prev || document.body.classList.contains('ready') });
  }

  async function applyBg() {
    const call = ++_bgCall;
    const root = document.documentElement;
    bgTone = _shownWallpaper ? { ...bgTone, tone: themeTone() } : { grid: null, tone: themeTone() };
    retone();
    let bg = null;
    try {
      bg = await resolveBackground(wallpaperSettings(dash.S));
    } catch {}
    if (call !== _bgCall) return;
    if (!bg) {
      root.style.removeProperty('--boot-bg');
      if (_shownWallpaper) return resampleBg();
      rememberBackground(dash.S.background, null);
      showPhotoCredit(el('photo-credit'), null);
      return;
    }
    rememberBackground(dash.S.background, bg);
    showPhotoCredit(el('photo-credit'), bg.credit ?? null, t('home.photoBy'));
    const fresh = bg.url && bg.url !== _shownWallpaper;
    if (fresh) await sampleWallpaper(bg.url, Number(bg.brightness), bg.fit, call);
    if (call !== _bgCall) return;
    if (fresh) await showWallpaper(root, bg, call);
    else applyBackground(root, bg);
    if (call !== _bgCall) return;
    glassWallpaper(bg.url ? await decoded(bg.url) : null, bg.size);
    if (call !== _bgCall) return;
    if (bg.url) {
      if (!fresh) await sampleWallpaper(bg.url, Number(bg.brightness), bg.fit, call);
      return;
    }
    bgTone = { grid: solidGrid(bg.color), colors: solidColors(bg.color), tone: toneForColor(bg.color) ?? themeTone() };
    retone();
  }

  /** @param {string} theme */
  async function prepare(theme) {
    if (!usesDefaultWallpaper(wallpaperSettings(dash.S))) return;
    const url = defaultWallpaperUrl(theme);
    if (url === _shownWallpaper) return;
    const img = await decoded(url);
    if (!img) return;
    const vw = window.innerWidth,
      vh = window.innerHeight;
    const key = sampleKey(url, vw, vh, 1, 'fill', BACKDROP);
    if (readStoredSample(storeGet(SAMPLE_STORE), key)) return;
    const sample = sampleImage(img, vw, vh, 1, 'fill', BACKDROP);
    if (sample) storeSet(SAMPLE_STORE, writeStoredSample(key, sample));
  }

  return { applyBg, retone, resampleBg, prepare };
}

/** @typedef {ReturnType<typeof createWallpaper>} Wallpaper */
