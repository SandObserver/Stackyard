/* Optional toolbox for widget authors: data access, self-contained visuals and
   a fetch/render loop. */

import { esc, html, parseMarkup, raw, setHtml } from '/js/html.js?v=48f9dc21';
import { isSafeLinkUrl } from '/js/link-url.js?v=0bffa1dd';
import { jitter } from '/js/jitter.js?v=087a1fcf';
import {
  errorState as _errorState,
  errorCopyFor,
  errorGlyphFor,
  FAILED_SINCE,
  failedSince,
} from '/js/widget-error.js?v=91b2a3b8';
import { formatNumber, localiseDigits, numberSymbols, setNumberLanguage } from '/js/format-number.js?v=66b1a56b';

export { esc, html, parseMarkup, raw, setHtml };
export { toneForColor } from '/js/label-contrast.js?v=cbe9bac7';

/* Escaping cannot make a CSS value safe. `red; background-image: url(...)`
   survives esc() and still parses as a second declaration. Assign the result
   through a specific CSSOM property, never a concatenated style string. */
const COLOR_RE = /^(#[0-9a-f]{3}|#[0-9a-f]{6}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/i;
export function colorOrFallback(value, fallback) {
  return COLOR_RE.test(String(value ?? '').trim()) ? String(value).trim() : fallback;
}

/* widget-theme.js sets the attribute before the first paint. */
const _hostTheme = () => (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');

const _lin = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** @param {number[]} c */
const _lum = c => 0.2126 * _lin(c[0] / 255) + 0.7152 * _lin(c[1] / 255) + 0.0722 * _lin(c[2] / 255);

/** Moves a colour only as far as min:1 on the card needs: darker on the light
    card, lighter on a dark glass card. Returns it unchanged on a solid dark card.
    @param {string} hex #rrggbb @param {number} [min] */
export function readableInk(hex, min = 4.5) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m || (_hostTheme() !== 'light' && !_onGlass())) return hex;
  return contrastInk(`#${m[1]}`, min);
}

/** Reads #rgb, #rrggbb, #rrggbbaa (alpha ignored) or rgb() as [r, g, b]. Null for anything else.
    @param {unknown} value @returns {number[] | null} */
export function rgbOf(value) {
  const s = String(value ?? '').trim();
  let m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(s);
  if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return [...m[1]].map(c => parseInt(c + c, 16));
  m = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(s);
  return m ? m.slice(1, 4).map(v => Math.min(255, Number(v))) : null;
}

/* widget-theme.js sets data-glass when the card shows the wallpaper. Keep in
   step with --glass-card in ui/css/dashboard.css. */
const GLASS_CARD_ALPHA = 0.85;
const _onGlass = () => document.documentElement.hasAttribute('data-glass');

const _cardLum = () => {
  const light = _hostTheme() === 'light';
  const card = light ? [255, 255, 255] : [28, 28, 30];
  if (!_onGlass()) return _lum(card);
  const behind = light ? 0 : 255;
  return _lum(card.map(c => c * GLASS_CARD_ALPHA + behind * (1 - GLASS_CARD_ALPHA)));
};

/** Contrast of a colour against the card, as a ratio. NaN when it cannot be read.
    @param {string} colour @returns {number} */
export function cardContrast(colour) {
  const rgb = rgbOf(colour);
  if (!rgb) return NaN;
  const a = _lum(rgb) + 0.05;
  const b = _cardLum() + 0.05;
  return Math.max(a, b) / Math.min(a, b);
}

/** Moves a colour toward black on the light card or toward white on the dark
    one, only as far as min:1 against that card needs. For text: a fill keeps
    the colour the user picked.
    @param {string} colour hex or rgb() @param {number} [min] @returns {string} #rrggbb, or the input when unreadable */
export function contrastInk(colour, min = 4.5) {
  let rgb = rgbOf(colour);
  if (!rgb) return colour;
  const light = _hostTheme() === 'light';
  const card = _cardLum() + 0.05;
  const ratio = c => (light ? card / (_lum(c) + 0.05) : (_lum(c) + 0.05) / card);
  for (let k = 0; k < 40 && ratio(rgb) < min; k++) rgb = rgb.map(v => (light ? v * 0.95 : v + (255 - v) * 0.08));
  return '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
}

export function theme() {
  return _hostTheme();
}

const NS = 'http://www.w3.org/2000/svg';
const _params = new URLSearchParams(location.search);

/** Matches the card to the background the widget paints, dark or light, in either theme.
    @param {boolean} dark */
export function setCardAppearance(dark) {
  const card = /** @type {HTMLElement | null | undefined} */ (
    window.frameElement?.closest('.widget, .mob-widget-card')
  );
  if (!card) return;
  card.dataset.appearance = dark ? 'dark' : 'light';
}

export function widgetId() {
  return _params.get('id') || '';
}

const PENDING_RETRY_MS = 1000;
const PENDING_TRIES = 20;

