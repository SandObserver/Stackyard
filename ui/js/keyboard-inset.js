// @ts-check

/** Keeps a fixed overlay inside the part of the page the iOS keyboard leaves
    visible. Writes --kb-top and --kb-bottom on `el` until the returned stop runs.
    Both edges are needed. The height alone leaves the overlay's top off screen.

    @param {HTMLElement} el @returns {() => void} */
export function trackKeyboard(el) {
  const vv = globalThis.visualViewport;
  if (!vv || typeof matchMedia !== 'function' || !matchMedia('(pointer:coarse)').matches) return () => {};
  let frame = 0;
  const apply = () => {
    frame = 0;
    const top = Math.max(0, Math.round(vv.offsetTop));
    const bottom = Math.max(0, Math.round(innerHeight - vv.height - top));
    el.style.setProperty('--kb-top', `${top}px`);
    el.style.setProperty('--kb-bottom', `${bottom}px`);
  };
  const queue = () => {
    if (!frame) frame = requestAnimationFrame(apply);
  };
  vv.addEventListener('resize', queue);
  vv.addEventListener('scroll', queue);
  apply();
  return () => {
    cancelAnimationFrame(frame);
    vv.removeEventListener('resize', queue);
    vv.removeEventListener('scroll', queue);
    el.style.removeProperty('--kb-top');
    el.style.removeProperty('--kb-bottom');
  };
}
