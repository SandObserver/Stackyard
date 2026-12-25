import { watchDefaultWallpaper } from '/js/background.js?v=dfacc926';
import { firstViewWait } from '/js/background.js?v=dfacc926';
import { blockingScreenFor, showBlockingScreen } from '/js/config-recovery.js?v=f8a342c4';
import { createBadges } from '/js/dashboard-badges.js?v=530847ec';
import { createDesktopGrid } from '/js/dashboard-grid.js?v=cdd80f8b';
import { wirePageInput, wireTileSettle } from '/js/dashboard-input.js?v=bb65acb8';
import { createLayout } from '/js/dashboard-layout.js?v=2acf8ee7';
import { configChanged, withKnownSizes } from '/js/dashboard-logic.js?v=50623f7d';
import { createPager } from '/js/dashboard-pager.js?v=ff1d04c8';
import { createPolling } from '/js/dashboard-polling.js?v=fb99ef9d';
import { liftVeil, showApiDown } from '/js/dashboard-screens.js?v=a4a6e770';
import { showSetupPrompt } from '/js/dashboard-setup.js?v=105e4343';
import { wireThemeChanges } from '/js/dashboard-theme.js?v=6dce1acb';
import { createWallpaper } from '/js/dashboard-wallpaper.js?v=5573d1d7';
import { initFluidHover } from '/js/fluid-hover.js?v=69494d88';
import { currentLang, initI18n, isSupported } from '/js/i18n.js?v=b85e8a06';
import { loadLocalIcons } from '/js/icons.js?v=76c29d43';
import { sanitizeItemLinks } from '/js/link-url.js?v=0bffa1dd';
import { initSpotlight } from '/js/spotlight.js?v=a2a210fb';
import { initUI, mkFolderGlyph, openFolderDesktop, openFolderMobile } from '/js/ui.js?v=f4eb254e';
import { signInUrl, storeGet, storeSet, within } from '/js/utils.js?v=bc53c376';
import { startWakeLock } from '/js/wake-lock.js?v=64b5d3c4';
import { saveBootHint } from '/js/wallpaper-cache.js?v=fe279172';
import { WIDGET_COLS } from '/js/widget-types.js?v=8f176790';

export const LANG_STORE = 'dash_lang';

