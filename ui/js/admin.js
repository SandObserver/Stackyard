import { checkAuth, requireLogin } from '/js/admin-auth.js?v=1934a373';
import {
  editorDirty,
  initEditor,
  openEditor,
  openFolderPicker,
  placeEditTitle,
  wireListButtons,
} from '/js/admin-editor.js?v=903061dc';
import { initList, render, wireFilter } from '/js/admin-list.js?v=1b5b58bb';
import { initGeneralViews } from '/js/admin-general-views.js?v=805cfdc8';
import { createListWrites } from '/js/admin-list-writes.js?v=c70f0384';
import { animateNavIcons, initNav } from '/js/admin-nav.js?v=82114d35';
import { createPageLoad } from '/js/admin-page-load.js?v=be269e13';
import { settingsDirty } from '/js/admin-settings.js?v=44151cc8';
import { initSettingsControls } from '/js/admin-settings-controls.js?v=58f62435';
import { setReauthHandler } from '/js/admin-shared.js?v=5fb7b894';
import { wireTransfer } from '/js/admin-transfer.js?v=73e99660';
import { recoveryShown } from '/js/config-recovery.js?v=02d706f5';
import { initFluidHover } from '/js/fluid-hover.js?v=eb6cc81c';
import { syncGlideSelect } from '/js/glide-select.js?v=fcf546f8';
import { ensureSprite } from '/js/icon-set.js?v=2ca5a7da';
import { isMobileLayout, onLayoutChange } from '/js/layout.js?v=df2efedd';
import { el } from '/js/utils.js?v=d577b1b9';
import { initGlassControls } from '/js/glass-controls.js?v=eb1a04e5';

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
