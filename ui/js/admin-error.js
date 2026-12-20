/* Maps the API's structured error to what the admin UI should do about it. Keep
   it free of the DOM and of imports: its tests load it directly.

   The API's `code` is the whole input. `error` is prose the server wrote for a
   log; it is never translated and never shown. Advice therefore carries a
   translation key and its variables, never finished text. */

export const KIND = Object.freeze({
  NETWORK: 'network',
  TIMEOUT: 'timeout',
  BLOCKED: 'blocked',
  AUTH: 'auth',
  UPSTREAM: 'upstream',
  INVALID: 'invalid',
  INTERNAL: 'internal',
});

export const TONE = Object.freeze({ WARN: 'warn', ERROR: 'error' });

export const BY_CODE = Object.freeze({
  'auth.upstream': 'adminError.keyRejected',
  'auth.permission': 'adminError.permissionMissing',
  'upstream.rate-limit': 'adminError.rateLimited',
  'upstream.unsplash-limit': 'adminError.unsplashLimit',
  'blocked.private-address': 'adminError.privateAddress',
  'invalid.origin': 'adminError.originMismatch',
  'blocked.busy': 'adminError.busy',
  'invalid.not-a-config': 'toast.importNotStackyard',
  'invalid.missing-id': 'adminError.missingId',
  'invalid.stale': 'toast.dashboardChangedElsewhere',
  'blocked.link-local': 'adminError.linkLocal',
  'invalid.retype': 'adminError.retype',
  'upstream.redirect': 'adminError.redirect',
  'upstream.too-large': 'adminError.responseTooLarge',
  'network.tls-ignored': 'adminError.tlsIgnored',
  'network.tls-untrusted': 'adminError.tlsUntrusted',
  'blocked.read-only': 'adminError.readOnly',
  'invalid.too-large': 'toast.imageTooLarge',
  'invalid.file-type': 'adminError.fileType',
  'invalid.url': 'adminError.invalidUrl',
  'upstream.refused': 'adminError.socketRefused',
  'upstream.not-docker': 'adminError.notSocketProxy',
  'invalid.socket-missing': 'adminError.socketMissing',
  'upstream.too-many-containers': 'toast.importDockerTooLarge',
  'blocked.unresolved': 'adminError.unreachable',
  'invalid.duplicate-id': 'adminError.duplicateId',
  'invalid.keep-current-address': 'toast.allowedHostsKeepCurrent',
  'invalid.duplicate-row-id': 'adminError.duplicateRowId',
  'invalid.missing-children': 'adminError.missingChildren',
  'invalid.bad-children': 'adminError.badChildren',
  'invalid.unsafe-link': 'adminError.unsafeLink',
  'invalid.bad-item': 'adminError.badItem',
  'invalid.reserved-id': 'adminError.reservedId',
  'invalid.bad-setting': 'adminError.badSetting',
  'invalid.dock-full': 'app.dockFull',
  'invalid.healthcheck-target': 'adminError.healthcheckTarget',
  'invalid.config-too-large': 'adminError.configTooLarge',
  'invalid.newer-config': 'adminError.newerConfig',
  'internal.disk-full': 'adminError.diskFull',
  'internal.config-not-writable': 'adminError.configNotWritable',
  'internal.icons-not-writable': 'adminError.iconsNotWritable',
  'internal.config-file-mounted': 'adminError.configFileMounted',
  'invalid.too-many-items': 'adminError.tooManyItems',
  'network.refused': 'adminError.refused',
  'network.not-found': 'adminError.hostNotFound',
  'network.unreachable': 'adminError.hostUnreachable',
  'network.reset': 'adminError.connectionReset',
  'network.not-http': 'adminError.notHttp',
  'network.self-signed': 'adminError.selfSigned',
  'network.self-signed-public': 'adminError.selfSignedPublic',
  'network.tls-expired': 'adminError.tlsExpired',
  'timeout.no-answer': 'adminError.timedOut',
  'blocked.demo': 'adminError.demoOutbound',
  'invalid.proxmox-token': 'adminError.proxmoxToken',
  'invalid.proxmox-missing': 'adminError.proxmoxMissing',
  'upstream.proxmox-refused': 'adminError.proxmoxRefused',
  'upstream.proxmox-permission': 'adminError.proxmoxPermission',
  'upstream.not-proxmox': 'adminError.notProxmox',
  'invalid.oidc-address': 'adminError.oidcAddress',
  'upstream.oidc-not-found': 'adminError.oidcNotFound',
  'upstream.oidc-issuer': 'adminError.oidcIssuer',
  'upstream.oidc-unsupported': 'adminError.oidcUnsupported',
  'invalid.oidc-client-id': 'adminError.oidcClientId',
  'invalid.oidc-secret': 'adminError.oidcSecret',
  'invalid.oidc-callback': 'adminError.oidcCallback',
  'invalid.oidc-wrong-address': 'adminError.oidcWrongAddress',
  'invalid.oidc-too-many': 'adminError.oidcTooMany',
  'invalid.oidc-missing': 'adminError.oidcMissing',
  'invalid.oidc-needs-password': 'adminError.oidcNeedsPassword',
  'invalid.oidc-account': 'adminError.oidcAccount',
  'invalid.oidc-changed': 'toast.settingsChangedElsewhere',
  'upstream.oidc-signing-key': 'login.resultSigningKey',
  'upstream.oidc-algorithm': 'login.resultAlgorithm',
  'upstream.oidc-down': 'adminError.oidcDown',
});

