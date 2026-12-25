import {
  applyMode,
  fadeTheme,
  followsSystem,
  prefersDark,
  readMode,
  resolveTheme,
  STYLE_KEY,
  THEME_KEY,
} from '/js/theme.js?v=6b659428';
import { rethemeTiles, within } from '/js/utils.js?v=2e77b757';

const PREPARE_MS = 400;

/** @param {{ refreshBadges: () => void, applyBg: () => unknown, retone: () => void,
      prepare: (theme: string) => Promise<void> }} deps */
export function wireThemeChanges({ refreshBadges, applyBg, retone, prepare }) {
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
  let change = 0;
  const onTheme = () => {
    const call = ++change;
    within(
      prepare(resolveTheme(readMode(), prefersDark())).catch(() => {}),
      PREPARE_MS,
    ).then(() => {
      if (call === change) fadeTheme(retheme);
    });
  };
  try {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (followsSystem(readMode())) onTheme();
    });
  } catch {}
  window.addEventListener('storage', e => {
    if (e.key === THEME_KEY || e.key === STYLE_KEY) onTheme();
  });
}
