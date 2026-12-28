import { COLOR_PRESETS, renderColorControl } from '/js/admin-color-control.js?v=5626c84d';
import { passwordRefusalKey, socketProbeAdvice } from '/js/admin-error.js?v=85192c78';
import { syncConnectionRows } from '/js/admin-general-views.js?v=6831ad44';
import {
  BLOCK,
  clearsStoredPassword,
  createDirtyTracker,
  needsCurrentPassword,
  needsSetupCode,
  settingsSaveBlocker,
  shouldWritePassword,
  wallpaperFileName,
} from '/js/admin-logic.js?v=8287b2ed';
import {
  hasConnectedAccounts,
  loadLoginService,
  loginServiceConfigured,
  loginServiceEdit,
  writeLoginService,
} from '/js/admin-login-service.js?v=31ab6a60';
import {
  advancedBase,
  applyGeneralFields,
  configWrites,
  generalServerFields,
  labelsFromMode,
  labelsMode,
  planFieldSave,
} from '/js/admin-save-logic.js?v=dde7df9f';
import {
  announce,
  apiGet,
  apiPost,
  busyPress,
  clearFieldError,
  clearFieldErrors,
  confirmSaved,
  errorAction,
  errorText,
  failedSave,
  reveal,
  sectionSave,
  setStatus,
  showFieldError,
  swapContent,
  toast,
  wireInlineEdit,
} from '/js/admin-shared.js?v=45f35325';
import { state } from '/js/admin-state.js?v=064b9b85';
import { BACKDROP } from '/js/background.js?v=82ac19e9';
import { formatNumber } from '/js/format-number.js?v=66b1a56b';
import {
  ALLOWED_HOSTS_MAX,
  firstBadHost,
  hostnameOf,
  isLocalAddress,
  parseHostList,
} from '/js/host-names.js?v=98bf44d7';
import { t } from '/js/i18n.js?v=6224d6b3';
import { confirmText, promptModal } from '/js/modal.js?v=930ec9dd';
import { contextWords, passwordMeter, passwordMismatch } from '/js/password-policy.js?v=e16ebd1a';
import { setRevealed } from '/js/password-reveal.js?v=8a7d608d';
import { el, inp, qa, setUserLine, setUserText } from '/js/utils.js?v=0382af3e';

/* Mirrors the server's rule: auth cannot be switched on with no password. */
let _passwordSet = false;
let _authEnabled = false;

/** @type {{ sync: () => void, dirty: () => boolean, reset: (force?: boolean, value?: string) => void } | null} */
let _srvTrack = null;
/** @type {{ sync: () => void, dirty: () => boolean, reset: (force?: boolean, value?: string) => void } | null} */
let _bgTrack = null;
let _savedWallpaperUrl = '';
/** @type {{ form: Record<string, unknown>, server: Record<string, unknown> }} */
let _srvBase = { form: {}, server: {} };
/** @type {{ form: Record<string, unknown>, server: Record<string, unknown> }} */
let _bgBase = { form: {}, server: {} };
let _unsplashKeySet = false;
let _unsplashKeyKnown = false;
let _pveSecretSet = false;
/** @type {{ applyBg: () => unknown }} */
let _page = { applyBg: () => {} };

/** The wallpaper link the server holds, for undoing a link that failed. */
export const savedWallpaperUrl = () => _savedWallpaperUrl;

const _val = (...ids) => {
  for (const id of ids) {
    const node = inp(id);
    if (node) return node.type === 'checkbox' ? String(node.checked) : node.value;
  }
  return '';
};

/* Only what the header Save writes. The switches that save on change are left
   out. */
const readServerForm = () =>
  JSON.stringify([
    _val('srv-ip'),
    _val('srv-hc-en'),
    _val('srv-socket'),
    _val('srv-show-healthy'),
    _val('srv-pve-url'),
    _val('srv-pve-token'),
    _val('srv-pve-secret'),
    _val('srv-pve-tls'),
    _val('srv-hosts'),
    _val('log-level'),
    _val('lang-sel'),
    _val('sec-en'),
    _val('sec-pw'),
    loginServiceEdit(),
  ]);
/* Keep the Unsplash key last. saveWallpaper replaces the last value. */
const wallpaperFormValues = () => [
  _val('bg-type'),
  _val('bg-br'),
  _val('bg-col-inp'),
  _val('bg-url-inp'),
  _val('bg-fit'),
  _val('bg-color-val'),
  _val('bg-apikey-inp'),
];
const readWallpaperForm = () => JSON.stringify(wallpaperFormValues());

const readGeneralFields = () => ({
  hostIp: inp('srv-ip')?.value?.trim() || '',
  healthChecks: inp('srv-hc-en')?.checked !== false,
  socketProxyUrl: inp('srv-socket')?.value?.trim() || '',
  hideHealthyBadge: inp('srv-show-healthy')?.checked !== true,
  proxmox: readProxmoxForm(),
  allowedHosts: parseHostList(inp('srv-hosts')?.value || ''),
  logLevel: inp('log-level')?.value || 'info',
  language: inp('lang-sel')?.value || 'en',
});

/* An Unsplash key save creates an empty object. That is not a wallpaper change. */
const storedBackground = s => (s?.background && Object.keys(s.background).length ? s.background : undefined);

