// @ts-check
/* Icon label colour, measured from the background behind each label. Keep the
   first half free of the DOM: it is the half under test. */

/** WCAG 2.1 relative luminance of an sRGB triple.

    @param {number} r @param {number} g @param {number} b 0-255
    @returns {number} 0-1 */
export function relativeLuminance(r, g, b) {
  const lin = (/** @type {number} */ c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** @param {number} a @param {number} b two relative luminances
    @returns {number} the WCAG contrast ratio, 1-21 */
export function contrastRatio(a, b) {
  const [hi, lo] = a >= b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/** APCA 0.1.9 screen luminance of an sRGB triple.
    @param {number} r @param {number} g @param {number} b 0-255 */
export function apcaLuminance(r, g, b) {
  return 0.2126729 * (r / 255) ** 2.4 + 0.7151522 * (g / 255) ** 2.4 + 0.072175 * (b / 255) ** 2.4;
}

/** APCA 0.1.9 lightness contrast, without its sign.
    @param {number} fgY @param {number} bgY two APCA luminances
    @returns {number} Lc, 0-108 */
export function apcaContrast(fgY, bgY) {
  // biome-ignore lint/suspicious/noApproximativeNumericConstant: APCA 0.1.9 constant, not the square root of 2.
  const clamp = (/** @type {number} */ y) => (y > 0.022 ? y : y + (0.022 - y) ** 1.414);
  const fg = clamp(fgY);
  const bg = clamp(bgY);
  if (Math.abs(bg - fg) < 0.0005) return 0;
  const s = bg > fg ? (bg ** 0.56 - fg ** 0.57) * 1.14 : (fg ** 0.62 - bg ** 0.65) * 1.14;
  return s < 0.1 ? 0 : (s - 0.027) * 100;
}

const DISCERNIBLE_LC = 15;
const DISCERNIBLE_SHARE = 0.2;

/** @param {Uint8ClampedArray} data RGBA pixels of the icon
    @param {[number, number, number]} fill sRGB 0-255 */
export function iconFadesOn(data, fill) {
  const bgY = apcaLuminance(...fill);
  let opaque = 0;
  let seen = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    if (a < 0.5) continue;
    opaque++;
    const [r, g, b] = [0, 1, 2].map(j => data[i + j] * a + fill[j] * (1 - a));
    if (apcaContrast(apcaLuminance(r, g, b), bgY) >= DISCERNIBLE_LC) seen++;
  }
  return opaque > 0 && seen / opaque < DISCERNIBLE_SHARE;
}

/** The two tones a label can take. */
const TONE_LUM = {
  light: relativeLuminance(255, 255, 255),
  dark: relativeLuminance(0, 0, 0),
};

/** The tone with the best worst-case contrast over the patch a label covers.

    @param {ArrayLike<number>} lums background luminances @returns {'light'|'dark'} */
export function toneForLuminances(lums) {
  if (!lums || lums.length === 0) return 'light';
  let worstLight = Infinity,
    worstDark = Infinity;
  for (let i = 0; i < lums.length; i++) {
    worstLight = Math.min(worstLight, contrastRatio(TONE_LUM.light, lums[i]));
    worstDark = Math.min(worstDark, contrastRatio(TONE_LUM.dark, lums[i]));
  }
  return worstDark > worstLight ? 'dark' : 'light';
}

/** The part of an image `background-size:cover` shows.

    @param {number} iw @param {number} ih the image's natural size
    @param {number} vw @param {number} vh the box it covers
    @returns {{sx:number, sy:number, sw:number, sh:number}} */
export function coverSourceRect(iw, ih, vw, vh) {
  if (!(iw > 0 && ih > 0 && vw > 0 && vh > 0)) return { sx: 0, sy: 0, sw: iw || 1, sh: ih || 1 };
  const scale = Math.max(vw / iw, vh / ih);
  const sw = Math.min(iw, vw / scale),
    sh = Math.min(ih, vh / scale);
  return { sx: (iw - sw) / 2, sy: (ih - sh) / 2, sw, sh };
}

/** Where `background-size:contain` puts the whole image.

    @param {number} iw @param {number} ih @param {number} vw @param {number} vh
    @returns {{dx:number, dy:number, dw:number, dh:number}} */
export function containDestRect(iw, ih, vw, vh) {
  if (!(iw > 0 && ih > 0 && vw > 0 && vh > 0)) return { dx: 0, dy: 0, dw: vw, dh: vh };
  const scale = Math.min(vw / iw, vh / ih);
  const dw = iw * scale,
    dh = ih * scale;
  return { dx: (vw - dw) / 2, dy: (vh - dh) / 2, dw, dh };
}

/** How the wallpaper is laid over the viewport.

    @param {number} iw @param {number} ih @param {number} vw @param {number} vh
    @param {string} fit `'fit'` for contain, anything else for cover
    @returns {{sx:number, sy:number, sw:number, sh:number, dx:number, dy:number, dw:number, dh:number}} */
export function drawPlan(iw, ih, vw, vh, fit) {
  if (fit === 'fit') {
    const { dx, dy, dw, dh } = containDestRect(iw, ih, vw, vh);
    return { sx: 0, sy: 0, sw: iw || 1, sh: ih || 1, dx, dy, dw, dh };
  }
  const { sx, sy, sw, sh } = coverSourceRect(iw, ih, vw, vh);
  return { sx, sy, sw, sh, dx: 0, dy: 0, dw: vw, dh: vh };
}

/** CSS `filter:brightness()` multiplies each sRGB channel.

    @param {number} c 0-255 @param {number} amount @returns {number} */
export function applyBrightness(c, amount) {
  return Math.max(0, Math.min(255, c * amount));
}

/** @param {HTMLImageElement} img @param {number} brightness @returns {string|null} */
export function averageColor(img, brightness) {
  try {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    const c = v => Math.round(applyBrightness(v, brightness));
    return `rgb(${c(r)},${c(g)},${c(b)})`;
  } catch {
    return null;
  }
}

/** Per-cell luminance of an image drawn at the grid's own size.

    @param {ArrayLike<number>} data RGBA, `cols * rows` pixels
    @param {number} cols @param {number} rows
    @param {number} brightness the wallpaper brightness the page renders at
    @returns {number[]} */
export function gridFromPixels(data, cols, rows, brightness = 1) {
  const out = [];
  for (let i = 0; i < cols * rows; i++) {
    const p = i * 4;
    out.push(
      relativeLuminance(
        applyBrightness(data[p], brightness),
        applyBrightness(data[p + 1], brightness),
        applyBrightness(data[p + 2], brightness),
      ),
    );
  }
  return out;
}

/** Per-cell sRGB colour of an image drawn at the grid's own size.

    @param {ArrayLike<number>} data RGBA, `cols * rows` pixels
    @param {number} cols @param {number} rows
    @param {number} brightness the wallpaper brightness the page renders at
    @returns {[number, number, number][]} */
function colorsFromPixels(data, cols, rows, brightness = 1) {
  /** @type {[number, number, number][]} */
  const out = [];
  for (let i = 0; i < cols * rows; i++) {
    const p = i * 4;
    out.push([
      applyBrightness(data[p], brightness),
      applyBrightness(data[p + 1], brightness),
      applyBrightness(data[p + 2], brightness),
    ]);
  }
  return out;
}

/** The grid cells a viewport rectangle covers, clamped to the grid.

    @param {{left:number, top:number, right:number, bottom:number}} rect
    @param {number} vw @param {number} vh the viewport
    @param {number} cols @param {number} rows
    @returns {number[]} indices into a `gridFromPixels` array */
export function cellsForRect(rect, vw, vh, cols, rows) {
  if (!(vw > 0 && vh > 0)) return [];
  const clamp = (/** @type {number} */ n, /** @type {number} */ max) => Math.max(0, Math.min(max - 1, n));
  const c0 = clamp(Math.floor((rect.left / vw) * cols), cols),
    c1 = clamp(Math.ceil((rect.right / vw) * cols) - 1, cols),
    r0 = clamp(Math.floor((rect.top / vh) * rows), rows),
    r1 = clamp(Math.ceil((rect.bottom / vh) * rows) - 1, rows);
  const out = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(r * cols + c);
  return out;
}

/** The tone for one rectangle of the viewport.

    @param {number[]} grid @param {number} cols @param {number} rows
    @param {number} vw @param {number} vh
    @param {{left:number, top:number, right:number, bottom:number}} rect
    @returns {'light'|'dark'} */
export function toneForRect(grid, cols, rows, vw, vh, rect) {
  return toneForLuminances(cellsForRect(rect, vw, vh, cols, rows).map(i => grid[i]));
}

/** What a stored sample was read for. Any change to one of these needs a new reading.

    @param {string} url @param {number} vw @param {number} vh @param {number} brightness
    @param {string} fit @param {string} base @returns {string} */
export function sampleKey(url, vw, vh, brightness, fit, base) {
  return JSON.stringify([url, vw, vh, brightness, fit === 'fit' ? 'fit' : 'fill', base]);
}

/** @param {unknown} n @returns {boolean} */
const finite = n => typeof n === 'number' && Number.isFinite(n);

/** The stored sample for `key`, or null. Tones index the grids by cell, so a
    short or damaged entry is refused rather than read.

    @param {string|null} stored @param {string} key @param {number} [cells]
    @returns {{ grid: number[], colors: [number, number, number][] }|null} */
export function readStoredSample(stored, key, cells = GRID_COLS * GRID_ROWS) {
  if (typeof stored !== 'string' || !stored) return null;
  let entry;
  try {
    entry = JSON.parse(stored);
  } catch {
    return null;
  }
  if (!entry || entry.key !== key) return null;
  const { grid, colors } = entry;
  if (!Array.isArray(grid) || grid.length !== cells || !grid.every(finite)) return null;
  if (!Array.isArray(colors) || colors.length !== cells) return null;
  if (!colors.every(c => Array.isArray(c) && c.length === 3 && c.every(finite))) return null;
  return { grid, colors };
}

/** @param {string} key @param {{ grid: number[], colors: [number, number, number][] }} sample
    @returns {string} */
export function writeStoredSample(key, sample) {
  return JSON.stringify({ key, grid: sample.grid, colors: sample.colors });
}

/** True when a new picture always gets a new address: an uploaded wallpaper on
    this server, or an Unsplash photo. Anything else can change in place.

    @param {string} url @param {string} origin this page's origin @returns {boolean} */
export function addressNamesPicture(url, origin) {
  let u;
  try {
    u = new URL(url, origin);
  } catch {
    return false;
  }
  if (u.origin === origin) return /^\/icons\/wallpaper\/wallpaper-[0-9a-z]+-[0-9a-f]{8}\.[a-z]+$/.test(u.pathname);
  return u.origin === 'https://images.unsplash.com';
}

/** @param {{ grid: number[]|null, colors?: [number, number, number][]|null }} a
    @param {{ grid: number[], colors: [number, number, number][] }} b @returns {boolean} */
export function sameSample(a, b) {
  if (!a.grid || !a.colors || a.grid.length !== b.grid.length || a.colors.length !== b.colors.length) return false;
  return a.grid.every((v, i) => v === b.grid[i]) && a.colors.every((c, i) => c.every((v, j) => v === b.colors[i][j]));
}

/* ── The DOM half ─────────────────────────────────────────────────────────── */

const GRID_COLS = 32;
const GRID_ROWS = 18;

/** Any CSS colour as an sRGB triple. A canvas keeps its previous fillStyle when
    the value does not parse, so two seeds are needed to tell an unreadable value
    from a real one.

    @param {string} value @returns {[number, number, number]|null} */
function parseCssColor(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  if (_parsed.has(value)) return _parsed.get(value) || null;
  const plain = plainColor(value);
  if (plain) return plain;
  if (!_ctx) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    _ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!_ctx) return null;
  }
  const ctx = _ctx;
  const read = (/** @type {string} */ seed) => {
    ctx.fillStyle = seed;
    ctx.fillStyle = value;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return /** @type {[number, number, number]} */ ([d[0], d[1], d[2]]);
  };
  const a = read('#000000'),
    b = read('#ffffff');
  const rgb = a[0] === b[0] && a[1] === b[1] && a[2] === b[2] ? a : null;
  if (_parsed.size >= 512) _parsed.clear();
  _parsed.set(value, rgb);
  return rgb;
}

