import { checkAuth, requireLogin } from '/js/admin-auth.js?v=d0780e16';
import {
  editorDirty,
  initEditor,
  openEditor,
  openFolderPicker,
  placeSectionTitles,
  wireListButtons,
} from '/js/admin-editor.js?v=16644a0f';
import { signInResult } from '/js/admin-error.js?v=85192c78';
import { initList, render, wireFilter } from '/js/admin-list.js?v=de8e642e';
import { initGeneralViews } from '/js/admin-general-views.js?v=087b4652';
import { createListWrites } from '/js/admin-list-writes.js?v=0777970e';
import { showConnectResult } from '/js/admin-login-service.js?v=3f632718';
import { animateNavIcons, initNav } from '/js/admin-nav.js?v=9db7d41d';
import { createPageLoad } from '/js/admin-page-load.js?v=21cebbd8';
import { settingsDirty } from '/js/admin-settings.js?v=16eaddea';
import { initSettingsControls } from '/js/admin-settings-controls.js?v=3c54d532';
import { setReauthHandler } from '/js/admin-shared.js?v=4e04ff27';
import { wireTransfer } from '/js/admin-transfer.js?v=3b17a09a';
import { recoveryShown } from '/js/config-recovery.js?v=2e93890d';
import { initFluidHover } from '/js/fluid-hover.js?v=69494d88';
import { syncGlideSelect } from '/js/glide-select.js?v=fcf546f8';
import { ensureSprite } from '/js/icon-set.js?v=2ca5a7da';
import { isMobileLayout, onLayoutChange } from '/js/layout.js?v=7d6c5dd2';
import { returnPath } from '/js/utils.js?v=2e77b757';
import { initGlassControls } from '/js/glass-controls.js?v=0b9b2c7a';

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
