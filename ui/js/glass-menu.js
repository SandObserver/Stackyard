// @ts-check
import { everyFrame, Spring } from '/js/frame-motion.js?v=53045133';
import { lensClaim, lensFrame, lensPicture, lensRelease } from '/js/glass-gpu.js?v=32501503';
import { clamp, colour, dpr, sized } from '/js/glass-paint.js?v=4efda7c8';
import { prefersReducedMotion, wantsPlain } from '/js/glass-prefs.js?v=b53a71ac';

const GROW = /** @type {const} */ ([0.39, 0.8]);
const PUSH = 14;
const SEED = { w: 44, h: 44, side: 8, drop: 20 };
const PAD = 24;
const INK_FROM = 1.12;
const SHARP = /** @type {const} */ ([0.12, 0.24]);
const FLAT = /** @type {const} */ ([0.2, 0.33]);
const INK_BLUR = 1 / 8;
const BEND = 0.5;
const SETTLED = 0.003;
const MIN_S = 0.36;

/** @param {number} a @param {number} b @param {number} x */
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The drawn lines of a text node, each with its own box.
    @param {Text} node @returns {{ text: string, box: DOMRect }[]} */
export function textLines(node) {
  const range = document.createRange();
  range.selectNodeContents(node);
  const text = node.data;
  const whole = { text, box: range.getBoundingClientRect() };
  const tops = [...range.getClientRects()].map(r => r.top);
  if (tops.length < 2 || Math.max(...tops) - Math.min(...tops) < 2) return [whole];
  /** @type {{ from: number, to: number, top: number }[]} */
  const runs = [];
  for (let i = 0; i < text.length; i++) {
    if (!text[i].trim()) continue;
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const { top, height } = range.getBoundingClientRect();
    const last = runs.at(-1);
    if (last && (!height || Math.abs(top - last.top) < 2)) last.to = i + 1;
    else if (height) runs.push({ from: i, to: i + 1, top });
  }
  return runs.map(({ from, to }) => {
    range.setStart(node, from);
    range.setEnd(node, to);
    return { text: text.slice(from, to), box: range.getBoundingClientRect() };
  });
}

/** @param {CanvasRenderingContext2D} g @param {Element} el @param {number} ox @param {number} oy */
function drawText(g, el, ox, oy) {
  const cs = getComputedStyle(el);
  g.font = cs.font;
  g.fillStyle = cs.color;
  g.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
  g.textBaseline = 'alphabetic';
  g.direction = cs.direction === 'rtl' ? 'rtl' : 'ltr';
  g.textAlign = 'left';
  for (const n of el.childNodes) {
    if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) continue;
    for (const { text, box } of textLines(/** @type {Text} */ (n))) {
      const m = g.measureText(text);
      const base = box.top + (box.height + m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2;
      g.fillText(text, box.left - ox, base - oy);
    }
  }
}