const HEX = /^\s*#([0-9a-f]{3}|[0-9a-f]{6})\s*$/i;
const RGB = /^\s*rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)\s*$/i;

/** An opaque hex or rgb() colour with whole channels, read without a canvas.
    Anything else returns null.
    @param {string} value @returns {[number, number, number]|null} */
export function plainColor(value) {
  const hex = HEX.exec(value)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map(digit => digit + digit).join('') : hex;
    return /** @type {[number, number, number]} */ ([0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)));
  }
  const rgb = RGB.exec(value);
  if (!rgb) return null;
  /** @type {[number, number, number]} */
  const c = [+rgb[1], +rgb[2], +rgb[3]];
  return c.every(v => v <= 255) ? c : null;
}

/** @type {CanvasRenderingContext2D|null} */
let _ctx = null;
/** @type {Map<string, [number, number, number]|null>} */
const _parsed = new Map();

/** The ink for a solid fill, from the fill's own luminance.

    A fill the user chose cannot have an ink the project chose. Alpha on the ink
    breaks the guarantee: at .85 one palette entry clears neither tone.

    @param {string} color any CSS colour the parser accepts
    @returns {'light'|'dark'|null} null when the colour cannot be parsed */
export function toneForColor(color) {
  const parsed = parseCssColor(color);
  if (!parsed) return null;
  return toneForLuminances([relativeLuminance(parsed[0], parsed[1], parsed[2])]);
}

