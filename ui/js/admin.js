import { checkAuth, requireLogin } from '/js/admin-auth.js?v=1886d034';
import {
  editorDirty,
  initEditor,
  openEditor,
  openFolderPicker,
  placeEditTitle,
  wireListButtons,
} from '/js/admin-editor.js?v=f187fc1c';
import { initList, render, wireFilter } from '/js/admin-list.js?v=8942fcc7';
import { initGeneralViews } from '/js/admin-general-views.js?v=bc10803d';
import { createListWrites } from '/js/admin-list-writes.js?v=65bd0845';
import { animateNavIcons, initNav } from '/js/admin-nav.js?v=684a04d0';
import { createPageLoad } from '/js/admin-page-load.js?v=5da5a8a4';
import { settingsDirty } from '/js/admin-settings.js?v=874a9d98';
import { initSettingsControls } from '/js/admin-settings-controls.js?v=e661a508';
import { setReauthHandler } from '/js/admin-shared.js?v=87ced293';
import { wireTransfer } from '/js/admin-transfer.js?v=fc7e46fb';
import { recoveryShown } from '/js/config-recovery.js?v=2654c44b';
import { initFluidHover } from '/js/fluid-hover.js?v=eb6cc81c';
import { syncGlideSelect } from '/js/glide-select.js?v=0c57b286';
import { ensureSprite } from '/js/icon-set.js?v=6f7482eb';
import { isMobileLayout, onLayoutChange } from '/js/layout.js?v=6680c0bf';
import { el } from '/js/utils.js?v=8519337a';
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