function readBackgroundFields() {
  const type = inp('bg-type')?.value || 'unsplash';
  const background = { type, brightness: parseFloat(inp('bg-br')?.value || '0.62') };
  if (type === 'unsplash') {
    background.collection = inp('bg-col-inp')?.value?.trim() || '';
  } else if (type === 'url') {
    background.url = inp('bg-url-inp')?.value?.trim() || '';
    background.fit = inp('bg-fit')?.value === 'fit' ? 'fit' : 'fill';
  } else if (type === 'color') {
    background.color = inp('bg-color-val')?.value?.trim() || '';
  }
  return { background };
}

/** @param {{ form: Record<string, unknown>, server: Record<string, unknown> }} base
    @param {Record<string, unknown>} form @param {Record<string, unknown>} server
    @returns {string[]} the fields to write */
function fieldsToWrite(base, form, server) {
  const { changed, conflicts } = planFieldSave({ formBase: base.form, form, serverBase: base.server, server });
  if (conflicts.length) throw Object.assign(new Error('stale'), { status: 409 });
  return changed;
}

/** Disables `buttonId`, if any, while its section matches what was last saved.
    @param {string|null} buttonId @param {() => string} read */
function trackSave(buttonId, read) {
  const btn = /** @type {HTMLButtonElement|null} */ (buttonId ? el(buttonId) : null);
  const tr = createDirtyTracker(read);
  let touched = false;
  const sync = () => {
    if (btn?.getAttribute('aria-busy') === 'true') return;
    if (btn) btn.disabled = !tr.dirty();
  };
  /* On the document, not the section: a picker's option list is attached to
     the body, and a choice made there must still enable Save. Deferred: pickers
     and inline editors update their value after the event. */
  for (const type of ['input', 'change', 'click', 'keyup', 'focusout'])
    document.addEventListener(type, () =>
      setTimeout(() => {
        if (tr.dirty()) touched = true;
        sync();
      }),
    );
  sync();
  return {
    sync,
    dirty: tr.dirty,
    /* Do not re-baseline a touched form. The edit is swallowed and Save never
       lights again.
       @param {boolean} [force] @param {string} [value] the baseline, the live form by default */
    reset: (force = true, value) => {
      if (force || !touched) tr.reset(value);
      if (force) touched = false;
      sync();
    },
  };
}

/** Whether General or Display holds edits their Save has not written. */
export function settingsDirty() {
  return !!(_srvTrack?.dirty() || _bgTrack?.dirty());
}

/* Hint codes from the socket proxy probe. The server picks the code from the
   address shape; the wording lives here so it is translated. */
const SOCKET_HINTS = Object.freeze({
  'shared-network': 'toast.socketHintSharedNetwork',
  'publish-port': 'toast.socketHintPublishPort',
});

/* Both controls only mean anything while auth is on. Revoke also needs a stored
   password, which is what makes a session possible. */
function syncSessionRows(now = false) {
  const on = !!inp('sec-en')?.checked;
  el('sec-logout')?.classList.toggle('d-none', !on);
  const canRevoke = on && _passwordSet;
  reveal(el('sec-revoke-wrap'), canRevoke, now);
  reveal(el('ls-go-wrap'), canRevoke, now);
  syncHostOffer(now);
}

function syncHostOffer(now = false) {
  const here = hostnameOf(location.host);
  const listed = parseHostList(inp('srv-hosts')?.value || '') || [];
  const show = !!inp('sec-en')?.checked && _passwordSet && !!here && !isLocalAddress(here) && !listed.includes(here);
  const name = el('hosts-add-name');
  if (name && here) setUserText(name, here);
  reveal(el('hosts-add-wrap'), show, now);
  reveal(el('hosts-add-tip-wrap'), show, now);
}

function addCurrentHost() {
  const here = hostnameOf(location.host);
  const hostsEl = inp('srv-hosts');
  const list = parseHostList(hostsEl?.value || '');
  if (!hostsEl || !here || !list) return;
  hostsEl.value = [...list, here].join(', ');
  const valEl = el('ie-hosts-v');
  if (valEl) {
    setUserLine(valEl, hostsEl.value, true);
    valEl.classList.remove('is-ph');
  }
  syncHostOffer();
  /** @type {HTMLElement | null | undefined} */ (el('ie-hosts')?.querySelector('.pe'))?.focus();
}

/* Rebuild on every load. The control takes its value at render time and has no
   setter, so reusing one shows a stale colour and saves it. */
function renderBgColor(value) {
  const slot = el('bg-color-slot');
  if (!slot) return;
  slot.textContent = '';
  renderColorControl(slot, {
    value,
    idPrefix: 'bg-color',
    presets: COLOR_PRESETS.wallpaper,
    label: t('appearance.color'),
  });
}