/** An image as a luminance grid and a colour grid.

    @param {HTMLImageElement} img a loaded image
    @param {number} vw @param {number} vh the viewport it covers
    @param {number} brightness
    @param {string} [fit] `'fit'` for contain, anything else for cover
    @param {string} [baseColor] what shows where a fitted image does not reach
    @returns {{ grid: number[], colors: [number, number, number][] }|null} null when the image cannot be read */
export function sampleImage(img, vw, vh, brightness, fit = 'fill', baseColor = '#0d1117') {
  try {
    const p = drawPlan(img.naturalWidth, img.naturalHeight, vw, vh, fit);
    const cv = document.createElement('canvas');
    cv.width = GRID_COLS;
    cv.height = GRID_ROWS;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    /* Fit leaves two edges showing the colour behind the image. */
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, GRID_COLS, GRID_ROWS);
    const kx = GRID_COLS / vw,
      ky = GRID_ROWS / vh;
    ctx.drawImage(img, p.sx, p.sy, p.sw, p.sh, p.dx * kx, p.dy * ky, p.dw * kx, p.dh * ky);
    const data = ctx.getImageData(0, 0, GRID_COLS, GRID_ROWS).data;
    return {
      grid: gridFromPixels(data, GRID_COLS, GRID_ROWS, brightness),
      colors: colorsFromPixels(data, GRID_COLS, GRID_ROWS, brightness),
    };
  } catch {
    return null;
  }
}

