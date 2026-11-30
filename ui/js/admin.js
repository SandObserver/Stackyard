import { checkAuth, requireLogin } from '/js/admin-auth.js?v=591bafc1';
import { editorDirty, initEditor, openEditor, openFolderPicker, wireListButtons } from '/js/admin-editor.js?v=bef9641a';
import { initList, render, wireFilter } from '/js/admin-list.js?v=3cdfe42f';
import { createListWrites } from '/js/admin-list-writes.js?v=8d96088a';
import { animateNavIcons, initNav } from '/js/admin-nav.js?v=5c84c074';
import { createPageLoad } from '/js/admin-page-load.js?v=009b8314';
import { settingsDirty } from '/js/admin-settings.js?v=af10d6d2';
import { initSettingsControls } from '/js/admin-settings-controls.js?v=f9db2566';
import { setReauthHandler } from '/js/admin-shared.js?v=4928bf11';
import { wireTransfer } from '/js/admin-transfer.js?v=fc53c8e4';
import { recoveryShown } from '/js/config-recovery.js?v=3c32872a';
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