const BY_KIND = Object.freeze({
  [KIND.NETWORK]: 'adminError.unreachable',
  [KIND.TIMEOUT]: 'adminError.unreachable',
  [KIND.BLOCKED]: 'adminError.genericBlocked',
  [KIND.AUTH]: 'adminError.sessionExpired',
  [KIND.UPSTREAM]: 'adminError.genericUpstream',
  [KIND.INVALID]: 'adminError.genericInvalid',
  [KIND.INTERNAL]: 'adminError.genericInternal',
});

/* Each key is a whole sentence. Composing one from a fragment and a number puts
   word order in the code and breaks every language that does not share it. */
function statusKey(status) {
  if (status === 404) return 'adminError.statusNotFound';
  if (status === 405) return 'adminError.statusMethod';
  if (status === 407) return 'adminError.statusProxyAuth';
  if (status >= 500) return 'adminError.statusServer';
  return 'adminError.statusOther';
}

export function readError(e) {
  const kind = e && typeof e.kind === 'string' && Object.values(KIND).includes(e.kind) ? e.kind : KIND.INTERNAL;
  const detail = e && e.detail && typeof e.detail === 'object' ? e.detail : null;
  const code = e && typeof e.code === 'string' && e.code ? e.code : kind;
  return { kind, code, detail };
}

/* Placeholders only. A value is an id, a status or a limit, never a sentence. */
/** @param {Record<string, unknown> | null} detail @returns {Record<string, unknown> | null} */
function detailVars(detail) {
  if (!detail) return null;
  /** @type {Record<string, unknown>} */
  const vars = {};
  for (const [k, v] of Object.entries(detail)) {
    if (k === 'reason') continue;
    if (typeof v === 'number' || (typeof v === 'string' && v.length <= 200)) vars[k] = v;
  }
  return Object.keys(vars).length ? vars : null;
}

function adviceFor(read) {
  const { kind, code, detail } = read;
  const status = detail && typeof detail.status === 'number' ? detail.status : null;
  if (code === 'blocked.rate-limit') return rateLimitAdvice(detail);
  if (code === 'upstream.status' && status !== null) return { key: statusKey(status), vars: { status } };
  if (BY_CODE[code]) {
    const vars = detailVars(detail);
    return vars ? { key: BY_CODE[code], vars } : { key: BY_CODE[code] };
  }
  return { key: BY_KIND[kind] || BY_KIND[KIND.INTERNAL] };
}

/** @param {Record<string, unknown> | null} detail */
function rateLimitAdvice(detail) {
  const minutes = detail && Number.isInteger(detail.minutes) && Number(detail.minutes) > 0 ? Number(detail.minutes) : 0;
  return minutes ? { key: 'toast.tooManyAttemptsWait', vars: { count: minutes } } : { key: 'toast.tooManyAttempts' };
}

/** @param {unknown} e */
function unanswered(e) {
  return e instanceof TypeError && !(/** @type {any} */ (e).kind);
}

/* navigator.onLine is only a hint: it is true on a network with no route to
   Stackyard. Only its false is trusted. */
/** @returns {string} the catalogue key for a request nothing answered */
export const offlineKey = () =>
  /** @type {any} */ (globalThis).navigator?.onLine === false ? 'adminError.deviceOffline' : 'adminError.offline';

/** What to show for a failed request to the API's own routes.
    @param {unknown} e @returns {{ key: string, vars?: Record<string, unknown> }} */
export function errorAdvice(e) {
  if (unanswered(e)) return { key: offlineKey() };
  return adviceFor(readError(e));
}

/* The probe's hint already says why nothing answered and what to change. */
/** @param {unknown} probe @returns {{ key: string, vars?: Record<string, unknown> }} */
export function socketProbeAdvice(probe) {
  const read = readError(probe);
  return read.code === KIND.NETWORK ? { key: 'adminError.noConnection' } : adviceFor(read);
}

export function badgeErrorAdvice(e) {
  const read = readError(e);
  const { kind, code, detail } = read;
  const status = detail && typeof detail.status === 'number' ? detail.status : null;

  if (kind === KIND.AUTH && (code === KIND.AUTH || code === 'auth.session')) {
    return { tone: TONE.ERROR, code, key: 'adminError.sessionExpired', openAuth: false, sessionExpired: true };
  }

  if (kind === KIND.UPSTREAM && (status === 401 || status === 403)) {
    return { tone: TONE.WARN, code, key: 'adminError.authRequired', openAuth: true, sessionExpired: false };
  }

  const warn =
    kind === KIND.NETWORK || kind === KIND.TIMEOUT || kind === KIND.AUTH || code === 'blocked.private-address';
  return { ...adviceFor(read), code, tone: warn ? TONE.WARN : TONE.ERROR, openAuth: false, sessionExpired: false };
}

