// @ts-check
import { rubber, Spring } from '/js/frame-motion.js?v=53045133';
import { AT_REST, GlassControl, lensLook } from '/js/glass-control-base.js?v=0eac7a5b';
import { lensClaim, lensFrame, lensPicture, lensRelease } from '/js/glass-gpu.js?v=32501503';
import { behind, clamp, colour, css, dpr, isDark, over, pill, sized, unit } from '/js/glass-paint.js?v=4efda7c8';
import { prefersReducedMotion } from '/js/glass-prefs.js?v=b53a71ac';
import { drawTabInks, pillPath, tabCells, tabInks } from '/js/glass-tabs.js?v=3a9c1533';
import { syncGlideSelect } from '/js/glide-select.js?v=fcf546f8';
import { holdIcons } from '/js/icon-motion.js?v=11de06ea';

/** Pointer travel in px before a press becomes a drag. */
const DRAG_SLOP = 4;
/** Shortest time a lifted lens shows before it can land. */
const LIFT_MIN_MS = 260;
/** How close to its item, in items, the lens may land. */
const LAND_NEAR = 0.06;
/** Room around the bar in the lens picture, CSS px. */
const PAD = 24;

/** A tap let go before the lens has landed.
    @typedef {{ widen: number, taller: number, flex: readonly [number, number], speed: number, push: number, tall: number,
                lag: number, settle: readonly [number, number] }} QuickTap */

const SEGMENTED = {
  liftAny: false,
  tap: /** @type {readonly [number, number]} */ ([0.24, 0.9]),
  tapLiftMin: LIFT_MIN_MS,
  widen: 1.094,
  taller: 17,
  depth: -6,
  disp: 0.35,
  bevel: 12,
  line: 0.35,
  stretch: 0.0005,
  maxStretch: 0.22,
  rubber: 0.05,
  land: /** @type {readonly [number, number]} */ ([0.34, 0.9]),
  quick: /** @type {const} */ ([0.25, 1]),
  follow: /** @type {readonly [number, number]} */ ([0.12, 0.9]),
  chase: /** @type {readonly [number, number]} */ ([0.12, 0.9]),
  growIn: /** @type {readonly [number, number]} */ ([0.2, 0.9]),
  frostIn: /** @type {readonly [number, number]} */ ([0.12, 1]),
  shrink: /** @type {readonly [number, number]} */ ([0.26, 1]),
  frostOut: /** @type {readonly [number, number]} */ ([0.26, 1]),
  swell: 0.024,
  swellIn: /** @type {readonly [number, number]} */ ([0.1, 1]),
  swellOut: /** @type {readonly [number, number]} */ ([0.14, 0.85]),
  drag: 0,
  dragStretch: 0,
  bend: 0,
  moveBend: 0,
  vert: 1,
  squeeze: 0,
  squeezeBand: 16,
  restFringe: 0,
  moveFringe: 0,
  moveFull: 4,
  moveIn: /** @type {const} */ ([0.12, 1]),
  plainTap: /** @type {const} */ ([0.12, 1]),
  plainRubber: 0.02,
  flashOut: /** @type {const} */ ([0.25, 1]),
  plainLiftMin: 80,
  near: LAND_NEAR,
  magnify: 1,
  pillOut: 0,
  flex: /** @type {readonly [number, number]} */ ([0.978, 0.52]),
  flexSpeed: 0,
  flexPush: 0,
  dragSpeed: 0,
  dragPush: 0,
  flexTall: 1.25,
  tallest: Number.POSITIVE_INFINITY,
  widest: Number.POSITIVE_INFINITY,
  flexLag: 0,
  quickTap: /** @type {QuickTap|null} */ (null),
  slideTap: /** @type {QuickTap|null} */ (null),
};
const TAB_BAR = {
  ...SEGMENTED,
  liftAny: true,
  tap: /** @type {readonly [number, number]} */ ([0.39, 0.84]),
  land: /** @type {readonly [number, number]} */ ([0.436, 0.81]),
  growIn: /** @type {readonly [number, number]} */ ([0.317, 1]),
  shrink: /** @type {readonly [number, number]} */ ([0.36, 0.88]),
  frostOut: /** @type {readonly [number, number]} */ ([0.2, 1]),
  swellIn: /** @type {readonly [number, number]} */ ([0.26, 0.68]),
  swellOut: /** @type {readonly [number, number]} */ ([0.26, 0.72]),
  frostIn: /** @type {readonly [number, number]} */ ([0.25, 1]),
  tapLiftMin: 220,
  chase: /** @type {readonly [number, number]} */ ([0.16, 0.9]),
  near: 0.5,
  widen: 1.175,
  taller: 16.2,
  maxStretch: 0,
  swell: 0.04,
  rubber: 0.1,
  drag: 0.3,
  dragStretch: 0.7,
  bend: 0.35,
  moveBend: 1.6,
  vert: 0,
  squeeze: 3.6,
  squeezeBand: 16,
  restFringe: 0.1,
  moveFringe: 0.18,
  magnify: 1.17,
  pillOut: 4,
  flexSpeed: -0.092,
  flexPush: 0.279,
  dragSpeed: 0.127,
  dragPush: 0.372,
  flexLag: 60,
  tallest: 1.6,
  widest: 1.45,
  quickTap: /** @type {QuickTap} */ ({
    widen: 1.265,
    taller: 10.3,
    flex: [0.577, 0.2],
    speed: 0.125,
    push: 0.209,
    tall: 0.97,
    lag: 33,
    settle: [0.55, 1],
  }),
  slideTap: /** @type {QuickTap} */ ({
    widen: 1.08,
    taller: 13,
    flex: [0.577, 0.2],
    speed: 0.044,
    push: 0.073,
    tall: 0.3,
    lag: 74,
    settle: [0.55, 1],
  }),
};

