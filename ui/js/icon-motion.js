// @ts-check

import { parseMarkup, raw } from '/js/html.js?v=48f9dc21';
import { ICONS, symbol } from '/js/icon-set.js?v=2ca5a7da';

const IN_OUT = 'cubic-bezier(.77,0,.175,1)';
const CUBIC = 'cubic-bezier(.65,0,.35,1)';
const SEG = 'cubic-bezier(.33,0,.2,1)';

/** @typedef {{ accent: string }} Ctx */
/** @typedef {Keyframe[] | PropertyIndexedKeyframes | ((ctx: Ctx) => Keyframe[] | PropertyIndexedKeyframes)} Frames */
/** @typedef {{ morph: string, reverse?: boolean }} Morph */
/** @typedef {[part: string, frames: Frames | Morph, timing: KeyframeAnimationOptions & { spline?: string, trail?: boolean }]} Step */
/** @typedef {{ origin?: Record<string, [box: string, origin: string]>, go: Step[], back: Step[] }} Motion */

const px = (x, y) => `${x}px ${y}px`;

/** @param {string} part @param {Record<string, string>} from @param {Record<string, string>} to @param {number} ms
    @returns {{ go: Step[], back: Step[] }} */
function trip(part, from, to, ms, easing = IN_OUT) {
  const kf = (a, b) => Object.fromEntries(Object.keys(a).map(k => [k, [a[k], b[k]]]));
  return {
    go: [[part, kf(from, to), { duration: ms, easing }]],
    back: [[part, kf(to, from), { duration: ms, easing }]],
  };
}

/** @param {number} from @param {number} step @param {number} count @returns {Keyframe[]} */
function ticks(from, step, count) {
  const out = [];
  let prev = from;
  for (let i = 0; i < count; i++) {
    const st = i / count;
    const w = 1 / count;
    const a = from + (i + 1) * step;
    out.push(
      { rotate: `${prev}deg`, offset: st, easing: 'ease-out' },
      { rotate: `${a + step * 0.2}deg`, offset: st + w * 0.38, easing: 'ease-in-out' },
      { rotate: `${a}deg`, offset: st + w * 0.62, easing: 'linear' },
    );
    prev = a;
  }
  out.push({ rotate: `${prev}deg`, offset: 1 });
  return out;
}

const BRANCH = [
  [18, 14],
  [12, 14],
  [8, 14],
  [8, 10],
];
const onBranch = t =>
  [0, 1].map(
    k =>
      (1 - t) ** 3 * BRANCH[0][k] +
      3 * (1 - t) ** 2 * t * BRANCH[1][k] +
      3 * (1 - t) * t ** 2 * BRANCH[2][k] +
      t ** 3 * BRANCH[3][k],
  );
const easeInOut3 = t => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const r3 = n => +n.toFixed(3);
const merge = Array.from({ length: 17 }, (_, i) => {
  const u = i / 16;
  const [x, y] = onBranch(easeInOut3(u));
  const a = u < 0.72 ? 1 : Math.max(0, 1 - (u - 0.72) / 0.28);
  return {
    commit: {
      translate: px(r3(x - 18), r3(y - 14)),
      scale: `${r3(0.4 + 0.6 * a)}`,
      opacity: `${r3(a)}`,
      offset: u,
      easing: 'linear',
    },
    branch: { clipPath: `inset(-3px ${r3(((18 - x) / 10) * 100)}% -3px -3px)`, offset: u, easing: 'linear' },
  };
});
const GROWN = 'inset(-3px 0% -3px -3px)';
const GONE = 'inset(-3px 100% -3px -3px)';

