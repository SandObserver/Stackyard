import { loginServiceAdvice, passwordRefusalKey } from '/js/admin-error.js?v=85192c78';
import {
  announce,
  apiGet,
  apiPost,
  busyPress,
  errorAction,
  errorText,
  fadeIn,
  hideToast,
  initInlineEdit,
  openGeneralAt,
  reveal,
  toast,
} from '/js/admin-shared.js?v=779af5b8';
import { clockDateWithYear } from '/js/clock-date.js?v=e9eb38ad';
import { formatNumber } from '/js/format-number.js?v=263fa390';
import { currentLang, t } from '/js/i18n.js?v=b85e8a06';
import { confirmText, openModal, promptModal, slideBlock, uniqueId } from '/js/modal.js?v=ff4836c0';
import {
  el,
  inp,
  isolate,
  plainInput,
  setLiveText,
  setUserLine,
  setUserText,
  storeGet,
  storeSet,
} from '/js/utils.js?v=2e77b757';

const CALLBACK_PATH = '/api/auth/oidc/callback';

/** @typedef {{ id: string, label: string, connectedAt: number }} Account */
/** @type {{ configured: boolean, name?: string, address?: string, clientId?: string, callback?: string, accounts: Account[] }} */
let saved = { configured: false, accounts: [] };
let loaded = false;
let baseline = '';
/** @type {string|null} */
let stepsFor = '';
/** @type {() => boolean} */
let unsaved = () => false;

const SETUP_DONE = 'sy-ls-setup-done';
let setupDone = storeGet(SETUP_DONE) === '1';
/** @param {boolean} done */
function markSetup(done) {
  setupDone = done;
  storeSet(SETUP_DONE, done ? '1' : '');
}
const settingUp = () => !saved.configured || (window.isSecureContext && !saved.accounts.length && !setupDone);

const typedName = () => inp('ls-name')?.value?.trim() || '';
export const loginServiceConfigured = () => saved.configured;
export const hasConnectedAccounts = () => saved.accounts.length > 0;
const changed = () => loaded && saved.configured && typedName() !== baseline;

export const loginServiceEdit = () => (changed() ? typedName() : null);

const hostOf = address => URL.parse(address || '')?.host || '';
const defaultName = address => URL.parse(address || '')?.hostname || '';
const buttonName = (name = typedName()) => name || defaultName(saved.address);
const callbackHere = () => location.origin + CALLBACK_PATH;

/** @param {HTMLElement} node */
function breakAddress(node) {
  const parts = (node.textContent || '').split(/(?<=[/.@?&])(?![/.])|(?=:\d)/);
  node.replaceChildren(...parts.flatMap((part, i) => (i ? [document.createElement('wbr'), part] : [part])));
}

/** @param {HTMLElement|null} node @param {string} value */
function showAddress(node, value) {
  if (!node) return;
  setUserLine(node, value, true);
  breakAddress(node);
}

/** @param {Element} node @param {string} name */
function showName(node, name) {
  setUserText(node, buttonName(name));
  node.classList.toggle('is-ph', !name);
}

function showNameTip() {
  const tip = el('ls-name-tip');
  if (tip) tip.textContent = t('general.lsNameTip', { name: isolate(buttonName()) });
}

/** @param {typeof saved} service */
function show(service) {
  saved = service;
  const name = inp('ls-name');
  if (name) name.value = service.name && service.name !== defaultName(service.address) ? service.name : '';
  baseline = typedName();
  const nameValue = el('ie-ls-name-v');
  if (nameValue) showName(nameValue, baseline);
  if (!service.configured) markSetup(false);
  else if (service.accounts.length) markSetup(true);
  showPage();
  if (service.configured) {
    showAddress(el('ls-callback-v'), service.callback || '');
    showAddress(el('ls-address-v'), service.address || '');
    showAddress(el('ls-client-v'), service.clientId || '');
    const details = el('go-ls-details-v');
    if (details) setUserText(details, hostOf(service.address));
  }
  showNameTip();
  syncLoginServiceRow();
  showAccounts();
}

