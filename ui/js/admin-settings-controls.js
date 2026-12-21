import { wirePasswordStrength } from '/js/admin-auth.js?v=e823a424';
import { wireLoginService } from '/js/admin-login-service.js?v=f0456a97';
import {
  applyHealthChecks,
  isPastedLink,
  savedWallpaperUrl,
  saveLabelsMode,
  settingsDirty,
  showBgFields,
  showWallpaperFile,
  wireDockerTest,
  wireProxmox,
  wireShuffle,
  wireUnsplashKey,
} from '/js/admin-settings.js?v=cf8247d9';
import {
  apiPost,
  apiUpload,
  clearFieldError,
  errorText,
  initInlineEdit,
  reveal,
  showFieldError,
  toast,
} from '/js/admin-shared.js?v=779af5b8';
import { formatNumber } from '/js/format-number.js?v=263fa390';
import { LANGUAGES, t } from '/js/i18n.js?v=b85e8a06';
import { WALLPAPER_MAX_BYTES } from '/js/limits.js?v=5f233b2c';
import { createListbox } from '/js/listbox.js?v=155dee00';
import { passwordMismatch } from '/js/password-policy.js?v=e16ebd1a';
import { fillUsernames, wireReveal } from '/js/password-reveal.js?v=91f12746';
import {
  applyGlass,
  applyMode,
  fadeTheme,
  GLASS_KEY,
  GLASS_MARKS,
  glassLevel,
  readGlass,
  readMode,
  readReduceTransparency,
  readStyle,
  STYLE_KEY,
  THEME_KEY,
  TRANSPARENCY_KEY,
  watchGlass,
  watchSystemTheme,
  watchTransparency,
  writeGlass,
  writeMode,
  writeReduceTransparency,
  writeStyle,
} from '/js/theme.js?v=6b659428';
import { el, inp, qa, setUserLine } from '/js/utils.js?v=2e77b757';

/* The pickers are built before the catalog loads, so each registers how to
   relabel itself. Without this their options read as raw keys. */
const relabels = [];
const relabel = fn => {
  relabels.push(fn);
  return fn;
};

/** Relabel every Settings picker from the loaded catalog and the saved values. */
export const syncPickerLabels = () => {
  relabels.forEach(fn => fn());
};

/* A typed password never shows in the row.
   @param {Element} valEl @param {string} value */
function renderSecret(valEl, value) {
  const saved = /** @type {HTMLElement} */ (valEl).dataset.saved;
  valEl.textContent = value ? t('widgetCfg.newValueSet') : saved || t('common.notSet');
  valEl.classList.toggle('is-ph', !value && !saved);
}

export function initPasswordRows() {
  const pw = inp('sec-pw');
  const pw2 = inp('sec-pw2');
  if (!pw || !pw2) return;
  const mismatched = () => pw.value !== '' && pw2.value !== '' && passwordMismatch(pw.value, pw2.value);
  const checkMatch = () => {
    clearFieldError(el('ie-pw2'));
    if (mismatched()) showFieldError(el('ie-pw2'), t('setup.mismatch'), { focus: false });
  };
  const settle = () => {
    el('sec-pw-bars')?.classList.add('d-none');
    el('sec-pw-hint')?.classList.add('d-none');
    reveal(el('pw-hint-wrap'), false);
    checkMatch();
  };
  initInlineEdit('ie-pw', 'sec-pw', {
    type: 'password',
    placeholder: () => t('general.passwordPh'),
    fill: false,
    render: renderSecret,
    onCommit: settle,
    onCancel: settle,
  });
  initInlineEdit('ie-pw2', 'sec-pw2', {
    type: 'password',
    placeholder: () => t('setup.confirmPassword'),
    fill: false,
    render: renderSecret,
    onCommit: checkMatch,
    onCancel: checkMatch,
  });
  el('sec-pw-form')?.addEventListener('submit', e => e.preventDefault());
  pw.addEventListener('input', () => {
    reveal(el('ie-pw2-wrap'), pw.value !== '');
    if (!mismatched()) clearFieldError(el('ie-pw2'));
  });
  wireReveal(/** @type {HTMLButtonElement[]} */ (qa('#ie-pw .pw-reveal, #ie-pw2 .pw-reveal')), [pw, pw2]);
  fillUsernames();
}