/** @param {any} c the config as loaded @param {typeof _page} page what the page owns */
export function loadSettings(c, page) {
  _page = page;
  const s = c.settings || {};
  const labels = inp('set-labels');
  if (labels) labels.value = labelsMode(s.showLabels);
  const aw = inp('set-awake');
  if (aw) {
    aw.checked = s.keepAwake === true;
    aw.addEventListener('change', e => saveSwitch(e, 'keepAwake'));
  }
  const ts = inp('set-type-search');
  if (ts) {
    ts.checked = s.typeToSearch !== false;
    ts.addEventListener('change', e => saveSwitch(e, 'typeToSearch'));
  }
  const bg = s.background || { type: 'unsplash', brightness: 0.62 };
  _savedWallpaperUrl = bg.url || '';
  const typeEl = inp('bg-type');
  if (typeEl) {
    typeEl.value = bg.type || 'unsplash';
    showBgFields(bg.type || 'unsplash');
  }
  const llEl = inp('log-level');
  if (llEl) llEl.value = s.logLevel || 'info';
  const langEl = inp('lang-sel');
  if (langEl) langEl.value = s.language || 'en';
  apiGet('/api/settings/unsplash-key')
    .then(d => showUnsplashKeyState(!!d.configured))
    .catch(() => {});
  apiGet('/api/settings/log-level')
    .then(d => {
      const note = el('log-level-env');
      if (note) note.hidden = !d.env;
    })
    .catch(() => {});
  const brEl = inp('bg-br');
  function updateSliderFill(slider) {
    if (!slider) return;
    const min = parseFloat(slider.min) || 0.1,
      max = parseFloat(slider.max) || 1.0;
    slider.style.setProperty('--range-fill', String((parseFloat(slider.value) - min) / (max - min)));
    slider.setAttribute('aria-valuetext', formatNumber(parseFloat(slider.value), { style: 'percent' }));
  }
  if (brEl) {
    brEl.value = bg.brightness ?? 0.62;
    updateSliderFill(brEl);
    brEl.addEventListener('input', () => updateSliderFill(brEl));
  }

  const _sv = (id, v, ph = '') => {
    const node = el(id);
    if (!node) return;
    if (v) {
      setUserLine(node, v, true);
      node.classList.remove('is-ph');
    } else {
      setUserLine(node, ph);
      node.classList.add('is-ph');
    }
  };
  _sv('ie-ip-v', s.server?.hostIp, t('common.notSet'));
  _sv('ie-socket-v', s.server?.socketProxyUrl, t('common.notSet'));
  _sv('ie-pve-url-v', s.server?.proxmox?.url, t('common.notSet'));
  _sv('ie-pve-token-v', s.server?.proxmox?.tokenId, t('common.notSet'));
  showPveSecretState(!!s.server?.proxmox?.secretSet);
  _sv(
    'ie-hosts-v',
    (Array.isArray(s.server?.allowedHosts) ? s.server.allowedHosts : []).join(', '),
    t('general.allowedHostsNone'),
  );
  _sv('ie-pw-v', '', t('common.notSet'));
  const _si = (id, v) => {
    const node = inp(id);
    if (node && v != null) node.value = v;
  };
  _si('srv-ip', s.server?.hostIp || '');
  _si('srv-socket', s.server?.socketProxyUrl || '');
  _si('srv-pve-url', s.server?.proxmox?.url || '');
  _si('srv-pve-token', s.server?.proxmox?.tokenId || '');
  const pveTls = inp('srv-pve-tls');
  if (pveTls) pveTls.checked = s.server?.proxmox?.skipTlsVerify === true;
  _si('srv-hosts', (Array.isArray(s.server?.allowedHosts) ? s.server.allowedHosts : []).join(', '));
  _sv('ie-bgcol-v', s.background?.collection, t('common.notSet'));
  _si('bg-col-inp', s.background?.collection || '');
  _si('bg-url-inp', s.background?.url || '');
  _si('bg-fit', s.background?.fit === 'fit' ? 'fit' : 'fill');
  showWallpaperFile(s.background?.url || '');
  renderBgColor(s.background?.color || BACKDROP);
  _sv('ie-bgurl-v', s.background?.url, t('common.notSet'));

  const hcEnEl = inp('srv-hc-en');
  const showHealthyEl = inp('srv-show-healthy');
  if (hcEnEl) {
    hcEnEl.checked = s.server?.healthChecks !== false;
    applyHealthChecks(hcEnEl.checked, true);
  }
  if (showHealthyEl) showHealthyEl.checked = s.server?.hideHealthyBadge === false;
  syncConnectionRows();
  el('srv-save').addEventListener(
    'click',
    busyPress(/** @type {HTMLButtonElement} */ (el('srv-save')), saveServer, () => _srvTrack?.sync()),
  );

  const secEnEl = inp('sec-en');
  const secLogout = el('sec-logout');
  const secRevoke = inp('sec-revoke');
  secLogout?.addEventListener('click', async () => {
    await apiPost('/api/auth/logout', {}).catch(() => {});
    location.reload();
  });
  secRevoke?.addEventListener('click', async () => {
    const ok = await confirmText({
      title: t('confirm.revokeTitle'),
      text: t('confirm.revokeSessions'),
      confirmLabel: t('confirm.revokeBtn'),
      cancelLabel: t('common.cancel'),
      destructive: true,
      irreversible: true,
    });
    if (!ok) return;
    secRevoke.disabled = true;
    try {
      await configWrites.run(() => apiPost('/api/auth/revoke-sessions', {}));
      location.reload();
    } catch (e) {
      toast(errorText(e), 'err');
      secRevoke.disabled = false;
    }
  });
  secEnEl?.addEventListener('change', () => syncSessionRows());
  el('hosts-add')?.addEventListener('click', addCurrentHost);
  inp('srv-hosts')?.addEventListener('blur', () => syncHostOffer());

  _srvTrack = trackSave('srv-save', readServerForm);
  _bgTrack = watchWallpaper();
  _srvBase = { form: readGeneralFields(), server: generalServerFields(s) };
  _bgBase = { form: readBackgroundFields(), server: { background: storedBackground(s) } };
  syncAuthFromServer().then(() => _srvTrack?.reset(false));
  loadLoginService();
}