export async function fetchData(endpoint, opts = {}) {
  const id = widgetId();
  const p = new URLSearchParams();
  if (endpoint) p.set('endpoint', endpoint);
  for (const [k, v] of Object.entries(opts.params || {})) p.set(k, String(v));
  const query = p.toString();
  const qs = query ? '?' + query : '';
  let r;
  for (let tries = 0; ; tries++) {
    r = await fetch(`/api/widget-data/${encodeURIComponent(id)}${qs}`, {
      cache: 'no-store',
      signal: opts.signal,
      priority: _rate > 1 ? 'low' : 'auto',
    });
    if (r.status !== 202) break;
    if (tries >= PENDING_TRIES) {
      throw Object.assign(new Error('The service did not respond in time.'), { status: 202, kind: 'timeout' });
    }
    await new Promise(resolve => setTimeout(resolve, PENDING_RETRY_MS));
  }
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    const e = /** @type {Error & { status?: number, kind?: string, code?: string }} */ (
      new Error(d.error || 'HTTP ' + r.status)
    );
    e.status = r.status;
    if (typeof d.kind === 'string') e.kind = d.kind;
    if (typeof d.code === 'string') e.code = d.code;
    throw e;
  }
  const data = await r.json();
  const age = Number(r.headers.get('Age'));
  if (data && typeof data === 'object') _readAt.set(data, Date.now() - (age > 0 ? age * 1000 : 0));
  return data;
}

/** @type {WeakMap<object, number>} */
const _readAt = new WeakMap();

/** When the service produced data that fetchData returned.
    @param {unknown} data @returns {number} */
export function readingTime(data) {
  return (data && typeof data === 'object' && _readAt.get(data)) || Date.now();
}