function initAllInlineEdits() {
  initInlineEdit('ie-ip', 'srv-ip', { placeholder: '192.168.1.100', plain: true });
  initInlineEdit('ie-socket', 'srv-socket', { placeholder: 'http://socket-proxy:2375', plain: true });
  initInlineEdit('ie-pve-url', 'srv-pve-url', { type: 'url', placeholder: 'https://192.168.1.10:8006', plain: true });
  initInlineEdit('ie-pve-token', 'srv-pve-token', { placeholder: 'stackyard@pve!dashboard', plain: true });
  initInlineEdit('ie-hosts', 'srv-hosts', {
    placeholder: () => t('general.allowedHostsNone'),
    empty: () => t('general.allowedHostsNone'),
    plain: true,
  });

  initPasswordRows();
  let meterWired = false;
  el('sec-pw')?.addEventListener('input', () => {
    el('sec-pw-bars')?.classList.remove('d-none');
    el('sec-pw-hint')?.classList.remove('d-none');
    reveal(el('pw-hint-wrap'), true);
    if (meterWired) return;
    meterWired = true;
    wirePasswordStrength('sec-pw', 'sec-pw-bars', 'sec-pw-hint');
  });

  wireUnsplashKey();
  wireShuffle();
  wireProxmox();
  wireDockerTest();
  wireLoginService(settingsDirty);

  const colInp = document.createElement('input');
  colInp.id = 'bg-col-inp';
  document.body.appendChild(colInp);
  initInlineEdit('ie-bgcol', 'bg-col-inp', { placeholder: 'AGVpqBZnzUE', plain: true });

  const urlInp = document.createElement('input');
  urlInp.id = 'bg-url-inp';
  urlInp.type = 'url';
  document.body.appendChild(urlInp);
  initInlineEdit('ie-bgurl', 'bg-url-inp', {
    placeholder: 'https://example.com/photo.jpg',
    plain: true,
    onCommit(v) {
      fetchWallpaperLink(v.trim());
    },
  });
}

function initSecToggle() {
  const en = inp('sec-en');
  if (!en) return;
  function apply(on, now = false) {
    reveal(el('ie-pw-wrap'), on, now);
    reveal(el('ie-pw2-wrap'), on && inp('sec-pw')?.value !== '', now);
  }
  apply(en.checked, true);
  en.addEventListener('change', () => apply(en.checked));
}

function initHealthChecksToggle() {
  const en = inp('srv-hc-en');
  if (!en) return;
  applyHealthChecks(en.checked, true);
  en.addEventListener('change', () => applyHealthChecks(en.checked));
}

function initBgType() {
  const slot = el('bg-type-slot');
  const hidden = inp('bg-type');
  if (!slot || !hidden) return;
  const apply = val => {
    hidden.value = val;
    showBgFields(val);
  };
  const opts = () => [
    { value: 'unsplash', label: t('appearance.sourceUnsplash') },
    { value: 'url', label: t('appearance.sourceUrl') },
    { value: 'color', label: t('appearance.sourceColor') },
  ];
  const box = createListbox({
    id: 'bg-type',
    label: t('appearance.source'),
    options: opts(),
    value: hidden.value || 'unsplash',
    onChange: v => {
      apply(String(v));
      hidden.dispatchEvent(new Event('change', { bubbles: true }));
    },
  });
  slot.appendChild(box.el);
  relabel(() => {
    box.setLabel(t('appearance.source'));
    box.setOptions(opts(), hidden.value);
  });
  apply(hidden.value || 'unsplash');
}

function initBgFit() {
  const slot = el('bg-fit-slot');
  const hidden = inp('bg-fit');
  if (!slot || !hidden) return;
  const apply = val => {
    hidden.value = val;
  };
  const opts = () => [
    { value: 'fill', label: t('appearance.fitFill') },
    { value: 'fit', label: t('appearance.fitContain') },
  ];
  const box = createListbox({
    id: 'bg-fit',
    label: t('appearance.fit'),
    options: opts(),
    value: hidden.value || 'fill',
    onChange: v => {
      apply(String(v));
      hidden.dispatchEvent(new Event('change', { bubbles: true }));
    },
  });
  slot.appendChild(box.el);
  relabel(() => {
    box.setLabel(t('appearance.fit'));
    box.setOptions(opts(), hidden.value);
  });
  apply(hidden.value || 'fill');
}

let wallpaperPick = 0;

/** @param {string} url an image this server holds @returns {void} */
function setWallpaperUrl(url) {
  const urlInp = inp('bg-url-inp');
  if (urlInp) urlInp.value = url;
  const rv = el('ie-bgurl-v');
  if (rv) {
    setUserLine(rv, url, true);
    rv.classList.remove('is-ph');
  }
  showWallpaperFile(url);
  /* Keep this event. The wallpaper saves only after an event, so without it an upload is never saved. */
  (urlInp ?? document).dispatchEvent(new Event('change', { bubbles: true }));
}