/** Longest step of the flex simulation, seconds. */
const FLEX_STEP = 1 / 240;
/** Flex limit either way. */
const FLEX_MAX = 0.35;
/** The lens is put away once no edge can still move by more than this, CSS px. */
const REST_PX = 0.3;
/** Below this the rest of the flex eases out on `CALM`, CSS px. */
const CALM_PX = 1.5;
const CALM = /** @type {const} */ ([0.2, 1]);

/** Below this strength the bend is off. */
const RIM_MIN = 0.02;
const GLASS = { light: [0.3, 0.04, 0.05], dark: [0.5, 0, 0.12] };
const LET_GO = { opacity: 0.8, ms: 250 };

/** @typedef {{ l: number, w: number, c: number, t: number, h: number }} ItemRect left, width, centre, top, height in bar px */
/** @typedef {{ items: () => HTMLElement[], selected: () => number, choose: (i: number) => void,
               pill: () => HTMLElement|null, pillColour: string, P: typeof SEGMENTED, css?: boolean, reselect?: boolean,
               still?: (on: boolean) => void, cleared?: (i: number) => void }} BarKind */

/** Fractional item index at bar x `px`. Works for either direction of items.
    @param {ItemRect[]} r @param {number} px */
export function indexAt(r, px) {
  if (r.length < 2) return 0;
  const dir = Math.sign(r[r.length - 1].c - r[0].c) || 1;
  for (let i = 0; i < r.length - 1; i++) {
    const a = r[i].c;
    const z = r[i + 1].c;
    if ((px - a) * dir <= (z - a) * dir || i === r.length - 2) return i + (px - a) / (z - a);
  }
  return 0;
}

/** The pill's box at fractional index `p`; past either end it keeps going.
    @param {ItemRect[]} r @param {number} p */
export function rectAt(r, p) {
  const i = clamp(Math.floor(p), 0, r.length - 1);
  const j = clamp(i + 1, 0, r.length - 1);
  const t = clamp(p - i, 0, 1);
  const ex = p < 0 ? p : p > r.length - 1 ? p - (r.length - 1) : 0;
  const step = r.length > 1 ? r[1].c - r[0].c : 0;
  return {
    c: r[i].c + (r[j].c - r[i].c) * t + ex * step,
    w: r[i].w + (r[j].w - r[i].w) * t,
    t: r[i].t,
    h: r[i].h,
  };
}

/** @param {HTMLElement} el @param {string} v */
function setClip(el, v) {
  if (el.dataset.clip === v) return;
  el.dataset.clip = v;
  el.style.clipPath = v;
}