export function openUrl(href) {
  if (!href) return;
  /* A javascript: or data: URL clicked from a widget runs in the dashboard's
     origin, and widget config can arrive by import. */
  if (!isSafeLinkUrl(href)) return;
  try {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    /* Keep this. Without it, a click handler on the body opens the link
       again, in a loop, and the browser blocks every tab. */
    a.addEventListener('click', e => e.stopPropagation());
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch {
    window.open(href, '_blank', 'noopener,noreferrer');
  }
}

const _links = new WeakMap();

/** Make `el` a link to `href` for mouse and keyboard: role link, a tab stop,
    click and Enter. Call again to change the link; an empty or unsafe `href`
    removes it and restores the element's own role. Keep buttons and other
    controls out of `el`: a link must not contain them.
    @param {HTMLElement} el @param {string} href @returns {boolean} whether `el` is now a link */
export function linkTo(el, href) {
  const on = !!href && isSafeLinkUrl(href);
  let link = _links.get(el);
  if (!link) {
    if (!on) return false;
    link = { href: '', role: el.getAttribute('role') };
    _links.set(el, link);
    el.addEventListener('click', () => {
      if (link.href) openUrl(link.href);
    });
    el.addEventListener('keydown', e => {
      if (!link.href || e.key !== 'Enter' || e.target !== el) return;
      e.preventDefault();
      openUrl(link.href);
    });
  }
  link.href = on ? href : '';
  el.classList.toggle('clickable', on);
  if (on) {
    el.setAttribute('role', 'link');
    el.tabIndex = 0;
  } else {
    if (link.role) el.setAttribute('role', link.role);
    else el.removeAttribute('role');
    el.removeAttribute('tabindex');
  }
  return on;
}

const TAP_SLOP = 8;
/** @type {Map<Element, () => void>} */
const _taps = new Map();
/** @type {Element | null} */
let _tapActive = null;
let _tapTimer = 0;

function _tapClear() {
  clearTimeout(_tapTimer);
  _tapActive = null;
  for (const conceal of _taps.values()) conceal();
}

/** On touch, a first tap reveals `el` and a second tap opens it. A finger that
    moves more than 8px is a swipe and does nothing. A reveal tells the
    dashboard, which conceals every element given here through
    window.__clearActive when another widget is tapped. A tap outside them all
    conceals them too, and so does `timeout` ms without a second tap.
    @param {Element} el
    @param {{ reveal: () => void, conceal: () => void, open: () => void, canReveal?: () => boolean, timeout?: number }} opts */
export function twoTap(el, { reveal, conceal, open, canReveal = () => true, timeout = 0 }) {
  if (!_taps.size) {
    document.addEventListener(
      'touchend',
      e => {
        const target = /** @type {Node} */ (e.target);
        if (![..._taps.keys()].some(t => t.contains(target))) _tapClear();
      },
      { passive: true },
    );
    /** @type {any} */ (window).__clearActive = _tapClear;
  }
  _taps.set(el, conceal);
  let x = 0,
    y = 0,
    moved = false;
  el.addEventListener(
    'touchstart',
    e => {
      const t = /** @type {TouchEvent} */ (e).touches[0];
      if (!t) return;
      x = t.clientX;
      y = t.clientY;
      moved = false;
    },
    { passive: true },
  );
  el.addEventListener(
    'touchmove',
    e => {
      const t = /** @type {TouchEvent} */ (e).touches[0];
      if (t && (Math.abs(t.clientX - x) > TAP_SLOP || Math.abs(t.clientY - y) > TAP_SLOP)) moved = true;
    },
    { passive: true },
  );
  el.addEventListener('touchend', e => {
    if (moved) return;
    e.preventDefault();
    if (!canReveal()) return;
    if (_tapActive === el) {
      _tapClear();
      open();
      return;
    }
    _tapClear();
    _tapActive = el;
    reveal();
    if (timeout) _tapTimer = setTimeout(_tapClear, timeout);
    try {
      parent.postMessage({ type: 'widget-active' }, window.location.origin);
    } catch {}
  });
}

export async function getConfig() {
  const id = widgetId();
  const r = await fetch(`/api/widget-config/${encodeURIComponent(id)}`, { cache: 'no-store' });
  if (!r.ok) {
    const e = /** @type {Error & { status?: number }} */ (new Error('config HTTP ' + r.status));
    e.status = r.status;
    throw e;
  }
  return r.json();
}

const _r = n => Math.round(n * 100) / 100;

/* points: [[x,y], ...] */
export function smoothPath(points) {
  if (!points || points.length === 0) return '';
  if (points.length === 1) return `M${_r(points[0][0])},${_r(points[0][1])}`;
  const t = 0.35;
  let d = `M${_r(points[0][0])},${_r(points[0][1])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i],
      p1 = points[i],
      p2 = points[i + 1],
      p3 = points[i + 2] || points[i + 1];
    const cp1x = p1[0] + (p2[0] - p0[0]) * t,
      cp1y = p1[1] + (p2[1] - p0[1]) * t;
    const cp2x = p2[0] - (p3[0] - p1[0]) * t,
      cp2y = p2[1] - (p3[1] - p1[1]) * t;
    d += ` C${_r(cp1x)},${_r(cp1y)} ${_r(cp2x)},${_r(cp2y)} ${_r(p2[0])},${_r(p2[1])}`;
  }
  return d;
}

/* opts: { width=200, height=60, color='#0a84ff', fillOpacity=0.22,
           lineWidth=1.5, smooth=true, max=auto*1.2, gradientId } */
export function sparkline(values, opts = {}) {
  const W = opts.width || 200,
    H = opts.height || 60;
  const color = opts.color || '#0a84ff';
  const lineWidth = opts.lineWidth != null ? opts.lineWidth : 1.5;
  const fillOpacity = opts.fillOpacity != null ? opts.fillOpacity : 0.22;
  const smooth = opts.smooth !== false;

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.style.width = '100%';
  svg.style.height = '100%';
  svg.style.display = 'block';
  svg.style.overflow = 'visible';

  const data = Array.isArray(values) ? values.filter(v => typeof v === 'number') : [];
  if (data.length < 2) return svg;

  const dataMax = Math.max(...data, 1);
  const yMax = opts.max != null ? opts.max : dataMax * 1.2;
  const len = data.length;
  const xOf = i => (i / (len - 1)) * W;
  const yOf = v => H - (v / yMax) * H;
  const pts = data.map((v, i) => [xOf(i), yOf(v)]);
  const linePathStr = smooth ? smoothPath(pts) : 'M' + pts.map(p => `${_r(p[0])},${_r(p[1])}`).join(' L');
  const areaPathStr = linePathStr + ` L${_r(xOf(len - 1))},${H} L${_r(xOf(0))},${H} Z`;

  const gid = opts.gradientId || 'sl_' + Math.random().toString(36).slice(2, 9);
  const defs = document.createElementNS(NS, 'defs');
  const grad = document.createElementNS(NS, 'linearGradient');
  grad.setAttribute('id', gid);
  grad.setAttribute('x1', '0');
  grad.setAttribute('y1', '0');
  grad.setAttribute('x2', '0');
  grad.setAttribute('y2', '1');
  const g0 = document.createElementNS(NS, 'stop');
  g0.setAttribute('offset', '0%');
  g0.setAttribute('stop-color', color);
  g0.setAttribute('stop-opacity', String(fillOpacity));
  const g1 = document.createElementNS(NS, 'stop');
  g1.setAttribute('offset', '100%');
  g1.setAttribute('stop-color', color);
  g1.setAttribute('stop-opacity', '0');
  grad.append(g0, g1);
  defs.appendChild(grad);
  svg.appendChild(defs);

  const area = document.createElementNS(NS, 'path');
  area.setAttribute('d', areaPathStr);
  area.setAttribute('fill', `url(#${gid})`);
  svg.appendChild(area);

  const line = document.createElementNS(NS, 'path');
  line.setAttribute('d', linePathStr);
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', color);
  line.setAttribute('stroke-width', String(lineWidth));
  line.setAttribute('stroke-linecap', 'round');
  line.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(line);

  return svg;
}

/** Whether the reader asks for reduced motion, read at each call. A widget
    page loads no shared stylesheet, so a style set from script asks here.
    `onChange` runs with the new answer each time the setting changes.
    @param {(reduce: boolean) => void} [onChange] @returns {boolean} */
export function reducedMotion(onChange) {
  let query;
  try {
    query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  } catch {
    return false;
  }
  if (onChange) query?.addEventListener?.('change', e => onChange(!!e.matches));
  return !!query?.matches;
}

const SOFTWARE_KEY = 'sy-software-render';
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software/i;
/** @type {boolean|null} */
let _software = null;

/** True when the browser draws without a graphics chip, so every animation
    frame costs CPU. Checked once per browser version.
    @returns {boolean} */
export function softwareRendering() {
  if (_software !== null) return _software;
  try {
    const kept = JSON.parse(localStorage.getItem(SOFTWARE_KEY) || 'null');
    if (kept && kept.ua === navigator.userAgent && typeof kept.soft === 'boolean') {
      _software = kept.soft;
      return _software;
    }
  } catch {
    /* Storage blocked: check below. */
  }
  let soft = true;
  try {
    const gl = /** @type {WebGLRenderingContext|null} */ (
      document.createElement('canvas').getContext('webgl', { failIfMajorPerformanceCaveat: true })
    );
    if (gl) {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      soft = SOFTWARE_RENDERER.test(info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    soft = true;
  }
  _software = soft;
  try {
    localStorage.setItem(SOFTWARE_KEY, JSON.stringify({ ua: navigator.userAgent, soft }));
  } catch {
    /* Storage blocked: each widget checks for itself. */
  }
  return soft;
}

const _fitted = new Map();
function refit() {
  for (const [el, min] of _fitted) el.isConnected ? fit(el, min) : _fitted.delete(el);
}

/** Shrink a figure's type until its text fits its box, down to `min` px, and
    again whenever the page is resized. The element must clip its overflow.
    Starts again from the stylesheet size.
    @param {HTMLElement} el @param {number} [min] */
export function fitText(el, min = 20) {
  if (!_fitted.size) addEventListener('resize', refit);
  _fitted.set(el, min);
  fit(el, min);
}

/** @param {HTMLElement} el @param {number} min */
function fit(el, min) {
  el.style.fontSize = '';
  let size = parseFloat(getComputedStyle(el).fontSize) || min;
  while (el.scrollWidth > el.clientWidth && size > min) {
    size -= 1;
    el.style.fontSize = size + 'px';
  }
}

const ROLL_STYLE_ID = 'wt-roll-css';
const ROLL_CSS =
  '.wt-run{direction:ltr;unicode-bidi:isolate}' +
  '.wt-roll{display:inline-block;position:relative;white-space:pre;clip-path:inset(0 -1em)}' +
  '.wt-roll-in{display:inline-block}' +
  '.wt-roll-out{position:absolute;inset:0;pointer-events:none}';
const ROLL_MS = 240;
const ROLL_EASE = 'cubic-bezier(.33,1,.68,1)';
const _rolled = new WeakMap();

/** @param {HTMLElement} el @param {string} text @param {{ instant?: boolean }} [opts] */
export function rollText(el, text, { instant = false } = {}) {
  const next = String(text ?? '');
  const shown = _rolled.get(el);
  const prev = shown != null && shownText(el) === shown ? shown : null;
  _rolled.set(el, next);
  if (prev === next) return;
  if (instant || prev == null || typeof el.animate !== 'function') {
    el.textContent = next;
    return;
  }
  if (!document.getElementById(ROLL_STYLE_ID)) {
    const st = document.createElement('style');
    st.id = ROLL_STYLE_ID;
    st.textContent = ROLL_CSS;
    document.head.appendChild(st);
  }
  const still = reducedMotion();
  const up = rollDirection(prev, next);
  const pad = Math.max(prev.length, next.length);
  const a = prev.padStart(pad);
  const b = next.padStart(pad);
  /* Keep the run. Without it, a right-to-left widget shows the digits reversed. */
  const run = document.createElement('span');
  run.className = 'wt-run';
  el.replaceChildren(run);
  for (let i = 0; i < pad; i++) {
    if (b[i] === ' ' && i < pad - next.length) continue;
    const ch = document.createElement('span');
    ch.className = 'wt-roll';
    ch.textContent = b[i];
    run.appendChild(ch);
    if (a[i] === b[i]) continue;
    const enter = up ? '100%' : '-100%';
    const leave = up ? '-100%' : '100%';
    const glyph = document.createElement('span');
    glyph.className = 'wt-roll-in';
    glyph.textContent = b[i];
    ch.textContent = '';
    ch.appendChild(glyph);
    glyph.animate(
      still
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: `translateY(${enter})`, filter: 'blur(2px)' },
            { opacity: 1, transform: 'none', filter: 'none' },
          ],
      { duration: ROLL_MS, easing: ROLL_EASE },
    );
    if (a[i] === ' ' || i < pad - prev.length) continue;
    const out = document.createElement('span');
    out.className = 'wt-roll-out';
    out.setAttribute('aria-hidden', 'true');
    out.textContent = a[i];
    ch.appendChild(out);
    out
      .animate(
        still
          ? [{ opacity: 1 }, { opacity: 0 }]
          : [
              { opacity: 1, transform: 'none', filter: 'none' },
              { opacity: 0, transform: `translateY(${leave})`, filter: 'blur(2px)' },
            ],
        { duration: ROLL_MS, easing: ROLL_EASE, fill: 'forwards' },
      )
      .finished.then(
        () => out.remove(),
        () => out.remove(),
      );
  }
}

/** @param {HTMLElement} el */
function shownText(el) {
  const run = el.firstElementChild;
  if (!run?.classList?.contains('wt-run') || el.childNodes.length !== 1) return el.textContent;
  return Array.from(run.children, c => c.firstChild?.textContent ?? '').join('');
}

/** @param {string} prev @param {string} next */
export function rollDirection(prev, next) {
  const { group, decimal, minus } = numberSymbols();
  /** @param {string} s */
  const num = s => {
    let text = String(s).replace(/[\u200e\u200f\u061c\s]/g, '');
    if (group) text = text.split(group).join('');
    text = text
      .split(decimal)
      .join('.')
      .split(minus)
      .join('-')
      .replace(/\u2212/g, '-')
      .replace(/[\u06f0-\u06f9]/g, d => String(d.charCodeAt(0) - 0x6f0))
      .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x660))
      .replace(/\u066b/g, '.')
      .replace(/[^\d.-]/g, '');
    return Number.parseFloat(text);
  };
  const p = num(prev);
  const n = num(next);
  return !(Number.isFinite(p) && Number.isFinite(n) && n < p);
}