function showPage() {
  const steps = settingUp();
  el('ls-steps')?.toggleAttribute('hidden', !steps);
  el('ls-summary')?.toggleAttribute('hidden', steps);
  const { configured, address, clientId } = saved;
  const now = steps ? JSON.stringify([configured, address, clientId, currentLang()]) : '';
  if (now === stepsFor) return;
  stepsFor = now;
  buildSteps(steps);
}

export function syncLoginServiceRow() {
  const row = el('go-ls-v');
  if (!row || !loaded) return;
  setUserText(row, saved.configured ? buttonName() : t('common.notSet'));
  row.classList.toggle('is-ph', !saved.configured);
}

/** @param {'loading' | 'failed' | 'loaded'} state */
function showLoadState(state) {
  loaded = state === 'loaded';
  const load = el('ls-load');
  const retry = el('ls-retry');
  if (load) load.hidden = loaded;
  if (retry) retry.hidden = state !== 'failed';
  if (loaded) return;
  for (const id of ['ls-steps', 'ls-summary']) el(id)?.toggleAttribute('hidden', true);
  const text = state === 'failed' ? t('general.lsLoadFailed') : t('widget.loading');
  for (const id of ['ls-load-status', 'go-ls-v']) {
    const node = el(id);
    if (node) node.textContent = text;
  }
}

const connectedOn = account => clockDateWithYear(currentLang())(new Date(account.connectedAt));

/** @param {Account} account */
function accountRow(account) {
  const row = document.createElement('div');
  row.className = 'row';
  row.setAttribute('role', 'listitem');
  const text = document.createElement('div');
  text.className = 'rl ls-account';
  const name = document.createElement('span');
  name.id = `ls-account-${account.id}`;
  breakAddress(/** @type {HTMLElement} */ (setUserText(name, account.label).firstElementChild));
  const when = document.createElement('span');
  when.id = `ls-when-${account.id}`;
  when.className = 'ls-when';
  when.textContent = t('general.lsConnectedOn', { date: connectedOn(account) });
  text.append(name, when);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'row-btn ls-rm';
  remove.id = `ls-remove-${account.id}`;
  remove.textContent = t('common.remove');
  remove.setAttribute('aria-labelledby', `${remove.id} ${name.id}`);
  remove.setAttribute('aria-describedby', when.id);
  remove.addEventListener('click', () => removeAccount(account, remove));
  row.append(text, remove);
  return row;
}

function showAccounts() {
  const list = el('ls-accounts');
  if (!list) return;
  list.replaceChildren(...saved.accounts.map(accountRow));
  list.hidden = !saved.accounts.length;
  const label = el('ls-connect-l');
  if (label) label.textContent = t(saved.accounts.length ? 'general.lsConnectMore' : 'general.lsConnectFirst');
}

export async function loadLoginService() {
  if (!loaded) showLoadState('loading');
  let service;
  try {
    service = await apiGet('/api/auth/oidc');
  } catch {
    if (!loaded) showLoadState('failed');
    return;
  }
  const typing = changed() ? typedName() : null;
  if (!loaded) showLoadState('loaded');
  show(service);
  if (typing === null) return;
  const name = inp('ls-name');
  if (name) name.value = typing;
  const nameValue = el('ie-ls-name-v');
  if (nameValue) showName(nameValue, typing);
  showNameTip();
  syncLoginServiceRow();
}

const focusTitle = () =>
  /** @type {HTMLElement|null} */ (document.querySelector('#gen-login-service .sec-title'))?.focus();

async function retryLoad() {
  await loadLoginService();
  const at = document.activeElement;
  if (loaded && (!at || at === document.body || el('ls-load')?.contains(at))) focusTitle();
}

/** @param {string} [currentPassword] @returns {Promise<boolean>} whether it was written */
export async function writeLoginService(currentPassword) {
  if (!changed()) return false;
  const { address, clientId, callback } = saved;
  try {
    show(await apiPost('/api/auth/oidc', { name: typedName(), address, clientId, callback, currentPassword }));
  } catch (e) {
    if (/** @type {any} */ (e)?.code === 'invalid.oidc-secret') Object.assign(e, { code: 'invalid.oidc-changed' });
    throw e;
  }
  return true;
}