export class GlassBar extends GlassControl {
  /** @param {HTMLElement} el @param {BarKind} kind */
  constructor(el, kind) {
    super(el);
    this.kind = kind;
    this.P = kind.P;
    this.stopsClick = !!kind.reselect;
    this.cv = document.createElement('canvas');
    this.cv.className = 'glass-lens';
    this.cv.setAttribute('aria-hidden', 'true');
    /** @type {HTMLElement|null} */
    this.lensEl = null;
    /** @type {import('/js/glass-tabs.js?v=3a9c1533').TabInks|null} */
    this.ink = null;
    this.inkStale = false;
    if (kind.css) {
      this.lensEl = document.createElement('span');
      this.lensEl.className = 'mtab-lens';
      this.lensEl.style.left = '0';
      this.lensEl.setAttribute('aria-hidden', 'true');
      /* Never the first child: moving-pill takes the first child as its pill. */
      const first = el.querySelector(':scope > .mtab');
      /* Keep this order. A lens canvas under the pill hides the picked icon. */
      for (const layer of [this.lensEl, this.cv]) {
        if (first) first.before(layer);
        else el.append(layer);
      }
    } else el.prepend(this.cv);
    this.sc = document.createElement('canvas');
    this.pos = new Spring(Math.max(0, kind.selected()));
    this.grow = new Spring(0);
    this.frost = new Spring(1);
    this.swell = new Spring(0);
    this.motion = new Spring(0);
    this.flash = new Spring(0);
    this.flex = new Spring(0);
    this.lag = new Spring(0);
    this.carry = new Spring(0);
    this.wide = new Spring(0);
    this.trip = 0;
    this.quick = false;
    this.slid = new Spring(0);
    this.chasing = false;
    this.settling = false;
    this.heading = 1;
    this.shown = false;
    this.calm = false;
    this.plain = false;
    this.hit = 0;
    this.lifted = false;
    this.landing = false;
    this.liftAt = 0;
    this.tapped = false;
    this.scale = 1;
    this.shift = 0;
    /** @type {import('/js/glass-tabs.js?v=3a9c1533').Lit|undefined} */
    this.lit = undefined;
    /** @type {ItemRect[]} */
    this.rects = [];
    this.box = { left: 0, w: 0, h: 0, dx: 0, dy: 0, pw: 0 };
    this.pillInk = /** @type {import('/js/glass-paint.js?v=4efda7c8').Rgba} */ ([255, 255, 255, 1]);
    this.col = {
      card: /** @type {number[]} */ ([255, 255, 255]),
      track: /** @type {number[]} */ ([0, 0, 0]),
      pill: /** @type {number[]} */ ([255, 255, 255]),
    };
    el.addEventListener('pointermove', e => this.move(e));
    el.addEventListener('pointerup', e => this.release(e));
    el.addEventListener('pointercancel', e => this.release(e));
  }
  measure() {
    const was = this.el.style.transform;
    if (was) this.el.style.transform = '';
    const b = this.el.getBoundingClientRect();
    const o = this.kind.css ? originOf(this.el) : { left: b.left, top: b.top, width: b.width };
    this.box = { left: b.left, w: b.width, h: b.height, dx: b.left - o.left, dy: b.top - o.top, pw: o.width };
    this.rects = this.kind.items().map(n => {
      const r = n.getBoundingClientRect();
      return { l: r.left - o.left, w: r.width, c: r.left - o.left + r.width / 2, t: r.top - o.top, h: r.height };
    });
    const card = behind(this.el);
    const track = over(colour(getComputedStyle(this.el).backgroundColor), card);
    this.dark = isDark(track);
    const pillValue = getComputedStyle(this.el.parentElement ?? this.el)
      .getPropertyValue(this.kind.pillColour)
      .trim();
    this.pillInk = colour(pillValue || '#fff');
    this.col = { card, track, pill: over(this.pillInk, track) };
    if (this.kind.css) {
      this.lit = litColours(this.el);
      this.readInk(o);
    }
    if (was) this.el.style.transform = was;
  }
  /** @param {{ left: number, top: number }} [b] the bar's content origin */
  readInk(b) {
    this.inkStale = false;
    const was = this.el.style.transform;
    if (was) this.el.style.transform = '';
    b ??= originOf(this.el);
    const next = tabInks(
      this.kind.items(),
      b,
      () => {
        this.inkStale = true;
        this.wake();
      },
      this.lit,
    );
    if (was) this.el.style.transform = was;
    if (!next.pending || !this.ink || this.ink.pending) this.ink = next;
  }
  /** @param {PointerEvent} e */
  down(e) {
    let hit = this.kind.items().findIndex(n => n.contains(/** @type {Node} */ (e.target)));
    /* A tab under the lens is clip-pathed, so a press there targets the bar. */
    if (hit < 0 && (!this.kind.css || e.target !== this.el)) return;
    this.measure();
    if (hit < 0) {
      const mid = this.box.left + this.box.w / 2;
      const x = (e.clientX - mid) / this.scale + this.box.w / 2;
      hit = nearestItem(this.rects, x);
    }
    if (!this.pointer && !this.lifted) this.plain = !!this.kind.css && prefersReducedMotion();
    if (!this.pointer && !this.lifted) this.pos.snap(Math.max(0, this.kind.selected()));
    this.pointer = { id: e.pointerId, x0: e.clientX, moved: false };
    this.hit = hit;
    this.trip = Math.abs(hit - this.pos.v);
    this.chasing = !!this.P.quickTap && !this.plain && this.trip > 0.5;
    this.wide.to(0, this.P.growIn);
    this.quick = false;
    this.settling = false;
    this.landing = false;
    this.calm = false;
    this.hold(e, this.el);
    if (this.P.liftAny) {
      this.lift();
      if (this.plain) this.flash.snap(1);
      if (Math.round(this.pos.t) !== hit) this.pos.to(hit, this.plain ? this.P.plainTap : this.P.tap);
      this.wake();
    } else {
      this.lift();
      this.render(false);
    }
  }
  lift() {
    this.clear('lift');
    if (this.lifted && (this.plain || !this.P.liftAny || this.grow.t === 1)) return;
    this.lifted = true;
    this.landing = false;
    this.liftAt = performance.now();
    if (this.kind.css) this.el.classList.add('glass-lifted');
    this.kind.still?.(true);
    if (this.plain) {
      this.wake();
      return;
    }
    this.grow.to(1, this.P.growIn);
    if (this.P.swell && !prefersReducedMotion()) this.swell.to(1, this.P.swellIn);
    this.frost.to(0, this.P.frostIn);
    this.wake();
  }
  /** @param {PointerEvent} e */
  move(e) {
    const p = this.pointer;
    if (!p || e.pointerId !== p.id) return;
    if (!p.moved && Math.abs(e.clientX - p.x0) < DRAG_SLOP) return;
    if (!p.moved) {
      this.lift();
      this.flash.to(0, this.P.flashOut);
    }
    p.moved = true;
    const mid = this.box.left + this.box.w / 2;
    const raw = indexAt(this.rects, (e.clientX - mid - this.shift) / this.scale + this.box.w / 2);
    const k = this.plain ? this.P.plainRubber : this.P.rubber;
    this.pos.to(rubber(raw, 0, this.rects.length - 1, 1 / k), this.chasing ? this.P.chase : this.P.follow);
    if (this.chasing && !this.quick) this.hurry(this.pos.t);
    this.wake();
  }
  /** @returns {QuickTap|null} */
  tapShape() {
    const a = this.P.quickTap;
    const b = this.P.slideTap;
    const k = this.slid.v;
    if (!a || !b || k < 0.001) return a;
    const mid = (/** @type {'widen'|'taller'|'speed'|'push'|'tall'|'lag'} */ n) => a[n] + (b[n] - a[n]) * k;
    return {
      ...b,
      widen: mid('widen'),
      taller: mid('taller'),
      speed: mid('speed'),
      push: mid('push'),
      tall: mid('tall'),
      lag: mid('lag'),
    };
  }
  /** Quick-tap shape, for a lens that has not reached item `i` yet.
      @param {number} i */
  hurry(i) {
    if (!this.P.quickTap || this.trip <= 0.5 || performance.now() - this.liftAt >= this.P.tapLiftMin) return;
    this.quick = true;
    const slid = this.pointer?.moved ? 1 : 0;
    if (this.wide.v < 0.01) this.slid.snap(slid);
    else this.slid.to(slid, [0.15, 1]);
    this.heading = Math.sign((i - this.pos.v) * this.stepX()) || 1;
    this.carry.snap(this.lag.v - this.flex.v * this.heading);
    this.carry.to(0, CALM);
    this.wide.to(1, [0.15, 1]);
  }
  /** @param {boolean} cancelled */
  end(cancelled) {
    const p = this.pointer;
    if (!p) return;
    this.pointer = null;
    this.clear('lift');
    if (cancelled && !this.lifted) return;
    const last = this.rects.length - 1;
    const i = cancelled
      ? Math.max(0, this.kind.selected())
      : p.moved
        ? clamp(Math.round(this.pos.t), 0, last)
        : this.hit;
    this.lift();
    this.tapped = !p.moved || this.chasing;
    if (this.tapped && !this.quick) this.hurry(i);
    if (this.tapped && this.P.swell) this.swell.to(0, this.P.swellOut);
    this.pos.to(i, this.plain ? this.P.plainTap : this.tapped ? this.P.tap : this.P.land);
    this.flash.to(0, this.P.flashOut);
    this.landing = true;
    if (!cancelled && (i !== this.kind.selected() || (this.kind.reselect && !p.moved))) this.kind.choose(i);
    this.swallowClick();
    this.wake();
  }
  /** A change from the keyboard or the page: the pill moves, no lens. */
  follow() {
    if (this.pointer || this.lifted) return;
    this.measure();
    const i = Math.max(0, this.kind.selected());
    if (prefersReducedMotion()) this.pos.snap(i);
    else this.pos.to(i, this.P.quick);
    this.wake();
  }
  /** Measure mid-gesture too. Old tab places make a release pick the wrong tab. */
  resettle() {
    this.measure();
    if (this.pointer || this.lifted) {
      this.wake();
      return;
    }
    this.pos.snap(Math.max(0, this.kind.selected()));
    this.render(true);
  }
  /** @param {number} dt */
  frame(dt) {
    if (
      this.chasing &&
      this.pointer &&
      performance.now() - this.liftAt >= this.P.tapLiftMin &&
      Math.abs(this.pos.v - this.pos.t) < 0.1
    ) {
      this.chasing = false;
      this.quick = false;
      this.settling = false;
      this.wide.to(0, this.P.growIn);
    }
    this.motion.to(clamp(Math.abs(this.pos.vel) / this.P.moveFull, 0, 1), this.P.moveIn);
    if (this.P.flexPush && !this.plain) this.stepFlex(dt);
    else this.pos.step(dt);
    for (const s of [this.grow, this.frost, this.swell, this.motion, this.flash, this.wide, this.slid]) s.step(dt);
    const shown = !this.tapped ? LIFT_MIN_MS : this.plain ? this.P.plainLiftMin : this.P.tapLiftMin;
    if (
      this.landing &&
      !this.pointer &&
      Math.abs(this.pos.v - this.pos.t) < (this.plain ? LAND_NEAR : this.P.near) &&
      performance.now() - this.liftAt > shown
    ) {
      this.landing = false;
      this.el.classList.remove('glass-lifted');
      this.grow.to(0, this.P.shrink);
      if (this.P.swell) this.swell.to(0, this.P.swellOut);
      this.frost.to(1, this.P.frostOut);
    }
    const free = !this.pointer && !this.landing;
    this.calm = free && (this.calm || this.travelLeft() < CALM_PX);
    const done = free && this.settled();
    if (done) {
      for (const s of [this.pos, this.grow, this.frost, this.swell, this.flash]) s.snap(s.t);
      for (const s of [this.flex, this.lag, this.carry, this.wide]) s.snap(0);
      this.lifted = false;
      this.el.classList.remove('glass-lifted');
      this.kind.still?.(false);
    }
    this.render(done);
    const bending = this.grow.v * (1 - this.frost.v) > RIM_MIN;
    if (free && this.shown && !bending && !this.plain) this.kind.cleared?.(Math.round(this.pos.t));
    this.shown = bending;
    if (done && this.kind.css) syncGlideSelect(document, { snap: true });
    return !done;
  }
  stepX() {
    return this.rects.length > 1 ? this.rects[1].c - this.rects[0].c : 0;
  }
  /** How far a lens edge can still move, CSS px. */
  travelLeft() {
    const step = this.rects.length > 1 ? Math.abs(this.rects[1].c - this.rects[0].c) : 0;
    const w = this.rects[0]?.w ?? 0;
    const size =
      sway(this.grow) * Math.max(w * (this.P.widen - 1), this.P.taller) +
      sway(this.swell) * this.P.swell * this.box.w +
      sway(this.flex) * w;
    return (
      sway(this.pos) * step +
      size / 2 +
      (this.quick ? Math.abs(this.lag.v) : sway(this.lag)) * Math.max(this.P.flexLag, this.tapShape()?.lag ?? 0)
    );
  }
  settled() {
    if (!this.kind.css) return [this.pos, this.grow, this.frost, this.swell, this.flash].every(s => s.idle);
    return this.travelLeft() < REST_PX && sway(this.frost) < 0.01 && sway(this.flash) < 0.01;
  }
  /** Moves the lens in small steps. Speed and push set its stretch.
      @param {number} dt */
  stepFlex(dt) {
    const step = this.stepX();
    const n = Math.max(1, Math.ceil(dt / FLEX_STEP));
    const h = dt / n;
    const p = this.pos;
    const held = !!this.pointer?.moved && !this.chasing;
    const quick = this.quick ? this.tapShape() : null;
    const speed = held ? this.P.dragSpeed : (quick?.speed ?? this.P.flexSpeed);
    const push = held ? this.P.dragPush : (quick?.push ?? this.P.flexPush);
    for (let i = 0; i < n; i++) {
      const before = p.vel;
      p.step(h);
      const v = p.vel * step;
      const acc = p.idle ? 0 : ((p.vel - before) / h) * step;
      const dir = Math.sign(v);
      if (quick && !this.landing && this.flex.v < 0 && this.flex.vel > 0) this.settling = true;
      const rest = this.calm || this.settling;
      const rd = this.calm ? CALM : quick ? (this.settling ? quick.settle : quick.flex) : this.P.flex;
      const want = rest ? 0 : clamp((speed * Math.abs(v)) / 1000 + (push * dir * acc) / 10000, -4, 4);
      this.flex.to(want, rd).step(h);
      if (quick) {
        this.carry.step(h);
        this.lag.snap(this.flex.v * this.heading + this.carry.v);
      } else this.lag.to(held ? 0 : want * dir, rd).step(h);
    }
  }
  stop() {
    super.stop();
    this.flex.snap(0);
    this.lag.snap(0);
    this.carry.snap(0);
    this.wide.snap(0);
    this.lifted = false;
    this.el.classList.remove('glass-lifted');
    this.kind.still?.(false);
    this.landing = false;
    this.grow.snap(0);
    this.frost.snap(1);
    this.swell.snap(0);
    this.motion.snap(0);
    this.flash.snap(0);
    this.pos.snap(Math.max(0, this.kind.selected()));
    this.render(true);
    this.el.classList.remove('glass-moving');
  }
  /** @param {boolean} done */
  render(done) {
    const pillEl = this.kind.pill();
    const g = Math.max(0, this.grow.v);
    const f = clamp(this.frost.v, 0, 1);
    if (!this.rects.length) return;
    const R = rectAt(this.rects, this.pos.v);
    const s = clamp(this.flex.v, -FLEX_MAX, FLEX_MAX);
    const q = this.tapShape();
    const k = q ? clamp(this.wide.v, 0, 1) : 0;
    const toTap = (/** @type {number} */ a, /** @type {number|undefined} */ b) => a + ((b ?? a) - a) * k;
    const lagPx = toTap(this.P.flexLag, q?.lag);
    if (this.kind.css) {
      R.w += 2 * this.P.pillOut;
      R.c -= lagPx * clamp(this.lag.v, -FLEX_MAX, FLEX_MAX);
    }
    if (pillEl?.classList.contains('segr-pill')) {
      this.el.classList.toggle('glass-moving', !done);
      pillEl.style.background = css(this.col.pill);
      pillEl.style.width = `${R.w}px`;
      pillEl.style.height = `${R.h}px`;
      pillEl.style.transform = `translate(${R.c - R.w / 2}px,${R.t}px)`;
    }
    const step = this.rects.length > 1 ? Math.abs(this.rects[1].c - this.rects[0].c) : 0;
    const st = 1 + Math.min(this.P.maxStretch, Math.abs(this.pos.vel) * step * this.P.stretch);
    if (this.P.swell) {
      this.scale = 1 + this.P.swell * Math.max(0, this.swell.v);
      this.shift = prefersReducedMotion() ? 0 : edgePull(this.rects, this.pos.v, this.P.drag);
      const sx = this.scale * (1 + (Math.abs(this.shift) * this.P.dragStretch) / Math.max(1, this.box.w));
      const still = done || (this.scale < 1.0005 && Math.abs(this.shift) < 0.05);
      const t = still ? '' : `translateX(${this.shift.toFixed(2)}px) scale(${sx.toFixed(4)},${this.scale.toFixed(4)})`;
      if (this.el.style.transform !== t) this.el.style.transform = t;
      if (!t) {
        this.scale = 1;
        this.shift = 0;
      }
    }
    const gs = this.P.flexPush ? this.grow.v : g;
    const flat = (1 + s) ** -toTap(this.P.flexTall, q?.tall);
    const w = Math.min(R.w * (1 + (toTap(this.P.widen, q?.widen) - 1) * gs) * st * (1 + s), R.w * this.P.widest);
    const h = Math.min((R.h + toTap(this.P.taller, q?.taller) * gs) * flat, R.h * this.P.tallest);
    if (this.kind.css) this.cssLens(done, R, w, h, g, f, [1 + s, flat]);
    else this.glLens(done, R, w, h, g, f);
  }
  /** @param {boolean} done @param {{ c: number, w: number, t: number, h: number }} R
      @param {number} w @param {number} h @param {number} g @param {number} f */
  glLens(done, R, w, h, g, f) {
    const L = done && g < AT_REST ? null : lensClaim(this, this.cv, true);
    if (!L) {
      lensRelease(this);
      this.el.classList.remove('glass-on');
      return;
    }
    const CW = this.box.w + 2 * PAD;
    const CH = this.box.h + 2 * PAD;
    const pic = lensPicture(L, this, [dpr(), this.box.w, this.box.h, this.col.card, this.col.track].join('|'), () => {
      const gx = sized(this.sc, CW, CH);
      gx.fillStyle = css(this.col.card);
      gx.fillRect(0, 0, CW, CH);
      gx.fillStyle = css(this.col.track);
      pill(gx, PAD, PAD, this.box.w, this.box.h);
      gx.fill();
      return this.sc;
    });
    const look = lensLook(this.dark, g, f);
    lensFrame(L, pic, pic, CW, CH, dpr(), {
      ...look,
      x: PAD + R.c - w / 2,
      y: PAD + R.t + R.h / 2 - h / 2,
      w,
      h,
      bevel: this.P.bevel,
      depth: this.P.depth * g,
      veil: unit(this.col.pill),
      line: look.line * this.P.line,
      disp: this.P.disp * g,
    });
    this.el.classList.add('glass-on');
  }
  /** The tab bar's lens, a CSS layer.
      @param {boolean} done @param {{ c: number, w: number, t: number, h: number }} R
      @param {number} w @param {number} h @param {number} g @param {number} f @param {number[]} stretch */
  cssLens(done, R, w, h, g, f, stretch) {
    const lens = /** @type {HTMLElement} */ (this.lensEl);
    if (done && g < AT_REST) {
      this.el.classList.remove('glass-on');
      this.bend(0, 0, 0, 0, 0, 1, stretch, false);
      return;
    }
    lens.style.width = `${R.w}px`;
    lens.style.height = `${R.h}px`;
    lens.style.transform = `translate(${R.c - R.w / 2}px,${R.t}px) scale(${w / R.w},${h / R.h})`;
    lens.style.setProperty('--f', f.toFixed(3));
    lens.style.setProperty('--hl', clamp(this.flash.v, 0, 1).toFixed(3));
    this.el.classList.toggle('glass-plain', this.plain);
    this.el.classList.add('glass-on');
    this.bend(R.c, R.t + R.h / 2, w, h, g * (1 - f), f, stretch, this.plain && this.lifted);
  }
  /** @param {import('/js/glass-tabs.js?v=3a9c1533').TabInks} ink */
  magnified(ink) {
    const first = ink.items[0];
    if (this.P.magnify <= 1 || !first) return undefined;
    const g = clamp(this.grow.v, 0, 1);
    return {
      by: 1 + (this.P.magnify - 1) * g,
      mid: PAD + this.rects[0].t + this.rects[0].h / 2,
      split: PAD + first.iy + first.ih,
      base: PAD + first.base,
      cells: tabCells(this.rects, ink.items, this.P.magnify).map(q => [PAD + q.c, PAD + q.to, 1 + (q.label - 1) * g]),
    };
  }
  /** @param {number} cx @param {number} cy @param {number} w @param {number} h @param {number} strength
      @param {number} fill how much of the resting pill still shows @param {number[]} stretch
      @param {boolean} flat the selected inks show over the pill, with no bend */
  bend(cx, cy, w, h, strength, fill, stretch, flat) {
    const tabs = this.kind.items();
    const on = flat || strength > RIM_MIN;
    if (on && this.inkStale) this.readInk();
    const ink = this.ink;
    const L = on && ink && !ink.pending ? lensClaim(this, this.cv, true) : null;
    this.el.classList.toggle('glass-bending', !!L);
    if (!L || !ink) {
      for (const t of tabs) setClip(t, '');
      lensRelease(this);
      return;
    }
    /* Padding-box width. A border-box width shifts the picture right to left. */
    const CW = this.box.pw + 2 * PAD;
    const CH = this.box.h + 2 * PAD;
    const pic = lensPicture(
      L,
      this,
      ['ink', dpr(), this.box.w, this.box.h, this.P.magnify, ink.key].join('|'),
      () => {
        const gx = sized(this.sc, CW, CH, dpr() * this.P.magnify);
        gx.clearRect(0, 0, CW, CH);
        drawTabInks(gx, ink.items, PAD);
        return this.sc;
      },
      true,
    );
    const barPic = lensPicture(
      L,
      this,
      ['bar', dpr(), this.box.w, this.box.h, this.dark, this.col.card, this.col.track].join('|'),
      () => {
        const gx = sized(this.sc, CW, CH);
        gx.fillStyle = css(this.col.card);
        gx.fillRect(0, 0, CW, CH);
        gx.fillStyle = css(this.col.track);
        const bx = PAD + this.box.dx;
        const by = PAD + this.box.dy;
        pill(gx, bx, by, this.box.w, this.box.h);
        gx.fill();
        gx.lineWidth = 1.5;
        gx.strokeStyle = this.dark ? 'rgba(255,255,255,.32)' : 'rgba(0,0,0,.14)';
        pill(gx, bx + 0.75, by + 0.75, this.box.w - 1.5, this.box.h - 1.5);
        gx.stroke();
        return this.sc;
      },
    );
    const ramp = flat ? 0 : clamp((strength - RIM_MIN) / 0.35, 0, 1);
    const s = flat ? 0 : strength;
    const m = clamp(this.motion.v, 0, 1);
    const see = ramp * ramp * (3 - 2 * ramp);
    const [line, ring, shade] = this.dark ? GLASS.dark : GLASS.light;
    lensFrame(L, pic, barPic, CW, CH, dpr(), {
      mix: see,
      x: PAD + cx - w / 2,
      y: PAD + cy - h / 2,
      w,
      h,
      slab: {
        side: Math.min(h, w),
        bend: profileBend(this.P.bend * (1 + this.P.moveBend * m) * s),
        vert: this.P.vert,
        inkVert: 0.8 * m,
      },
      stretch,
      clear: true,
      pill: [...unit(this.pillInk), flat ? 0 : this.pillInk[3] * fill],
      glass: [line * see, ring * see],
      squeeze: this.P.squeeze * s,
      squeezeBand: this.P.squeezeBand,
      ink: true,
      mag: flat ? undefined : this.magnified(ink),
      disp: (this.P.restFringe + this.P.moveFringe * m) * s,
      shadow: shade * see,
      shadowShape: [3, 8],
    });
    const left = cx - w / 2;
    this.rects.forEach((rc, n) => {
      const t = tabs[n];
      if (!t) return;
      if (rc.l + rc.w <= left || rc.l >= left + w) {
        setClip(t, '');
        return;
      }
      setClip(
        t,
        `path(evenodd, 'M-50 -50H${(rc.w + 50).toFixed(0)}V${(rc.h + 50).toFixed(0)}H-50Z${pillPath(cx - rc.l, cy - rc.t, w, h, stretch)}')`,
      );
    });
  }
}

