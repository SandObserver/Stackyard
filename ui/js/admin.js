import { checkAuth, requireLogin } from '/js/admin-auth.js?v=e20751c4';
import {
  editorDirty,
  initEditor,
  openEditor,
  openFolderPicker,
  placeSectionTitles,
  wireListButtons,
} from '/js/admin-editor.js?v=27defa45';
import { initList, render, wireFilter } from '/js/admin-list.js?v=bdef82bd';
import { initGeneralViews } from '/js/admin-general-views.js?v=bafe8def';
import { createListWrites } from '/js/admin-list-writes.js?v=e4d4d15c';
import { animateNavIcons, initNav } from '/js/admin-nav.js?v=37245601';
import { createPageLoad } from '/js/admin-page-load.js?v=e6aff5e7';
import { settingsDirty } from '/js/admin-settings.js?v=61b69ca1';
import { initSettingsControls } from '/js/admin-settings-controls.js?v=241ac198';
import { setReauthHandler } from '/js/admin-shared.js?v=9d1c6011';
import { wireTransfer } from '/js/admin-transfer.js?v=dca9a61a';
import { recoveryShown } from '/js/config-recovery.js?v=47701cfe';
import { initFluidHover } from '/js/fluid-hover.js?v=69494d88';
import { syncGlideSelect } from '/js/glide-select.js?v=fcf546f8';
import { ensureSprite } from '/js/icon-set.js?v=2ca5a7da';
import { isMobileLayout, onLayoutChange } from '/js/layout.js?v=7d6c5dd2';
import { returnPath } from '/js/utils.js?v=2e77b757';
import { initGlassControls } from '/js/glass-controls.js?v=df90bbc4';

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

function dropReturnTarget() {
  const url = new URL(location.href);
  url.searchParams.delete('next');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
}

checkAuth(returnTo ? () => location.replace(returnTo) : page.loadOrShowFailure).then(ok => {
  if (ok && returnTo) dropReturnTarget();
  if (ok) return page.loadOrShowFailure();
  document.documentElement.classList.remove('lang-pending');
  document.body.classList.add('load-stopped');
});
