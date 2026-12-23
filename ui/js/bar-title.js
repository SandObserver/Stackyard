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
    const ends = [...hdr.children].filter(c => c !== span && c !== title && /** @type {HTMLElement} */ (c).offsetWidth);
    const lead = Math.max(bar.left, ...ends.map(c => c.getBoundingClientRect().right).filter(x => x < mid)) + 8;
    const trail = Math.min(bar.right, ...ends.map(c => c.getBoundingClientRect().left).filter(x => x > mid)) - 8;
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
