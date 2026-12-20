/* The Login Service page under General. admin-settings.js owns Save and calls
   in here for the form, its refusals and the write. */

import { loginServiceAdvice, passwordRefusalKey } from '/js/admin-error.js?v=f4addcd7';
import {
  announce,
  apiGet,
  apiPost,
  busyPress,
  errorAction,
  errorText,
  hideToast,
  initInlineEdit,
  openGeneralAt,
  showFieldError,
  toast,
} from '/js/admin-shared.js?v=dc684768';
import { clockDateWithYear } from '/js/clock-date.js?v=e9eb38ad';
import { currentLang, t } from '/js/i18n.js?v=b85e8a06';
import { confirmText, promptModal } from '/js/modal.js?v=ff4836c0';
import { el, inp, isolate, setUserLine, setUserText } from '/js/utils.js?v=2e77b757';

const CALLBACK_PATH = '/api/auth/oidc/callback';
/* [form key, row, input]. Keep the secret last: it never shows in its row. */
/** @type {ReadonlyArray<readonly [string, string, string]>} */
const FIELDS = Object.freeze([
  ['name', 'ie-ls-name', 'ls-name'],
  ['address', 'ie-ls-address', 'ls-address'],
  ['clientId', 'ie-ls-client', 'ls-client'],
  ['callback', 'ie-ls-callback', 'ls-callback'],
  ['clientSecret', 'ie-ls-secret', 'ls-secret'],
]);

/** @typedef {{ id: string, label: string, connectedAt: number }} Account */
/** @type {{ configured: boolean, name?: string, address?: string, clientId?: string, callback?: string, accounts: Account[] }} */
let saved = { configured: false, accounts: [] };
let loaded = false;
let baseline = '';

/** @returns {Record<string, string>} */
const readForm = () => Object.fromEntries(FIELDS.map(([key, , id]) => [key, inp(id)?.value?.trim() || '']));

const formText = () => JSON.stringify(readForm());
export const loginServiceConfigured = () => saved.configured;
export const hasConnectedAccounts = () => saved.accounts.length > 0;
function changed() {
  if (!loaded || formText() === baseline) return false;
  return saved.configured || Object.values(readForm()).some(Boolean);
}

/** What Save would write, or null. Null before the stored values are known. */
export const loginServiceEdit = () => (changed() ? readForm() : null);

const secretLabel = () => t(saved.configured ? 'common.configured' : 'common.notSet');

/** Lets a long address break after a slash or a dot, and before its port.
    @param {HTMLElement} node */
function breakAddress(node) {
  const parts = (node.textContent || '').split(/(?<=[/.@?&])(?![/.])|(?=:\d)/);
  node.replaceChildren(...parts.flatMap((part, i) => (i ? [document.createElement('wbr'), part] : [part])));
}

/** @param {string} rowId @param {string} value */
function showValue(rowId, value) {
  const node = el(`${rowId}-v`);
  if (!node) return;
  setUserLine(node, value || t('common.notSet'), !!value && rowId !== 'ie-ls-name');
  if (value && rowId !== 'ie-ls-name') breakAddress(node);
  node.classList.toggle('is-ph', !value);
}

/** @param {typeof saved} service */
function show(service) {
  saved = service;
  /* A callback that is not https is refused, so none is suggested. */
  const suggested = window.isSecureContext ? location.origin + CALLBACK_PATH : '';
  const values = { ...service, callback: service.callback || suggested, clientSecret: '' };
  for (const [key, rowId, id] of FIELDS) {
    const node = inp(id);
    if (node) node.value = values[key] || '';
    if (key !== 'clientSecret') showValue(rowId, values[key] || '');
  }
  const secret = el('ie-ls-secret-v');
  if (secret) {
    secret.textContent = secretLabel();
    secret.classList.toggle('is-ph', !service.configured);
  }
  baseline = formText();
  syncLoginServiceRow();
  showAccounts();
}

const hostOf = address => URL.parse(address || '')?.host || '';

/** The row on the General page, unsaved edits included. */
export function syncLoginServiceRow() {
  const row = el('go-ls-v');
  if (!row || !loaded) return;
  const { name, address } = readForm();
  setUserText(row, address ? name || hostOf(address) || address : t('common.notSet'));
  row.classList.toggle('is-ph', !address);
}

