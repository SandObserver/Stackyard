// @ts-check
import { cubicBezier, everyFrame, Spring } from '/js/frame-motion.js?v=53045133';
import { clamp } from '/js/glass-paint.js?v=4efda7c8';
import { prefersReducedMotion } from '/js/glass-prefs.js?v=b53a71ac';

const GROW = /** @type {const} */ ([0.39, 0.8]);
const PUSH = 14;
const SEED = 44;
const SHARP = /** @type {const} */ ([0.12, 0.24]);
const SETTLED = 0.003;
const SHRINK_MS = 130;
const SHRINK_EASE = cubicBezier(0.23, 1, 0.32, 1);

/** @param {number} a @param {number} b @param {number} x */
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** @param {number} a @param {number} b @param {number} t */
const lerp = (a, b, t) => a + (b - a) * t;

/** @type {Element|null} */
let pressed = null;
/** @param {Event} e */
const notePress = e => {
  pressed = e.target instanceof Element ? e.target.closest('button,a,label,[role=button]') : null;
};
globalThis.document?.addEventListener?.('pointerdown', notePress, true);

/** @param {Element|null} opener @returns {{ x: number, y: number }|null} */
function seedOf(opener) {
  for (const el of [opener, pressed]) {
    if (!(el instanceof HTMLElement) || el === document.body || !el.isConnected) continue;
    const r = el.getBoundingClientRect();
    if (r.width && r.height) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  return null;
}

/** @param {HTMLElement} box */
const parts = box => /** @type {HTMLElement[]} */ ([...box.children]);

/** @param {HTMLElement} box @param {DOMRect} R @param {{ x: number, y: number }} seed
    @param {number} k @param {number} corner */
function shape(box, R, seed, k, corner) {
  const w = lerp(SEED, R.width, k);
  const h = lerp(SEED, R.height, k);
  const left = lerp(seed.x, R.left + R.width / 2, k) - w / 2;
  const top = lerp(seed.y - SEED / 2, R.top, k);
  const s = w / R.width;
  const q = clamp(k, 0, 1) ** 4;
  const r = lerp(Math.min(w, h) / 2, Math.min(corner, Math.min(w, h) / 2), q);
  box.style.transformOrigin = '0 0';
  box.style.transform = `translate(${left - R.left}px, ${top - R.top}px) scale(${s})`;
  box.style.clipPath = `inset(0 0 ${Math.max(0, R.height - h / s)}px 0 round ${r / s}px)`;
}

/** @param {HTMLElement} box */
function clear(box) {
  box.style.transform = '';
  box.style.transformOrigin = '';
  box.style.clipPath = '';
  box.style.removeProperty('--sheet-a');
  for (const p of parts(box)) {
    p.style.opacity = '';
    p.style.filter = '';
  }
}

/** @param {HTMLElement} box @param {Element|null} opener
    @returns {{ close: (done: () => void) => boolean, stop: () => void }} */
export function presentSheet(box, opener) {
  const seed = prefersReducedMotion() ? null : seedOf(opener);
  /** @type {() => void} */
  let stopTrack = () => {};
  let growing = false;
  let k = 1;
  let shown = 1;
  /** @type {DOMRect|null} */
  let rest = null;

  if (seed) {
    box.classList.add('sheet-grow');
    let size = '';
    /* The caller adds the content after the sheet opens. Measure again when it does. */
    const measure = () => {
      const now = `${box.offsetWidth}x${box.offsetHeight}`;
      if (rest && now === size) return rest;
      size = now;
      box.style.transform = '';
      rest = box.getBoundingClientRect();
      return rest;
    };
    const corner = Number.parseFloat(getComputedStyle(box).borderTopLeftRadius) || 0;
    const p = new Spring(0, GROW[0], GROW[1]).to(1);
    p.vel = PUSH;
    let t = 0;
    const draw = () => {
      k = p.v;
      shown = smooth(0.02, 0.14, t);
      shape(box, measure(), seed, k, corner);
      const blur = 1 - smooth(SHARP[0], SHARP[1], t);
      for (const el of parts(box)) {
        el.style.opacity = String(shown);
        el.style.filter = blur > 0.01 ? `blur(${blur * 6}px)` : '';
      }
    };
    const settle = () => {
      growing = false;
      k = 1;
      shown = 1;
      clear(box);
    };
    growing = true;
    draw();
    stopTrack = everyFrame(dt => {
      t += dt;
      p.step(dt);
      if (t > SHARP[1] && Math.abs(p.v - 1) < SETTLED && Math.abs(p.vel) < 0.05) {
        settle();
        return false;
      }
      draw();
      return true;
    }, settle);
  }

  /** @param {() => void} done */
  const close = done => {
    if (!seed) return false;
    stopTrack();
    const k0 = growing ? k : 1;
    const o0 = growing ? shown : 1;
    if (!growing) clear(box);
    const R = growing && rest ? rest : box.getBoundingClientRect();
    const corner = Number.parseFloat(getComputedStyle(box).borderTopLeftRadius) || 0;
    box.classList.add('sheet-closing');
    let ms = 0;
    everyFrame(dt => {
      ms += dt * 1000;
      const u = Math.min(1, ms / SHRINK_MS);
      shape(box, R, seed, k0 * (1 - SHRINK_EASE(u)), corner);
      box.style.setProperty('--sheet-a', String(1 - smooth(0.4, 1, u)));
      for (const el of parts(box)) {
        el.style.opacity = String(o0 * (1 - smooth(0, 0.45, u)));
        el.style.filter = `blur(${3 * smooth(0, 0.45, u)}px)`;
      }
      if (u < 1) return true;
      done();
      return false;
    }, done);
    return true;
  };

  return { close, stop: () => stopTrack() };
}