function initWallpaperUpload() {
  const input = inp('bg-upload');
  const btn = /** @type {HTMLButtonElement} */ (el('bg-upload-lbl'));
  if (!input || !btn) return;
  input.onchange = async () => {
    const file = /** @type {HTMLInputElement} */ (input).files?.[0];
    if (!file) return;
    const orig = btn.textContent;
    btn.textContent = t('appearance.uploading');
    btn.disabled = true;
    const pick = ++wallpaperPick;
    try {
      const form = new FormData();
      form.append('wallpaper', file, file.name);
      const d = await apiUpload('/api/wallpaper/upload', form, file, WALLPAPER_MAX_BYTES);
      if (pick === wallpaperPick) setWallpaperUrl(d.url);
    } catch (e) {
      if (pick === wallpaperPick && isPastedLink(inp('bg-url-inp')?.value?.trim() || ''))
        setWallpaperUrl(savedWallpaperUrl());
      toast(t('toast.wallpaperFailed', { err: errorText(e) }), 'err');
    } finally {
      btn.textContent = orig;
      btn.disabled = false;
      /** @type {HTMLInputElement} */ (input).value = '';
    }
  };
  btn.onclick = () => /** @type {HTMLInputElement} */ (input).click();
}

/** Downloads a pasted link to this server. The page's content policy refuses an
    image from any other origin.

    @param {string} url @returns {Promise<void>} */
async function fetchWallpaperLink(url) {
  if (!url || url.startsWith('/icons/')) return;
  const pick = ++wallpaperPick;
  try {
    const d = await apiPost('/api/wallpaper/fetch', { url });
    if (pick === wallpaperPick) setWallpaperUrl(d.url);
  } catch (e) {
    if (pick !== wallpaperPick) return;
    /* A link that failed must not replace the wallpaper already saved. */
    setWallpaperUrl(savedWallpaperUrl());
    toast(t('toast.wallpaperFailed', { err: errorText(e) }), 'err');
  }
}

function initAppNames() {
  const slot = el('labels-slot');
  const hidden = inp('set-labels');
  if (!slot || !hidden) return;
  const opts = () => [
    { value: 'always', label: t('appearance.appNamesAlways') },
    { value: 'desktop', label: t('appearance.appNamesDesktop') },
    { value: 'phone', label: t('appearance.appNamesPhone') },
    { value: 'never', label: t('appearance.appNamesNever') },
  ];
  const box = createListbox({
    id: 'labels',
    label: t('appearance.showAppNames'),
    options: opts(),
    value: hidden.value || 'desktop',
    onChange: v => {
      const previous = hidden.value;
      const mode = String(v);
      if (mode === previous) return;
      hidden.value = mode;
      saveLabelsMode(box.el, mode, previous, m => box.setValue(m));
    },
  });
  slot.appendChild(box.el);
  relabel(() => {
    box.setLabel(t('appearance.showAppNames'));
    box.setOptions(opts(), hidden.value);
  });
}

function initLogLevel() {
  const slot = el('log-level-slot');
  const hidden = inp('log-level');
  if (!slot || !hidden) return;
  const opts = () => [
    { value: 'debug', label: t('general.logDebug') },
    { value: 'info', label: t('general.logInfo') },
    { value: 'warn', label: t('general.logWarn') },
    { value: 'error', label: t('general.logError') },
  ];
  const box = createListbox({
    id: 'log-level',
    label: t('general.loggingLevel'),
    options: opts(),
    value: hidden.value || 'info',
    onChange: v => {
      hidden.value = String(v);
    },
  });
  slot.appendChild(box.el);
  relabel(() => {
    box.setLabel(t('general.loggingLevel'));
    box.setOptions(opts(), hidden.value);
  });
  hidden.value = hidden.value || 'info';
}

function initLanguage() {
  const slot = el('lang-slot');
  const hidden = inp('lang-sel');
  if (!slot || !hidden) return;
  const box = createListbox({
    id: 'lang',
    label: t('common.language'),
    options: LANGUAGES.map(l => ({ value: l.code, label: l.name, lang: l.code })),
    value: hidden.value || 'en',
    onChange: v => {
      hidden.value = String(v);
    },
  });
  slot.appendChild(box.el);
  relabel(() => {
    box.setLabel(t('common.language'));
    box.setValue(hidden.value);
  });
  hidden.value = hidden.value || 'en';
}

