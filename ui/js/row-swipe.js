// @ts-check
import { everyFrame, rubber, Spring } from '/js/frame-motion.js?v=53045133';
import { prefersReducedMotion } from '/js/glass-prefs.js?v=b53a71ac';
import { raw, setHtml } from '/js/html.js?v=48f9dc21';
import { iconSvg } from '/js/icon-set.js?v=d884fa54';

const SLOT = 60;
const EDGE = 12;
const SETTLE = /** @type {const} */ ([0.32, 0.9]);
const POP = /** @type {const} */ ([0.36, 0.62]);
const DROP = /** @type {const} */ ([0.12, 1]);
const SEED = 0.35;
const SLOP = 8;

/** @param {number} width @param {number} fromEdge */
export const popMark = (width, fromEdge) => Math.min(width * 0.55 + fromEdge * SLOT, width * 0.85);

/** @param {number} aim @param {number} lo negative or 0 @param {number} hi */
export const restingOffset = (aim, lo, hi) => (hi && aim > hi / 2 ? hi : lo && aim < lo / 2 ? lo : 0);

/** @param {number[]} corners @param {number} open 0 to 1 @param {number} round */
export const cardRadii = (corners, open, round) => corners.map(c => Math.max(c, open * round));

/** @type {(() => void)|null} */
let closeOpen = null;

function swallowClick() {
  const stop = (/** @type {Event} */ e) => {
    e.stopImmediatePropagation();
    e.preventDefault();
  };
  const end = () => {
    document.removeEventListener('click', stop, { capture: true });
    document.removeEventListener('pointerdown', end, { capture: true });
  };
  document.addEventListener('click', stop, { capture: true, once: true });
  document.addEventListener('pointerdown', end, { capture: true, once: true });
  setTimeout(end, 400);
}

document.addEventListener(
  'pointerdown',
  e => {
    if (closeOpen && !(/** @type {Element} */ (e.target).closest('.drow.swiped'))) closeOpen();
  },
  { capture: true },
);

/**
 * @typedef {{ label: string, icon: string, tone: string, run: () => void, disabled?: boolean }} SwipeAction
 * @typedef {{ box: HTMLElement, width: number, atEnd: boolean, btns: HTMLElement[], icons: HTMLElement[], labels: HTMLElement[], pops: Spring[], shown: boolean[] }} Side
 */

/** @param {SwipeAction[]} actions @param {boolean} atEnd @param {() => void} done @returns {Side|null} */
function buildSide(actions, atEnd, done) {
  if (!actions.length) return null;
  const box = document.createElement('div');
  box.className = `rswipe ${atEnd ? 'end' : 'start'}`;
  box.inert = true;
  /** @type {Side} */
  const side = {
    box,
    width: actions.length * SLOT + EDGE,
    atEnd,
    btns: [],
    icons: [],
    labels: [],
    pops: [],
    shown: [],
  };
  for (const a of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `rswipe-btn ${a.tone}`;
    b.tabIndex = -1;
    b.disabled = !!a.disabled;
    const ic = document.createElement('span');
    ic.className = 'rswipe-ic';
    setHtml(ic, raw(iconSvg(a.icon, 20)));
    const lb = document.createElement('span');
    lb.textContent = a.label;
    b.append(ic, lb);
    b.addEventListener('click', e => {
      e.stopPropagation();
      done();
      a.run();
    });
    box.append(b);
    side.btns.push(b);
    side.icons.push(ic);
    side.labels.push(lb);
    side.pops.push(new Spring(0));
    side.shown.push(false);
  }
  return side;
}

/** @param {Side} side @param {number} o @param {number} dt @returns {boolean} whether a pop still moves */
function paintSide(side, o, dt) {
  const n = side.btns.length;
  const still = prefersReducedMotion();
  let moving = false;
  side.box.inert = o < side.width / 2;
  for (let i = 0; i < n; i++) {
    const fromEdge = side.atEnd ? n - 1 - i : i;
    const want = o >= popMark(side.width, fromEdge);
    const pop = side.pops[i];
    if (want !== side.shown[i]) {
      side.shown[i] = want;
      if (want && !still) pop.snap(Math.max(pop.v, SEED));
      pop.to(want ? 1 : 0, want ? POP : DROP);
      if (still) pop.snap(want ? 1 : 0);
    }
    pop.step(dt);
    if (!pop.idle) moving = true;
    const v = Math.max(0, pop.v);
    side.icons[i].style.scale = String(v);
    side.icons[i].style.opacity = String(Math.min(1, v));
    side.labels[i].style.opacity = String(Math.min(1, v));
  }
  return moving;
}

/**
 * @param {HTMLElement} row
 * @param {{ start?: SwipeAction[], end?: SwipeAction[] }} actions start opens with a swipe toward the end
 */
