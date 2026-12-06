import { PE_SVG, initInlineEdit, showFieldError, clearFieldError, reveal } from '/js/admin-shared.js?v=efc7d1e3';
import { t } from '/js/i18n.js?v=82ba9da2';
import { html, raw, setHtml } from '/js/html.js?v=48f9dc21';
import { qa, q } from '/js/utils.js?v=584283ee';
import { iconSvg } from '/js/icon-set.js?v=6f7482eb';
import { createListbox } from '/js/listbox.js?v=77456931';
import { formatNumber } from '/js/format-number.js?v=263fa390';
import { HUE_NAMES, ROLE_NAMES, TILE_KEYWORDS, pageTheme, tileColor } from '/js/palette.js?v=8406ec36';

export const COLOR_PRESETS = {
  icon: ['red', 'green', 'blue', 'purple'],
  label: ['danger', 'yellow', 'info', 'gray'],
  activity: ['danger', 'yellow', 'success', 'info'],
  widget: ['red', 'yellow', 'green', 'blue'],
  wallpaper: [
    { value: '#000000', name: 'black' },
    { value: '#8e8e93', name: 'gray' },
    { value: '#f2f2f7', name: 'lightGray' },
  ],
};
const _ccIco = {
  hueLo: iconSvg('hue-lo', 16),
  hueHi: iconSvg('hue-hi', 16),
  satLo: iconSvg('sat-lo', 16),
  satHi: iconSvg('sat-hi', 16),
  brLo: iconSvg('bright-lo', 16),
  brHi: iconSvg('bright-hi', 16),
};
/* Normalise the hue before computing `x`. A negative hue otherwise mixes a
   wrapped sextant with an unwrapped `x` and yields a negative channel.

   @param {number} h 0..360 @param {number} s 0..100 @param {number} v 0..100
   @returns {[number, number, number]} each 0..255 */
function _hsvToRgb(h, s, v) {
  h %= 360;
  if (h < 0) h += 360;
  s /= 100;
  v /= 100;

  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;

  let r, g, b;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
function _hsvToHex(h, s, v) {
  return (
    '#' +
    _hsvToRgb(h, s, v)
      .map(n => n.toString(16).padStart(2, '0'))
      .join('')
  );
}
/** The bar colour under the physical left and right edges of a slider knob.
    @param {'h'|'s'|'v'} k @param {{h:number,s:number,v:number}} hsv
    @param {number} frac value / max @param {number} width @param {number} knob
    @param {boolean} rtl @returns {[string, string]} */
function _lensEdges(k, hsv, frac, width, knob, rtl) {
  const start = Math.max(0, width - knob) * frac;
  const near = width > 0 ? Math.min(1, start / width) : 0;
  const far = width > 0 ? Math.min(1, (start + knob) / width) : 0;
  const at = f =>
    k === 'h'
      ? _hsvToHex(f * 360, 100, 100)
      : k === 's'
        ? _hsvToHex(hsv.h, f * 100, hsv.v)
        : _hsvToHex(hsv.h, 100, f * 100);
  return rtl ? [at(far), at(near)] : [at(near), at(far)];
}
/* Any CSS colour to lowercase #rrggbb, or null. Callers compare these strings,
   so the case must stay stable. */
const _HEX6 = /^#[0-9a-f]{6}$/i;
/* An invalid assignment to fillStyle leaves the previous value, so a single
   read cannot tell "black" from "not a colour". Two seeds can: only an
   assignment that took effect makes both reads agree. */
function _cssParse(str) {
  const c = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
  const read = seed => {
    c.fillStyle = seed;
    c.fillStyle = str;
    return String(c.fillStyle);
  };
  const first = read('#000000');
  return first === read('#ffffff') ? first : null;
}
function _cssToHex(str) {
  const direct = String(str ?? '').trim();
  if (_HEX6.test(direct)) return direct.toLowerCase();
  try {
    const v = _cssParse(str);
    if (v === null) return null;
    if (_HEX6.test(v)) return v.toLowerCase();
    const m = v.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    return m ? '#' + [m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, '0')).join('') : null;
  } catch {
    return null;
  }
}

