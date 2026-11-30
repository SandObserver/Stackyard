import { checkAuth, requireLogin } from '/js/admin-auth.js?v=1df918bd';
import {
  editorDirty,
  initEditor,
  openEditor,
  openFolderPicker,
  placeEditTitle,
  wireListButtons,
} from '/js/admin-editor.js?v=f1a69743';
import { initList, render, wireFilter } from '/js/admin-list.js?v=16cd15f6';
import { createListWrites } from '/js/admin-list-writes.js?v=877e481d';
import { animateNavIcons, initNav } from '/js/admin-nav.js?v=025d2885';
import { createPageLoad } from '/js/admin-page-load.js?v=0beb932c';
import { settingsDirty } from '/js/admin-settings.js?v=aec91e91';
import { initSettingsControls } from '/js/admin-settings-controls.js?v=35d94bdf';
import { setReauthHandler } from '/js/admin-shared.js?v=67ca38c1';
import { wireTransfer } from '/js/admin-transfer.js?v=b2947c4c';
import { recoveryShown } from '/js/config-recovery.js?v=89961a65';
import { initFluidHover } from '/js/fluid-hover.js?v=eb6cc81c';
import { syncGlideSelect } from '/js/glide-select.js?v=0c57b286';
import { ensureSprite } from '/js/icon-set.js?v=da154c4a';
import { isMobileLayout, onLayoutChange } from '/js/layout.js?v=6680c0bf';
import { el } from '/js/utils.js?v=a7d368f1';
import { initGlassControls } from '/js/glass-controls.js?v=3c03b969';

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
initSettingsControls();

setReauthHandler(requireLogin);

screen.orientation?.addEventListener('change', page.applyBg);

checkAuth(page.loadOrShowFailure).then(ok => {
  if (ok) return page.loadOrShowFailure();
  document.documentElement.classList.remove('lang-pending');
  document.body.classList.add('load-stopped');
});