const BAR_STYLE_ID = 'wt-bar-css';
const BAR_CSS =
  '.tb-bar-fill{transform:translateX(calc(var(--tb-pct) - 100%))}' +
  '.tb-bar-fill:dir(rtl){transform:translateX(calc(100% - var(--tb-pct)))}';

/* opts: { color='#0a84ff', track='rgba(255,255,255,0.10)', height=6, radius=3 }
   track: null paints no track, so the page styles .tb-bar per theme. */
export function barFill(percent, opts = {}) {
  if (!document.getElementById(BAR_STYLE_ID)) {
    const s = document.createElement('style');
    s.id = BAR_STYLE_ID;
    s.textContent = BAR_CSS;
    document.head.appendChild(s);
  }
  const h = opts.height != null ? opts.height : 6;
  const radius = opts.radius != null ? opts.radius : 3;
  const track = document.createElement('div');
  track.className = 'tb-bar';
  track.style.cssText = `position:relative;width:100%;height:${h}px;border-radius:${radius}px;overflow:hidden`;
  if (opts.track !== null) track.style.backgroundColor = opts.track || 'rgba(255,255,255,0.10)';
  const fill = document.createElement('div');
  fill.className = 'tb-bar-fill';
  fill.style.cssText =
    `position:absolute;inset:0;border-radius:${radius}px` +
    (reducedMotion() ? '' : ';transition:transform .4s cubic-bezier(.23,1,.32,1)');
  fill.style.backgroundColor = colorOrFallback(opts.color, '#0a84ff');
  track.appendChild(fill);
  setBar(track, percent);
  return track;
}