const _BARE_HEX = /^[0-9a-f]{3,8}$/i;
/** A typed colour, with a missing leading hash supplied.
    @param {string} str
    @returns {{ value: string, ok: boolean }} */
export function normalizeColorInput(str) {
  const v = String(str ?? '').trim();
  if (!v) return { value: '', ok: false };
  if (_cssToHex(v)) return { value: v, ok: true };
  if (_BARE_HEX.test(v) && _cssToHex('#' + v)) return { value: '#' + v, ok: true };
  return { value: v, ok: false };
}
function _hexToHsv(hex) {
  const h6 = _cssToHex(hex);
  if (!h6) return null;
  const r = parseInt(h6.slice(1, 3), 16) / 255,
    g = parseInt(h6.slice(3, 5), 16) / 255,
    b = parseInt(h6.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h: Math.round(h), s: Math.round(mx ? (d / mx) * 100 : 0), v: Math.round(mx * 100) };
}

export const _internals = { cssToHex: _cssToHex, hsvToRgb: _hsvToRgb, hexToHsv: _hexToHsv, lensEdges: _lensEdges };

const COLOR_KEYS = {
  dark: 'color.dark',
  light: 'color.light',
  auto: 'color.auto',
  clear: 'color.clear',
  accent: 'color.accent',
  success: 'color.success',
  warning: 'color.warning',
  danger: 'color.danger',
  info: 'color.info',
  red: 'color.red',
  orange: 'color.orange',
  yellow: 'color.yellow',
  green: 'color.green',
  mint: 'color.mint',
  teal: 'color.teal',
  cyan: 'color.cyan',
  blue: 'color.blue',
  indigo: 'color.indigo',
  purple: 'color.purple',
  pink: 'color.pink',
  brown: 'color.brown',
  gray: 'color.gray',
  black: 'color.black',
  lightGray: 'color.lightGray',
};

/** @param {string} v */
const _swatchFill = v => tileColor(v, pageTheme());

/** @param {HTMLElement} container
    @param {{ value?: string, idPrefix?: string,
              onChange?: (value: string) => void, variant?: 'tile'|'badge',
              presets?: (string|{ value: string, name: string })[], label?: string }} [opts]
    A preset name is saved as a name with a variant, and as its hex without one. */
