// @ts-check
import { magnet, rubber, Spring } from '/js/frame-motion.js?v=53045133';
import { AT_REST, GlassControl, knobShadow, lensLook } from '/js/glass-control-base.js?v=0eac7a5b';
import { lensClaim, lensFrame, lensPicture, lensRelease } from '/js/glass-gpu.js?v=32501503';
import { behind, clamp, dpr, isDark, over, sized, token, unit } from '/js/glass-paint.js?v=4efda7c8';
import { inlineIcon } from '/js/icon-motion.js?v=11de06ea';
import { ripple } from '/js/icon-set.js?v=ce956ad9';

/** Thumb, lens and the rail's box, CSS px. */
const SL = { K: 38, KH: 24, LW: 59, LH: 38, PAD: 24, BOX: 28, RAIL: 6 };
/** How far below the rail's centre a snap mark sits, CSS px. Keep in step with .glass-marks in admin.css. */
const MARK_DROP = 10;
/** Pointer travel in px before a press becomes a drag; how far off the thumb a press still takes it. */
const DRAG_SLOP = 2;
const THUMB_SLOP = 8;
const P = {
  pressDelay: 33,
  releaseLead: 33,
  holdMin: 230,
  frostBlur: 40,
  endSqueeze: 0.5,
  topBottom: 0.6,
  stretchPerSpeed: 0.008,
  stretchMax: 8,
  stretchTall: 0.33,
  bevel: 5,
  rim: 0.5,
  depth: -7,
  overshoot: 5,
  overshootScale: 60,
  overshootLead: 0.35,
  thinning: 0.25,
  thinFull: 8.6,
  iconCarry: 0.6,
  iconMax: 2,
  squash: 0.04,
  squashTall: 0.7,
  wobbleSpeed: 40,
  wobbleWide: 0.02,
  wobbleTall: 0.015,
  liquidSquash: 0.05,
  waveStay: 0.45,
  waveLag: 0.9,
  waveDeepen: 0.4,
  slipMax: 1.2,
  icon: /** @type {const} */ ([0.28, 0.45]),
  liquid: /** @type {const} */ ([0.28, 0.6]),
  wave: /** @type {const} */ ([0.42, 0.28]),
  solid: /** @type {const} */ ([0.24, 1]),
  follow: /** @type {const} */ ([0.2, 0.9]),
  growIn: /** @type {const} */ ([0.2, 0.86]),
  frostIn: /** @type {const} */ ([0.14, 1]),
  shrink: /** @type {const} */ ([0.22, 0.9]),
  frostOut: /** @type {const} */ ([0.38, 1]),
  back: /** @type {const} */ ([0.3, 1]),
  snap: /** @type {const} */ ([0.1, 0.95]),
  stretch: /** @type {const} */ ([0.4, 0.2]),
  snapFor: 120,
};

const ease = (/** @type {number} */ u) => clamp(u, 0, 1) ** 2 * (3 - 2 * clamp(u, 0, 1));

/** Where the fill ends for a thumb centred at `c` on a rail `W` wide: under the
    thumb's centre, easing out to the rail's ends within one thumb width of them.
    @param {number} c @param {number} W @param {number} K thumb width */
export function fillEnd(c, W, K) {
  const x = clamp(c, 0, W);
  return x < W / 2 ? x * ease((x - K / 2) / K) : W - (W - x) * ease((W - K / 2 - x) / K);
}

/** Colour stops of the last linear gradient on a colour bar. @param {Element} el */
function barStops(el) {
  const bg = getComputedStyle(el).backgroundImage;
  const at = bg.lastIndexOf('linear-gradient(');
  return at < 0 ? [] : bg.slice(at).match(/(?:rgba?|color)\([^)]*\)/g) || [];
}

/** A liquid end icon pushed `g` px by the rail, with its wave spring at `w` px.
    `perPx` is grid units per CSS px. Slip is how far the wave moves back against
    the push, depth how deep it is, both in grid units.
    @param {number} g @param {number} w @param {number} perPx */
