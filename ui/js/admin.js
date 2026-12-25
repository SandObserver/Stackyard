import { checkAuth, requireLogin } from '/js/admin-auth.js?v=678c4978';
import {
  editorDirty,
  initEditor,
  openEditor,
  openFolderPicker,
  placeSectionTitles,
  wireListButtons,
} from '/js/admin-editor.js?v=dc43cd2b';
import { signInResult } from '/js/admin-error.js?v=85192c78';
import { initGeneralViews } from '/js/admin-general-views.js?v=8f60286f';
import { initList, render, wireFilter } from '/js/admin-list.js?v=95152e90';
import { createListWrites } from '/js/admin-list-writes.js?v=6d3c7aa0';
import { showConnectResult } from '/js/admin-login-service.js?v=1f3e12d6';
import { animateNavIcons, initNav } from '/js/admin-nav.js?v=ef9987b0';
import { createPageLoad } from '/js/admin-page-load.js?v=373e4125';
import { settingsDirty } from '/js/admin-settings.js?v=2d08b0a4';
import { initSettingsControls } from '/js/admin-settings-controls.js?v=db0b632a';
import { setReauthHandler } from '/js/admin-shared.js?v=b1b80239';
import { wireTransfer } from '/js/admin-transfer.js?v=8880353b';
import { watchDefaultWallpaper } from '/js/background.js?v=dfacc926';
import { wireBarTitles } from '/js/bar-title.js?v=c597afa8';
import { recoveryShown } from '/js/config-recovery.js?v=f8a342c4';
import { initFluidHover } from '/js/fluid-hover.js?v=69494d88';
import { initGlassControls } from '/js/glass-controls.js?v=24abd196';
import { syncGlideSelect } from '/js/glide-select.js?v=fcf546f8';
import { ensureSprite } from '/js/icon-set.js?v=d884fa54';
import { isMobileLayout, onLayoutChange } from '/js/layout.js?v=165f6c8c';
import { returnPath } from '/js/utils.js?v=bc53c376';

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
const page = createPageLoad({ writes });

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