async function removeService() {
  hideToast();
  /** @type {unknown} */
  let failure = null;
  const answer = await promptModal({
    title: t('confirm.removeLoginServiceTitle'),
    text: t('confirm.removeLoginService'),
    label: t('general.currentPassword'),
    password: true,
    destructive: true,
    confirmLabel: t('common.remove'),
    cancelLabel: t('common.cancel'),
    submit: async currentPassword => {
      try {
        show(await apiPost('/api/auth/oidc', { address: '', currentPassword }));
      } catch (e) {
        const refusal = passwordRefusal(e);
        if (refusal) return refusal;
        failure = e;
      }
      return null;
    },
  });
  if (failure) return toast(errorText(failure), 'err', errorAction(failure));
  if (answer === null) return;
  announce(t('general.lsServiceRemoved'));
  const first = /** @type {HTMLButtonElement|null} */ (el('ls-step-1-h'));
  if (first?.disabled) focusTitle();
  else first?.focus();
}

/** @param {unknown} e */
function passwordRefusal(e) {
  const key = passwordRefusalKey(e);
  if (key) return t(key);
  return /** @type {any} */ (e).code === 'blocked.rate-limit' ? errorText(e) : '';
}

/** @param {Account} account @param {HTMLButtonElement} btn */
async function removeAccount(account, btn) {
  const ok = await confirmText({
    title: t('confirm.deleteAccountTitle', { name: isolate(account.label) }),
    text: t('confirm.deleteAccount', { date: connectedOn(account) }),
    confirmLabel: t('common.remove'),
    cancelLabel: t('common.cancel'),
    destructive: true,
  });
  if (!ok) return;
  const at = saved.accounts.findIndex(a => a.id === account.id);
  btn.disabled = true;
  try {
    saved = await apiPost('/api/auth/oidc/remove', { id: account.id });
    showAccounts();
    const next = saved.accounts[Math.min(at, saved.accounts.length - 1)];
    el(next ? `ls-remove-${next.id}` : 'ls-connect')?.focus();
    announce(t('general.lsRemoved'));
  } catch (e) {
    btn.disabled = false;
    btn.focus();
    toast(errorText(e), 'err');
  }
}

/* The host shows where the password's owner is about to go. The name is free text. */
function nameAndHost() {
  const host = hostOf(saved.address);
  return !saved.name || saved.name === defaultName(saved.address) ? host : `${saved.name} (${host})`;
}

const adviceText = e => {
  const { key, vars } = loginServiceAdvice(e);
  return t(key, vars);
};

function connectBlocked() {
  if (unsaved()) return t('general.lsSaveFirst');
  const home = URL.parse(saved.callback || '')?.origin;
  if (home !== location.origin) return t('adminError.oidcWrongAddress', { address: home ?? '' });
  return '';
}

/** @param {string} currentPassword
    @returns {Promise<{ url?: string, refusal?: string, failure?: unknown }>} */
async function startConnect(currentPassword) {
  try {
    return { url: (await apiPost('/api/auth/oidc/connect', { currentPassword })).url };
  } catch (e) {
    const refusal = passwordRefusal(e);
    return refusal ? { refusal } : { failure: e };
  }
}

async function connect() {
  const blocked = connectBlocked();
  if (blocked) return toast(blocked, 'err');
  hideToast();
  let url = '';
  /** @type {unknown} */
  let failure = null;
  await promptModal({
    title: t('general.lsConnect'),
    text: t('general.lsConnectHelp', { name: nameAndHost() }),
    label: t('general.currentPassword'),
    password: true,
    confirmLabel: t('general.lsConnectBtn'),
    cancelLabel: t('common.cancel'),
    submit: async currentPassword => {
      const r = await startConnect(currentPassword);
      if (r.refusal) return r.refusal;
      failure = r.failure ?? null;
      url = r.url ?? '';
      return null;
    },
  });
  if (failure) toast(adviceText(failure), 'err', errorAction(failure));
  else if (url) location.assign(url);
}

const COPY_PLAY_MS = 500;
const COPIED_MS = 1500;

