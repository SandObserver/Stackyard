import { checkAuth, requireLogin } from '/js/admin-auth.js?v=110b23ff';
import {
  editorDirty,
  initEditor,
  openEditor,
  openFolderPicker,
  placeEditTitle,
  wireListButtons,
} from '/js/admin-editor.js?v=3bc93675';
import { initList, render, wireFilter } from '/js/admin-list.js?v=f8373ac3';
import { initGeneralViews } from '/js/admin-general-views.js?v=a751bae3';
import { createListWrites } from '/js/admin-list-writes.js?v=e83241ab';
import { animateNavIcons, initNav } from '/js/admin-nav.js?v=7c8f47bb';
import { createPageLoad } from '/js/admin-page-load.js?v=aee69c16';
import { settingsDirty } from '/js/admin-settings.js?v=095c1344';
import { initSettingsControls } from '/js/admin-settings-controls.js?v=4956a6ae';
import { setReauthHandler } from '/js/admin-shared.js?v=298cea30';
import { wireTransfer } from '/js/admin-transfer.js?v=3ec71135';
import { recoveryShown } from '/js/config-recovery.js?v=7f88ee77';
import { initFluidHover } from '/js/fluid-hover.js?v=eb6cc81c';
import { syncGlideSelect } from '/js/glide-select.js?v=0c57b286';
import { ensureSprite } from '/js/icon-set.js?v=6f7482eb';
import { isMobileLayout, onLayoutChange } from '/js/layout.js?v=6680c0bf';
import { el } from '/js/utils.js?v=c0f05de0';
import { initGlassControls } from '/js/glass-controls.js?v=3f763b45';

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