/** @param {import('/js/dashboard-state.js?v=41ad5eb2').DashboardState} dash */
export async function boot(dash) {
  const BOOT_TIMEOUT_MS = dash.bootTimeoutMs;
  /** @param {string} type */
  const linkFields = type => dash.widgetReg[type]?.fields;
  const badges = createBadges(dash);
  const pager = createPager(dash);
  const { goTo } = pager;
  dash.CB.goPage = n => goTo(n);
  dash.CB.page = () => dash.pg;
  const grid = createDesktopGrid({ dash, badges, goTo });
  const wallpaper = createWallpaper(dash);
  const { applyBg, retone, prepare } = wallpaper;
  const { BEL, breg, bunreg, bupd, refreshBadges, pollBadges, pollHealth } = badges;

  const settled = p =>
    p.then(
      v => ({ v }),
      e => ({ e }),
    );
  const early = /** @type {any} */ (window).__early;
  /** @type {any} */ (window).__early = null;
  const configReq = settled(
    early?.config ?? fetch('/api/config', { cache: 'no-store', signal: AbortSignal.timeout(BOOT_TIMEOUT_MS) }),
  );
  /** @param {Promise<Response>} [sent] */
  const loadWidgets = sent =>
    settled(
      (sent ?? fetch('/api/widgets', { cache: 'no-store' })).then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      }),
    );
  let widgetsReq = loadWidgets(early?.widgets);
  const iconsReq = loadLocalIcons();

  let authData = null;
  try {
    const authCheck = await (early?.auth ??
      fetch('/api/auth/check', {
        cache: 'no-store',
        signal: AbortSignal.timeout(BOOT_TIMEOUT_MS),
      }));
    if (authCheck.status === 401) {
      window.location.href = signInUrl();
      return;
    }
    authData = await authCheck.json();
    const screen = authCheck.ok ? null : blockingScreenFor(authData);
    if (screen) {
      await showBlockingScreen(screen);
      return;
    }
    if (authData.enabled && !authData.authenticated) {
      window.location.href = signInUrl();
      return;
    }
  } catch {}

  let apiFailed = false;
  /** @type {string | null} */
  let bootVersion = null;
  /** @type {Promise<unknown>|null} */
  let wallpaperShown = null;
  const showWallpaperOnce = () => (wallpaperShown ??= applyBg());
  try {
    const got = await configReq;
    if (got.e) throw got.e;
    const res = got.v;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    bootVersion = res.headers.get('X-Stackyard-Version');
    const c = await res.json();
    dash.items = withKnownSizes(c.items || [], WIDGET_COLS.desktop);
    dash.S = c.settings || {};
    dash.rev = c._rev ?? null;
    storeSet(LANG_STORE, await initI18n(dash.S.language || 'en'));
    saveBootHint({ lang: currentLang() });
    showWallpaperOnce();
  } catch (e) {
    console.error('[boot]', e);
    apiFailed = true;
  }

  await iconsReq;

  /* Without the list every widget renders as a blank frame. */
  if (!apiFailed && (await widgetsReq).e) widgetsReq = loadWidgets();
  if (!apiFailed && (await widgetsReq).e) {
    console.error('[boot]', (await widgetsReq).e);
    apiFailed = true;
  }

  if (apiFailed) {
    /* The failed fetch never loaded the catalog. Without this the error screen shows raw keys. */
    const lastLang = storeGet(LANG_STORE);
    await initI18n(isSupported(lastLang) ? lastLang : 'en');
    showApiDown();
    liftVeil();
    return;
  }

  if (authData && !authData.setupPrompted && !authData.passwordSet) {
    await showSetupPrompt(dash);
  }

  dash.widgetReg = Object.create(null);
  const wr = (await widgetsReq).v;
  for (const w of Array.isArray(wr?.widgets) ? wr.widgets : []) if (w && w.name) dash.widgetReg[w.name] = w;
  /* Saving rejects these, but a config written earlier still reaches here.
     See ui/js/link-url.js. */
  sanitizeItemLinks(dash.items, linkFields);

  const { items, S, CB, widgetReg } = dash;
  initUI({ items, S, CB, BEL, breg, bunreg, bupd, widgetReg });
  initFluidHover();
  initSpotlight({
    getItems: () => dash.items,
    isMob: () => dash.mob,
    typeToOpen: () => dash.S.typeToSearch !== false,
    CB,
    openFolderDesktop,
    openFolderMobile,
    folderGlyph: mkFolderGlyph,
  });

  const layout = createLayout({ dash, grid, pager, wallpaper });
  layout.buildLayout();

  if (dash.S.background?.type === 'unsplash') screen.orientation?.addEventListener('change', applyBg);

  watchDefaultWallpaper(applyBg);

  wirePageInput({ dash, goTo });

  showWallpaperOnce();

  wireThemeChanges({ refreshBadges, applyBg, retone, prepare });

  layout.watchLayoutChange();
  layout.watchSafeArea();
  layout.watchOrientation();
  layout.watchResize();

  /** @param {any} c a fetched config */
  const differs = c => {
    sanitizeItemLinks(c.items || [], linkFields);
    return configChanged({ items: dash.items, settings: dash.S, _rev: dash.rev }, c);
  };
  const polling = createPolling({ badges, differs, rev: () => dash.rev, version: bootVersion });

  wireTileSettle();
  polling.watchVisibility();
  polling.watchRestore(BOOT_TIMEOUT_MS);

  pollBadges();
  pollHealth();
  polling.startPolling();

  /* A settings change reloads the page, so this is read once. */
  if (dash.S.keepAwake === true) startWakeLock();

  await within(
    layout.firstBuild.then(() => wallpaperShown),
    firstViewWait(),
  );
  liftVeil();
}
