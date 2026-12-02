import { magnet } from '/js/frame-motion.js?v=82a8ea89';

/* Never write the choice to the config: it is per device. admin-theme.js
   repeats this decision before first paint. */

export const THEME_KEY = 'sy-theme';

/** @type {readonly ['system','light','dark']} */
export const THEME_MODES = /** @type {const} */ (['system', 'light', 'dark']);

/** The stored value, or "system" for anything this version does not know.
    @param {string|null|undefined} value */
export function normaliseMode(value) {
  return THEME_MODES.includes(/** @type {any} */ (value)) ? String(value) : 'system';
}

export const STYLE_KEY = 'sy-style';

/** The icon and widget style this device is set to.
    @param {Storage} [store] @returns {'default'|'clear'} */
export function readStyle(store) {
  try {
    return (store || localStorage).getItem(STYLE_KEY) === 'clear' ? 'clear' : 'default';
  } catch {
    return 'default';
  }
}

/** True for a mode that takes light or dark from the device. @param {string} mode */
export const followsSystem = mode => normaliseMode(mode) === 'system';

/** @param {string} mode @param {boolean} systemDark @returns {'light'|'dark'} */
export function resolveTheme(mode, systemDark) {
  const m = normaliseMode(mode);
  if (m === 'system') return systemDark ? 'dark' : 'light';
  return m === 'light' ? 'light' : 'dark';
}

/** The chrome colour for a theme, for a page whose theme-color meta names no
    light colour of its own in data-light. */
export function themeColor(theme) {
  return theme === 'light' ? '#FFFFFF' : '#0d1117';
}

/** Writes the theme onto the document. `clear` marks the Clear mode.
    @param {string} theme
    @param {Document} doc
    @param {boolean} [clear] */
export function applyTheme(theme, doc = document, clear = false) {
  doc.documentElement.setAttribute('data-theme', theme);
  doc.documentElement.toggleAttribute('data-clear', clear);
  const meta = doc.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', (theme === 'light' && meta.getAttribute('data-light')) || themeColor(theme));
}

/** @type {WeakMap<Document, () => void>} */
const pendingFades = new WeakMap();

/** Runs a theme change inside a crossfade.
    @param {() => void} apply
    @param {Document} [doc] */
export function fadeTheme(apply, doc = document) {
  /* A hidden page skips a view transition. Run it when the page is seen. */
  if (doc.hidden) {
    const waiting = pendingFades.has(doc);
    pendingFades.set(doc, apply);
    if (waiting) return;
    doc.addEventListener(
      'visibilitychange',
      () => {
        const next = pendingFades.get(doc);
        pendingFades.delete(doc);
        if (next) fadeTheme(next, doc);
      },
      { once: true },
    );
    return;
  }
  const d = /** @type {any} */ (doc);
  if (typeof d.startViewTransition === 'function') d.startViewTransition(apply);
  else apply();
}

/** The mode this device is set to.
    @param {Storage} [store] */
export function readMode(store) {
  try {
    return normaliseMode((store || localStorage).getItem(THEME_KEY));
  } catch {
    return 'system';
  }
}

/** Applies a mode, with the device's current light or dark and the stored style.
    @param {string} mode @param {Document} [doc] @param {Storage} [store] */
export function applyMode(mode, doc = document, store) {
  applyTheme(resolveTheme(mode, prefersDark()), doc, readStyle(store) === 'clear');
}

/** Stores the style and applies it.
    @param {string} style @param {Storage} [store] */
export function writeStyle(style, store) {
  const v = style === 'clear' ? 'clear' : 'default';
  try {
    const s = store || localStorage;
    if (v === 'clear') s.setItem(STYLE_KEY, v);
    else s.removeItem(STYLE_KEY);
  } catch {}
  applyMode(readMode(store), document, store);
  return v;
}

/** Stores a mode and applies it.
    @param {string} mode
    @param {Storage} [store] */
export function writeMode(mode, store) {
  const m = normaliseMode(mode);
  try {
    (store || localStorage).setItem(THEME_KEY, m);
  } catch {}
  applyMode(m, document, store);
  return m;
}

export function prefersDark() {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return true;
  }
}

/** Follows the device while the mode takes its theme from it. Returns a teardown.
    @param {() => string} currentMode */
export function watchSystemTheme(currentMode) {
  try {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (followsSystem(currentMode())) fadeTheme(() => applyMode(currentMode()));
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  } catch {
    return () => {};
  }
}

export const TRANSPARENCY_KEY = 'sy-transparency';

/** @param {Storage} [store] */
export function readReduceTransparency(store) {
  try {
    return (store || localStorage).getItem(TRANSPARENCY_KEY) === 'reduce';
  } catch {
    return false;
  }
}

/** admin-theme.js repeats this before first paint. Keep the two in step.
    @param {Document} [doc] @param {Storage} [store] */
export function applyTransparency(doc = document, store) {
  let system = false;
  try {
    system = window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
  } catch {}
  if (system || readReduceTransparency(store)) doc.documentElement.setAttribute('data-transparency', 'reduce');
  else doc.documentElement.removeAttribute('data-transparency');
}