export function renderColorControl(
  container,
  { value = '#0091FF', idPrefix, onChange, variant, presets = COLOR_PRESETS.widget, label = t('common.color') } = {},
) {
  const styled = variant === 'tile';
  const styles = styled ? TILE_KEYWORDS : [];
  const names = variant ? [...(styled ? styles : ROLE_NAMES), ...HUE_NAMES] : [];
  const isKw = v => typeof v === 'string' && names.includes(v);
  const kwName = v => t(COLOR_KEYS[v]);
  const init = _hexToHsv(isKw(value) ? _swatchFill(value) || '#0091FF' : value) || { h: 206, s: 100, v: 100 };
  const choices = presets.map(p =>
    typeof p === 'string' ? { value: variant ? p : tileColor(p, 'dark'), name: p } : p,
  );
  const swatch = c =>
    html`<button type="button" class="cc-swatch" data-v="${c.value}" title="${kwName(c.name)}" aria-label="${kwName(c.name)}"></button>`;
  const rainbow = html`<button type="button" class="cc-swatch cc-rainbow" data-v="custom" title="${t('appearance.customColor')}" aria-label="${t('appearance.customColor')}"></button>`;
  const wrap = document.createElement('div');
  const slider = (name, cls, id, max, val, lo, hi) => html`
    <div class="row hsb-row"><span class="rl">${name}</span><div class="hsb-track"><span class="hsb-ico">${raw(lo)}</span><input type="range" class="${cls}" id="${id}" min="0" max="${max}" value="${val}" aria-label="${name}"><span class="hsb-ico">${raw(hi)}</span></div></div>`;
  const swatchRow = html`<div class="row cc-row"><span class="rl">${label}</span><div class="cc-sw">${choices.map(swatch)}${rainbow}</div></div>`;
  const topRows = styled
    ? html`<div class="row cc-style-row"><span class="rl">${t('color.style')}</span></div>
    <div class="row-wrap reveal cc-pick"><div class="reveal-in">${swatchRow}</div></div>`
    : swatchRow;
  setHtml(
    wrap,
    html`
    ${topRows}
    <div class="row-wrap reveal cc-tune"><div class="reveal-in">
    ${slider(t('appearance.hue'), 'hsb-range hsb-hue', `${idPrefix}-h`, 360, init.h, _ccIco.hueLo, _ccIco.hueHi)}
    ${slider(t('appearance.saturation'), 'hsb-range', `${idPrefix}-s`, 100, init.s, _ccIco.satLo, _ccIco.satHi)}
    ${slider(t('appearance.brightness'), 'hsb-range', `${idPrefix}-v`, 100, init.v, _ccIco.brLo, _ccIco.brHi)}
    <div class="row ie-row" id="${idPrefix}-code-row"><span class="rl">${t('appearance.colorCode')}</span><span class="rv is-ph">${t('appearance.colorCodePh')}</span><input id="${idPrefix}-hex" type="text" class="d-none"><button class="pe" type="button">${raw(PE_SVG)}</button></div>
    </div></div>`,
  );
  /* The markup carries no style attribute, so the page keeps style-src without
     'unsafe-inline'. A swatch paints itself from its own value. */
  for (const b of wrap.querySelectorAll('.cc-swatch[data-v]')) {
    const v = b.getAttribute('data-v') || '';
    const fill = v[0] === '#' ? v : _swatchFill(v);
    if (fill) /** @type {HTMLElement} */ (b).style.background = fill;
  }
  const rows = /** @type {HTMLElement[]} */ ([...wrap.children]);
  rows.forEach(r => container.appendChild(r));
  const qLocal = sel => /** @type {HTMLInputElement} */ (container.querySelector(sel));
  const hEl = qLocal(`#${idPrefix}-h`),
    sEl = qLocal(`#${idPrefix}-s`),
    vEl = qLocal(`#${idPrefix}-v`);
  const codeRow = qLocal(`#${idPrefix}-code-row`);
  const codeRv = qLocal(`#${idPrefix}-code-row .rv`);
  const tune = rows.find(r => r.classList.contains('cc-tune'));
  const pickRow = rows.find(r => r.classList.contains('cc-pick'));
  const hidden = document.createElement('input');
  hidden.type = 'hidden';
  hidden.id = `${idPrefix}-val`;
  container.appendChild(hidden);
  let mode = isKw(value) ? value : 'color';
  let showTune = false;
  /* The colour a Style other than Color replaced, so choosing Color brings it back. */
  let resume = null;
  const styleOf = () => (styles.includes(mode) ? mode : 'color');
  const styleBox = styled
    ? createListbox({
        id: `${idPrefix}-style`,
        label: t('color.style'),
        options: [...styles, 'color'].map(v => ({ value: v, label: v === 'color' ? label : kwName(v) })),
        value: styleOf(),
        onChange: next => {
          if (next !== 'color') {
            if (!styles.includes(mode)) resume = { mode, hex: pristine ?? curHex() };
            mode = next;
            showTune = false;
            commit();
            return;
          }
          if (styles.includes(mode)) {
            mode = resume?.mode ?? 'blue';
            setSliders(resume?.hex ?? _swatchFill('blue'));
          }
          commit();
        },
      })
    : null;
  if (styleBox) rows[0].appendChild(styleBox.el);
  /* The first paint restores stored state, so it must not animate. */
  let _painted = false;
  /* The colour the sliders were last set from. The sliders are integers, so
     reading a colour back out of them shifts it and saves a colour nobody
     picked. Null once a slider moves. */
  let pristine = mode === 'color' ? value : isKw(value) ? _swatchFill(value) || null : null;
  const curHex = () => _hsvToHex(+hEl.value, +sEl.value, +vEl.value);
  const setSliders = color => {
    const hv = _hexToHsv(color);
    if (!hv) return;
    hEl.value = String(hv.h);
    sEl.value = String(hv.s);
    vEl.value = String(hv.v);
    pristine = color;
  };
  function tintLenses() {
    const hsv = { h: +hEl.value, s: +sEl.value, v: +vEl.value };
    for (const [el, k] of /** @type {const} */ ([
      [hEl, 'h'],
      [sEl, 's'],
      [vEl, 'v'],
    ])) {
      const cs = getComputedStyle(el);
      const knob = parseFloat(cs.getPropertyValue('--range-thumb')) || 38;
      const [l, r] = _lensEdges(k, hsv, +el.value / +el.max, el.clientWidth, knob, cs.direction === 'rtl');
      el.style.setProperty('--lens-lc', `color-mix(in srgb,${l} 80%,var(--control-knob))`);
      el.style.setProperty('--lens-rc', `color-mix(in srgb,${r} 80%,var(--control-knob))`);
    }
  }
  function paint() {
    const h = +hEl.value,
      v = +vEl.value,
      hex = (pristine && _cssToHex(pristine)) || curHex();
    /* backgroundImage, never the background shorthand. The shorthand resets
       background-clip, which is what keeps the track thin inside the 44px touch
       target on a phone. */
    sEl.style.backgroundImage = `linear-gradient(var(--slider-dir), ${_hsvToHex(h, 0, v)}, ${_hsvToHex(h, 100, v)})`;
    vEl.style.backgroundImage = `linear-gradient(var(--slider-dir), #000, ${_hsvToHex(h, 100, 100)})`;
    hEl.setAttribute('aria-valuetext', `${formatNumber(h)}°`);
    sEl.setAttribute('aria-valuetext', formatNumber(+sEl.value / 100, { style: 'percent' }));
    vEl.setAttribute('aria-valuetext', formatNumber(v / 100, { style: 'percent' }));
    const chosen = mode === 'color' ? hex : mode;
    const preset = choices.find(c => c.value.toLowerCase() === chosen)?.value;
    const picked = preset ?? (styles.includes(mode) ? '' : 'custom');
    qa('.cc-swatch', container).forEach(b => {
      const on = b.dataset.v === picked;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    q('.cc-rainbow', container)?.setAttribute('aria-expanded', String(showTune));
    if (pickRow) reveal(pickRow, !styles.includes(mode), !_painted);
    styleBox?.setValue(styleOf());
    reveal(tune, showTune, !_painted);
    if (!codeRv.closest('.editing')) {
      codeRv.textContent = mode === 'color' ? hex : kwName(mode);
      codeRv.classList.remove('is-ph');
    }
    hidden.value = mode === 'color' ? (pristine ?? hex) : mode;
    _painted = true;
  }
  const commit = () => {
    clearFieldError(codeRow);
    paint();
    onChange?.(hidden.value);
  };
  [hEl, sEl, vEl].forEach(el => el.addEventListener('pointerdown', tintLenses));
  [hEl, sEl, vEl].forEach(el =>
    el.addEventListener('input', () => {
      mode = 'color';
      showTune = true;
      pristine = null;
      commit();
      tintLenses();
    }),
  );
  qa('.cc-swatch', container).forEach(b =>
    b.addEventListener('click', () => {
      const v = b.dataset.v || '';
      if (v === 'custom') {
        showTune = !showTune;
        paint();
        return;
      }
      mode = isKw(v) ? v : 'color';
      showTune = false;
      setSliders(isKw(v) ? _swatchFill(v) : v);
      commit();
    }),
  );
  initInlineEdit(`${idPrefix}-code-row`, `${idPrefix}-hex`, {
    root: container,
    placeholder: t('appearance.colorCodePh'),
    onCommit(val) {
      if (mode !== 'color' && val === kwName(mode)) return;
      const { value: parsed, ok } = normalizeColorInput(val);
      const hv = ok ? _hexToHsv(parsed) : null;
      if (hv) {
        mode = 'color';
        showTune = true;
        setSliders(_cssToHex(parsed));
      }
      commit();
      if (!hv && val) showFieldError(codeRow, t('toast.colorInvalid'), { focus: false });
    },
  });
  paint();
  return { getValue: () => hidden.value };
}