/** The furthest a spring can still swing from its target.
    @param {Spring} s */
const sway = s => Math.hypot(s.v - s.t, s.vel / Math.sqrt(s.k));

/** Each bend value caches a profile. Keep to steps of 0.01 or the cache grows without bound.
    @param {number} b */
export const profileBend = b => Math.round(100 * b) / 100;

/** @param {ItemRect[]} r @param {number} p fractional index @param {number} k share of the overshoot */
export function edgePull(r, p, k) {
  const last = r.length - 1;
  if (last < 1) return 0;
  const past = p < 0 ? p : p > last ? p - last : 0;
  return past * Math.abs(r[1].c - r[0].c) * k * (Math.sign(r[last].c - r[0].c) || 1);
}

/** @param {ItemRect[]} r @param {number} px */
export const nearestItem = (r, px) => clamp(Math.round(indexAt(r, px)), 0, r.length - 1);

/** Where absolutely placed children start: inside the border, not at the box edge.
    @param {HTMLElement} el */
function originOf(el) {
  const probe = document.createElement('i');
  probe.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0';
  el.append(probe);
  const r = probe.getBoundingClientRect();
  probe.style.cssText = 'position:absolute;right:0;top:0;width:0;height:0';
  const end = probe.getBoundingClientRect().left;
  probe.remove();
  return { left: r.left, top: r.top, width: end - r.left };
}