/** @param {HTMLElement} track @param {unknown} percent */
export function setBar(track, percent) {
  const pct = Math.max(0, Math.min(100, Number(percent) || 0));
  /** @type {HTMLElement} */ (track.firstElementChild).style.setProperty('--tb-pct', `${pct}%`);
}

/** Rounded columns, newest on the right, for a short history at a glance.
    Built once; update() moves heights only, so a poll never rebuilds the DOM.
    track: null paints no track, so the page styles .tb-col per theme.

    @param {{ count?: number, color?: string, track?: string | null, gap?: number, radius?: number }} [opts]
    @returns {{ el: HTMLElement, update: (values: unknown[], scale?: { min?: number, max?: number, dim?: (v: number) => boolean }) => void, indexAt: (clientX: number) => number, mark: (index: number | null) => void }} */
export function columns(opts = {}) {
  const count = Math.max(1, Math.floor(Number(opts.count) || 24));
  const radius = opts.radius != null ? opts.radius : 3;
  const color = colorOrFallback(opts.color, '#0a84ff');
  const el = document.createElement('div');
  const half = (opts.gap != null ? opts.gap : 3) / 2;
  el.style.cssText = `display:flex;align-items:stretch;height:100%;margin:0 -${half}px`;
  /** @type {HTMLElement[]} */
  const fills = [];
  /** @type {HTMLElement[]} */
  const cols = [];
  /** @type {HTMLElement | null} */
  let marker = null;
  for (let i = 0; i < count; i++) {
    const col = document.createElement('div');
    col.className = 'tb-col';
    col.style.cssText =
      `flex:1 1 0;box-sizing:content-box;position:relative;overflow:hidden;` +
      `border:solid transparent;border-width:0 ${half}px;background-clip:padding-box;` +
      `border-radius:${radius + half}px / ${radius}px`;
    if (opts.track !== null) col.style.backgroundColor = opts.track || 'rgba(255,255,255,0.10)';
    const fill = document.createElement('div');
    fill.className = 'tb-col-fill';
    fill.style.cssText = `position:absolute;left:0;right:0;bottom:0;height:0;border-radius:${radius}px`;
    fill.style.backgroundColor = color;
    col.appendChild(fill);
    el.appendChild(col);
    cols.push(col);
    fills.push(fill);
  }
  return {
    el,
    update(values, scale = {}) {
      const list = Array.isArray(values) ? values.slice(-count) : [];
      const offset = count - list.length;
      const min = Number.isFinite(scale.min) ? Number(scale.min) : 0;
      const max = Number.isFinite(scale.max) && Number(scale.max) > min ? Number(scale.max) : min + 100;
      for (let i = 0; i < count; i++) {
        const v = i < offset ? null : list[i - offset];
        const fill = fills[i];
        /* Keep the sliver. Without it a zero reading looks like a missing one. */
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          fill.style.height = '0';
          fill.style.opacity = '';
          continue;
        }
        const share = Math.max(0, Math.min(1, (v - min) / (max - min)));
        fill.style.height = `max(2px, ${(share * 100).toFixed(2)}%)`;
        fill.style.opacity = scale.dim && scale.dim(v) ? '0.45' : '';
      }
    },
    /** The column under a pointer, so the whole plot is the hit target.
        @param {number} clientX @returns {number} */
    indexAt(clientX) {
      const box = el.getBoundingClientRect();
      const share = box.width > 0 ? (clientX - box.left) / box.width : 1;
      return Math.max(0, Math.min(count - 1, Math.floor(share * count)));
    },
    /** A thin marker on one column, or none. track: null leaves its colour to
        the page as .tb-col-mark.
        @param {number | null} index */
    mark(index) {
      if (index === null || !Number.isInteger(index) || index < 0 || index >= count) {
        marker?.remove();
        return;
      }
      if (!marker) {
        marker = document.createElement('div');
        marker.className = 'tb-col-mark';
        marker.style.cssText =
          'position:absolute;top:0;bottom:0;left:50%;width:2px;border-radius:1px;transform:translateX(-50%)';
        if (opts.track !== null) marker.style.backgroundColor = 'rgba(255,255,255,0.9)';
      }
      cols[index].appendChild(marker);
    },
  };
}