/** @type {{ url: string, done: Promise<HTMLImageElement|null> }|null} */
let lastSampling = null;

/** A second copy of the wallpaper that a canvas may read. Do not request the
    displayed image this way. A host that refuses CORS would fail the wallpaper
    itself.

    One decode per address: the label sampler and the GPU glass share it.

    @param {string} url @returns {Promise<HTMLImageElement|null>} */
export function loadSamplingImage(url) {
  if (lastSampling?.url === url) return lastSampling.done;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  const entry = {
    url,
    done: img.decode().then(
      () => img,
      () => {
        if (lastSampling === entry) lastSampling = null;
        return null;
      },
    ),
  };
  lastSampling = entry;
  return entry.done;
}

/* The page indicator is chrome over the same wallpaper, and it is tinted rather
   than inked, so it needs the same reading. So do the photo credit and the empty
   dashboard's text. */
const LABEL_SELECTOR =
  '.ilabel, .dyn-mob-label, .dyn-fold-label, #dots, #mob-search-pill, #photo-credit, .empty-state > *';

/* A folder overlay lays its own scrim over the background. */
const SCRIM = '.folder-overlay, .folder-overlay-mobile';

/** Where a label sits once its page is the one on screen. Pages are one
    viewport wide, so an off-screen page's labels land on the same patch of the
    fixed wallpaper as the page in view.

    @param {Element} label @param {Element|null} page
    @returns {{left:number, top:number, right:number, bottom:number}} */
function labelViewportRect(label, page) {
  const r = label.getBoundingClientRect();
  if (!page) return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  const p = page.getBoundingClientRect();
  return { left: r.left - p.left, top: r.top - p.top, right: r.right - p.left, bottom: r.bottom - p.top };
}

/** sRGB channel for a grey of relative luminance `lum`. @param {number} lum @returns {number} */
function greyFor(lum) {
  const s = lum <= 0.03928 / 12.92 ? lum * 12.92 : 1.055 * lum ** (1 / 2.4) - 0.055;
  return s * 255;
}

