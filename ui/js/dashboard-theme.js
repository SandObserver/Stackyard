import { applyMode, fadeTheme, followsSystem, readMode, STYLE_KEY, THEME_KEY } from '/js/theme.js?v=1ec0baee';
import { rethemeTiles } from '/js/utils.js?v=c0f05de0';

/** @param {{ refreshBadges: () => void, applyBg: () => unknown, retone: () => void }} deps */
export function wireThemeChanges({ refreshBadges, applyBg, retone }) {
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
    retone();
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