/** @param {boolean} on @param {Storage} [store] */
export function writeReduceTransparency(on, store) {
  try {
    if (on) (store || localStorage).setItem(TRANSPARENCY_KEY, 'reduce');
    else (store || localStorage).removeItem(TRANSPARENCY_KEY);
  } catch {}
  applyTransparency(document, store);
}

export function watchTransparency() {
  applyTransparency();
  try {
    window.matchMedia('(prefers-reduced-transparency: reduce)').addEventListener('change', () => applyTransparency());
  } catch {}
  addEventListener('storage', e => {
    if (e.key === TRANSPARENCY_KEY) applyTransparency();
  });
}

export const GLASS_KEY = 'sy-glass';
/** Clear, the middle and Tinted. */
export const GLASS_MARKS = /** @type {const} */ ([0, 0.5, 1]);
const GLASS_MIDDLE = GLASS_MARKS[1];
/** Blur a surface gains from Clear to the middle, px. */
const MIDDLE_BLUR = 1;
const GLASS_SATURATE = 1.5;

/** @template T @typedef {T | { light: T, dark: T }} Themed */
/** @typedef {{ rgb: Themed<number[]>, alpha: Themed<number> }} GlassLayer */
/** A glass surface. `clear` is its stylesheet look; `middle` and `tinted` are
    the layers laid over it at the middle mark and at Tinted. `tinted.blur` is
    the blur added at Tinted.
    @typedef {{ veil: string, blur: string, clear: GlassLayer & { blur: number }, middle: GlassLayer,
                tinted: GlassLayer & { blur: number }, blurAsLength?: boolean, blurFromMiddle?: boolean,
                saturate?: Themed<number> }} GlassSurface */

/** The Clear rows repeat tokens.css and dashboard.css; a test keeps them equal.
    @type {Record<string, GlassSurface>} */
const GLASS_SURFACES = {
  dock: {
    veil: '--glass-veil-drawn',
    blur: '--glass-blur-drawn',
    clear: { rgb: [160, 160, 160], alpha: 0.3, blur: 0 },
    middle: { rgb: [190, 190, 190], alpha: 0.05 },
    tinted: { rgb: { light: [223, 223, 230], dark: [193, 193, 199] }, alpha: 0.97, blur: 7 },
  },
  tile: {
    veil: '--glass-tile-veil',
    blur: '--glass-tile-blur',
    clear: { rgb: [201, 200, 209], alpha: 0.28, blur: 0.75 },
    middle: { rgb: [190, 190, 199], alpha: 0.1 },
    tinted: { rgb: [211, 211, 218], alpha: 0.94, blur: 5 },
  },
  pill: {
    veil: '--glass-pill-veil',
    blur: '--glass-pill-blur',
    clear: { rgb: [138, 137, 140], alpha: 0.23, blur: 0.62 },
    middle: { rgb: { light: [225, 225, 235], dark: [191, 192, 197] }, alpha: 0.06 },
    tinted: { rgb: { light: [224, 224, 231], dark: [193, 193, 200] }, alpha: 0.9, blur: 9 },
  },
  bar: {
    veil: '--glass-bar-veil',
    blur: '--glass-bar-blur',
    clear: { rgb: { light: [255, 255, 255], dark: [38, 38, 42] }, alpha: { light: 0.62, dark: 0.6 }, blur: 3 },
    middle: { rgb: { light: [231, 233, 235], dark: [157, 159, 158] }, alpha: { light: 0.35, dark: 0.15 } },
    tinted: { rgb: { light: [240, 241, 243], dark: [69, 69, 70] }, alpha: { light: 0.75, dark: 0.97 }, blur: 13 },
  },
  folder: {
    veil: '--folder-panel-mobile',
    blur: '--folder-panel-blur',
    blurAsLength: true,
    blurFromMiddle: true,
    clear: { rgb: [245, 245, 245], alpha: 0.115, blur: 0 },
    middle: { rgb: [147, 147, 151], alpha: 0 },
    tinted: { rgb: { light: [193, 193, 198], dark: [199, 199, 204] }, alpha: 0.9, blur: 2 },
  },
  clearTile: {
    veil: '--clear-glass',
    blur: '--clear-glass-blur',
    saturate: { light: 1.46, dark: 3.44 },
    clear: { rgb: { light: [96, 96, 96], dark: [16, 16, 16] }, alpha: { light: 0.314, dark: 0.742 }, blur: 0.75 },
    middle: { rgb: [128, 128, 128], alpha: 0 },
    tinted: { rgb: [128, 128, 128], alpha: 0, blur: 13.25 },
  },
  clearFolder: {
    veil: '--clear-folder',
    blur: '--clear-folder-blur',
    saturate: 1.44,
    clear: { rgb: [201, 201, 201], alpha: 0.152, blur: 0.75 },
    middle: { rgb: [234, 239, 250], alpha: 0.1 },
    tinted: { rgb: [234, 239, 250], alpha: 0.2, blur: 13.25 },
  },
};

/** The level set while storage refuses writes, or null. */
let unsaved = /** @type {number|null} */ (null);