const SLOT = { c: [7, 4, 10, 16, 3], l: [2, 7, 3, 10, 1], r: [19, 7, 3, 10, 1] };
/** @param {'c'|'l'|'r'} k */
const slot = k => {
  const [x, y, width, height, rx] = SLOT[k].map(n => `${n}px`);
  return { x, y, width, height, rx };
};
/** @param {'c'|'l'|'r'} a @param {'c'|'l'|'r'} b @param {'lit'|'unlit'|'fade'} how @returns {Frames} */
const turn = (a, b, how) => ctx => {
  const fill = { lit: ['currentColor', ctx.accent], unlit: [ctx.accent, 'currentColor'] }[how];
  const ends = [slot(a), slot(b)].map((s, i) => ({ ...s, ...(fill ? { fill: fill[i] } : {}) }));
  if (how !== 'fade') return [{ ...ends[0], easing: IN_OUT }, ends[1]];
  return [
    { ...ends[0], opacity: 1, offset: 0, easing: IN_OUT },
    { opacity: 0, offset: 0.3, easing: 'ease' },
    { opacity: 0, offset: 0.7, easing: 'ease' },
    { ...ends[1], opacity: 1, offset: 1 },
  ];
};

const PAUSE = 'M9 9L10 9L10 15L9 15ZM14 9L15 9L15 15L14 15Z';

const books = t => `translate(17px, 21px) rotate(${t}deg) translate(-17px, -21px)`;
/** @type {[string, string]} */
const CENTRE = ['fill-box', 'center'];
const corners = { tl: [4.5, 4.5], tr: [-4.5, 4.5], bl: [4.5, -4.5], br: [-4.5, -4.5] };

