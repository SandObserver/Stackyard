import { applyMode, fadeTheme, followsSystem, readMode, STYLE_KEY, THEME_KEY } from '/js/theme.js?v=1ec0baee';
import { rethemeTiles } from '/js/utils.js?v=1ed8276e';

/** @param {{ refreshBadges: () => void, applyBg: () => unknown }} deps */
export function wireThemeChanges({ refreshBadges, applyBg }) {
  const rethemeFrames = () => {
    for (const frame of document.querySelectorAll('iframe')) {
      try {
        /** @type {any} */ (frame.contentWindow)?.__applyHostTheme?.();
      } catch {
        /* A cross-origin page keeps its own theme. */
      }
    }
  };
  new MutationObserver(() => {
    rethemeTiles();
    rethemeFrames();
  }).observe(document.documentElement, { attributeFilter: ['data-transparency'] });
  const retheme = () => {
    applyMode(readMode());
    rethemeTiles();
    rethemeFrames();
    refreshBadges();
    applyBg();
  };
  const onTheme = () => fadeTheme(retheme);
  try {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (followsSystem(readMode())) onTheme();
    });
  } catch {}
  window.addEventListener('storage', e => {
    if (e.key === THEME_KEY || e.key === STYLE_KEY) onTheme();
  });
}