/* A widget is an iframe and does not load the i18n module. The language arrives
   on the iframe URL. */
const _lang = new URLSearchParams(location.search).get('lang') || 'en';
setNumberLanguage(_lang);
let _strings = null;

async function _loadStrings() {
  if (_lang === 'en') return;
  try {
    const r = await fetch(`/i18n/${encodeURIComponent(_lang)}.json`, { cache: 'no-cache' });
    if (r.ok) _strings = (await r.json())?.widget || null;
  } catch {
    /* English is a usable answer */
  }
}
const _sharedStrings = _loadStrings();

/** @param {string} key @param {string} fallback */
function _t(key, fallback) {
  return (_strings && _strings[key]) || fallback;
}

/* A widget's own strings live in its folder, beside its manifest. English is the
   source: its catalog is not fetched, and an untranslated key renders the
   fallback the caller passed. */
const _widgetName = (String(location.pathname || '').match(/\/widgets\/([^/]+)\//) || [])[1] || '';
let _own = null;

/** Load this widget's catalog. Await it before the first render, or early
    strings paint in English and change under the reader.

    @returns {Promise<void>} */
export async function loadStrings() {
  await _sharedStrings;
  if (!_widgetName || _lang === 'en' || _own) return;
  try {
    const r = await fetch(`/widgets/${encodeURIComponent(_widgetName)}/i18n/${encodeURIComponent(_lang)}.json`, {
      cache: 'no-cache',
    });
    if (r.ok) {
      const parsed = await r.json();
      if (parsed && typeof parsed === 'object') _own = parsed;
    }
  } catch {
    /* English is a usable answer */
  }
}

/* The dashboard zooms the page. Rects and pointer positions come back zoomed,
   CSS lengths do not. Divide a rect value by this before writing it to a style.

   @returns {number} */
export function cssZoom() {
  const z = /** @type {any} */ (document.documentElement).currentCSSZoom;
  if (typeof z === 'number' && z > 0) return z;
  const b = document.body;
  const w = b && b.offsetWidth;
  return (w && b.getBoundingClientRect().width / w) || 1;
}

const _fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] == null ? m : String(vars[k]))) : s);

/** @param {string} key @param {string} fallback
    @param {Record<string, unknown>} [vars] placeholder values
    @returns {string} */
export function wt(key, fallback, vars) {
  const v = _own && _own[key];
  return _fill(typeof v === 'string' && v ? v : fallback, vars);
}

/** A counted message, stored as `key_<category>` in the widget catalog. `{count}`
    is filled in the reader's digits; other placeholders come from `vars`.
    @param {string} key @param {number} count
    @param {{ one: string, other: string }} fallback English forms
    @param {Record<string, unknown>} [vars] @returns {string} */
export function wtCount(key, count, fallback, vars) {
  let category = 'other';
  try {
    category = new Intl.PluralRules(_lang).select(count);
  } catch {
    /* An unusable tag: the `other` form still reads. */
  }
  const own = _own && (_own[`${key}_${category}`] || _own[`${key}_other`]);
  const en = new Intl.PluralRules('en').select(count) === 'one' ? fallback.one : fallback.other;
  return _fill(typeof own === 'string' && own ? own : en, { ...vars, count: formatNumber(count) });
}

/** The 12- or 24-hour clock the reader's own locale uses.
    @param {string} [locale] @returns {string|undefined} */
export function readerHourCycle(locale) {
  try {
    return new Intl.DateTimeFormat(locale || 'en', { hour: 'numeric' }).resolvedOptions().hourCycle;
  } catch {
    return undefined;
  }
}

export {
  formatNumber,
  formatList,
  localiseDigits,
  byteScale,
  formatBytes,
  formatByteRate,
  formatDuration,
} from '/js/format-number.js?v=66b1a56b';

/** @param {number} ts @returns {string} */
export function sinceLabel(ts) {
  if (!ts) return '';
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 45) return _t('justNow', 'just now');

  const [value, unit] =
    s < 3600
      ? [Math.round(s / 60), 'minute']
      : s < 86400
        ? [Math.round(s / 3600), 'hour']
        : [Math.round(s / 86400), 'day'];

  try {
    return new Intl.RelativeTimeFormat(_lang, { numeric: 'auto', style: 'short' }).format(
      -value,
      /** @type {Intl.RelativeTimeFormatUnit} */ (unit),
    );
  } catch {
    /* An unknown locale tag, or a browser without it. */
    return `${value}${unit[0]} ago`;
  }
}

/** A signed distance from now, in the interface language: "2 hr. ago", "in 3 days".
    @param {number} ts epoch milliseconds @returns {string} */
export function relativeTime(ts) {
  const s = (ts - Date.now()) / 1000;
  const abs = Math.abs(s);
  const [value, unit] =
    abs < 3600
      ? [Math.max(1, Math.round(abs / 60)), 'minute']
      : abs < 86400
        ? [Math.round(abs / 3600), 'hour']
        : [Math.round(abs / 86400), 'day'];
  const signed = s < 0 ? -value : value;
  try {
    return new Intl.RelativeTimeFormat(_lang, { numeric: 'always', style: 'short' }).format(
      signed,
      /** @type {Intl.RelativeTimeFormatUnit} */ (unit),
    );
  } catch {
    return new Intl.RelativeTimeFormat('en', { numeric: 'always', style: 'short' }).format(
      signed,
      /** @type {Intl.RelativeTimeFormatUnit} */ (unit),
    );
  }
}