/** @param {'loading' | 'failed' | 'loaded'} state */
function showLoadState(state) {
  loaded = state === 'loaded';
  const load = el('ls-load');
  const body = el('ls-body');
  const retry = el('ls-retry');
  if (load) load.hidden = loaded;
  if (body) body.hidden = !loaded;
  if (retry) retry.hidden = state !== 'failed';
  const text = state === 'failed' ? t('general.lsLoadFailed') : t('widget.loading');
  for (const id of ['ls-load-status', 'go-ls-v']) {
    const node = el(id);
    if (node && !loaded) node.textContent = text;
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
  const btns = document.createElement('div');
  btns.className = 'row-btns';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'btn bd-btn sm';
  remove.id = `ls-remove-${account.id}`;
  remove.textContent = t('common.remove');
  remove.setAttribute('aria-labelledby', `${remove.id} ${name.id}`);
  remove.setAttribute('aria-describedby', when.id);
  remove.addEventListener('click', () => removeAccount(account, remove));
  btns.append(remove);
  row.append(text, btns);
  return row;
}

function showAccounts() {
  const list = el('ls-accounts');
  if (!list) return;
  list.replaceChildren(...saved.accounts.map(accountRow));
  list.hidden = !saved.accounts.length;
  const connectBtn = /** @type {HTMLButtonElement|null} */ (el('ls-connect'));
  if (connectBtn) connectBtn.disabled = !saved.configured;
  const tip = el('ls-accounts-tip');
  if (tip) tip.textContent = t(saved.configured ? 'general.lsAccountsTip' : 'general.lsConnectTip');
  const remove = el('ls-remove-wrap');
  if (remove) remove.hidden = !saved.configured;
}

/** @param {{ discard?: boolean }} [opts] discard: drop an edit the last save left out */
export async function loadLoginService({ discard = false } = {}) {
  if (!loaded) showLoadState('loading');
  let service;
  try {
    service = await apiGet('/api/auth/oidc');
  } catch {
    if (!loaded) showLoadState('failed');
    return;
  }
  if (!loaded) showLoadState('loaded');
  else if (changed() && !discard) {
    /* An edit in progress wins over the stored values. */
    saved = service;
    showAccounts();
    return;
  }
  show(service);
}

const sameAddress = (a, b) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '');

/** Refuses a form that cannot be saved.
    @returns {{ ok: boolean, ask?: { title: string, text: string, destructive: boolean } }} `ask` when the
    server wants the current password for this change */
export function checkLoginService() {
  if (!changed()) return { ok: true };
  const f = readForm();
  const refuse = (rowId, key) => {
    showFieldError(el(rowId), t(key, { path: CALLBACK_PATH }));
    return { ok: false };
  };
  const same = saved.configured && sameAddress(f.address, saved.address || '') && f.clientId === saved.clientId;
  if (!/^https:\/\//i.test(f.address)) return refuse('ie-ls-address', 'adminError.oidcAddress');
  if (!f.clientId) return refuse('ie-ls-client', 'adminError.oidcClientId');
  if (!/^https?:\/\//i.test(f.callback)) return refuse('ie-ls-callback', 'adminError.oidcCallback');
  if (!f.clientSecret && !same) return refuse('ie-ls-secret', 'adminError.oidcSecret');
  if (!saved.configured || (same && f.callback === saved.callback && !f.clientSecret)) return { ok: true };
  const drops = !same && saved.accounts.length > 0;
  return {
    ok: true,
    ask: {
      title: t(drops ? 'confirm.dropAccountsTitle' : 'confirm.changeLoginServiceTitle'),
      text: drops ? t('confirm.dropAccounts') : '',
      destructive: drops,
    },
  };
}

const FIELD_OF = Object.freeze({
  'invalid.oidc-address': 'ie-ls-address',
  'invalid.oidc-client-id': 'ie-ls-client',
  'invalid.oidc-secret': 'ie-ls-secret',
  'invalid.oidc-callback': 'ie-ls-callback',
});
/* What the server met when it looked the address up. */
const FROM_ADDRESS = /^(network|timeout|upstream|blocked\.(?!rate-limit|busy|read-only))/;

const adviceText = e => {
  const { key, vars } = loginServiceAdvice(e);
  return t(key, vars);
};

/** Marks the field a refused save is about. @param {unknown} e @returns {boolean} whether one was marked */
export function showLoginServiceError(e) {
  const { fromLoginService, code } = /** @type {any} */ (e) ?? {};
  if (!fromLoginService || typeof code !== 'string') return false;
  const row = FIELD_OF[code] ?? (FROM_ADDRESS.test(code) ? 'ie-ls-address' : '');
  if (!row) return false;
  showFieldError(el(row), adviceText(e));
  return true;
}

/** Writes the form when it differs from what is stored.
    @param {string} [currentPassword] @returns {Promise<boolean>} whether it was written */
export async function writeLoginService(currentPassword) {
  if (!changed()) return false;
  try {
    show(await apiPost('/api/auth/oidc', { ...readForm(), currentPassword }));
  } catch (e) {
    if (e && typeof e === 'object') /** @type {any} */ (e).fromLoginService = true;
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
  const title = /** @type {HTMLElement|null} */ (document.querySelector('#gen-login-service .sec-title'));
  title?.focus();
}

/** The sentence to keep the password dialog open with, or ''. @param {unknown} e */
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
    toast(errorText(e), 'err');
  }
}

/* The host shows where the password's owner is about to go. The name is free text. */
function nameAndHost() {
  const host = hostOf(saved.address);
  return !saved.name || saved.name === host ? host : `${saved.name} (${host})`;
}

/** @param {() => boolean} unsaved whether Settings holds edits that leaving would lose */
async function connect(unsaved) {
  if (unsaved()) return toast(t('general.lsSaveFirst'), 'err');
  const home = URL.parse(saved.callback || '')?.origin;
  if (home !== location.origin) return toast(t('adminError.oidcWrongAddress', { address: home ?? '' }), 'err');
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
      try {
        url = (await apiPost('/api/auth/oidc/connect', { currentPassword })).url;
      } catch (e) {
        const refusal = passwordRefusal(e);
        if (refusal) return refusal;
        failure = e;
      }
      return null;
    },
  });
  if (failure) toast(adviceText(failure), 'err', errorAction(failure));
  else if (url) location.assign(url);
}

