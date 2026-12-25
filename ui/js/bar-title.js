// @ts-check

/** @type {WeakMap<HTMLElement, HTMLElement>} */
const SMALL = new WeakMap();
let frame = 0;

/** @param {HTMLElement} hdr */
function smallTitle(hdr) {
  let span = SMALL.get(hdr);
  if (!span) {
    span = document.createElement('span');
    span.className = 'bar-title';
    span.setAttribute('aria-hidden', 'true');
    hdr.append(span);
    SMALL.set(hdr, span);
  }
  return span;
}

/** @param {number} mid @param {number} lead @param {number} trail @param {number} width */
export const titleCentre = (mid, lead, trail, width) =>
  width >= trail - lead ? (lead + trail) / 2 : Math.min(Math.max(mid, lead + width / 2), trail - width / 2);

/** @param {{ left: number, right: number }} bar @param {number} mid
    @param {{ left: number, right: number }[]} ends */
export const titleRoom = (bar, mid, ends) => ({
  lead: Math.max(bar.left, ...ends.filter(r => (r.left + r.right) / 2 < mid).map(r => r.right)) + 8,
  trail: Math.min(bar.right, ...ends.filter(r => (r.left + r.right) / 2 >= mid).map(r => r.left)) - 8,
});

/** @param {HTMLElement} hdr */
function sync(hdr) {
  const title = hdr.nextElementSibling;
  if (!(title instanceof HTMLElement) || !title.classList.contains('sec-title')) {
    hdr.classList.remove('titled');
    return;
  }
  const bar = hdr.getBoundingClientRect();
  const fade = Number.parseFloat(getComputedStyle(hdr).paddingBottom) / 2;
  const under = title.getBoundingClientRect().bottom < bar.bottom - fade;
  if (under) {
    const span = smallTitle(hdr);
    if (span.textContent !== title.textContent) span.textContent = title.textContent;
    const mid = bar.left + bar.width / 2;
    const ends = [...hdr.children]
      .filter(c => c !== span && c !== title && /** @type {HTMLElement} */ (c).offsetWidth)
      .map(c => c.getBoundingClientRect());
    const { lead, trail } = titleRoom(bar, mid, ends);
    span.style.maxWidth = 'none';
    const width = span.offsetWidth;
    const centre = titleCentre(mid, lead, trail, width);
    span.style.left = `${centre - bar.left}px`;
    span.style.maxWidth = `${Math.max(0, trail - lead)}px`;
  }
  hdr.classList.toggle('titled', under);
}

function update() {
  frame = 0;
  if (!document.documentElement.classList.contains('is-mobile')) return;
  for (const hdr of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.sec:not([hidden]) .sec-hdr'))) {
    if (hdr.offsetParent) sync(hdr);
  }
}

const queue = () => {
  if (!frame) frame = requestAnimationFrame(update);
};

export function wireBarTitles() {
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  new MutationObserver(queue).observe(document.body, {
    attributes: true,
    attributeFilter: ['hidden', 'class'],
    subtree: true,
  });
  queue();
}