/** The tone for a patch seen through a layer that maps each channel c to
    c * gain + offset.

    @param {ArrayLike<number>} lums background luminances
    @param {number} gain @param {number} offset @returns {'light'|'dark'} */
export function toneUnderLayer(lums, gain, offset) {
  return toneForLuminances(
    Array.from(lums, l => {
      const c = Math.max(0, Math.min(255, greyFor(l) * gain + offset));
      return relativeLuminance(c, c, c);
    }),
  );
}

/* Widget inks are measured on a translucent card over the worst wallpaper:
   dark text on 85% white over black, light text on 85% #1C1C1E over white
   (ui/test/glass-widget-ink.test.mjs). A Clear card is never worse than that. */
const CARD_LIMIT = { light: relativeLuminance(62, 62, 64), dark: relativeLuminance(217, 217, 217) };
const CARD_EXTRA = { light: [28, 28, 30], dark: [255, 255, 255] };

/* A Clear tile's icon is white: 3:1, the WCAG minimum for graphics. */
const TILE_LIMIT = 1.05 / 3 - 0.05;

/** A colour through CSS `saturate(s)`, clamped as the filter clamps it.
    @param {number[]} rgb 0-255 @param {number} s @returns {number[]} */
export function saturated([r, g, b], s) {
  return [
    [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
    [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
    [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s],
  ].map(([kr, kg, kb]) => Math.max(0, Math.min(255, kr * r + kg * g + kb * b)));
}

/** Wallpaper colours seen through a material's backdrop saturation and its fill.
    @param {ArrayLike<number[]>} colors rgb 0-255 @param {number[]} base rgb 0-255 and alpha 0-1
    @param {number} saturation */
function colorsThrough(colors, base, saturation) {
  const a = base[3];
  return Array.from(colors, c => saturated(c, saturation).map((v, i) => v * (1 - a) + base[i] * a));
}

/** The least alpha, in 0.01 steps, of `extra` laid over every colour so that
    each result's luminance passes `ok`. 1 when none does.
    @param {number[][]} colors rgb 0-255 @param {number[]} extra rgb 0-255
    @param {(lum: number) => boolean} ok @returns {number} */
function leastVeil(colors, extra, ok) {
  const fits = (/** @type {number} */ alpha) =>
    colors.every(c => {
      const [r, g, b] = c.map((v, i) => v * (1 - alpha) + extra[i] * alpha);
      return ok(relativeLuminance(r, g, b));
    });
  let k = 0;
  while (k < 1 && !fits(k)) k = Math.min(1, Math.round((k + 0.01) * 100) / 100);
  return k;
}

/** A colour through the colour functions of a CSS filter, in their order.
    @param {number[]} rgb 0-255 @param {string} filter @returns {number[]} */
export function filtered(rgb, filter) {
  let c = rgb;
  for (const [, name, n, pct] of filter.matchAll(/(brightness|contrast|saturate)\(([\d.]+)(%?)\)/g)) {
    const k = Number(n) / (pct ? 100 : 1);
    if (name === 'saturate') c = saturated(c, k);
    else c = c.map(v => Math.max(0, Math.min(255, name === 'contrast' ? (v - 127.5) * k + 127.5 : v * k)));
  }
  return c;
}

/** The least veil that keeps every patch of a Clear mode card inside the range
    the widget inks are measured for.

    @param {number[][]} seen wallpaper colours through the card's backdrop filter, rgb 0-255
    @param {'light'|'dark'} tone the text tone
    @returns {string} */
export function clearCardVeil(seen, tone) {
  const alpha =
    tone === 'dark'
      ? leastVeil(seen, CARD_EXTRA.dark, l => l >= CARD_LIMIT.dark)
      : leastVeil(seen, CARD_EXTRA.light, l => l <= CARD_LIMIT.light);
  return `rgb(${CARD_EXTRA[tone].join(' ')} / ${alpha})`;
}

/** The shade a Clear tile lays over its glass: the least dark veil that keeps
    its white icon at 3:1 over every patch of wallpaper under it.

    @param {number[][]} seen wallpaper colours through the tile's backdrop filter and fill, rgb 0-255
    @returns {number} the shade's alpha, 0 when the glass alone is enough */
export function clearTileShade(seen) {
  return leastVeil(seen, CARD_EXTRA.light, l => l <= TILE_LIMIT);
}

/** One colour, as a uniform luminance grid. @param {string} color @returns {number[]|null} */
export function solidGrid(color) {
  const parsed = parseCssColor(color);
  if (!parsed) return null;
  return new Array(GRID_COLS * GRID_ROWS).fill(relativeLuminance(parsed[0], parsed[1], parsed[2]));
}

/** One colour, as a uniform colour grid. @param {string} color @returns {[number, number, number][]|null} */
export function solidColors(color) {
  const parsed = parseCssColor(color);
  if (!parsed) return null;
  return new Array(GRID_COLS * GRID_ROWS).fill(parsed);
}

/* Keep in step with --pill-ink and --pill-ink-light in dashboard.css. */
const PILL_INK = { light: relativeLuminance(255, 255, 255), dark: relativeLuminance(60, 60, 67) };
const TEXT_MIN = 4.5;

/** The search pill's text tone, and the least shade its glass needs for that
    text to reach 4.5:1 over every patch of wallpaper under it. The tone that
    needs less shade wins.

    @param {ArrayLike<number[]>} colors wallpaper colours under the pill, rgb 0-255
    @param {number[]} base the pill's veil, rgb 0-255 and alpha 0-1
    @param {number} [brightness] @param {number} [saturation] the pill's backdrop filter
    @returns {{tone: 'light'|'dark', shade: string|null}} */
export function pillInk(colors, base, brightness = 1, saturation = 1) {
  const lit = Array.from(colors, c => c.map(v => Math.min(255, v * brightness)));
  const seen = colorsThrough(lit, base, saturation);
  const light = leastVeil(seen, CARD_EXTRA.light, l => contrastRatio(PILL_INK.light, l) >= TEXT_MIN);
  const dark = leastVeil(seen, CARD_EXTRA.dark, l => l > PILL_INK.dark && contrastRatio(PILL_INK.dark, l) >= TEXT_MIN);
  const tone = dark < light ? 'dark' : 'light';
  const alpha = Math.min(light, dark);
  return { tone, shade: alpha ? `rgb(${CARD_EXTRA[tone].join(' ')} / ${alpha})` : null };
}

/** @typedef {{grid: number[]|null, colors?: [number, number, number][]|null, tone: 'light'|'dark'|null}} Backdrop */

/** @type {Backdrop} */
let lastBg = { grid: null, tone: null };

/** @param {Element} el @param {'brightness'|'saturate'} fn @returns {number} */
function backdropAmount(el, fn) {
  const m = new RegExp(`${fn}\\(([\\d.]+)(%?)\\)`).exec(getComputedStyle(el).backdropFilter || '');
  return m ? Number(m[1]) / (m[2] ? 100 : 1) : 1;
}

/** @param {string} c a computed colour @returns {[number, number, number, number]|null} */
function rgbaOfComputed(c) {
  const n = (c.match(/[\d.]+/g) ?? []).map(Number);
  if (n.length < 3) return null;
  return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
}

/** gain and offset of a backdrop brightness under a colour layer. No colour is no layer.
    @param {number} brightness @param {string} colour @returns {[number, number]} */
function layerMap(brightness, colour) {
  const [r, g, b, a] = rgbaOfComputed(colour) ?? [0, 0, 0, 0];
  const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [brightness * (1 - a), grey * a];
}

/** @type {Map<string, number|null>} */
const imageLums = new Map();
/** Average luminance of a decoded same-origin picture, or null.
    @param {HTMLImageElement} img */
function imageLum(img) {
  const key = img.currentSrc || img.src;
  if (imageLums.has(key)) return /** @type {number|null} */ (imageLums.get(key));
  let lum = null;
  try {
    if (img.complete && img.naturalWidth) {
      const c = document.createElement('canvas');
      c.width = c.height = 8;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0, 8, 8);
        const d = ctx.getImageData(0, 0, 8, 8).data;
        let sum = 0,
          w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const a = d[i + 3] / 255;
          sum += relativeLuminance(d[i], d[i + 1], d[i + 2]) * a;
          w += a;
        }
        lum = w > 0 ? sum / w : null;
      }
    }
  } catch {
    lum = null;
  }
  imageLums.set(key, lum);
  return lum;
}