/** @param {HTMLElement} btn @returns {() => void} */
function copiedMark(btn) {
  let timer = 0;
  const done = () => {
    btn.classList.remove('busy');
    btn.classList.add('done');
    clearTimeout(timer);
    timer = window.setTimeout(() => btn.classList.remove('done', 'go'), COPIED_MS);
  };
  return () => {
    if (btn.classList.contains('busy')) return;
    if (btn.classList.contains('done') || matchMedia('(prefers-reduced-motion: reduce)').matches) return done();
    btn.classList.add('busy', 'go');
    timer = window.setTimeout(done, COPY_PLAY_MS);
  };
}

/** @param {HTMLElement} btn @param {() => string} value */
function wireCopy(btn, value) {
  const showCopied = copiedMark(btn);
  btn.hidden = !navigator.clipboard;
  btn.addEventListener('click', async () => {
    const text = value();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      toast(t('general.lsCopyFailed'), 'err');
      return;
    }
    hideToast();
    showCopied();
    announce(t('general.lsCopied'));
  });
}

const FIELD_OF = Object.freeze({
  'invalid.oidc-address': 'address',
  'invalid.oidc-client-id': 'clientId',
  'invalid.oidc-secret': 'clientSecret',
});
const FROM_ADDRESS = /^(network|timeout|upstream|blocked\.(?!rate-limit|busy|read-only))/;

/** @param {string} label @param {{ type?: string, placeholder?: string, autocomplete?: string, plain?: boolean }} [o] */
function field(label, { type = 'text', placeholder = '', autocomplete = 'off', plain = true } = {}) {
  const wrap = document.createElement('label');
  wrap.className = 'dlg-field';
  const cap = document.createElement('span');
  cap.textContent = label;
  const input = document.createElement('input');
  input.className = 'inp';
  input.type = type;
  input.setAttribute('autocomplete', autocomplete);
  if (placeholder) input.placeholder = placeholder;
  if (plain) plainInput(input);
  wrap.append(cap, input);
  return { wrap, input };
}

/** @param {string} text */
function lead(text) {
  const p = document.createElement('p');
  p.className = 'dlg-lead';
  p.textContent = text;
  return p;
}

function errorLine() {
  const node = document.createElement('p');
  node.className = 'dlg-err';
  node.id = uniqueId('dlg-err');
  node.setAttribute('role', 'alert');
  node.hidden = true;
  /** @type {HTMLInputElement|null} */
  let marked = null;

  const unmark = () => {
    marked?.removeAttribute('aria-invalid');
    marked?.removeAttribute('aria-describedby');
    marked = null;
  };
  const clear = () => {
    if (node.hidden || node.dataset.leaving) return;
    unmark();
    node.dataset.leaving = '1';
    slideBlock(node, false, () => {
      if (!node.dataset.leaving) return;
      delete node.dataset.leaving;
      node.hidden = true;
    });
  };
  /** @param {string} msg @param {HTMLInputElement|null} [input] */
  const say = (msg, input = null) => {
    if (node.dataset.leaving) {
      delete node.dataset.leaving;
      for (const a of node.getAnimations?.() ?? []) a.cancel();
    }
    const under =
      input?.closest('.dlg-field') ?? [...(node.parentElement?.querySelectorAll('.dlg-field') ?? [])].at(-1);
    if (under && under.nextElementSibling !== node) under.after(node);
    setLiveText(node, msg);
    unmark();
    const was = node.hidden;
    node.hidden = false;
    if (was) slideBlock(node, true);
    if (!input) return;
    marked = input;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', node.id);
    input.focus();
  };
  return { node, clear, say };
}

/** @param {Node[]} body @param {() => void} clear @param {() => void} run */
function wireFields(body, clear, run) {
  for (const node of body)
    for (const input of /** @type {Element} */ (node).querySelectorAll('input')) {
      input.addEventListener('input', clear);
      input.addEventListener('keydown', e => {
        if (e.isComposing || e.key !== 'Enter') return;
        e.preventDefault();
        run();
      });
    }
}

const passwordField = () =>
  field(t('general.currentPassword'), { type: 'password', autocomplete: 'current-password', plain: false });

/** @returns {{ body: HTMLElement[], error: ReturnType<typeof errorLine>, save: () => Promise<any> }}
    save answers with the stored service, or null when it was refused.
    @param {{ keepCallback?: boolean }} [opts] */