async function syncAuthFromServer() {
  let d;
  try {
    d = await apiGet('/api/auth/check');
  } catch {
    return;
  }
  _passwordSet = !!d.passwordSet;
  _authEnabled = !!d.enabled;
  const secEnEl = inp('sec-en');
  if (secEnEl) {
    /* The effective state. Enabled with no password behaves as off. */
    secEnEl.checked = !!d.enabled;
    reveal(el('ie-pw-wrap'), !!d.enabled, true);
  }
  const pwValEl = el('ie-pw-v');
  if (pwValEl && !inp('sec-pw')?.value) {
    pwValEl.dataset.saved = d.passwordSet ? t('common.configured') : '';
    pwValEl.textContent = d.passwordSet ? t('common.configured') : t('common.notSet');
    pwValEl.classList.toggle('is-ph', !d.passwordSet);
  }
  syncSessionRows(true);
}
/** The stored wallpaper, named by its file rather than its full path.

    @param {string} url @returns {void} */
export function showWallpaperFile(url) {
  const node = el('bg-file-v');
  if (!node) return;
  const name = url ? wallpaperFileName(url) : '';
  if (name) {
    setUserLine(node, name);
    node.classList.remove('is-ph');
  } else {
    setUserLine(node, t('appearance.noImage'));
    node.classList.add('is-ph');
  }
  showBrightnessRow();
}

/** Brightness has no effect on a color or on the default wallpaper.
    @param {string} [type] */
function showBrightnessRow(type = inp('bg-type')?.value) {
  const noPicture =
    type === 'color' ||
    (type === 'url' && !inp('bg-url-inp')?.value.trim()) ||
    (type === 'unsplash' && _unsplashKeyKnown && !_unsplashKeySet);
  el('bg-brightness-row')?.classList.toggle('d-none', noPicture);
}

export function applyHealthChecks(on, now = false) {
  reveal(el('srv-hc-rows'), on, now);
}

const readProxmoxForm = () => ({
  url: inp('srv-pve-url')?.value?.trim() || '',
  tokenId: inp('srv-pve-token')?.value?.trim() || '',
  secret: inp('srv-pve-secret')?.value?.trim() || undefined,
  skipTlsVerify: inp('srv-pve-tls')?.checked === true,
});

const pveSecretLabel = () => t(_pveSecretSet ? 'common.configured' : 'common.notSet');

function showPveSecretState(set) {
  _pveSecretSet = set;
  const vEl = el('ie-pve-secret-v');
  if (vEl) {
    vEl.textContent = pveSecretLabel();
    vEl.classList.toggle('is-ph', !set);
  }
}

function clearPveSecretInput() {
  const node = inp('srv-pve-secret');
  if (node) node.value = '';
  const vEl = el('ie-pve-secret-v');
  if (vEl) vEl.textContent = pveSecretLabel();
}

/** The secret opens empty. A blank secret keeps the stored one. */
export function wireProxmox() {
  const row = el('ie-pve-secret');
  const secretInp = inp('srv-pve-secret');
  if (row && secretInp) {
    wireInlineEdit(row, secretInp, {
      type: 'password',
      placeholder: () => t(_pveSecretSet ? 'widgetCfg.replaceSecret' : 'common.notSet'),
      fill: false,
      render: (valEl, v) => {
        valEl.textContent = v ? t('widgetCfg.newValueSet') : pveSecretLabel();
      },
    });
  }
  const btn = /** @type {HTMLButtonElement | null} */ (el('pve-test'));
  const st = el('pve-status');
  btn?.addEventListener('click', async () => {
    if (!st) return;
    btn.disabled = true;
    setStatus(st, '', t('app.testing'));
    try {
      const r = await apiPost('/api/proxmox/test', readProxmoxForm());
      if (r.ok) setStatus(st, 'ok', t('general.proxmoxConnected', { count: r.guests }));
      else setStatus(st, 'err', errorText(r));
    } catch (e) {
      setStatus(st, 'err', errorText(e));
    } finally {
      btn.disabled = false;
    }
  });
}

/** @param {{ ok?: boolean, hint?: string }} probe @returns {string} */
function socketReason(probe) {
  const advice = socketProbeAdvice(probe);
  const hint = SOCKET_HINTS[probe.hint] ? ` ${t(SOCKET_HINTS[probe.hint])}` : '';
  return t(advice.key, advice.vars) + hint;
}

