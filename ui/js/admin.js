import { checkAuth, requireLogin } from '/js/admin-auth.js?v=13195d98';
import {
  editorDirty,
  initEditor,
  openEditor,
  openFolderPicker,
  placeSectionTitles,
  restoreDashboardRoute,
  wireListButtons,
} from '/js/admin-editor.js?v=b9a1da1c';
import { signInResult } from '/js/admin-error.js?v=85192c78';
import { initGeneralViews } from '/js/admin-general-views.js?v=a941203f';
import { dashboardHash, initList, render, wireFilter } from '/js/admin-list.js?v=ece08c02';
import { createListWrites } from '/js/admin-list-writes.js?v=36a87154';
import { showConnectResult } from '/js/admin-login-service.js?v=b4c55502';
import { animateNavIcons, initNav, setSectionHash } from '/js/admin-nav.js?v=24265a8e';
import { createPageLoad } from '/js/admin-page-load.js?v=99ac1aff';
import { settingsDirty } from '/js/admin-settings.js?v=e36a0b50';
import { initSettingsControls } from '/js/admin-settings-controls.js?v=673bbb29';
import { setReauthHandler } from '/js/admin-shared.js?v=2f56ea8a';
import { wireTransfer } from '/js/admin-transfer.js?v=58f9e799';
import { watchDefaultWallpaper } from '/js/background.js?v=398c817c';
import { wireBarTitles } from '/js/bar-title.js?v=c54ec0ba';
import { recoveryShown } from '/js/config-recovery.js?v=2f479e71';
import { initFluidHover } from '/js/fluid-hover.js?v=69494d88';
import { initGlassControls } from '/js/glass-controls.js?v=57861360';
import { syncGlideSelect } from '/js/glide-select.js?v=fcf546f8';
import { ensureSprite } from '/js/icon-set.js?v=ce956ad9';
import { isMobileLayout, onLayoutChange } from '/js/layout.js?v=165f6c8c';
import { returnPath } from '/js/utils.js?v=0382af3e';

/** @type {any} */ (window).__bootStarted = true;

ensureSprite();
animateNavIcons();

/* A class rather than a bare media query. Some phones report a wider CSS
   viewport than they have. The rule lives in layout.js, shared with the
   dashboard, so the two screens cannot disagree about what mobile means. */
function _syncMobile(mobile) {
  document.documentElement.classList.toggle('is-mobile', mobile);
  placeSectionTitles(mobile);
  syncGlideSelect();
}
initFluidHover();
initGlassControls();
wireBarTitles();

const _mobileAtLoad = isMobileLayout();
_syncMobile(_mobileAtLoad);
onLayoutChange(_syncMobile, _mobileAtLoad);

const writes = createListWrites({ render });
const page = createPageLoad({ writes, restore: restoreDashboardRoute });

initEditor({ saveOrRevert: writes.saveOrRevert });
wireFilter();
wireListButtons();

addEventListener('beforeunload', e => {
  if (recoveryShown()) return;
  if (!settingsDirty() && !writes.unsaved() && !editorDirty()) return;
  e.preventDefault();
  e.returnValue = '';
});

wireTransfer({ restoreBackup: writes.restoreBackup, appendAndSave: writes.appendAndSave });

initList({ openModal: openEditor, openFolderPicker, save: writes.saveOrRevert });
setSectionHash('dashboard', () => dashboardHash());
initNav();
initGeneralViews();
initSettingsControls();

setReauthHandler(requireLogin);

screen.orientation?.addEventListener('change', page.applyBg);
watchDefaultWallpaper(page.applyBg);

const returnTo = returnPath(location.search, location.origin);

/** @param {string} key */
function dropFromAddress(key) {
  const url = new URL(location.href);
  if (!url.searchParams.has(key)) return;
  url.searchParams.delete(key);
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
}

const result = signInResult(location.search);
dropFromAddress('signin');

checkAuth(returnTo ? () => location.replace(returnTo) : page.loadOrShowFailure, result).then(async ok => {
  if (ok && returnTo) dropFromAddress('next');
  if (ok) {
    await page.loadOrShowFailure();
    if (result && !document.body.classList.contains('load-failed')) showConnectResult(result);
    return;
  }
  document.documentElement.classList.remove('lang-pending');
  document.body.classList.add('load-stopped');
});