/** @type {Record<string, Motion>} */
export const MOTION = {
  general: {
    origin: { knob: ['fill-box', 'center'] },
    go: [
      ['knob', { translate: ['0px 0px', '-9px 0px'] }, { duration: 400, easing: IN_OUT }],
      ['knob', { scale: ['1 1', '1.26 0.9', '1 1'], easing: 'ease-in-out' }, { duration: 400 }],
    ],
    back: [
      ['knob', { translate: ['-9px 0px', '0px 0px'] }, { duration: 400, easing: IN_OUT }],
      ['knob', { scale: ['1 1', '1.18 0.93', '1 1'], easing: 'ease-in-out' }, { duration: 400 }],
    ],
  },
  appearance: {
    origin: { half: ['view-box', '12px 12px'] },
    go: [
      ['half', { rotate: ['0deg', '90deg'] }, { duration: 420, easing: IN_OUT }],
      [
        'half',
        {
          transform: ['rotate(0deg)', 'rotate(9deg)', 'rotate(-5deg)', 'rotate(2deg)', 'rotate(0deg)'],
          offset: [0, 0.22, 0.5, 0.76, 1],
          easing: 'ease-in-out',
        },
        { duration: 750, delay: 340, trail: true },
      ],
    ],
    back: [['half', { rotate: ['90deg', '0deg'] }, { duration: 420, easing: IN_OUT }]],
  },
  dashboard: {
    go: [
      ...trip('left', { translate: '0px 0px' }, { translate: '10px 0px' }, 440).go,
      ...trip('right', { translate: '0px 0px' }, { translate: '-10px 0px' }, 440).go,
    ],
    back: [
      ...trip('left', { translate: '0px 0px' }, { translate: '10px 0px' }, 440).back,
      ...trip('right', { translate: '0px 0px' }, { translate: '-10px 0px' }, 440).back,
    ],
  },
  app: {
    origin: { body: CENTRE, badge: CENTRE },
    go: [
      ...trip('body', { translate: '0px 0px', scale: '1' }, { translate: '1.5px -1.5px', scale: '1.333' }, 440).go,
      ...trip(
        'badge',
        { translate: '0px 0px', scale: '1', opacity: '1' },
        { translate: '-3px 3px', scale: '0.5', opacity: '0' },
        440,
      ).go,
    ],
    back: [
      ...trip('body', { translate: '0px 0px', scale: '1' }, { translate: '1.5px -1.5px', scale: '1.333' }, 440).back,
      ...trip(
        'badge',
        { translate: '0px 0px', scale: '1', opacity: '1' },
        { translate: '-3px 3px', scale: '0.5', opacity: '0' },
        440,
      ).back,
    ],
  },
  folder: {
    origin: { tl: CENTRE, tr: CENTRE, bl: CENTRE, br: CENTRE },
    go: Object.entries(corners).flatMap(([part, [x, y]]) => [
      [part, { translate: ['0px 0px', px(x, y)] }, { duration: 400, easing: IN_OUT }],
      [part, { scale: ['1', '1.57'] }, { duration: 260, delay: 360, easing: IN_OUT }],
    ]),
    back: Object.entries(corners).flatMap(([part, [x, y]]) => [
      [part, { scale: ['1.57', '1'] }, { duration: 240, easing: IN_OUT }],
      [part, { translate: [px(x, y), '0px 0px'] }, { duration: 400, delay: 200, easing: IN_OUT }],
    ]),
  },
  backup: {
    origin: { minute: ['view-box', '12px 12px'] },
    go: [
      ['hands', { visibility: ['hidden', 'hidden'] }, { duration: 800 }],
      ['hour', { visibility: ['visible', 'visible'] }, { duration: 800 }],
      ['minute', [...ticks(0, -60, 3)].map(k => ({ ...k, visibility: 'visible' })), { duration: 800 }],
    ],
    back: [
      ['hands', { visibility: ['hidden', 'hidden'] }, { duration: 800 }],
      ['hour', { visibility: ['visible', 'visible'] }, { duration: 800 }],
      ['minute', [...ticks(-180, -60, 3)].map(k => ({ ...k, visibility: 'visible' })), { duration: 800 }],
    ],
  },
  books: {
    origin: { lean: ['view-box', '0px 0px'] },
    go: [
      ['tall', { translate: ['0px 0px', '0px -1.5px'] }, { duration: 380, easing: IN_OUT }],
      [
        'lean',
        [
          { transform: books(-15), easing: 'ease-out' },
          { transform: books(-13.5), offset: 0.4, easing: 'ease-in-out' },
          { transform: books(-15) },
        ],
        { duration: 380 },
      ],
    ],
    back: [['tall', { translate: ['0px -1.5px', '0px 0px'] }, { duration: 400, easing: IN_OUT }]],
  },
  clock: {
    origin: { minute: ['view-box', '12px 12px'] },
    go: [['minute', { rotate: ['0deg', '180deg'] }, { duration: 750, easing: 'cubic-bezier(.4,0,.6,1)' }]],
    back: [['minute', { rotate: ['180deg', '360deg'] }, { duration: 750, easing: 'cubic-bezier(.4,0,.6,1)' }]],
  },
  connections: {
    origin: { server: CENTRE },
    go: [
      [
        'server',
        [{ scale: '1', easing: 'ease-out' }, { scale: '1.3', offset: 0.45, easing: 'ease-in-out' }, { scale: '1.15' }],
        { duration: 600 },
      ],
    ],
    back: [['server', { scale: ['1.15', '1'] }, { duration: 400, easing: IN_OUT }]],
  },
  switcher: {
    go: [
      ['card', turn('c', 'l', 'unlit'), { duration: 550 }],
      ['right', turn('r', 'c', 'lit'), { duration: 550 }],
      ['left', turn('l', 'r', 'fade'), { duration: 550 }],
    ],
    back: [
      ['card', turn('l', 'r', 'fade'), { duration: 550 }],
      ['right', turn('c', 'l', 'unlit'), { duration: 550 }],
      ['left', turn('r', 'c', 'lit'), { duration: 550 }],
    ],
  },
  disk: {
    origin: { bay: CENTRE },
    ...trip('bay', { scale: '1' }, { scale: '1.25' }, 300),
  },
  github: {
    origin: { commit: CENTRE },
    go: [
      ['commit', merge.map(f => f.commit), { duration: 600 }],
      ['branch', merge.map(f => f.branch), { duration: 600 }],
    ],
    back: [
      [
        'commit',
        [
          { translate: '-10px -4px', scale: '0.4', opacity: '0', offset: 0, easing: 'steps(1, end)' },
          { translate: '0px 0px', scale: '0.4', opacity: '0', offset: 0.01 },
          { translate: '0px 0px', scale: '0.4', opacity: '0', offset: 0.58, easing: 'cubic-bezier(.23,1,.32,1)' },
          { translate: '0px 0px', scale: '1.15', opacity: '1', offset: 0.84, easing: 'ease-in-out' },
          { translate: '0px 0px', scale: '1', opacity: '1', offset: 1 },
        ],
        { duration: 750 },
      ],
      [
        'branch',
        [
          { clipPath: GONE, offset: 0, easing: 'cubic-bezier(.4,0,.2,1)' },
          { clipPath: GROWN, offset: 0.62 },
          { clipPath: GROWN, offset: 1 },
        ],
        { duration: 750 },
      ],
    ],
  },
  downloads: {
    go: [['parcel', { translate: ['0px 0px', '2px 0px'] }, { duration: 450, easing: IN_OUT }]],
    back: [
      [
        'parcel',
        [
          { translate: '2px 0px', offset: 0, easing: 'cubic-bezier(.55,0,1,.45)' },
          { translate: '20px 0px', offset: 0.46 },
          { translate: '-20px 0px', offset: 0.4601, easing: 'cubic-bezier(0,.55,.45,1)' },
          { translate: '0px 0px', offset: 1 },
        ],
        { duration: 900 },
      ],
    ],
  },
  nowplaying: {
    go: [
      ['rest', { visibility: ['hidden', 'hidden'] }, { duration: 250 }],
      ['play', { visibility: ['visible', 'visible'] }, { duration: 250 }],
      ['play', { morph: PAUSE }, { duration: 250, spline: '.23 1 .32 1' }],
    ],
    back: [
      ['rest', { visibility: ['hidden', 'hidden'] }, { duration: 250 }],
      ['play', { visibility: ['visible', 'visible'] }, { duration: 250 }],
      ['play', { morph: PAUSE, reverse: true }, { duration: 250, spline: '.23 1 .32 1' }],
    ],
  },
  upnext: {
    go: [
      ['page', { translate: ['0px 0px', '0px -13px'] }, { duration: 600, easing: CUBIC }],
      [
        'next',
        { translate: ['0px 0px', '0px -13px'], visibility: ['visible', 'visible'] },
        { duration: 600, easing: CUBIC },
      ],
    ],
    back: [
      ['page', { translate: ['0px 13px', '0px 0px'] }, { duration: 600, easing: CUBIC }],
      [
        'next',
        { translate: ['0px -13px', '0px -26px'], visibility: ['visible', 'visible'] },
        { duration: 600, easing: CUBIC },
      ],
    ],
  },
  system: {
    go: [
      ['line', { visibility: ['hidden', 'hidden'] }, { duration: 450 }],
      [
        'trend',
        { translate: ['0px 0px', '-4px 0.444px'], visibility: ['visible', 'visible'] },
        { duration: 450, easing: IN_OUT },
      ],
      ['dot', { translate: ['0px 0px', '0px 8.444px'] }, { duration: 450, easing: IN_OUT }],
    ],
    back: [
      ['line', { visibility: ['hidden', 'hidden'] }, { duration: 500 }],
      [
        'trend',
        { translate: ['-4px 0.444px', '-9px 1px'], visibility: ['visible', 'visible'] },
        { duration: 500, easing: IN_OUT },
      ],
      ['dot', { translate: ['0px 8.444px', '0px 0px'] }, { duration: 500, easing: IN_OUT }],
    ],
  },
  weather: trip('cloud', { translate: '0px 0px' }, { translate: '-2.5px 0px' }, 600),
  start: {
    go: [
      [
        'bar',
        [
          { width: '6px', offset: 0, easing: SEG },
          { width: '9px', offset: 0.28 },
          { width: '9px', offset: 0.4, easing: SEG },
          { width: '12px', offset: 0.66 },
          { width: '12px', offset: 0.76, easing: SEG },
          { width: '14px', offset: 1 },
        ],
        { duration: 700 },
      ],
    ],
    back: [['bar', { width: ['14px', '6px'] }, { duration: 400, easing: IN_OUT }]],
  },
  run: trip('prompt', { translate: '0px 0px' }, { translate: '1px 0px' }, 300),
  widget: trip('line', { translate: '0px 0px' }, { translate: '4px 0px' }, 400, 'cubic-bezier(.23,1,.32,1)'),
  create: {
    origin: { plus: ['view-box', '19px 5px'] },
    ...trip('plus', { scale: '1' }, { scale: '1.15' }, 300),
  },
};