export function wireDockerTest() {
  const btn = /** @type {HTMLButtonElement | null} */ (el('docker-test'));
  const st = el('docker-status');
  btn?.addEventListener('click', async () => {
    if (!st) return;
    const url = inp('srv-socket')?.value?.trim() || '';
    if (!url) {
      setStatus(st, 'err', t('general.dockerMissing'));
      return;
    }
    btn.disabled = true;
    setStatus(st, '', t('app.testing'));
    try {
      const r = await apiPost('/api/docker/test', { url });
      if (r.ok)
        setStatus(st, 'ok', r.version ? t('general.dockerConnected', { version: r.version }) : t('general.connected'));
      else setStatus(st, 'err', socketReason(r));
    } catch (e) {
      setStatus(st, 'err', errorText(e));
    } finally {
      btn.disabled = false;
    }
  });
}

const unsplashKeyLabel = () => t(_unsplashKeySet ? 'common.configured' : 'common.notSet');

function showUnsplashKeyState(set) {
  _unsplashKeySet = set;
  _unsplashKeyKnown = true;
  const vEl = el('ie-apikey-v');
  if (vEl) vEl.textContent = unsplashKeyLabel();
  showBrightnessRow();
}

/** The field opens empty. A blank field keeps the stored key. */
export function wireUnsplashKey() {
  const keyInp = document.createElement('input');
  keyInp.id = 'bg-apikey-inp';
  keyInp.autocomplete = 'new-password';
  keyInp.dataset['1pIgnore'] = '';
  keyInp.dataset.lpignore = 'true';
  document.body.appendChild(keyInp);
  const row = el('ie-apikey');
  if (!row) return;
  wireInlineEdit(row, keyInp, {
    type: 'password',
    placeholder: () => t(_unsplashKeySet ? 'widgetCfg.replaceSecret' : 'appearance.unsplashKeyPh'),
    fill: false,
    render: (valEl, v) => {
      valEl.textContent = v ? t('widgetCfg.newValueSet') : unsplashKeyLabel();
    },
  });
}

const SHUFFLE_PLAY_MS = 900;
const SHUFFLED_MS = 1500;

export function wireShuffle() {
  const btn = /** @type {HTMLButtonElement|null} */ (el('bg-shuffle'));
  const slot = btn?.querySelector('.shf-ico');
  const die = /** @type {HTMLTemplateElement|null} */ (el('shf-die'));
  if (!btn || !slot || !die) return;
  /** @type {number[]} */
  let timers = [];
  const settle = () => {
    for (const id of timers) clearTimeout(id);
    timers = [];
    btn.classList.remove('busy', 'go', 'done');
  };
  let loading = false;
  btn.addEventListener('click', async () => {
    if (loading) return;
    settle();
    slot.replaceChildren(die.content.cloneNode(true));
    loading = true;
    btn.setAttribute('aria-busy', 'true');
    btn.classList.add('busy');
    try {
      const d = await configWrites.run(() => apiPost('/api/wallpaper/next', {}));
      state._settings = { ...state._settings, wallpaperPick: d.pick };
      await _page.applyBg();
    } catch (e) {
      settle();
      toast(t('toast.shuffleFailed', { err: errorText(e) }), 'err', errorAction(e));
      return;
    } finally {
      loading = false;
      btn.removeAttribute('aria-busy');
    }
    btn.classList.add('go');
    timers.push(
      window.setTimeout(() => {
        btn.classList.remove('busy', 'go');
        btn.classList.add('done');
        announce(t('appearance.shuffled'));
        timers.push(window.setTimeout(settle, SHUFFLED_MS));
      }, SHUFFLE_PLAY_MS),
    );
  });
}

export function showBgFields(type) {
  const host = el('bg-unsplash-fields')?.parentElement;
  swapContent(host, () => {
    ['unsplash', 'url', 'color'].forEach(kind => {
      const node = el(`bg-${kind}-fields`);
      if (node) node.classList.toggle('d-none', kind !== type);
    });
    showBrightnessRow(type);
    el('bgcol-hint')?.classList.toggle('d-none', type !== 'unsplash');
    el('bg-shuffle-hint')?.classList.toggle('d-none', type !== 'unsplash');
  });
}

/** @param {Element} node @param {(c: any) => void} apply @param {() => void} revert */
function saveChange(node, apply, revert) {
  return configWrites.run(async () => {
    const own = sectionSave(node);
    /* A Save press in flight or just failed owns the mark. */
    const taken = () => own?.getAttribute('aria-busy') === 'true' || !!own?.classList.contains('failed');
    try {
      const c = await apiGet('/api/config');
      c.settings = c.settings || {};
      apply(c.settings);
      await apiPost('/api/config', c);
      state._settings = c.settings;
      if (taken()) announce(t('toast.saved'));
      else confirmSaved(own);
    } catch (err) {
      revert();
      if (!taken()) failedSave(own);
      toast(t('toast.saveFailed', { err: errorText(err) }), 'err', errorAction(err));
    }
  });
}

/** @param {Event} e @param {(c: any) => void} apply */
function saveSwitchChange(e, apply) {
  const toggled = /** @type {HTMLInputElement} */ (e.target);
  const value = toggled.checked;
  return saveChange(toggled, apply, () => {
    if (toggled.checked === value) toggled.checked = !value;
  });
}

/** @param {Element} node @param {string} mode @param {string} previous
    @param {(mode: string) => void} show */