function serviceForm({ keepCallback = false } = {}) {
  const change = saved.configured;
  const error = errorLine();
  const address = field(t('general.lsAddress'), { type: 'url', placeholder: 'https://id.example.com' });
  const clientId = field(t('general.lsClientId'));
  const secret = field(t('general.lsClientSecret'), { type: 'password', autocomplete: 'new-password' });
  secret.input.setAttribute('data-1p-ignore', '');
  secret.input.setAttribute('data-lpignore', 'true');
  address.input.value = saved.address || '';
  clientId.input.value = saved.clientId || '';
  const password = change ? passwordField() : null;
  const body = [lead(t('general.lsStep2Text')), address.wrap, clientId.wrap, secret.wrap];
  const callback = (keepCallback && saved.callback) || callbackHere();
  if (callback !== callbackHere()) body.push(lead(t('general.lsCallbackStays', { address: isolate(callback) })));
  if (saved.accounts.length) body.push(lead(t('confirm.dropAccounts')));
  if (password) body.push(password.wrap);
  body.push(error.node);
  const inputs = { address: address.input, clientId: clientId.input, clientSecret: secret.input };

  const refuse = (msg, input = null) => {
    error.say(msg, input);
    return null;
  };
  const save = async () => {
    const form = {
      address: address.input.value.trim(),
      clientId: clientId.input.value.trim(),
      clientSecret: secret.input.value.trim(),
    };
    if (!/^https:\/\//i.test(form.address)) return refuse(t('adminError.oidcAddress'), address.input);
    if (!form.clientId) return refuse(t('adminError.oidcClientId'), clientId.input);
    if (!form.clientSecret) return refuse(t('adminError.oidcSecret'), secret.input);
    if (password && !password.input.value) return refuse(t('general.lsPasswordNeeded'), password.input);
    const name = change && saved.name !== defaultName(saved.address) ? saved.name : '';
    try {
      return await apiPost('/api/auth/oidc', {
        ...form,
        name,
        callback,
        ...(password ? { currentPassword: password.input.value } : {}),
      });
    } catch (e) {
      const refusal = password && passwordRefusal(e);
      if (refusal) return refuse(refusal, password.input);
      const code = String(/** @type {any} */ (e)?.code ?? '');
      const key = FIELD_OF[code] ?? (FROM_ADDRESS.test(code) ? 'address' : '');
      return refuse(key ? adviceText(e) : errorText(e), key ? inputs[key] : null);
    }
  };
  return { body, error, save };
}

const STEPS = [1, 2, 3];

/** @param {number} at @param {{ now?: boolean, focus?: boolean }} [opts] */
function openStep(at, { now = false, focus = false } = {}) {
  const reached = saved.configured ? 3 : Math.max(at, Number(el('ls-steps')?.dataset.reached || 1));
  const root = el('ls-steps');
  if (root) root.dataset.reached = String(reached);
  for (const n of STEPS) {
    const open = n === at;
    const done = n < reached && !open;
    const box = el(`ls-step-${n}`);
    const head = /** @type {HTMLButtonElement|null} */ (el(`ls-step-${n}-h`));
    box?.classList.toggle('open', open);
    box?.classList.toggle('done', done);
    if (head) {
      head.disabled = !window.isSecureContext || n > reached;
      head.setAttribute('aria-expanded', String(open));
    }
    const mark = el(`ls-step-${n}-n`);
    if (mark) mark.textContent = done ? '✓' : formatNumber(n);
    const said = el(`ls-step-${n}-s`);
    if (said) said.textContent = t(done ? 'general.lsStepDone' : 'general.lsStep', { n: formatNumber(n) });
    reveal(el(`ls-step-${n}-b`), open, now);
  }
  if (focus) el(`ls-step-${at}-h`)?.focus();
}

/** @param {string} label @param {() => Promise<any>} run */
function stepButton(label, run) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn bp';
  btn.textContent = label;
  btn.addEventListener('click', busyPress(btn, run));
  return btn;
}