export function wireRowSwipe(row, { start = [], end = [] }) {
  const close = () => settle(0);
  const head = buildSide(start, false, close);
  const tail = buildSide(end, true, close);
  if (!head && !tail) return;
  const card = document.createElement('div');
  card.className = 'rswipe-card';
  const tint = document.createElement('div');
  tint.className = 'rswipe-tint';
  card.append(tint);
  /** @type {HTMLElement[]} */
  const boxes = [];
  if (head) boxes.push(head.box);
  if (tail) boxes.push(tail.box);
  row.prepend(...boxes, card);

  /* Positive opens the end side; negative opens the start side. */
  const spring = new Spring(0);
  let looping = false;
  let dir = -1;
  let corners = [0, 0, 0, 0];
  let round = 0;
  const readDir = () => {
    const cs = getComputedStyle(row);
    dir = cs.direction === 'rtl' ? 1 : -1;
    corners = [
      cs.borderTopLeftRadius,
      cs.borderTopRightRadius,
      cs.borderBottomRightRadius,
      cs.borderBottomLeftRadius,
    ].map(v => Number.parseFloat(v) || 0);
    round = Number.parseFloat(getComputedStyle(card).getPropertyValue('--sy-radius-group')) || 0;
  };
  const lo = -(head?.width ?? 0);
  const hi = tail?.width ?? 0;

  let dragging = false;

  /** @param {number} o @param {number} dt @returns {boolean} whether a pop still moves */
  function paint(o, dt) {
    const x = o ? `${o * dir}px` : '';
    for (const c of /** @type {HTMLElement[]} */ ([...row.children])) if (!boxes.includes(c)) c.style.translate = x;
    row.classList.toggle('swiped', o !== 0);
    row.classList.toggle('swiped-start', o < 0);
    const k = Math.min(1, Math.abs(o) / 24);
    tint.style.opacity = String(k);
    card.style.borderRadius = cardRadii(corners, k, round)
      .map(r => `${r}px`)
      .join(' ');
    let moving = false;
    if (tail && paintSide(tail, Math.max(0, o), dt)) moving = true;
    if (head && paintSide(head, Math.max(0, -o), dt)) moving = true;
    return moving;
  }

  function run() {
    if (looping) return;
    looping = true;
    everyFrame(dt => {
      if (!dragging) spring.step(dt);
      const moving = paint(spring.v, dt);
      if (moving || (!dragging && !spring.idle)) return true;
      looping = false;
      return false;
    });
  }

  /** @param {number} target */
  function settle(target, vel = 0) {
    readDir();
    dragging = false;
    spring.to(target, SETTLE);
    spring.vel = vel;
    if (target) closeOpen = close;
    else if (closeOpen === close) closeOpen = null;
    if (prefersReducedMotion()) spring.snap(target);
    run();
  }

  row.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || !document.documentElement.classList.contains('is-mobile')) return;
    if (row.closest('.reordering') || /** @type {Element} */ (e.target).closest('.rord, .rswipe')) return;
    readDir();
    const sx = e.clientX;
    const sy = e.clientY;
    const from = spring.v;
    let tracking = false;
    let lastX = sx;
    let lastT = e.timeStamp;
    let vel = 0;
    const move = (/** @type {PointerEvent} */ m) => {
      const dx = m.clientX - sx;
      const dy = m.clientY - sy;
      if (!tracking) {
        if (Math.abs(dy) > SLOP && Math.abs(dy) > Math.abs(dx)) return stop();
        if (Math.abs(dx) < SLOP) return;
        tracking = true;
        try {
          row.setPointerCapture(m.pointerId);
        } catch {}
        dragging = true;
        if (closeOpen && !row.classList.contains('swiped')) closeOpen();
      }
      const dt = Math.max(1, m.timeStamp - lastT) / 1000;
      vel = (((m.clientX - lastX) * dir) / dt) * 0.6 + vel * 0.4;
      lastX = m.clientX;
      lastT = m.timeStamp;
      const o = rubber(from + dx * dir, lo, hi, 1 / 40);
      spring.snap(o);
      run();
    };
    const up = () => {
      if (tracking) {
        swallowClick();
        const aim = spring.v + vel * 0.12;
        settle(restingOffset(aim, lo, hi), vel);
      } else if (from !== 0) {
        swallowClick();
        settle(0);
      }
      stop();
    };
    const stop = () => {
      row.removeEventListener('pointermove', move);
      row.removeEventListener('pointerup', up);
      row.removeEventListener('pointercancel', up);
    };
    row.addEventListener('pointermove', move);
    row.addEventListener('pointerup', up);
    row.addEventListener('pointercancel', up);
  });
}