export function saveLabelsMode(node, mode, previous, show) {
  const field = inp('set-labels');
  return saveChange(
    node,
    settings => {
      settings.showLabels = labelsFromMode(mode);
    },
    () => {
      if (field?.value !== mode) return;
      field.value = previous;
      show(previous);
    },
  );
}

/** A switch whose whole value is one boolean setting.
    @param {Event} e @param {string} key */
function saveSwitch(e, key) {
  const value = /** @type {HTMLInputElement} */ (e.target).checked;
  return saveSwitchChange(e, settings => {
    settings[key] = value;
  });
}
/* Do not save a pasted link. The content policy refuses it, and its copy on
   this server replaces it. */
const WALLPAPER_EDITORS = ['bg-col-inp', 'bg-url-inp', 'bg-apikey-inp', 'bg-color-hex'];
/** @param {string} url @returns {boolean} a link from another site, not yet copied to this server */
export const isPastedLink = url => /^[a-z][a-z\d+.-]*:/i.test(url);
const wallpaperBusy = () => {
  const url = inp('bg-url-inp')?.value?.trim() || '';
  return (
    WALLPAPER_EDITORS.includes(document.activeElement?.id ?? '') ||
    (inp('bg-type')?.value === 'url' && url !== _savedWallpaperUrl && isPastedLink(url))
  );
};

/** Saves the wallpaper each time its form differs from what was last saved.
    A form that failed to save waits for the next change. */
function watchWallpaper() {
  const tr = trackSave(null, readWallpaperForm);
  /** @type {Promise<boolean>|null} */
  let running = null;
  let failed = '';
  const run = () => {
    if (running || !tr.dirty() || wallpaperBusy() || readWallpaperForm() === failed) return;
    const form = readWallpaperForm();
    running = saveWallpaper().then(ok => {
      running = null;
      failed = ok ? '' : form;
      if (ok) run();
      return ok;
    });
  };
  for (const type of ['change', 'click', 'focusout']) document.addEventListener(type, () => setTimeout(run));
  return tr;
}

function saveWallpaper() {
  const sent = wallpaperFormValues();
  const form = readBackgroundFields();
  return configWrites.run(() => writeWallpaper(sent, form));
}

/** @param {string[]} sent @param {{ background: any }} form @returns {Promise<boolean>} */
async function writeWallpaper(sent, form) {
  try {
    const bg = form.background;
    const type = bg.type;
    const c = await apiGet('/api/config');
    c.settings = c.settings || {};
    const firstKey = type === 'unsplash' && !c.settings.background?.type && !!sent.at(-1)?.trim();
    let written = fieldsToWrite(_bgBase, form, { background: storedBackground(c.settings) }).length > 0 || firstKey;
    if (written) {
      c.settings.background = bg;
      await apiPost('/api/config', c);
      _bgBase = { form, server: { background: bg } };
      state._settings = c.settings;
    }
    if (type === 'url') _savedWallpaperUrl = bg.url || '';
    showBrightnessRow(inp('bg-type')?.value);
    /* After the main config. GET /api/config strips the key, so a config write
       that follows would overwrite it with nothing. */
    if (type === 'unsplash') {
      const keyEl = inp('bg-apikey-inp');
      const keyVal = sent.at(-1)?.trim() || '';
      if (keyEl && keyVal) {
        const d = await apiPost('/api/settings/unsplash-key', { apiKey: keyVal });
        if (d.pick) state._settings = { ...state._settings, wallpaperPick: d.pick };
        if (keyEl.value.trim() === keyVal) keyEl.value = '';
        showUnsplashKeyState(true);
        written = true;
      }
    }
    if (written) _page.applyBg();
    /* Not the live form. A wallpaper that lands during the save would never be written. */
    _bgTrack?.reset(true, JSON.stringify(sent.with(-1, type === 'unsplash' ? '' : _val('bg-apikey-inp'))));
    if (written) confirmSaved(null);
    return true;
  } catch (e) {
    toast(staleText(e) || t('toast.saveFailed', { err: errorText(e) }), 'err', errorAction(e));
    return false;
  }
}
/** @param {unknown} e @returns {string} the message for a section changed elsewhere, or '' */
function staleText(e) {
  const err = /** @type {any} */ (e);
  const stale = err?.code === 'invalid.stale' || (err?.status === 409 && !err?.code);
  return stale ? t('toast.settingsChangedElsewhere') : '';
}
const RETRY_IN_DIALOG = new Set(['invalid.current-password', 'blocked.rate-limit']);