const PICK_MS = 280;
const SETTLE_MS = 120;
const THIN = 1.15;
/** Leaves at speed, peaks at 1 after 30% of the time and arrives at rest. @param {number} s */
const impact = s => (s * (1 - s) ** 2.33) / 0.1307;

/** @param {number} x @param {number} y @param {number} w @param {number} h @param {number} r */
const slab = (x, y, w, h, r) => {
  const c = (dx, dy) => `a${r3(r)} ${r3(r)} 0 0 1 ${r3(dx)} ${r3(dy)}`;
  const [a, b] = [r3(w - 2 * r), r3(h - 2 * r)];
  return `M${r3(x + r)} ${r3(y)}h${a}${c(r, r)}v${b}${c(-r, r)}h${-a}${c(-r, -r)}v${-b}${c(r, -r)}z`;
};
/** @param {number} r */
const disc = r => slab(12 - r, 12 - r, 2 * r, 2 * r, r);
/** The hole that opens from the middle of a solid box and leaves a thin outline.
    @param {number} x @param {number} y @param {number} w @param {number} h @param {number} r @param {number} k */
const hollow = (x, y, w, h, r, k) => {
  if (k < 0.02) return '';
  const [a, b] = [(w - 2 * THIN) * k, (h - 2 * THIN) * k];
  return slab(x + (w - a) / 2, y + (h - b) / 2, a, b, Math.max(0.9, r - THIN) * k);
};
/** @param {number} x @param {number} y @param {number} w @param {number} h @param {number} r @param {number} k */
const tile = (x, y, w, h, r, k) => slab(x, y, w, h, r) + hollow(x, y, w, h, r, k);
/** @param {number} x @param {number} y @param {number} w @param {number} h @param {number} k */
const bit = (x, y, w, h, k) => {
  const d = 0.45 * k;
  return slab(x + d, y + d, w - 2 * d, h - 2 * d, 1 - d);
};
/** @param {number} k */
const ring = k => disc(10) + disc(8 + (2 - THIN) * k);
/** @param {number} k */
const half = k => {
  const solid = 'M12 6a6 6 0 0 1 0 12z';
  if (k < 0.02) return solid;
  const R = 6 - THIN;
  const [x, y, r] = [14.6 + (THIN - 2.6) * k, Math.sqrt(R * R - THIN * THIN) * k, r3(R * k)];
  return `${solid}M${r3(x)} ${r3(12 - y)}A${r} ${r} 0 0 1 ${r3(x)} ${r3(12 + y)}z`;
};

