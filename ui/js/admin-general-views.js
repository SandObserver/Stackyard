import { syncLoginServiceRow } from '/js/admin-login-service.js?v=f7025050';
import { scrollSettingsTop } from '/js/admin-nav.js?v=29b35f6e';
import { fadeIn, pushViews, setRowRevealer, settlePush } from '/js/admin-shared.js?v=dc684768';
import { t } from '/js/i18n.js?v=b85e8a06';
import { el, inp, qa } from '/js/utils.js?v=2e77b757';

const STEP = 'sy-general';
/** @returns {string} */
const stepName = () => {
  const name = history.state?.[STEP];
  return typeof name === 'string' ? name : '';
};
const step = () => stepName() !== '';

let shown = 'main';
let keyboardPress = false;
let droppingStep = false;
/** @type {boolean|null} */
let backStill = null;

/** @param {string} name @returns {HTMLElement|null} */
const view = name => /** @type {HTMLElement|null} */ (document.querySelector(`[data-gen-view="${name}"]`));

export function syncConnectionRows() {
  const set = (id, on) => {
    const node = el(id);
    if (!node) return;
    node.textContent = t(on ? 'common.configured' : 'common.notSet');
    node.classList.toggle('is-ph', !on);
  };
  set('go-docker-v', !!inp('srv-socket')?.value?.trim());
  set('go-proxmox-v', !!inp('srv-pve-url')?.value?.trim());
  syncLoginServiceRow();
}

/** @param {string} name @param {{ push?: boolean, focus?: Element|null, still?: boolean }} [opts] */
function showView(name, { push = false, focus = null, still = keyboardPress } = {}) {
  const next = view(name);
  if (!next) return;
  const slide = !still && document.documentElement.classList.contains('is-mobile');
  if (!slide) settlePush();
  const from = shown;
  shown = name;
  if (slide && from !== name) pushViews(view(from), next, { back: name === 'main', top: true });
  for (const v of qa('[data-gen-view]')) v.classList.toggle('d-none', v !== next);
  const save = el('srv-save');
  const slot = next.querySelector('.sec-hdr-actions');
  if (save && slot && save.parentElement !== slot) slot.append(save);
  if (name === 'main') syncConnectionRows();
  if (push && !step()) history.pushState({ [STEP]: name }, '');
  if (from === name) return;
  if (!slide) {
    scrollSettingsTop();
    if (!still) fadeIn(next);
  }
  const target =
    focus ?? (name === 'main' ? document.querySelector(`[data-gen-open="${from}"]`) : next.querySelector('.sec-title'));
  /** @type {HTMLElement|null} */ (target)?.focus({ preventScroll: true });
}

/** @param {string} name */
const openView = name => showView(name, { push: true });

function closeView() {
  if (shown === 'main') return;
  if (step()) {
    backStill = keyboardPress;
    history.back();
  } else showView('main');
}

/** @param {Element|null} row */
function revealGeneralRow(row) {
  const name = /** @type {HTMLElement|null} */ (row?.closest('[data-gen-view]'))?.dataset.genView;
  if (name && name !== shown) {
    if (name === 'main') resetView();
    else showView(name, { push: true });
  }
}

function resetView() {
  if (shown === 'main') return;
  settlePush();
  if (step()) {
    droppingStep = true;
    history.back();
  }
  shown = 'main';
  for (const v of qa('[data-gen-view]')) v.classList.toggle('d-none', v.dataset.genView !== 'main');
  const save = el('srv-save');
  const slot = view('main')?.querySelector('.sec-hdr-actions');
  if (save && slot && save.parentElement !== slot) slot.append(save);
  syncConnectionRows();
}

export function initGeneralViews() {
  if (step()) history.replaceState(null, '');
  setRowRevealer(revealGeneralRow);
  document.addEventListener(
    'click',
    e => {
      keyboardPress = e.detail === 0;
    },
    true,
  );
  for (const b of qa('[data-gen-open]')) b.addEventListener('click', () => openView(b.dataset.genOpen || ''));
  for (const b of qa('[data-gen-back]')) b.addEventListener('click', closeView);
  for (const l of qa('.nl[data-sec], .mtab[data-sec]')) l.addEventListener('click', resetView);
  addEventListener('popstate', e => {
    const still =
      /** @type {PopStateEvent & { hasUAVisualTransition?: boolean }} */ (e).hasUAVisualTransition === true ||
      backStill === true;
    backStill = null;
    if (droppingStep) {
      droppingStep = false;
      return;
    }
    const want = stepName() || 'main';
    if (want !== shown) showView(want, { still });
  });
}