async function saveServer() {
  const pw = inp('sec-pw')?.value || '';
  const enabled = inp('sec-en')?.checked || false;
  let socketWarning = '';
  clearFieldErrors(el('sec-general') || document.body);

  /* Ask every rule that can refuse this save before the first request. */
  const blocker = settingsSaveBlocker({
    enabled,
    passwordSet: _passwordSet,
    newPassword: pw,
    strength: (({ ok, refusalKey }) => ({ ok, labelKey: refusalKey }))(
      passwordMeter(pw, contextWords(location.hostname)),
    ),
  });
  if (blocker) {
    showFieldError(
      el('ie-pw'),
      blocker.reason === BLOCK.NEEDS_PASSWORD ? t('toast.authNeedsPassword') : t(blocker.labelKey),
    );
    return;
  }
  if (enabled && passwordMismatch(pw, inp('sec-pw2')?.value || '')) {
    showFieldError(el('ie-pw2'), t('setup.mismatch'));
    return;
  }

  const hostsText = inp('srv-hosts')?.value || '';
  const badHost = firstBadHost(hostsText);
  if (badHost) {
    showFieldError(el('ie-hosts'), t('toast.allowedHostInvalid', { host: badHost }));
    return;
  }
  const allowedHosts = parseHostList(hostsText);
  if (!allowedHosts) {
    showFieldError(el('ie-hosts'), t('toast.allowedHostsTooMany', { max: formatNumber(ALLOWED_HOSTS_MAX) }));
    return;
  }
  const here = hostnameOf(location.host);
  if (!enabled && here && !isLocalAddress(here) && !allowedHosts.includes(here)) {
    showFieldError(el('ie-hosts'), t('toast.allowedHostsKeepCurrent', { host: here }));
    return;
  }

  /* Asked with the other refusals, so a wrong address never reaches the
     config. */
  const socketUrlTyped = inp('srv-socket')?.value?.trim() || '';
  const socketChanged = socketUrlTyped !== _srvBase.form.socketProxyUrl;
  if (socketUrlTyped && (inp('srv-hc-en')?.checked || socketChanged)) {
    const url = socketUrlTyped;
    let probe;
    try {
      probe = await apiPost('/api/docker/test', { url });
    } catch (e) {
      failedSave(el('srv-save'));
      toast(t('toast.saveFailed', { err: errorText(e) }), 'err', errorAction(e));
      return;
    }
    /* The error and the hint are both needed: "connection refused" for an IP is
       exactly what a proxy published on the host's loopback looks like from
       inside a container. */
    const reason = socketReason(probe);
    if (!probe.ok && probe.fatal) {
      showFieldError(el('ie-socket'), t('toast.socketUrlBad', { reason }));
      return;
    }
    /* Not answering yet is not the same as wrong. A proxy still starting would
       otherwise block a save that is correct. */
    if (!probe.ok) socketWarning = t('toast.socketUrlUnverified', { reason });
  }

  /* Without a stored password the page is out of reach, and an edit left on it
     would block this save. */
  const serviceOpen = enabled && _authEnabled && _passwordSet;

  const write = (currentPassword, code) =>
    configWrites.run(() => writeServer({ enabled, serviceOpen, pw, currentPassword, code, allowedHosts }));

  /** @type {{ langChanged: boolean } | undefined} */
  let done;
  /** @type {unknown} */
  let failure = null;

  /* Switching protection off deletes the stored password. Ask before anything
     is written. */
  const was = { enabled, wasEnabled: _authEnabled, passwordSet: _passwordSet };
  if (needsCurrentPassword({ ...was, newPassword: pw })) {
    const clearing = clearsStoredPassword(was);
    const answer = await promptModal({
      title: t(clearing ? 'confirm.clearPasswordTitle' : 'confirm.changePasswordTitle'),
      text: clearing
        ? [t('confirm.clearPassword'), loginServiceConfigured() ? t('confirm.clearLoginService') : '']
            .filter(Boolean)
            .join(' ')
        : pw && hasConnectedAccounts()
          ? t('confirm.passwordKeepsAccounts')
          : '',
      label: t('general.currentPassword'),
      password: true,
      destructive: clearing,
      confirmLabel: t(clearing ? 'confirm.turnOff' : 'common.save'),
      cancelLabel: t('common.cancel'),
      submit: async currentPassword => {
        try {
          done = await write(currentPassword);
        } catch (e) {
          const code = /** @type {any} */ (e).code;
          if (code === 'blocked.rate-limit') return errorText(e);
          if (RETRY_IN_DIALOG.has(code)) return t(passwordRefusalKey(e));
          failure = e;
        }
        return null;
      },
    });
    if (answer === null) {
      if (clearing) await syncAuthFromServer();
      return;
    }
  } else if (needsSetupCode({ ...was, newPassword: pw })) {
    const answer = await promptModal({
      title: t('hostBlock.setupTitle'),
      text: t('hostBlock.setupHelp'),
      label: t('hostBlock.code'),
      code: true,
      confirmLabel: t('common.save'),
      cancelLabel: t('common.cancel'),
      submit: async code => {
        try {
          done = await write(undefined, code);
        } catch (e) {
          if (/** @type {any} */ (e).code === 'invalid.setup-code') return t(passwordRefusalKey(e));
          failure = e;
        }
        return null;
      },
    });
    if (answer === null) return;
  } else {
    try {
      done = await write(undefined);
    } catch (e) {
      failure = e;
    }
  }

  if (failure || !done) {
    const key = passwordRefusalKey(failure);
    failedSave(el('srv-save'));
    if (/** @type {any} */ (failure)?.protectionOff)
      toast(
        t('toast.protectionOffOthersNot', { err: staleText(failure) || errorText(failure) }),
        'err',
        errorAction(failure),
      );
    else if (/** @type {any} */ (failure)?.passwordWritten)
      toast(
        t('toast.passwordSavedOthersNot', { err: staleText(failure) || errorText(failure) }),
        'err',
        errorAction(failure),
      );
    else if (/** @type {any} */ (failure)?.serviceWritten)
      toast(
        t('toast.serviceSavedOthersNot', {
          err: (key && t(key)) || staleText(failure) || errorText(failure),
        }),
        'err',
        errorAction(failure),
      );
    else if (key) toast(t(key), 'err', errorAction(failure));
    else if (staleText(failure)) toast(staleText(failure), 'err', errorAction(failure));
    else toast(t('toast.saveFailed', { err: errorText(failure) }), 'err', errorAction(failure));
    await syncAuthFromServer();
    return;
  }
  if (socketWarning) toast(socketWarning, 'warn');
  else confirmSaved(el('srv-save'));
  if (done.langChanged) {
    location.reload();
    return;
  }
  /* Read back from the server, never inferred from what was asked for. */
  await Promise.all([syncAuthFromServer(), loadLoginService()]);
  _srvTrack?.reset(false);
}