/** Each tab's icon as filled paths, from full weight at 0 to a thin outline at 1. The outer edges stay still.
    At 0 it must draw the same as the icon in icon-set.js.
    @type {Record<string, (k: number) => ['i' | 'a', string][]>} */
export const PICK = {
  general: k => {
    const d = (2 - THIN) * k;
    return [
      ['a', slab(2, 3, 20, 8, 4) + slab(13, 5 - d, 7 + d, 4 + 2 * d, 2 + d) + hollow(2, 3, 11, 8, 4, k)],
      ['i', slab(2, 13, 20, 8, 4) + slab(4 - d, 15 - d, 16 + 2 * d, 4 + 2 * d, 2 + d)],
      ['i', bit(5, 16, 6, 2, k)],
    ];
  },
  appearance: k => [
    ['i', ring(k)],
    ['a', half(k)],
  ],
  dashboard: k => [
    ['i', tile(3, 5, 18, 6, 2, k)],
    ['i', tile(3, 13, 8, 6, 2, k)],
    ['a', tile(13, 13, 8, 6, 2, k)],
  ],
  about: k => [
    ['i', ring(k)],
    ['i', bit(11, 10, 2, 7, k)],
    ['i', bit(11, 7, 2, 2, k)],
  ],
};

/** @type {{ svg: SVGSVGElement, id: string } | null} */
let waiting = null;
/** @type {Map<SVGSVGElement, { settling: boolean, settle: () => void, stop: () => void }>} */
const picks = new Map();