/** Empty them when hidden, or a typed secret stays in the page. @param {boolean} shown */
function buildSteps(shown) {
  const details = el('ls-step-2-f');
  const account = el('ls-step-3-f');
  if (!details || !account) return;
  details.replaceChildren();
  account.replaceChildren();
  const root = /** @type {HTMLElement} */ (el('ls-steps'));
  const first = !root.dataset.reached;
  delete root.dataset.reached;
  if (!shown) return;
  showAddress(el('ls-cb-v'), callbackHere());

  const form = serviceForm();
  const check = stepButton(t('general.lsCheckSave'), async () => {
    const result = await form.save();
    if (!result) return;
    const here = details.contains(document.activeElement) || document.activeElement === document.body;
    stepsFor = null;
    show(result);
    announce(t('general.lsSaved'));
    openStep(3, { focus: here });
  });
  wireFields(form.body, form.error.clear, () => check.click());
  details.append(...form.body, check);

  if (saved.configured) {
    const error = errorLine();
    const password = passwordField();
    const go = stepButton(t('general.lsConnectBtn'), async () => {
      const blocked = connectBlocked();
      if (blocked) return error.say(blocked);
      if (!password.input.value) return error.say(t('general.lsPasswordNeeded'), password.input);
      const r = await startConnect(password.input.value);
      if (r.refusal) return error.say(r.refusal, password.input);
      if (r.failure) return error.say(adviceText(r.failure));
      if (r.url) location.assign(r.url);
    });
    const later = document.createElement('button');
    later.type = 'button';
    later.className = 'btn bg';
    later.textContent = t('general.lsLater');
    later.addEventListener('click', e => {
      markSetup(true);
      showPage();
      if (e.detail) fadeIn(el('ls-summary'));
      el('ls-connect')?.focus();
    });
    const body = [lead(t('general.lsConnectHelp', { name: nameAndHost() })), password.wrap, error.node];
    wireFields(body, error.clear, () => go.click());
    account.append(...body, go, later);
  }
  openStep(window.isSecureContext ? (saved.configured ? 3 : 1) : 0, { now: first });
}

function changeService() {
  hideToast();
  const m = openModal({ title: t('general.lsChangeTitle'), className: 'wide' });
  const form = serviceForm({ keepCallback: true });
  const run = async () => {
    if (m.box.getAttribute('aria-busy') === 'true') return;
    m.setBusy(true);
    const result = await form.save().finally(() => m.setBusy(false));
    if (!result) return;
    show(result);
    m.close();
    toast(t('general.lsSaved'), 'ok');
  };
  wireFields(form.body, form.error.clear, run);
  m.body.append(...form.body);
  m.addAction(t('common.cancel'), 'bg sm', m.close);
  m.addAction(t('general.lsCheckSave'), 'bp sm', run);
}

/** @param {() => boolean} hasUnsaved */
export function wireLoginService(hasUnsaved) {
  unsaved = hasUnsaved;
  const httpTip = el('ls-http-tip');
  if (httpTip) httpTip.hidden = window.isSecureContext;
  for (const n of STEPS) el(`ls-step-${n}-h`)?.addEventListener('click', () => openStep(n));
  el('ls-added')?.addEventListener('click', () => openStep(2, { focus: true }));
  const cbCopy = el('ls-cb-copy');
  if (cbCopy) wireCopy(cbCopy, callbackHere);
  el('ls-change')?.addEventListener('click', changeService);
  for (const [id, run] of /** @type {const} */ ([
    ['ls-retry', retryLoad],
    ['ls-remove', removeService],
  ])) {
    const node = /** @type {HTMLButtonElement|null} */ (el(id));
    node?.addEventListener('click', busyPress(node, run));
  }
  initInlineEdit('ie-ls-name', 'ls-name', {
    placeholder: () => defaultName(saved.address),
    render: (valEl, v) => {
      showName(valEl, v);
      showNameTip();
      syncLoginServiceRow();
    },
  });
  const copy = el('ls-copy');
  if (copy) wireCopy(copy, () => saved.callback || '');
  const btn = /** @type {HTMLButtonElement|null} */ (el('ls-connect'));
  btn?.addEventListener('click', busyPress(btn, connect));
}

/** @param {{ key: string, ok: boolean }} result */
export async function showConnectResult(result) {
  if (!loaded) await loadLoginService();
  openGeneralAt(loaded && settingUp() ? 'ls-step-3' : 'ls-connect');
  toast(t(result.key), result.ok ? 'ok' : 'err');
}