/** The shared error, empty and healthy states, wired to the widget catalog.
    @param {any} opts */
export function errorState(opts = {}) {
  return _errorState(Object.assign({ t: _t }, opts));
}

const PH_STYLE_ID = 'wt-ph-css';
const PH_CSS =
  '.wt-ph{display:inline-block;vertical-align:middle;flex:none;border-radius:4px;' +
  'background:var(--wt-ph,rgba(235,235,245,0.16))}' +
  'html[data-theme="light"] .wt-ph{background:var(--wt-ph,rgba(60,60,67,0.12))}' +
  '@media (forced-colors:active){.wt-ph{forced-color-adjust:none;background:GrayText}}';

/** A soft rounded shape that stands in for content still loading. Set --wt-ph
    on an ancestor to recolour it for a light surface.
    @param {number|string} width px, or any CSS length @param {number} [height] px
    @param {number} [radius] px @returns {HTMLElement} */
export function placeholder(width, height = 10, radius = 4) {
  if (!document.getElementById(PH_STYLE_ID)) {
    const s = document.createElement('style');
    s.id = PH_STYLE_ID;
    s.textContent = PH_CSS;
    document.head.appendChild(s);
  }
  const el = document.createElement('span');
  el.className = 'wt-ph';
  el.setAttribute('aria-hidden', 'true');
  el.style.width = typeof width === 'number' ? width + 'px' : width;
  el.style.height = height + 'px';
  el.style.borderRadius = radius + 'px';
  return el;
}

/** The reader's wording for a failure, for a widget that draws its own state.
    @param {unknown} err a caught error, or { kind, code } from a response
    @returns {string} */
export function errorLine(err) {
  const { key, text } = errorCopyFor(err);
  return _t(key, text);
}

/** A failure line with the time since the last good data.
    @param {string} line @param {string} [since] @returns {string} */
export function failureName(line, since) {
  return failedSince(_t('describeFailure', FAILED_SINCE), line, since);
}

/** An episode code in the reader's language: "S1, E3", or "S1, E3–5" for a run.
    @param {number} season @param {number} episode @param {number} [last]
    @returns {string} */
export function episodeCode(season, episode, last) {
  const n = v => localiseDigits(String(v));
  return last > episode
    ? _fill(_t('episodes', 'S{season}, E{first}–{last}'), { season: n(season), first: n(episode), last: n(last) })
    : _fill(_t('episode', 'S{season}, E{episode}'), { season: n(season), episode: n(episode) });
}

/** The glyph the shared error caption draws for a failure.
    @param {unknown} err a caught error, or { kind, code } from a response
    @returns {Element} */
export function errorGlyph(err) {
  return errorGlyphFor(err, document);
}

/** Calls onChange(true) while el is on screen in a visible tab and
    onChange(false) when it leaves.
    @param {Element} el @param {(shown: boolean) => void} onChange
    @returns {{ stop(): void }} */
export function whileOnScreen(el, onChange) {
  const observable = typeof IntersectionObserver === 'function';
  let inView = !observable;
  let shown = null;
  const update = () => {
    const now = inView && !document.hidden;
    if (now === shown) return;
    shown = now;
    onChange(now);
  };
  const io = observable
    ? new IntersectionObserver(entries => {
        inView = entries[entries.length - 1].isIntersecting;
        update();
      })
    : null;
  if (io) io.observe(el);
  else update();
  document.addEventListener('visibilitychange', update);
  return {
    stop() {
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', update);
    },
  };
}

/** Moves the CSS animations inside `root` together, `hz` steps a second, in
    place of every frame. Each step redraws the whole page, so the cost follows
    the step rate. Call `refresh()` after the animated content changes and
    `run(false)` while it is off screen.
    @param {Element} root @param {number} hz
    @returns {{ refresh: () => void, run: (on: boolean) => void }} */
export function stepAnimations(root, hz) {
  let timer = 0;
  let last = 0;
  let on = true;
  const stop = () => {
    clearInterval(timer);
    timer = 0;
  };
  const tick = () => {
    const now = performance.now();
    const dt = now - last;
    last = now;
    const list = root.getAnimations({ subtree: true }).filter(a => 'animationName' in a);
    if (!list.length) stop();
    for (const a of list) {
      if (a.playState !== 'paused') a.pause();
      else a.currentTime = Number(a.currentTime) + dt;
    }
    return list.length > 0;
  };
  const refresh = () => {
    stop();
    if (!on || document.hidden) return;
    last = performance.now();
    if (tick()) timer = setInterval(tick, 1000 / hz);
  };
  document.addEventListener('visibilitychange', refresh);
  reducedMotion(refresh);
  return {
    refresh,
    run(v) {
      on = v;
      refresh();
    },
  };
}

/* Widgets on a page the user has swiped away from keep running: the dashboard
   mounts every page at once. It multiplies their poll interval through
   window.__setPollRate, which the dashboard calls on each frame. */
const _polls = new Set();
let _rate = 1;