let seq = 0;

/** @param {SVGSVGElement} svg @param {string} id @returns {boolean} */
export function inlineIcon(svg, id) {
  const sid = `sy-solid-${id}`;
  const uid = `${sid}-x${seq++}`;
  const { defs, sym } = symbol(id, ICONS[id], 'solid', false, 2, { motion: true });
  /* Mask and clip ids must be unique per copy. A repeated id paints every copy with the first one's mask. */
  const body = `<defs>${defs}</defs>${sym.replace(/^<symbol[^>]*>|<\/symbol>$/g, '')}`.split(sid).join(uid);
  const doc = parseMarkup(raw(`<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`), 'image/svg+xml');
  if (doc.querySelector('parsererror')) return false;
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.replaceChildren(...Array.from(doc.documentElement.childNodes, n => svg.ownerDocument.importNode(n, true)));
  return true;
}

/* Safari cannot animate `d` with CSS. Keep SMIL here. */
/** @param {Element} el @param {Morph} m @param {number} ms @param {string} spline
    @returns {{ finished: Promise<unknown>, cancel: () => void }} */
function morph(el, m, ms, spline) {
  const own = el.getAttribute('d') || '';
  const a = el.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'animate');
  const values = m.reverse ? [m.morph, own] : [own, m.morph];
  for (const [k, v] of Object.entries({
    attributeName: 'd',
    values: values.join(';'),
    dur: `${ms}ms`,
    begin: 'indefinite',
    fill: 'freeze',
    calcMode: 'spline',
    keyTimes: '0;1',
    keySplines: spline,
  }))
    a.setAttribute(k, v);
  el.append(a);
  /** @type {any} */ (a).beginElement();
  return { finished: new Promise(r => setTimeout(r, ms)), cancel: () => a.remove() };
}

/** @type {{ hover: MediaQueryList, reduce: MediaQueryList, resets: Map<SVGSVGElement, () => void> } | null} */
let media = null;
const env = () => {
  if (media) return media;
  const m = {
    hover: matchMedia('(hover: hover) and (pointer: fine)'),
    reduce: matchMedia('(prefers-reduced-motion: reduce)'),
    resets: new Map(),
  };
  m.reduce.addEventListener('change', () => {
    if (!m.reduce.matches) return;
    for (const run of picks.values()) run.stop();
    for (const [svg, reset] of m.resets) if (svg.isConnected) reset();
  });
  media = m;
  return m;
};
const canPlay = () => env().hover.matches && !env().reduce.matches;
/** @type {Set<Element>} */
const held = new Set();

/** Rests every icon inside `root` now and keeps them at rest until released.
    @param {Element} root @param {boolean} on */
export function holdIcons(root, on) {
  if (!on) {
    held.delete(root);
    playHeldPick(root);
    return;
  }
  held.add(root);
  for (const [svg, run] of picks) if (root.contains(svg)) run.settle();
  for (const [svg, reset] of media?.resets ?? []) if (root.contains(svg)) reset();
}

/** Plays the tab's pick motion. Under a held root it waits for `playHeldPick`.
    @param {SVGSVGElement} svg @param {string} id */
export function pickIcon(svg, id) {
  if ([...held].some(r => r.contains(svg))) waiting = { svg, id };
  else playPick(svg, id);
}

/** @param {Element} root */
export function playHeldPick(root) {
  if (!waiting || !root.contains(waiting.svg)) return;
  const { svg, id } = waiting;
  waiting = null;
  playPick(svg, id);
}