export function optionsErrorAdvice(e) {
  const { tone, key, vars, code } = badgeErrorAdvice(e);
  return vars ? { tone, code, key, vars } : { tone, code, key };
}

/** @param {unknown} e @returns {{ key: string, vars?: Record<string, unknown> }} */
export function loginErrorAdvice(e) {
  const { kind, code, detail } = readError(e);
  if (code === 'blocked.rate-limit') return rateLimitAdvice(detail);
  if (kind === KIND.AUTH) return { key: 'login.incorrect' };
  if (code === 'invalid.origin' || code === 'blocked.busy') return { key: BY_CODE[code] };
  if (unanswered(e)) return { key: offlineKey() };
  return { key: 'adminError.genericInternal' };
}

const UNTRUSTED = new Set(['network.self-signed', 'network.self-signed-public', 'network.tls-untrusted']);

/** What to show in Settings when Stackyard could not use the login service.
    @param {unknown} e @returns {{ key: string, vars?: Record<string, unknown> }} */
export function loginServiceAdvice(e) {
  if (UNTRUSTED.has(readError(e).code)) return { key: 'adminError.oidcCertificate' };
  const advice = errorAdvice(e);
  return advice.key === BY_KIND[KIND.NETWORK] ? { key: 'adminError.oidcUnreachable' } : advice;
}

/* Only the owner can fix an `owner` problem, and needs the password for it. */
/** @typedef {{ key: string, vars?: Record<string, unknown>, owner?: boolean }} SignInAdvice */

/** Why the login service button could not start.
    @param {unknown} e @returns {SignInAdvice} */
export function serviceErrorAdvice(e) {
  const { kind, code } = readError(e);
  if (unanswered(e)) return errorAdvice(e);
  if (UNTRUSTED.has(code) || code === 'network.tls-expired') return { key: 'login.resultCertificate', owner: true };
  if (
    kind === KIND.NETWORK ||
    kind === KIND.TIMEOUT ||
    code === 'upstream.oidc-not-found' ||
    code === 'upstream.oidc-down'
  )
    return { key: 'login.resultUnreachable' };
  const advice = errorAdvice(e);
  return kind === KIND.UPSTREAM ? Object.assign(advice, { owner: true }) : advice;
}

const SIGN_IN_RESULT = Object.freeze({
  connected: 'login.resultConnected',
  cancelled: 'login.resultCancelled',
  expired: 'login.resultExpired',
  'not-connected': 'login.resultNotConnected',
  unreachable: 'login.resultUnreachable',
  busy: 'toast.tooManyAttempts',
});
const OWNER_RESULT = Object.freeze({
  'signing-key': 'login.resultSigningKey',
  algorithm: 'login.resultAlgorithm',
  certificate: 'login.resultCertificate',
  client: 'login.resultClient',
  clock: 'login.resultClock',
  'disk-full': 'adminError.diskFull',
  'not-writable': 'adminError.configNotWritable',
  'file-mounted': 'adminError.configFileMounted',
  'too-many': 'login.resultTooMany',
  failed: 'login.resultFailed',
});

/** The message for the word the server put in the address. Any other word is
    ignored: anyone can write one there.
    @param {string} search @returns {(SignInAdvice & { ok: boolean }) | null} */
export function signInResult(search) {
  const word = new URLSearchParams(search).get('signin') || '';
  if (Object.hasOwn(OWNER_RESULT, word)) return { key: OWNER_RESULT[word], ok: false, owner: true };
  return Object.hasOwn(SIGN_IN_RESULT, word) ? { key: SIGN_IN_RESULT[word], ok: word === 'connected' } : null;
}

const PASSWORD_REFUSAL = Object.freeze({
  'invalid.setup-code': 'hostBlock.codeWrong',
  'invalid.current-password': 'toast.currentPasswordWrong',
  'invalid.password-changed': 'toast.passwordChangedElsewhere',
  'invalid.password-short': 'hostBlock.tooShort',
  'invalid.password-long': 'hostBlock.tooLong',
  'invalid.password-common': 'pwStrength.common',
});

/** The message for a refused password write, or '' when the code is not one.
    @param {unknown} e @returns {string} */
export function passwordRefusalKey(e) {
  const { code } = readError(e);
  return Object.hasOwn(PASSWORD_REFUSAL, code) ? PASSWORD_REFUSAL[code] : '';
}

/* A first-run password is refused as auth or as changed when another tab or
   device set one first. */
/** @param {unknown} e @returns {string} */
export function setupErrorKey(e) {
  const { kind, code } = readError(e);
  if (kind === KIND.AUTH) return 'toast.passwordChangedElsewhere';
  const refusal = passwordRefusalKey(e);
  if (refusal) return refusal;
  const shown = code.startsWith('internal.') || code === 'invalid.origin' || code === 'blocked.busy';
  if (shown && BY_CODE[code]) return BY_CODE[code];
  return 'setup.failed';
}