/** @param {number} rate multiplier on every poll interval in this frame */
export function setPollRate(rate) {
  const r = Number(rate) > 0 ? Number(rate) : 1;
  if (r === _rate) return;
  _rate = r;
  for (const p of _polls) p(r);
}

if (typeof window !== 'undefined') /** @type {any} */ (window).__setPollRate = setPollRate;

const SLOW_POLL_MS = 300000;

const _themed = new Set();
if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document.documentElement)
  new MutationObserver(() => {
    for (const redraw of _themed) redraw();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

function revealFirstData() {
  const body = typeof document !== 'undefined' ? document.body : null;
  if (!body || typeof body.animate !== 'function') return;
  body.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
}

function asInternal(e) {
  if (e && typeof e === 'object' && !Object.isFrozen(e)) {
    if (typeof e.kind !== 'string') e.kind = 'internal';
    return e;
  }
  return Object.assign(new Error(String(e)), { kind: 'internal' });
}

export const MIN_POLL_MS = 3000;
let _floor = MIN_POLL_MS;

/** @param {number} ms the shortest interval poll() waits, MIN_POLL_MS unless set */
export function setPollFloor(ms) {
  _floor = Number(ms) >= 0 ? Number(ms) : MIN_POLL_MS;
}

export function poll(opts = {}) {
  const intervalFor = d =>
    Math.max(_floor, (typeof opts.interval === 'function' ? opts.interval(d) : opts.interval) || 30000);
  /* A slow widget that waits for a second failure shows data two intervals old
     with no sign of it. */
  const staleAfter = () => (opts.staleAfter != null ? opts.staleAfter : intervalFor(lastData) >= SLOW_POLL_MS ? 1 : 2);
  const isEmpty = opts.isEmpty || (() => false);
  const doFetch = opts.fetch || (() => fetchData(opts.endpoint));
  const custom = typeof opts.onError === 'function'; /* widget draws its own error UI */
  const ov = custom ? null : errorState({ root: opts.root || document.body, content: opts.content, hideOnEmpty: true });
  let lastOk = 0,
    fails = 0,
    everOk = false,
    stopped = false,
    lastData = null,
    timer = null;
  /** @type {(() => void) | null} */
  let showFailure = null;
  let paused = false;
  let inFlight = false;
  let lastTick = 0;

  async function tick() {
    if (stopped) return;
    lastTick = Date.now();
    let fetched = false;
    try {
      const data = await doFetch();
      fetched = true;
      if (stopped) return;
      if (isEmpty(data)) {
        if (ov) ov.empty(opts.emptyText || _t('noData', 'No data'));
        else opts.onEmpty && opts.onEmpty(data);
      } else {
        if (ov) ov.ok();
        opts.render && opts.render(data);
        if (!everOk) revealFirstData();
      }
      fails = 0;
      showFailure = null;
      lastOk = readingTime(data);
      everOk = true;
      lastData = data;
    } catch (caught) {
      if (stopped) return;
      const e = fetched ? asInternal(caught) : caught;
      fails++;
      const stale = fails >= staleAfter();
      if (custom) {
        const info = { error: e, everOk, stale, since: lastOk ? sinceLabel(lastOk) : '' };
        showFailure = () => opts.onError(info);
      } else if (!everOk || stale) {
        const info = { since: everOk && lastOk ? sinceLabel(lastOk) : '' };
        showFailure = () => ov.fail(e, info);
      }
      showFailure?.();
    }
  }

  const isHidden = () => typeof document !== 'undefined' && document.hidden === true;

  /* setTimeout, not setInterval. A slow fetch must not overlap the next one. */
  async function loop() {
    timer = null;
    inFlight = true;
    try {
      await tick();
    } finally {
      inFlight = false;
    }
    if (stopped) return;
    /* Schedule nothing while hidden. Each tick reaches the user's own service,
       and browser throttling only slows that. */
    if (isHidden()) {
      paused = true;
      return;
    }
    /* Jittered, so several widgets on one dashboard do not fetch in lockstep.
       The first tick is not delayed: that one is the widget's content. */
    timer = setTimeout(loop, jitter(intervalFor(lastData) * _rate));
  }

  /* Reschedules against the time of the last fetch, so returning to a page
     refreshes at once when the data is already older than one normal interval,
     and waits out the remainder when it is not. */
  function onRate(rate) {
    if (stopped || paused || timer === null) return;
    clearTimeout(timer);
    const due = lastTick + intervalFor(lastData) * rate - Date.now();
    if (due <= 0) loop();
    else timer = setTimeout(loop, jitter(due));
  }
  _polls.add(onRate);
  const onTheme = () => {
    if (stopped || lastData == null || !opts.render || isEmpty(lastData)) return;
    opts.render(lastData);
    if (fails > 0) showFailure?.();
  };
  _themed.add(onTheme);

  function onVisibility() {
    if (stopped) return;
    if (isHidden()) {
      clearTimeout(timer);
      timer = null;
      paused = true;
      return;
    }
    if (!paused) return;
    paused = false;
    /* A tick still in flight schedules the next one when it lands. A second
       loop here would double the poll rate for good. */
    if (!inFlight) loop();
  }
  /* poll() is unit-tested outside a browser, where there is no document. */
  const canObserve = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
  if (canObserve) document.addEventListener('visibilitychange', onVisibility);

  if (ov) ov.empty(opts.loadingText || _t('loading', 'Loading'));
  loop();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      _polls.delete(onRate);
      _themed.delete(onTheme);
      if (canObserve) document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