/** @param {SVGSVGElement} svg @param {string} id */
function playPick(svg, id) {
  const shapes = PICK[id];
  const own = picks.get(svg);
  if (own && !own.settling) return;
  own?.stop();
  for (const run of picks.values()) run.settle();
  if (!shapes || env().reduce.matches) return;
  env().resets.get(svg)?.();

  const make = tag => svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg', tag);
  const art = make('svg');
  art.setAttribute('viewBox', '0 0 24 24');
  art.setAttribute('data-pick', '');
  const paths = shapes(0).map(([role]) => {
    const p = make('path');
    p.setAttribute('class', `sy-${role}`);
    p.setAttribute('fill-rule', 'evenodd');
    return p;
  });
  art.append(...paths);
  const draw = at => shapes(at).forEach(([, d], i) => paths[i].setAttribute('d', d));

  let start = performance.now();
  let k = 0;
  let raf = 0;
  const run = {
    settling: false,
    settle() {
      if (run.settling) return;
      run.settling = true;
      start = performance.now();
    },
    stop() {
      cancelAnimationFrame(raf);
      picks.delete(svg);
      art.remove();
    },
  };
  const step = now => {
    const s = Math.max(0, now - start) / (run.settling ? SETTLE_MS : PICK_MS);
    if (s >= 1) {
      run.stop();
      return;
    }
    if (run.settling) draw(k * (1 - s) ** 3);
    else {
      k = impact(s);
      draw(k);
    }
    raf = requestAnimationFrame(step);
  };
  picks.set(svg, run);
  draw(0);
  svg.append(art);
  raf = requestAnimationFrame(step);
}

/** @param {SVGSVGElement} svg @param {string} id @param {Element} [trigger] */
export function animateIcon(svg, id, trigger = svg) {
  const m = MOTION[id];
  if (!m || !ICONS[id] || typeof svg.animate !== 'function' || !inlineIcon(svg, id)) return;
  for (const [part, [box, origin]] of Object.entries(m.origin || {})) {
    for (const el of svg.querySelectorAll(`[data-part="${part}"]`)) {
      const s = /** @type {SVGElement} */ (el).style;
      s.transformBox = box;
      s.transformOrigin = origin;
    }
  }
  const stilled = () => [...held].some(r => r.contains(svg));
  /** @type {Ctx | null} */
  let ctx = null;
  let want = false;
  let at = false;
  let busy = false;
  let epoch = 0;
  /** @type {{ finished: Promise<unknown>, cancel: () => void }[]} */
  let live = [];
  const settle = () => {
    for (const a of live) a.cancel();
    live = [];
  };
  const run = async () => {
    if (busy || want === at) return;
    const dir = want;
    if (!canPlay() || stilled() || (!dir && !live.length)) {
      settle();
      at = dir;
      return;
    }
    busy = true;
    const mine = epoch;
    if (!ctx) {
      const a = svg.querySelector('.sy-a');
      ctx = { accent: a ? getComputedStyle(a).fill : 'currentColor' };
    }
    const c = ctx;
    /** @type {{ finished: Promise<unknown>, cancel: () => void }[]} */
    const leg = [];
    for (const [part, frames, timing] of dir ? m.go : m.back) {
      const { spline = '', trail = false, ...t } = timing;
      for (const el of svg.querySelectorAll(`[data-part="${part}"]`)) {
        const a =
          'morph' in frames
            ? morph(el, /** @type {Morph} */ (frames), Number(t.duration), spline)
            : el.animate(/** @type {Keyframe[]} */ (typeof frames === 'function' ? frames(c) : frames), {
                ...t,
                fill: 'forwards',
              });
        live.push(a);
        if (!trail) leg.push(a);
      }
    }
    await Promise.all(leg.map(a => a.finished)).catch(() => {});
    if (mine !== epoch) return;
    if (!dir) {
      await Promise.all(live.map(a => a.finished)).catch(() => {});
      if (mine !== epoch) return;
      settle();
    }
    at = dir;
    busy = false;
    run();
  };
  const reset = () => {
    epoch++;
    busy = false;
    settle();
    at = want;
  };
  trigger.addEventListener('pointerenter', e => {
    if (/** @type {PointerEvent} */ (e).pointerType === 'touch' || !canPlay()) return;
    const { resets } = env();
    for (const old of resets.keys()) if (!old.isConnected) resets.delete(old);
    resets.set(svg, reset);
    want = true;
    run();
  });
  trigger.addEventListener('pointerleave', () => {
    want = false;
    run();
  });
}