function clearNewPassword() {
  const fields = [inp('sec-pw'), inp('sec-pw2')].filter(f => f !== null);
  for (const f of fields) f.value = '';
  setRevealed(/** @type {HTMLButtonElement[]} */ (qa('#ie-pw .pw-reveal, #ie-pw2 .pw-reveal')), fields, false);
  reveal(el('ie-pw2-wrap'), false);
  clearFieldError(el('ie-pw2'));
  const v2 = el('ie-pw2-v');
  if (v2) {
    v2.textContent = t('common.notSet');
    v2.classList.add('is-ph');
  }
}

/** @param {{ enabled: boolean, serviceOpen: boolean, pw: string, currentPassword: string|undefined, code?: string,
              allowedHosts: string[] }} args
    @returns {Promise<{ langChanged: boolean }>} */
async function writeServer({ enabled, serviceOpen, pw, currentPassword, code, allowedHosts }) {
  /* Before the password writes. A refused save must change nothing. */
  const form = readGeneralFields();
  const before = await apiGet('/api/config');
  const planned = fieldsToWrite(_srvBase, form, generalServerFields(before.settings));
  const here = hostnameOf(location.host);
  if (!enabled && here && !isLocalAddress(here)) {
    const list = planned.includes('allowedHosts') ? allowedHosts : before.settings?.server?.allowedHosts || [];
    if (!list.includes(here)) throw Object.assign(new Error('stale'), { status: 409 });
  }
  let serviceWritten = false;
  let passwordWritten = false;
  let protectionOff = false;
  try {
    /* First. The service can refuse, and a refused save must change nothing. */
    if (serviceOpen) serviceWritten = await writeLoginService(currentPassword);
    /* Keep before the config read. These writes bump the config revision, and
     a config save built on an earlier read is refused as stale. */
    if (shouldWritePassword({ enabled, newPassword: pw })) {
      await apiPost('/api/auth/set-password', { password: pw, currentPassword, code });
      passwordWritten = true;
      /* Keep before the fields clear. Password managers read them on submit. */
      /** @type {HTMLFormElement|null} */ (el('sec-pw-form'))?.requestSubmit();
      clearNewPassword();
      const pwEl = inp('sec-pw');
      if (pwEl) pwEl.placeholder = `●●●●●●●●●● (${t('common.configured')})`;
    }
    const clearing = !enabled && _passwordSet;
    await apiPost('/api/auth/toggle', {
      enabled,
      currentPassword,
      allowedHosts: planned.includes('allowedHosts') ? allowedHosts : undefined,
    });
    protectionOff = clearing;

    const c = await apiGet('/api/config');
    c.settings = c.settings || {};
    const serverNow = generalServerFields(c.settings);
    const ownWrite = planned.includes('allowedHosts') ? ['allowedHosts'] : [];
    const expected = { ..._srvBase, server: advancedBase(_srvBase.server, ownWrite, serverNow) };
    const changed = fieldsToWrite(expected, form, serverNow).filter(k => !ownWrite.includes(k));
    const langChanged = changed.includes('language');
    if (changed.length) {
      applyGeneralFields(c.settings, changed, form);
      await apiPost('/api/config', c);
      state._settings = c.settings;
    }
    if (!enabled) {
      const pwEl = inp('sec-pw');
      if (pwEl) pwEl.placeholder = '';
      /* Whatever was typed was not stored. */
      clearNewPassword();
    }
    clearPveSecretInput();
    syncConnectionRows();
    _srvTrack?.reset();
    const after = await apiGet('/api/config').catch(() => null);
    if (after) showPveSecretState(!!after.settings?.server?.proxmox?.secretSet);
    const stored = generalServerFields(after?.settings ?? c.settings);
    _srvBase = {
      form: { ...form, proxmox: readGeneralFields().proxmox },
      server: advancedBase(_srvBase.server, [...ownWrite, ...changed], stored),
    };
    return { langChanged };
  } catch (e) {
    if (serviceWritten && e && typeof e === 'object') /** @type {any} */ (e).serviceWritten = true;
    if (passwordWritten && e && typeof e === 'object') /** @type {any} */ (e).passwordWritten = true;
    if (protectionOff && e && typeof e === 'object') /** @type {any} */ (e).protectionOff = true;
    throw e;
  }
}
