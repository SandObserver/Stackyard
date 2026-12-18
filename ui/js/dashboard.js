import { LANG_STORE, boot } from '/js/dashboard-boot.js?v=00000000';
import { startGlass } from '/js/dashboard-glass.js?v=00000000';
import { showBuildFailed, liftVeil } from '/js/dashboard-screens.js?v=00000000';
import { createDashboardState } from '/js/dashboard-state.js?v=00000000';
import { initI18n, isSupported } from '/js/i18n.js?v=00000000';
import { ensureSprite } from '/js/icon-set.js?v=00000000';
import { isMobileLayout } from '/js/layout.js?v=00000000';
import { watchGlass, watchTransparency } from '/js/theme.js?v=00000000';
import { storeGet } from '/js/utils.js?v=00000000';

/** @type {any} */ (window).__bootStarted = true;

ensureSprite();

if (!('GestureEvent' in window)) {
  const viewport = document.querySelector('meta[name="viewport"]');
  if (viewport)
    viewport.setAttribute('content', `${viewport.getAttribute('content')},interactive-widget=resizes-content`);
}

const dash = createDashboardState({
  mob: isMobileLayout(true),
  /* Set by boot-hints.js. */
  bootTimeoutMs: /** @type {any} */ (window).__bootTimeoutMs,
});

watchTransparency();
watchGlass();
startGlass();
boot(dash).catch(async e => {
  console.error('[boot]', e);
  const lastLang = storeGet(LANG_STORE);
  await initI18n(isSupported(lastLang) ? lastLang : 'en').catch(() => {});
  showBuildFailed();
  liftVeil();
});
