import { ensurePill, measurable, placePill } from '/js/moving-pill.js?v=afe204a3';

const NAVS = [
  { container: '.sb-nav', item: '.nl', holdInk: true },
  { container: '.mtabbar', item: '.mtab', holdInk: false },
];

/* Container → the item its pill is on, so a move is told from a reposition. */
const at = new WeakMap();
/* Container → the pending timer that lifts the ink hold. */
const timers = new WeakMap();
const GLIDE_MS = 320;

/** Places each nav's pill on its active item. Both navs are in the document at
    once and the one belonging to the other layout is hidden, so the hidden one
    is left alone rather than placed against a zero rect. */
export function syncGlideSelect(root = document, { snap = false } = {}) {
  for (const cfg of NAVS) {
    for (const container of root.querySelectorAll(cfg.container)) {
      if (!measurable(container)) continue;
      const active = container.querySelector(cfg.item + '.active');
      if (!active) continue;
      const was = at.get(container);
      /* The label ink is held only for a real move. On the first placement
         there is nothing to travel from, so the pill and the ink land together. */
      if (cfg.holdInk && !snap && was && was !== active) {
        container.classList.add('gs-moving');
        clearTimeout(timers.get(container));
        timers.set(
          container,
          setTimeout(() => container.classList.remove('gs-moving'), GLIDE_MS),
        );
      }
      const pill = ensurePill(container, 'gs-pill');
      if (snap) {
        clearTimeout(timers.get(container));
        container.classList.remove('gs-moving');
        pill.classList.add('mp-snap');
        requestAnimationFrame(() => requestAnimationFrame(() => pill.classList.remove('mp-snap')));
      }
      if (placePill(container, pill, active)) at.set(container, active);
    }
  }
}

/* Observe the navs, not the window. A nav gets its size after this runs. */
export function initGlideSelect(root = document) {
  const ro = new ResizeObserver(() => syncGlideSelect(root));
  for (const cfg of NAVS) for (const nav of root.querySelectorAll(cfg.container)) ro.observe(nav);
  syncGlideSelect(root);
}
