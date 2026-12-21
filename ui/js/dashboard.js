import { LANG_STORE, boot } from '/js/dashboard-boot.js?v=5bffd78f';
import { startGlass } from '/js/dashboard-glass.js?v=1dc84538';
import { showBuildFailed, liftVeil } from '/js/dashboard-screens.js?v=a4a6e770';
import { createDashboardState } from '/js/dashboard-state.js?v=41ad5eb2';
import { initI18n, isSupported } from '/js/i18n.js?v=b85e8a06';
import { ensureSprite } from '/js/icon-set.js?v=2ca5a7da';
import { isMobileLayout } from '/js/layout.js?v=7d6c5dd2';
import { watchGlass, watchTransparency } from '/js/theme.js?v=6b659428';
import { storeGet } from '/js/utils.js?v=2e77b757';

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