export function liquidLook(g, w, perPx) {
  const k = clamp(g / P.iconMax, -1, 1);
  return {
    sx: 1 - P.liquidSquash * k,
    sy: 1 + P.liquidSquash * P.squashTall * k,
    slip: clamp((P.waveStay * w + P.waveLag * (g - w)) * perPx, -P.slipMax, P.slipMax),
    depth: 2 * (1 + P.waveDeepen * clamp(w / P.iconMax, -0.5, 1)),
  };
}

export class GlassSlider extends GlassControl {
  /** @param {HTMLInputElement} input */
  constructor(input) {
    super(input);
    this.input = input;
    this.wrap = /** @type {HTMLElement} */ (input.parentElement);
    this.cv = document.createElement('canvas');
    this.cv.className = 'glass-lens';
    this.cv.setAttribute('aria-hidden', 'true');
    this.wrap.append(this.cv);
    this.sc = document.createElement('canvas');
    const icons = [...this.wrap.children].filter(n => n.matches('.si, .hsb-ico'));
    /** @type {HTMLElement[]|null} */
    this.ico = icons.length === 2 ? /** @type {HTMLElement[]} */ (icons) : null;
    this.v = new Spring(this.frac());
    this.grow = new Spring(0);
    this.frost = new Spring(1);
    this.ext = new Spring(0);
    this.stretch = new Spring(0, ...P.stretch);
    const feel = (/** @type {HTMLElement|undefined} */ el) =>
      el?.dataset.feel === 'liquid' ? P.liquid : el?.dataset.feel === 'solid' ? P.solid : P.icon;
    this.hiIcon = new Spring(0, ...feel(this.ico?.[1]));
    this.loIcon = new Spring(0, ...feel(this.ico?.[0]));
    this.wave = new Spring(0, ...P.wave);
    /** @type {HTMLElement|null} */
    this.liquid = this.ico?.find(el => el.dataset.feel === 'liquid') ?? null;
    /** @type {Element[]} */
    this.wavePaths = [];
    const id = this.liquid
      ?.querySelector('use')
      ?.getAttribute('href')
      ?.replace(/^#sy-solid-/, '');
    if (this.liquid && id && inlineIcon(/** @type {any} */ (this.liquid), id))
      this.wavePaths = [...this.liquid.querySelectorAll('[data-part="wave"]')];
    this.waveMoved = false;
    this.v0 = 0;
    this.value0 = input.value;
    this.pressAt = 0;
    this.placed = '';
    this.colKey = '';
    this.col = {
      card: /** @type {number[]} */ ([255, 255, 255]),
      rail: /** @type {number[]} */ ([0, 0, 0]),
      fill: /** @type {number[]} */ ([0, 0, 0]),
      knob: /** @type {number[]} */ ([255, 255, 255]),
      mark: /** @type {number[]} */ ([0, 0, 0]),
    };
    /** @type {string[]} */
    this.stops = [];
    /** The rail's width, left and middle, read once per press. */
    this.geo = { W: 0, L: 0, M: 0 };
    /** @type {number[]|null} */
    this.marks = input.dataset.marks ? input.dataset.marks.split(',').map(Number) : null;
    this.held = false;
    this.snapUntil = 0;
    this.sending = false;
    /* The native range follows a touch even after pointerdown preventDefault, so
       both would write the value. */
    input.addEventListener(
      'touchstart',
      e => {
        if (this.pointer) e.preventDefault();
      },
      { passive: false },
    );
    input.addEventListener('input', () => {
      if (!this.sending) this.takeOver();
    });
    input.addEventListener('pointermove', e => this.move(e));
    input.addEventListener('pointerup', e => this.release(e));
    input.addEventListener('pointercancel', e => this.release(e));
  }
  range() {
    const i = this.input;
    const lo = Number(i.min) || 0;
    const hi = i.max === '' ? 100 : Number(i.max);
    return { lo, hi };
  }
  frac() {
    const { lo, hi } = this.range();
    return hi > lo ? clamp((Number(this.input.value) - lo) / (hi - lo), 0, 1) : 0;
  }
  colours() {
    this.stops = this.input.classList.contains('hsb-range') ? barStops(this.input) : [];
    const key = `${document.documentElement.dataset.theme}`;
    if (key === this.colKey) return;
    this.colKey = key;
    const card = behind(this.input);
    this.dark = isDark(card);
    this.col = {
      card,
      rail: over(token(this.input, '--bd-inner'), card),
      fill: token(this.input, '--ac'),
      knob: token(this.input, '--control-knob'),
      mark: over(token(this.input, '--range-mark'), card),
    };
  }
  /** Takes the gesture only when the press lands on the thumb; a press on the
      rail keeps the browser's own jump.
      @param {PointerEvent} e @returns {boolean} */
  down(e) {
    const r = this.input.getBoundingClientRect();
    const flip = getComputedStyle(this.input).direction === 'rtl';
    const pos = flip ? 1 - this.frac() : this.frac();
    const tc = SL.K / 2 + (r.width - SL.K) * pos;
    if (Math.abs(e.clientX - r.left - tc) > SL.K / 2 + THUMB_SLOP) return false;
    e.preventDefault();
    this.colours();
    this.geo = {
      W: this.input.offsetWidth,
      L: this.input.offsetLeft,
      M: this.input.offsetTop + this.input.offsetHeight / 2,
    };
    if (!this.pointer && this.grow.v === 0) this.v.snap(this.frac());
    this.clear('shrink');
    this.pointer = { id: e.pointerId, x0: e.clientX, moved: false };
    this.v0 = this.frac();
    this.value0 = this.input.value;
    this.hold(e, this.input);
    this.pressAt = performance.now();
    this.later('press', () => this.press(), P.pressDelay);
    this.wake();
    return true;
  }
  /** @param {PointerEvent} e */
  move(e) {
    const p = this.pointer;
    if (!p || e.pointerId !== p.id) return;
    const dx = (e.clientX - p.x0) * (this.flip ? -1 : 1);
    if (!p.moved && Math.abs(dx) < DRAG_SLOP) return;
    p.moved = true;
    const span = this.geo.W - SL.K;
    const raw = this.v0 + dx / span;
    const past = raw > 1 ? (raw - 1) * span : raw < 0 ? raw * span : 0;
    const ext = Math.sign(past) * (P.overshoot / P.overshootScale) * rubber(Math.abs(past), 0, 0, 1 / P.overshootScale);
    const free = clamp(raw, 0, 1);
    const f = this.marks ? magnet(free, this.marks) : free;
    const held = f !== free;
    if (held !== this.held) {
      this.held = held;
      this.snapUntil = performance.now() + P.snapFor;
    }
    this.v.to(f, held || performance.now() < this.snapUntil ? P.snap : P.follow);
    this.ext.to(ext, P.follow);
    this.setValue(f);
    this.wake();
  }
  /** The browser set the value: a press on the rail or a key. */
  takeOver() {
    if (this.pointer || !this.stopTrack) return;
    this.v.snap(this.frac());
    this.lastT = this.v.t;
    this.render(false);
  }
  /** @param {'input'|'change'} type */
  send(type) {
    this.sending = true;
    try {
      this.input.dispatchEvent(new Event(type, { bubbles: true }));
    } finally {
      this.sending = false;
    }
  }
  /** @param {number} f */
  setValue(f) {
    const { lo, hi } = this.range();
    const before = this.input.value;
    this.input.value = String(lo + f * (hi - lo));
    if (this.input.value !== before) this.send('input');
  }
  /** @param {boolean} cancelled */
  end(cancelled) {
    const p = this.pointer;
    if (!p) return;
    this.pointer = null;
    if (cancelled && this.input.value !== this.value0) {
      this.input.value = this.value0;
      this.send('input');
    } else if (p.moved) this.send('change');
    this.ext.to(0, P.back);
    this.v.to(this.frac(), P.follow);
    const shrink = () => {
      if (this.pointer) return;
      this.grow.to(0, P.shrink);
      this.frost.to(1, P.frostOut);
      this.wake();
    };
    const wait = Math.max(P.releaseLead, P.holdMin - (performance.now() - this.pressAt));
    this.later('shrink', shrink, wait);
    this.wake();
  }
  press() {
    this.grow.to(1, P.growIn);
    this.frost.to(0, P.frostIn);
    this.wake();
  }
  /** @param {number} dt */
  frame(dt) {
    const springs = [this.v, this.grow, this.frost, this.ext, this.stretch, this.hiIcon, this.loIcon, this.wave];
    for (const s of springs) s.step(dt);
    const speed = this.geo && dt > 0 ? (Math.abs(this.v.t - (this.lastT ?? this.v.t)) * (this.geo.W - SL.K)) / dt : 0;
    this.lastT = this.v.t;
    this.stretch.to(this.pointer ? Math.min(P.stretchMax, P.stretchPerSpeed * speed) : 0);
    const done = !this.pointer && springs.every(s => s.idle);
    this.render(done);
    return !done;
  }
  stop() {
    super.stop();
    this.grow.snap(0);
    this.frost.snap(1);
    this.ext.snap(0);
    this.stretch.snap(0);
    this.hiIcon.snap(0);
    this.loIcon.snap(0);
    this.wave.snap(0);
    this.render(true);
  }
  /** @param {number} ext */
  icons(ext) {
    if (!this.ico) return;
    const a = Math.abs(ext);
    const push = (a * P.overshootLead + (a * (1 - P.overshootLead)) / 2) * P.iconCarry;
    const hiTo = this.pointer && ext > 0 ? push : 0;
    const loTo = this.pointer && ext < 0 ? push : 0;
    this.hiIcon.to(hiTo);
    this.loIcon.to(loTo);
    const [low, high] = this.ico;
    if (this.liquid) this.wave.to(this.liquid === low ? loTo : hiTo);
    for (const [el, s, out] of /** @type {const} */ ([
      [high, this.hiIcon, 1],
      [low, this.loIcon, -1],
    ])) {
      const liquid = el === this.liquid;
      if (s.idle && s.v === 0 && (!liquid || (this.wave.idle && this.wave.v === 0))) {
        el.style.transform = '';
        if (liquid) this.waveAt(0, 2);
        continue;
      }
      const dir = this.flip ? -out : out;
      let sx;
      let sy;
      if (liquid) {
        const look = liquidLook(s.v, this.wave.v, 24 / (Number(el.getAttribute('width')) || 16));
        sx = look.sx;
        sy = look.sy;
        this.waveAt(-dir * look.slip, look.depth);
      } else if (el.dataset.feel === 'solid') {
        const k = clamp(s.v / P.iconMax, -1, 1);
        sx = 1 - (P.liquidSquash / 2) * k;
        sy = 1 + (P.liquidSquash / 2) * P.squashTall * k;
      } else {
        const k = Math.min(1, Math.abs(s.v) / P.iconMax);
        const q = clamp(s.vel / P.wobbleSpeed, -1, 1);
        sx = 1 - P.squash * k - P.wobbleWide * q;
        sy = 1 + P.squash * P.squashTall * k + P.wobbleTall * q;
      }
      el.style.transformOrigin = dir > 0 ? 'left center' : 'right center';
      el.style.transform = `translateX(${(dir * s.v).toFixed(2)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
    }
  }
  /** @param {number} x @param {number} depth */
  waveAt(x, depth) {
    const still = x === 0 && depth === 2;
    if (still && !this.waveMoved) return;
    this.waveMoved = !still;
    for (const p of this.wavePaths) {
      p.setAttribute('d', ripple(+depth.toFixed(3)));
      if (still) p.removeAttribute('transform');
      else p.setAttribute('transform', `translate(${x.toFixed(3)} 0)`);
    }
  }
  /** @param {boolean} done */
  render(done) {
    const i = this.input;
    const ext = this.ext.v;
    const a = Math.abs(ext);
    this.icons(ext);
    const g = Math.max(0, this.grow.v);
    const f = clamp(this.frost.v, 0, 1);
    const L = done && g < AT_REST ? null : lensClaim(this, this.cv);
    if (!L) {
      lensRelease(this);
      i.classList.remove('glass-on');
      i.style.removeProperty('transform');
      if (!this.stops.length) i.style.setProperty('--range-fill', String(this.frac()));
      return;
    }
    if (!this.stops.length) i.style.setProperty('--range-fill', String(this.v.v));
    const { W, L: left, M } = this.geo;
    const thin = 1 - P.thinning * Math.min(1, a / P.thinFull);
    const shift = ext * P.overshootLead;
    const sx = (W + a * (1 - P.overshootLead)) / W;
    const fromLow = ext >= 0;
    i.style.transformOrigin = fromLow !== this.flip ? 'left center' : 'right center';
    i.style.transform = a > 0.01 ? `translateX(${shift * (this.flip ? -1 : 1)}px) scale(${sx},${thin})` : '';
    const PAD = SL.PAD;
    const tc = SL.K / 2 + (W - SL.K) * this.v.v + ext;
    const CW = SL.LW + 2 * PAD;
    const CH = SL.BOX + 2 * PAD;
    const x0 = tc - CW / 2;
    const place = `${left}|${M - CH / 2}`;
    if (this.placed !== place || L.cv.style.left === '') {
      this.placed = place;
      L.cv.style.left = `${left}px`;
      L.cv.style.top = `${M - CH / 2}px`;
    }
    L.cv.style.transform = this.flip ? `translateX(${W - x0 - CW}px) scaleX(-1)` : `translateX(${x0}px)`;
    const rh = SL.RAIL * thin;
    const grad = this.stops.length > 1;
    const gpic = grad
      ? lensPicture(L, this, this.stops.join(','), () => {
          const gx = sized(this.sc, 256, 1, 1);
          const lg = gx.createLinearGradient(0, 0, 256, 0);
          this.stops.forEach((st, k) => lg.addColorStop(k / (this.stops.length - 1), st));
          gx.fillStyle = lg;
          gx.fillRect(0, 0, 256, 1);
          return this.sc;
        })
      : null;
    const pull = this.stretch.v * Math.min(1, g);
    const w = SL.K + (SL.LW - SL.K) * g + pull;
    const h = SL.KH + (SL.LH - SL.KH) * g - P.stretchTall * pull;
    const look = lensLook(this.dark, g, f);
    lensFrame(L, gpic, gpic, CW, CH, dpr(), {
      ...look,
      rail: {
        card: unit(this.col.card),
        x: (fromLow ? shift : shift + (W - W * sx)) - x0,
        y: PAD + SL.BOX / 2 - rh / 2,
        w: W * sx,
        h: rh,
        rail: unit(this.col.rail),
        fill: unit(this.col.fill),
        fillW: fillEnd(tc, W, SL.K) * sx,
        grad,
        marks: this.marks?.map(m => {
          const at = SL.K / 2 + (W - SL.K) * m;
          return (this.flip ? W - at : at) - x0;
        }),
        markY: PAD + SL.BOX / 2 + MARK_DROP,
        markCol: unit(this.col.mark),
      },
      x: tc - x0 - w / 2,
      y: PAD + SL.BOX / 2 - h / 2,
      w,
      h,
      depth: P.depth * g,
      blur: f < 0.97 && f * P.frostBlur > 2.5 ? f * P.frostBlur : look.blur,
      bevel: P.bevel,
      rim: P.rim * g,
      capIn: P.endSqueeze,
      crisp: 1,
      cap: P.topBottom,
      veil: unit(this.col.knob),
      ...knobShadow(look.shadow, g),
    });
    i.classList.add('glass-on');
  }
}