/** Luminance of an opaque thing on the home screen, or null when unknown.
    @param {Element} el */
function elementLum(el) {
  const plate = el.matches('.plate') ? el : el.querySelector('.plate');
  const card = el.matches('.mob-widget-card') ? el : null;
  const st = getComputedStyle(card ?? plate ?? el);
  let fill = rgbaOfComputed(st.backgroundColor);
  if (!(fill && fill[3] >= 0.5) && /contrast\(/.test(st.backdropFilter || ''))
    fill = rgbaOfComputed(st.getPropertyValue('--clear-glass'));
  let lum = fill && fill[3] >= 0.5 ? relativeLuminance(fill[0], fill[1], fill[2]) : null;
  const img = /** @type {HTMLImageElement|null} */ (card ? null : el.querySelector('img'));
  const il = img ? imageLum(img) : null;
  if (il !== null) {
    const share = Math.min(
      1,
      (img?.offsetWidth ?? 0) ** 2 / Math.max(1, (plate ?? el).getBoundingClientRect().width ** 2),
    );
    lum = lum === null ? il : lum * (1 - share) + il * share;
  }
  return lum;
}

/** Background luminances behind a rect: the wallpaper grid, with the home
    screen's cards and icons laid over it.
    @param {{left:number, top:number, right:number, bottom:number}} rect
    @param {number} reach how far a blur spreads each thing, CSS px */
function backdropLums(rect, reach) {
  const vw = window.innerWidth,
    vh = window.innerHeight;
  const cells = cellsForRect(rect, vw, vh, GRID_COLS, GRID_ROWS);
  const lums = cells.map(i => (lastBg.grid ? lastBg.grid[i] : lastBg.tone === 'dark' ? 1 : 0));
  const cw = vw / GRID_COLS,
    ch = vh / GRID_ROWS;
  for (const el of document.querySelectorAll(
    '.mob-widget-card:not([data-card="translucent"]), .dyn-mob-icon, .dyn-mob-btn',
  )) {
    if (el.closest(SCRIM)) continue;
    const r = el.getBoundingClientRect();
    if (r.right < 0 || r.left > vw || r.bottom < 0 || r.top > vh || !r.width) continue;
    const lum = elementLum(el);
    if (lum === null) continue;
    cells.forEach(i => {
      const cx = (i % GRID_COLS) * cw,
        cy = Math.floor(i / GRID_COLS) * ch;
      if (cx + cw > r.left - reach && cx < r.right + reach && cy + ch > r.top - reach && cy < r.bottom + reach)
        lums.push(lum);
    });
  }
  return lums;
}

/** Tones a phone folder's title and app names for its scrim and panel.
    @param {Element} ov the open folder overlay */
export function applyFolderTones(ov) {
  const st = getComputedStyle(document.body);
  const num = (/** @type {string} */ name, fallback = 1) => Number.parseFloat(st.getPropertyValue(name)) || fallback;
  const [g1, o1] = layerMap(num('--folder-dim'), st.getPropertyValue('--folder-scrim-mobile'));
  const [g2, o2] = layerMap(num('--folder-panel-lift'), st.getPropertyValue('--folder-panel-mobile'));
  const reach = Number.parseFloat(st.getPropertyValue('--folder-blur')) || 0;
  const toned = !reduceTransparency() && Boolean(lastBg.grid || lastBg.tone);
  for (const el of ov.querySelectorAll('.folder-title-mobile, .dyn-fold-inner-label')) {
    if (!toned) {
      el.removeAttribute('data-tone');
      continue;
    }
    const panel = el.classList.contains('dyn-fold-inner-label');
    const gain = panel ? g2 * g1 : g1;
    const offset = panel ? g2 * o1 + o2 : o1;
    el.setAttribute('data-tone', toneUnderLayer(backdropLums(el.getBoundingClientRect(), reach), gain, offset));
  }
}

const reduceTransparency = () => document.documentElement.dataset.transparency === 'reduce';

/** Gives the search pill its text tone and shade.
    @param {HTMLElement} pill @param {[number, number, number][]} colors @param {number} vw @param {number} vh */
function applyPillInk(pill, colors, vw, vh) {
  const st = getComputedStyle(pill);
  const cells = cellsForRect(labelViewportRect(pill, null), vw, vh, GRID_COLS, GRID_ROWS);
  const { tone, shade } = pillInk(
    cells.map(i => colors[i]),
    rgbaOfComputed(st.getPropertyValue('--glass-pill-veil')) ?? [0, 0, 0, 0],
    backdropAmount(pill, 'brightness'),
    backdropAmount(pill, 'saturate'),
  );
  pill.setAttribute('data-tone', tone);
  if (shade) pill.style.setProperty('--pill-shade', shade);
}

/** The page colour as a colour grid, for a background with no sampled wallpaper. */
function solidBackdrop() {
  const st = getComputedStyle(document.documentElement);
  return solidColors(st.getPropertyValue('--bg-base').trim());
}

const CLEAR_CARDS = 'html[data-clear] :is(.widget, .mob-widget-card)[data-clears]';

/** Gives each Clear mode card its veil and the text tone of the page theme:
    dark text in light, light text in dark. Tells its widget.
    @param {[number, number, number][]|null} grid colours @param {ParentNode} root */
function applyCardTones(grid, root) {
  const vw = window.innerWidth,
    vh = window.innerHeight;
  const fallback = solidBackdrop();
  const tone = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  for (const node of root.querySelectorAll(CLEAR_CARDS)) {
    const card = /** @type {HTMLElement} */ (node);
    const colors = grid ?? fallback;
    if (!colors) continue;
    const cells = cellsForRect(labelViewportRect(card, card.closest('.page')), vw, vh, GRID_COLS, GRID_ROWS);
    const filter = getComputedStyle(card).backdropFilter || '';
    const veil = clearCardVeil(
      cells.map(i => filtered(colors[i], filter)),
      tone,
    );
    card.style.setProperty('--clear-veil', veil);
    if (card.dataset.tone === tone) continue;
    card.dataset.tone = tone;
    try {
      /** @type {any} */ (card.querySelector('iframe')?.contentWindow)?.__applyHostTheme?.();
    } catch {
      /* A cross-origin page keeps its own theme. */
    }
  }
}

const CLEAR_TILES = 'html[data-clear]:not([data-transparency="reduce"]) .plate-clear';

/** Gives each Clear mode tile the shade its icon needs.
    @param {[number, number, number][]|null} grid colours @param {ParentNode} root */
function applyTileShades(grid, root) {
  const vw = window.innerWidth,
    vh = window.innerHeight;
  const colors = grid ?? solidBackdrop();
  for (const node of root.querySelectorAll(CLEAR_TILES)) {
    const tile = /** @type {HTMLElement} */ (node);
    if (!colors || tile.closest(SCRIM)) {
      tile.style.removeProperty('--tile-shade');
      continue;
    }
    const cells = cellsForRect(labelViewportRect(tile, tile.closest('.page')), vw, vh, GRID_COLS, GRID_ROWS);
    const st = getComputedStyle(tile);
    const filter = st.backdropFilter || '';
    const k = clearTileShade(
      colorsThrough(
        cells.map(i => filtered(colors[i], filter)),
        rgbaOfComputed(st.backgroundColor) ?? [0, 0, 0, 0],
        1,
      ),
    );
    if (k) tile.style.setProperty('--tile-shade', `rgb(${CARD_EXTRA.light.join(' ')} / ${k})`);
    else tile.style.removeProperty('--tile-shade');
  }
}

/** Tones every label against the current background.

    @param {Backdrop} bg a sampled wallpaper, or one tone for a solid colour
    @param {Document|HTMLElement} [root] @returns {void} */
export function applyLabelTones(bg, root = document) {
  lastBg = bg;
  for (const ov of root.querySelectorAll('.folder-overlay-mobile[open]')) applyFolderTones(ov);
  const vw = window.innerWidth,
    vh = window.innerHeight;
  for (const label of root.querySelectorAll(LABEL_SELECTOR)) {
    if (label.id === 'mob-search-pill') /** @type {HTMLElement} */ (label).style.removeProperty('--pill-shade');
    if (label.closest(SCRIM)) {
      label.removeAttribute('data-tone');
    } else if (bg.colors && label.id === 'mob-search-pill' && !reduceTransparency()) {
      applyPillInk(/** @type {HTMLElement} */ (label), bg.colors, vw, vh);
    } else if (bg.grid) {
      const page = label.closest('.page');
      label.setAttribute(
        'data-tone',
        toneForRect(bg.grid, GRID_COLS, GRID_ROWS, vw, vh, labelViewportRect(label, page)),
      );
    } else if (bg.tone) {
      label.setAttribute('data-tone', bg.tone);
    } else {
      label.removeAttribute('data-tone');
    }
  }
  applyCardTones(bg.colors ?? null, root);
  applyTileShades(bg.colors ?? null, root);
}
