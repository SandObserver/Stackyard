import { checkAuth, requireLogin } from '/js/admin-auth.js?v=5a440932';
import {
  editorDirty,
  initEditor,
  openEditor,
  openFolderPicker,
  placeEditTitle,
  wireListButtons,
} from '/js/admin-editor.js?v=25bde00f';
import { initList, render, wireFilter } from '/js/admin-list.js?v=2581911b';
import { initGeneralViews } from '/js/admin-general-views.js?v=f323ba45';
import { createListWrites } from '/js/admin-list-writes.js?v=6a4b729d';
import { animateNavIcons, initNav } from '/js/admin-nav.js?v=b0ea62e2';
import { createPageLoad } from '/js/admin-page-load.js?v=4755f92f';
import { settingsDirty } from '/js/admin-settings.js?v=75fa5db8';
import { initSettingsControls } from '/js/admin-settings-controls.js?v=3c7788fc';
import { setReauthHandler } from '/js/admin-shared.js?v=d7bbe063';
import { wireTransfer } from '/js/admin-transfer.js?v=8c4ad64a';
import { recoveryShown } from '/js/config-recovery.js?v=9b0fd0c7';
import { initFluidHover } from '/js/fluid-hover.js?v=eb6cc81c';
import { syncGlideSelect } from '/js/glide-select.js?v=0c57b286';
import { ensureSprite } from '/js/icon-set.js?v=2ca5a7da';
import { isMobileLayout, onLayoutChange } from '/js/layout.js?v=df2efedd';
import { el } from '/js/utils.js?v=d577b1b9';
import { initGlassControls } from '/js/glass-controls.js?v=d4d54755';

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