const THEME_LABEL_KEYS = {
  system: 'appearance.displaySystem',
  light: 'appearance.displayLight',
  dark: 'appearance.displayDark',
};

function initTheme() {
  const slot = el('theme-slot');
  const hidden = inp('theme-sel');
  if (!slot || !hidden) return;
  const opts = () => [
    { value: 'system', label: t(THEME_LABEL_KEYS.system) },
    { value: 'light', label: t(THEME_LABEL_KEYS.light) },
    { value: 'dark', label: t(THEME_LABEL_KEYS.dark) },
  ];
  const box = createListbox({
    id: 'theme',
    label: t('appearance.displayMode'),
    options: opts(),
    value: readMode(),
    onChange: v => {
      fadeTheme(() => {
        hidden.value = writeMode(String(v));
        box.setValue(hidden.value);
      });
    },
  });
  slot.appendChild(box.el);
  const styleOpts = () => [
    { value: 'default', label: t('appearance.styleDefault') },
    { value: 'clear', label: t('appearance.displayClear') },
  ];
  const style = createListbox({
    id: 'style',
    label: t('appearance.iconStyle'),
    options: styleOpts(),
    value: readStyle(),
    onChange: v => {
      fadeTheme(() => style.setValue(writeStyle(String(v))));
    },
  });
  el('style-slot')?.appendChild(style.el);
  relabel(() => {
    box.setLabel(t('appearance.displayMode'));
    box.setOptions(opts(), hidden.value);
    style.setLabel(t('appearance.iconStyle'));
    style.setOptions(styleOpts(), readStyle());
  });
  hidden.value = writeMode(readMode());
  box.setValue(hidden.value);
  watchSystemTheme(() => hidden.value);
  const solid = inp('dev-transparency');
  if (solid) {
    solid.checked = readReduceTransparency();
    solid.addEventListener('change', () => writeReduceTransparency(solid.checked));
  }
  watchTransparency();
  watchGlass();
  const glass = inp('dev-glass');
  const describeGlass = () => {
    if (!glass) return;
    const v = Number(glass.value);
    glass.style.setProperty('--range-fill', String(v));
    const ends = { 0: 'appearance.glassClear', 1: 'appearance.glassTinted' };
    const end = ends[/** @type {0|1} */ (v)];
    glass.setAttribute('aria-valuetext', end ? t(end) : formatNumber(v, { style: 'percent' }));
  };
  const glassLocked = () => {
    if (glass) glass.disabled = document.documentElement.getAttribute('data-transparency') === 'reduce';
  };
  if (glass) {
    glass.dataset.marks = GLASS_MARKS.join(',');
    glass.value = String(readGlass());
    describeGlass();
    glassLocked();
    relabel(describeGlass);
    new MutationObserver(glassLocked).observe(document.documentElement, { attributeFilter: ['data-transparency'] });
    let dragging = false;
    glass.addEventListener('pointerdown', () => {
      dragging = true;
    });
    for (const type of ['pointerup', 'pointercancel'])
      addEventListener(type, () => {
        dragging = false;
      });
    let previewFrame = 0;
    glass.addEventListener('input', () => {
      const v = glassLevel(Number(glass.value), dragging);
      if (String(v) !== glass.value) glass.value = String(v);
      describeGlass();
      if (!previewFrame)
        previewFrame = requestAnimationFrame(() => {
          previewFrame = 0;
          applyGlass(document, undefined, Number(glass.value));
        });
    });
    glass.addEventListener('change', () => {
      cancelAnimationFrame(previewFrame);
      previewFrame = 0;
      writeGlass(Number(glass.value));
    });
  }
  addEventListener('storage', e => {
    if (glass && e.key === GLASS_KEY) {
      glass.value = String(readGlass());
      describeGlass();
    }
    if (solid && e.key === TRANSPARENCY_KEY) solid.checked = readReduceTransparency();
    if (e.key !== THEME_KEY && e.key !== STYLE_KEY) return;
    hidden.value = readMode();
    box.setValue(hidden.value);
    style.setValue(readStyle());
    fadeTheme(() => applyMode(hidden.value));
  });
}

/** Wire every Settings control that is not a list: the inline-edit rows, the
    password rows, the switches that open rows, the pickers and the wallpaper
    upload. */
export function initSettingsControls() {
  initAllInlineEdits();
  initSecToggle();
  initHealthChecksToggle();
  initBgType();
  initBgFit();
  initWallpaperUpload();
  initAppNames();
  initLogLevel();
  initLanguage();
  initTheme();
}