/** @param {HTMLElement} bar */
function litColours(bar) {
  const probe = document.createElement('i');
  probe.style.cssText = 'position:absolute;width:0;height:0;color:var(--ac2)';
  bar.append(probe);
  const color = getComputedStyle(probe).color;
  probe.style.color = 'var(--ac)';
  const accent = getComputedStyle(probe).color;
  probe.remove();
  return { color, accent };
}

/** @param {HTMLElement} segr @returns {BarKind} */
export const segmented = segr => {
  const radios = () => /** @type {HTMLInputElement[]} */ ([...segr.querySelectorAll('.segr-opt input')]);
  return {
    items: () => /** @type {HTMLElement[]} */ ([...segr.querySelectorAll('.segr-opt')]),
    selected: () => radios().findIndex(r => r.checked),
    choose: i => {
      const r = radios()[i];
      if (!r) return;
      r.checked = true;
      r.dispatchEvent(new Event('input', { bubbles: true }));
      r.dispatchEvent(new Event('change', { bubbles: true }));
    },
    pill: () => segr.querySelector(':scope > .segr-pill'),
    pillColour: '--segment-on',
    P: SEGMENTED,
  };
};

/** @param {HTMLElement} bar @returns {BarKind} */
export const tabBar = bar => {
  const tabs = () => /** @type {HTMLElement[]} */ ([...bar.querySelectorAll(':scope > .mtab')]);
  return {
    items: tabs,
    selected: () => tabs().findIndex(n => n.classList.contains('active')),
    choose: i => tabs()[i]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })),
    reselect: true,
    pill: () => bar.querySelector(':scope > .gs-pill'),
    pillColour: '--tab-pill',
    P: TAB_BAR,
    css: true,
    still: on => holdIcons(bar, on),
    cleared: i =>
      void tabs()[i]?.animate([{ opacity: LET_GO.opacity }, { opacity: 1 }], {
        duration: LET_GO.ms,
        easing: 'ease-out',
      }),
  };
};
