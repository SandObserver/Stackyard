import { adminHash, parseAdminHash } from '/js/admin-logic.js?v=8287b2ed';
import { syncLoginServiceRow } from '/js/admin-login-service.js?v=31ab6a60';
import { scrollSettingsTop } from '/js/admin-nav.js?v=94e08e2e';
import { fadeIn, pushViews, setRowRevealer, settlePush } from '/js/admin-shared.js?v=45f35325';
import { t } from '/js/i18n.js?v=6224d6b3';
import { el, inp, qa } from '/js/utils.js?v=0382af3e';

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
/** @param {string} name @returns {string} */
const parentOf = name => view(name)?.dataset.genParent || 'main';
/** @param {string} name @returns {number} how many pages below General */
const depth = name => (name === 'main' || !view(name) ? 0 : 1 + depth(parentOf(name)));
/** @param {string} upper @param {string} name whether `upper` is a page above `name` */
const isAbove = (upper, name) => name !== 'main' && (parentOf(name) === upper || isAbove(upper, parentOf(name)));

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

/** @param {string} name */
const viewHash = name => (name === 'main' ? '#general' : adminHash('general', [name]));

/** @param {string} name @param {{ push?: boolean, focus?: Element|null, still?: boolean, quiet?: boolean }} [opts] */
function showView(name, { push = false, focus = null, still = keyboardPress, quiet = false } = {}) {
  const next = view(name);
  if (!next) return;
  const slide = !still && document.documentElement.classList.contains('is-mobile');
  if (!slide) settlePush();
  const from = shown;
  shown = name;
  const back = isAbove(name, from);
  if (slide && from !== name) pushViews(view(from), next, { back, top: true });
  for (const v of qa('[data-gen-view]')) v.classList.toggle('d-none', v !== next);
  const save = el('srv-save');
  const slot = next.querySelector('.sec-hdr-actions');
  if (save && slot && save.parentElement !== slot) slot.append(save);
  if (name === 'main') syncConnectionRows();
  if (push && stepName() !== name) {
    if (!step() && location.hash !== '#general') history.replaceState(null, '', '#general');
    history.pushState({ [STEP]: name }, '', viewHash(name));
  } else if (!step() && parseAdminHash(location.hash).section === 'general' && location.hash !== viewHash(name))
    history.replaceState(null, '', viewHash(name));
  if (from === name || quiet) return;
  if (!slide) {
    scrollSettingsTop();
    if (!still) fadeIn(next);
  }
  const target = focus ?? (back ? next.querySelector(`[data-gen-open="${from}"]`) : next.querySelector('.sec-title'));
  /** @type {HTMLElement|null} */ (target)?.focus({ preventScroll: true });
}

/** @param {string} name */
const openView = name => showView(name, { push: true });

function closeView() {
  if (shown === 'main') return;
  if (step()) {
    backStill = keyboardPress;
    history.back();
  } else showView(parentOf(shown));
}

/** @param {Element|null} row */
function revealGeneralRow(row) {
  const name = /** @type {HTMLElement|null} */ (row?.closest('[data-gen-view]'))?.dataset.genView;
  if (name && name !== shown) {
    if (name === 'main') resetView();
    else {
      if (parentOf(name) !== 'main' && shown !== parentOf(name)) showView(parentOf(name), { push: true, still: true });
      showView(name, { push: true });
    }
  }
}

function resetView() {
  if (shown === 'main') return;
  settlePush();
  if (step()) {
    droppingStep = true;
    history.go(-Math.max(1, depth(stepName())));
  }
  shown = 'main';
  for (const v of qa('[data-gen-view]')) v.classList.toggle('d-none', v.dataset.genView !== 'main');
  const save = el('srv-save');
  const slot = view('main')?.querySelector('.sec-hdr-actions');
  if (save && slot && save.parentElement !== slot) slot.append(save);
  syncConnectionRows();
}

/** Open the page the address names. A reload keeps its Back step; a copied
    link gets one for each page above it. */
function restoreView() {
  const route = parseAdminHash(location.hash);
  if (route.section !== 'general') {
    if (step()) history.replaceState(null, '');
    return;
  }
  const name = route.path[0] ?? '';
  const known = name !== '' && name !== 'main' && !!view(name);
  if (known && step() && stepName() === name) {
    showView(name, { still: true, quiet: true });
    return;
  }
  history.replaceState(null, '', '#general');
  if (!known) return;
  const chain = [];
  for (let n = name; n !== 'main'; n = parentOf(n)) chain.unshift(n);
  for (const n of chain) showView(n, { push: true, still: true, quiet: true });
}

export function initGeneralViews() {
  restoreView();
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
    const route = parseAdminHash(location.hash);
    if (!step() && route.section === 'general' && route.path.length) {
      restoreView();
      if (step()) return;
    }
    const want = stepName() || 'main';
    if (want !== shown) showView(want, { still });
  });
}
