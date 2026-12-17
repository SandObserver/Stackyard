import { checkAuth, requireLogin } from '/js/admin-auth.js?v=aeafc75d';
import {
  editorDirty,
  initEditor,
  openEditor,
  openFolderPicker,
  placeEditTitle,
  wireListButtons,
} from '/js/admin-editor.js?v=0b31430f';
import { initList, render, wireFilter } from '/js/admin-list.js?v=5a0d0146';
import { initGeneralViews } from '/js/admin-general-views.js?v=f6c21056';
import { createListWrites } from '/js/admin-list-writes.js?v=69778cfa';
import { animateNavIcons, initNav } from '/js/admin-nav.js?v=ec6d6523';
import { createPageLoad } from '/js/admin-page-load.js?v=936dc8b8';
import { settingsDirty } from '/js/admin-settings.js?v=a4f159a0';
import { initSettingsControls } from '/js/admin-settings-controls.js?v=6d041321';
import { setReauthHandler } from '/js/admin-shared.js?v=882a781c';
import { wireTransfer } from '/js/admin-transfer.js?v=1c212206';
import { recoveryShown } from '/js/config-recovery.js?v=297fbede';
import { initFluidHover } from '/js/fluid-hover.js?v=69494d88';
import { syncGlideSelect } from '/js/glide-select.js?v=fcf546f8';
import { ensureSprite } from '/js/icon-set.js?v=2ca5a7da';
import { isMobileLayout, onLayoutChange } from '/js/layout.js?v=7d6c5dd2';
import { el } from '/js/utils.js?v=1e31d050';
import { initGlassControls } from '/js/glass-controls.js?v=a44ea9ae';

/** @type {any} */ (window).__bootStarted = true;

ensureSprite();
animateNavIcons();

/* A class rather than a bare media query. Some phones report a wider CSS
   viewport than they have. The rule lives in layout.js, shared with the
   dashboard, so the two screens cannot disagree about what mobile means. */
function _syncMobile(mobile) {
  document.documentElement.classList.toggle('is-mobile', mobile);
  placeEditTitle(mobile);
  syncGlideSelect();
}
initFluidHover();
initGlassControls();

const _mobileAtLoad = isMobileLayout();
_syncMobile(_mobileAtLoad);
onLayoutChange(_syncMobile, _mobileAtLoad);

const dashSaveEl = /** @type {HTMLButtonElement|null} */ (el('dash-save'));
const writes = createListWrites({ render, saveButton: dashSaveEl });
const page = createPageLoad({ writes });

initEditor({ saveOrRevert: writes.saveOrRevert });
wireFilter();
wireListButtons();

if (dashSaveEl) dashSaveEl.onclick = () => writes.save();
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

checkAuth(page.loadOrShowFailure).then(ok => {
  if (ok) return page.loadOrShowFailure();
  document.documentElement.classList.remove('lang-pending');
  document.body.classList.add('load-stopped');
});