const COPY_PLAY_MS = 500;
const COPIED_MS = 1500;

/** @param {HTMLElement} btn @returns {() => void} plays the copy, then says Copied. A press
    while it plays does not start it over. */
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

/** @param {() => boolean} unsaved */
export function wireLoginService(unsaved) {
  const httpTip = el('ls-http-tip');
  if (httpTip) httpTip.hidden = window.isSecureContext;
  for (const [id, run] of /** @type {const} */ ([
    ['ls-retry', () => loadLoginService()],
    ['ls-remove', removeService],
  ])) {
    const node = /** @type {HTMLButtonElement|null} */ (el(id));
    node?.addEventListener('click', busyPress(node, run));
  }
  initInlineEdit('ie-ls-name', 'ls-name');
  initInlineEdit('ie-ls-address', 'ls-address', {
    type: 'url',
    placeholder: 'https://id.example.com',
    plain: true,
    render: (_, v) => showValue('ie-ls-address', v),
  });
  initInlineEdit('ie-ls-client', 'ls-client', { plain: true, render: (_, v) => showValue('ie-ls-client', v) });
  initInlineEdit('ie-ls-callback', 'ls-callback', {
    type: 'url',
    placeholder: `https://stackyard.example.com${CALLBACK_PATH}`,
    plain: true,
    render: (_, v) => showValue('ie-ls-callback', v),
  });
  initInlineEdit('ie-ls-secret', 'ls-secret', {
    type: 'password',
    placeholder: () => t(saved.configured ? 'widgetCfg.replaceSecret' : 'common.notSet'),
    fill: false,
    render: (valEl, v) => {
      valEl.textContent = v ? t('widgetCfg.newValueSet') : secretLabel();
      valEl.classList.toggle('is-ph', !v && !saved.configured);
    },
  });
  const copy = el('ls-copy');
  if (copy) {
    const showCopied = copiedMark(copy);
    /* Browsers offer no clipboard on a page that is not https. */
    copy.hidden = !navigator.clipboard;
    copy.addEventListener('click', async () => {
      const value = inp('ls-callback')?.value || '';
      if (!value) return;
      try {
        await navigator.clipboard.writeText(value);
      } catch {
        toast(t('general.lsCopyFailed'), 'err');
        return;
      }
      hideToast();
      showCopied();
      announce(t('general.lsCopied'));
    });
  }
  const btn = /** @type {HTMLButtonElement|null} */ (el('ls-connect'));
  btn?.addEventListener(
    'click',
    busyPress(btn, () => connect(unsaved)),
  );
}

/** After the browser returns to Settings from the login service.
    @param {{ key: string, ok: boolean }} result */
export function showConnectResult(result) {
  openGeneralAt('ls-connect-row');
  toast(t(result.key), result.ok ? 'ok' : 'err');
}