/** The stored level, 0 (Clear) to 1 (Tinted). @param {Storage} [store] */
export function readGlass(store) {
  if (unsaved !== null) return unsaved;
  try {
    const v = Number(JSON.parse((store || localStorage).getItem(GLASS_KEY) || '{}').level);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  } catch {
    return 0;
  }
}

/** The level an input sets. A drag is caught by a mark; a key step is not.
    @param {number} v @param {boolean} dragging */
export const glassLevel = (v, dragging) => (dragging ? magnet(v, GLASS_MARKS) : v);

/** Custom properties that set every glass surface to a level, or null at Clear.
    @param {number} level @param {'light'|'dark'} theme @returns {Record<string, string>|null} */
export function glassVars(level, theme) {
  if (!(level > 0)) return null;
  /** @template T @param {Themed<T>} v @returns {T} */
  const themed = v =>
    v !== null && typeof v === 'object' && 'light' in v
      ? /** @type {{ light: T, dark: T }} */ (v)[theme]
      : /** @type {T} */ (v);
  const toMiddle = level <= GLASS_MIDDLE;
  const t = toMiddle ? level / GLASS_MIDDLE : (level - GLASS_MIDDLE) / (1 - GLASS_MIDDLE);
  /** @type {Record<string, string>} */
  const out = {};
  for (const s of Object.values(GLASS_SURFACES)) {
    const midAlpha = themed(s.middle.alpha);
    const midRgb = themed(s.middle.rgb);
    const tintAlpha = themed(s.tinted.alpha);
    const tintRgb = themed(s.tinted.rgb);
    const layerAlpha = toMiddle ? midAlpha * t : midAlpha + (tintAlpha - midAlpha) * t;
    const layerRgb = toMiddle
      ? midRgb
      : midRgb.map((c, i) => {
          const pre = c * midAlpha + (tintRgb[i] * tintAlpha - c * midAlpha) * t;
          return layerAlpha > 0 ? pre / layerAlpha : 0;
        });
    const clearAlpha = themed(s.clear.alpha);
    const clearRgb = themed(s.clear.rgb);
    const alpha = 1 - (1 - layerAlpha) * (1 - clearAlpha);
    const rgb = layerRgb.map((c, i) => (c * layerAlpha + (1 - layerAlpha) * clearAlpha * clearRgb[i]) / alpha);
    out[s.veil] = `rgb(${rgb.map(c => Math.round(c)).join(' ')} / ${alpha.toFixed(3)})`;
    const added = toMiddle ? (s.blurFromMiddle ? 0 : MIDDLE_BLUR * t) : MIDDLE_BLUR + (s.tinted.blur - MIDDLE_BLUR) * t;
    const px = `${(s.clear.blur + added).toFixed(2)}px`;
    out[s.blur] = s.blurAsLength ? px : `blur(${px}) saturate(${themed(s.saturate ?? GLASS_SATURATE)})`;
  }
  return out;
}

/** Writes the level and, for the first paint, the properties of both themes.
    @param {number} level @param {Storage} [store] */
export function writeGlass(level, store) {
  const v = Math.min(1, Math.max(0, level));
  try {
    const s = store || localStorage;
    if (v === 0) s.removeItem(GLASS_KEY);
    else s.setItem(GLASS_KEY, JSON.stringify({ level: v, light: glassVars(v, 'light'), dark: glassVars(v, 'dark') }));
    unsaved = null;
  } catch {
    unsaved = v;
  }
  applyGlass(document, store);
}

/** Rewrites the stored first-paint properties when they differ from this
    version's. @param {Storage} [store] */
export function refreshGlassCopy(store) {
  try {
    const s = store || localStorage;
    const stored = s.getItem(GLASS_KEY);
    if (!stored) return;
    const level = readGlass(s);
    const fresh = JSON.stringify({ level, light: glassVars(level, 'light'), dark: glassVars(level, 'dark') });
    if (stored !== fresh) s.setItem(GLASS_KEY, fresh);
  } catch {}
}

/** admin-theme.js repeats this before first paint from the stored properties.
    @param {Document} [doc] @param {Storage} [store] @param {number} [level] shown without being stored */
export function applyGlass(doc = document, store, level) {
  const root = doc.documentElement;
  const theme = root.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const reduce = root.getAttribute('data-transparency') === 'reduce';
  const vars = reduce ? null : glassVars(level ?? readGlass(store), theme);
  let changed = false;
  for (const s of Object.values(GLASS_SURFACES))
    for (const k of [s.veil, s.blur]) {
      const v = vars?.[k] ?? '';
      if (root.style.getPropertyValue(k) === v) continue;
      changed = true;
      if (v) root.style.setProperty(k, v);
      else root.style.removeProperty(k);
    }
  if (changed) doc.defaultView?.dispatchEvent(new Event('sy:glass'));
}

export function watchGlass() {
  refreshGlassCopy();
  applyGlass();
  new MutationObserver(() => applyGlass()).observe(document.documentElement, {
    attributeFilter: ['data-theme', 'data-transparency'],
  });
  addEventListener('storage', e => {
    if (e.key === GLASS_KEY) applyGlass();
  });
}