/** @param {CanvasRenderingContext2D} g @param {HTMLElement} list @param {number} ox @param {number} oy */
function drawRows(g, list, ox, oy) {
  const box = list.getBoundingClientRect();
  g.save();
  g.beginPath();
  g.rect(box.left - ox, box.top - oy, box.width, box.height);
  g.clip();
  for (const li of /** @type {HTMLElement[]} */ ([...list.children])) {
    if (li.tagName !== 'LI') continue;
    const r = li.getBoundingClientRect();
    if (r.bottom < box.top || r.top > box.bottom) continue;
    li.style.transition = 'none';
    const cs = getComputedStyle(li);
    const bg = colour(cs.backgroundColor);
    li.style.transition = '';
    if (bg[3] > 0) {
      g.fillStyle = cs.backgroundColor;
      g.beginPath();
      g.roundRect(r.left - ox, r.top - oy, r.width, r.height, Number.parseFloat(cs.borderTopLeftRadius) || 0);
      g.fill();
    }
    const before = getComputedStyle(li, '::before');
    const mark = before.content.replace(/^["']|["']$/g, '');
    if (mark && before.content !== 'none') {
      g.font = before.font;
      g.fillStyle = before.color;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const w = Number.parseFloat(before.width) || 24;
      const rtl = cs.direction === 'rtl';
      const pad = Number.parseFloat(rtl ? cs.paddingRight : cs.paddingLeft) || 0;
      const x = rtl ? r.right - pad - w / 2 : r.left + pad + w / 2;
      g.fillText(mark, x - ox, r.top + r.height / 2 - oy);
    }
    drawText(g, li, ox, oy);
  }
  g.restore();
}

/** @param {HTMLElement} list @param {HTMLElement} btn
    @param {{ left: number, top: number, width: number, height: number }} at */
export function growMenu(list, btn, at) {
  if (prefersReducedMotion()) return null;
  const L = { ...at, right: at.left + at.width, bottom: at.top + at.height };
  const b = btn.getBoundingClientRect();
  if (!L.width || !L.height) return null;
  const up = L.top < b.top;
  const rtl = getComputedStyle(list).direction === 'rtl';
  const seed = {
    w: Math.min(SEED.w, L.width),
    h: Math.min(SEED.h, L.height),
    x: 0,
    y: 0,
  };
  seed.x = rtl ? L.left + SEED.side : L.right - SEED.side - seed.w;
  seed.y = up ? L.bottom - SEED.drop - seed.h : L.top + SEED.drop;
  const ax = rtl ? L.left : L.right;
  const ay = up ? L.bottom : L.top;
  const corner = Number.parseFloat(getComputedStyle(list).borderTopLeftRadius) || 0;
  const owner = {};

  const ink = document.createElement('canvas');
  ink.className = 'dd-ink';
  ink.setAttribute('aria-hidden', 'true');
  ink.style.left = `${L.left - PAD}px`;
  ink.style.top = `${L.top - PAD}px`;
  ink.hidden = true;
  const CW = L.width + 2 * PAD;
  const CH = L.height + 2 * PAD;
  const glass = wantsPlain() ? null : lensClaim(owner, ink, true);
  /** @type {WebGLTexture|null} */
  let sharp = null;
  /** @type {WebGLTexture|null} */
  let soft = null;
  let rim = [0, 0, 0, 0];
  if (glass) {
    const key = `${dpr()}|${CW}x${CH}`;
    const work = document.createElement('canvas');
    sharp = lensPicture(
      glass,
      owner,
      `sharp|${key}`,
      () => {
        const g = sized(work, CW, CH);
        g.clearRect(0, 0, CW, CH);
        drawRows(g, list, L.left - PAD, L.top - PAD);
        return work;
      },
      true,
    );
    soft = lensPicture(
      glass,
      owner,
      `soft|${key}`,
      () => {
        const copy = document.createElement('canvas');
        copy.width = work.width;
        copy.height = work.height;
        const small = document.createElement('canvas');
        small.width = Math.max(1, Math.round(work.width * INK_BLUR));
        small.height = Math.max(1, Math.round(work.height * INK_BLUR));
        const sg = /** @type {CanvasRenderingContext2D} */ (small.getContext('2d'));
        sg.imageSmoothingQuality = 'high';
        sg.drawImage(work, 0, 0, small.width, small.height);
        const g = /** @type {CanvasRenderingContext2D} */ (copy.getContext('2d'));
        g.imageSmoothingQuality = 'high';
        g.drawImage(small, 0, 0, copy.width, copy.height);
        return copy;
      },
      true,
    );
    const rc = colour(getComputedStyle(list).borderTopColor);
    const a = Math.min(1, rc[3] * 2);
    rim = [(rc[0] / 255) * a, (rc[1] / 255) * a, (rc[2] / 255) * a, a];
    document.body.append(ink);
  }
  list.classList.add(glass ? 'dd-morph' : 'dd-morph-plain');

  const p = new Spring(0, GROW[0], GROW[1]).to(1);
  p.vel = PUSH;
  let t = 0;
  let stopped = false;

  const draw = () => {
    const k = p.v;
    const w = seed.w + (L.width - seed.w) * k;
    const h = seed.h + (L.height - seed.h) * k;
    const x = rtl ? seed.x + (L.left - seed.x) * k : seed.x + seed.w + (L.right - seed.x - seed.w) * k - w;
    const y = up ? seed.y + seed.h + (L.bottom - seed.y - seed.h) * k - h : seed.y + (L.top - seed.y) * k;
    const q = clamp(k, 0, 1) ** 4;
    const r = (Math.min(w, h) / 2) * (1 - q) + Math.min(corner, Math.min(w, h) / 2) * q;
    const sx = Math.max(1, w / L.width);
    const sy = Math.max(1, h / L.height);
    const ox = ax - L.left;
    const oy = ay - L.top;
    const u = (/** @type {number} */ v, /** @type {number} */ o, /** @type {number} */ s) => o + (v - o) / s;
    const cl = u(x - L.left, ox, sx);
    const cr = u(x + w - L.left, ox, sx);
    const ct = u(y - L.top, oy, sy);
    const cb = u(y + h - L.top, oy, sy);
    list.style.transformOrigin = `${ox}px ${oy}px`;
    list.style.transform = sx > 1 || sy > 1 ? `scale(${sx},${sy})` : '';
    list.style.clipPath = `inset(${ct}px ${L.width - cr}px ${L.height - cb}px ${cl}px round ${r / Math.max(sx, sy)}px)`;
    const blur = 1 - smooth(SHARP[0], SHARP[1], t);
    const flat = 1 - smooth(FLAT[0], FLAT[1], t);
    const scale = INK_FROM + (1 - INK_FROM) * k;
    if (glass && sharp && soft) {
      const cax = rtl ? x : x + w;
      const cay = up ? y + h : y;
      lensFrame(glass, sharp, soft, CW, CH, dpr(), {
        x: x - L.left + PAD,
        y: y - L.top + PAD,
        w,
        h,
        corner: r,
        ink: true,
        mix: blur,
        inkAt: [cax - L.left + PAD, cay - L.top + PAD, ax - L.left + PAD, ay - L.top + PAD],
        inkScale: Math.max(MIN_S, scale),
        inkRim: rim,
        slab: { side: Math.min(w, h), bend: Math.round(100 * BEND * flat) / 100 },
        disp: 0.02 * flat,
        shadow: 0,
      });
      ink.hidden = false;
    } else {
      list.style.setProperty('--dd-ink-blur', `${blur * 3}px`);
    }
  };

  const finish = () => {
    if (stopped) return;
    stopped = true;
    stopTrack();
    const rows = /** @type {HTMLElement[]} */ ([...list.children]);
    for (const li of rows) li.style.transition = 'none';
    list.classList.remove('dd-morph', 'dd-morph-plain');
    void list.offsetWidth;
    for (const li of rows) li.style.transition = '';
    list.style.clipPath = '';
    list.style.transform = '';
    list.style.transformOrigin = '';
    list.style.removeProperty('--dd-ink-blur');
    lensRelease(owner);
    ink.remove();
  };

  draw();
  const stopTrack = everyFrame(
    dt => {
      t += dt;
      p.step(dt);
      if (t > FLAT[1] && Math.abs(p.v - 1) < SETTLED && Math.abs(p.vel) < 0.05) {
        finish();
        return false;
      }
      draw();
      return true;
    },
    () => finish(),
  );
  return finish;
}
