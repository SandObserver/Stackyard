const crypto = require('node:crypto');
const { on, json, checkOrigin, getIp, requestIdOf } = require('../router');
const { IS_DEMO, DEMO_READONLY_MSG } = require('../demo');
const { loadConfig, loadConfigForUpdate, saveConfig } = require('../config');
const log = require('../log');
const { fail, codeOf, KIND } = require('../api-error');
const {
  authActive,
  attemptAddress,
  rateLimit,
  readSession,
  newSessionId,
  resetSessions,
  makeToken,
  sessionCookies,
  sessionTimeLeft,
  setSessionCookie,
  isSecureRequest,
  SESSION_MAX_AGE_MS,
  SESSION_ABSOLUTE_MS,
} = require('../auth');
const {
  readAuthBody,
  refuseWrongCurrentPassword,
  auditService,
  auditStray,
  busy,
  connectionSignal,
  sessionEnded,
} = require('../sign-in-guard');
const { CALLBACK_PATH, RESULTS } = require('../oidc-contract');
const { storedService, signInService } = require('../oidc-store');
const oidc = require('../oidc');

const ATTEMPT_MS = 10 * 60 * 1000;
const NAME_MAX = 40;
const ID_MAX = 255;
const SECRET_MAX = 1024;
const ACCOUNTS_MAX = 20;
const PER_MINUTE = 30;

const str = v => (typeof v === 'string' ? v.trim() : '');
const isHttps = callback => callback.startsWith('https:');
/* The __Host- prefix stops a page on a sibling name from planting its own
   cookie. Browsers accept it only with Secure. */
const cookieBase = callback => (isHttps(callback) ? '__Host-sy-signin-' : 'sy-signin-');
const cookieName = (callback, state) =>
  cookieBase(callback) + crypto.createHash('sha256').update(state).digest('hex').slice(0, 16);

function attemptCookie(callback, name, value, maxAge) {
  const secure = isHttps(callback) ? ' Secure;' : '';
  return `${name}=${value}; HttpOnly;${secure} SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

/** The sign-ins this browser has under way. @returns {Map<string, string>} sealed attempt by cookie name */
function attemptCookies(req, callback) {
  const base = cookieBase(callback);
  const out = new Map();
  for (const part of (req.headers.cookie || '').split(';')) {
    const at = part.indexOf('=');
    const name = part.slice(0, Math.max(at, 0)).trim();
    if (name.startsWith(base) && /^[0-9a-f]{16}$/.test(name.slice(base.length)) && !out.has(name))
      out.set(name, part.slice(at + 1).trim());
  }
  return out;
}

/* Keep the limit. Too many of these cookies make every request too large for nginx. */
const ATTEMPTS_MAX = 3;
/** Every open sign-in but the newest ones, to make room for one more. @returns {string[]} cookie names */
function surplusAttempts(req, callback, secret) {
  return [...attemptCookies(req, callback)]
    .reverse()
    .map(([name, sealed]) => ({ name, exp: Number(oidc.unseal(sealed, secret)?.exp) || 0 }))
    .sort((a, b) => b.exp - a.exp)
    .filter(({ exp }, i) => i >= ATTEMPTS_MAX - 1 || exp <= Date.now())
    .map(({ name }) => name);
}

const limited = (req, key) => rateLimit(attemptAddress(getIp(req)), key, PER_MINUTE, 60_000);

const invalid = (res, code, error, detail, status = 400) =>
  json(res, status, { error, kind: KIND.INVALID, code, ...(detail ? { detail } : {}) });

const changedElsewhere = res =>
  invalid(res, 'invalid.oidc-changed', 'The login service changed since this page was loaded.', undefined, 409);
const notSetUp = res => invalid(res, 'invalid.oidc-missing', 'No login service is set up.', undefined, 409);

/** Refuses a request that is not a signed-in write. @returns {boolean} */
function refusedWrite(req, res) {
  if (IS_DEMO) {
    json(res, 403, { error: DEMO_READONLY_MSG, kind: KIND.BLOCKED, code: 'blocked.read-only' });
    return true;
  }
  if (!checkOrigin(req, res)) return true;
  const cfg = loadConfig();
  if (authActive(cfg) && readSession(req, cfg)) return false;
  invalid(res, 'invalid.oidc-needs-password', 'Turn on Password Protection first.');
  return true;
}

function publicService(cfg) {
  const s = storedService(cfg);
  if (!s) return { configured: false, accounts: [] };
  return {
    configured: true,
    name: s.name,
    address: s.issuer,
    clientId: s.clientId,
    callback: s.callback,
    accounts: s.accounts.map(({ id, label, connectedAt }) => ({ id, label, connectedAt })),
  };
}

on('GET', '/api/auth/oidc', (_, res) => json(res, 200, publicService(loadConfig())));

/* Ends every session but the caller's, whose cookie is replaced. Keep its
   sign-in time. A new one lets a stolen session outlive its limit. */
/** @param {import('http').IncomingMessage} req @param {import('http').ServerResponse} res @param {any} cfg
    @param {number} createdAt when the caller signed in */
function signOutOthers(req, res, cfg, createdAt) {
  const auth = cfg.settings.auth;
  resetSessions(auth);
  return () =>
    setSessionCookie(
      res,
      makeToken(newSessionId(), auth.secret, createdAt),
      isSecureRequest(req),
      sessionTimeLeft(createdAt),
    );
}

/** @param {any} body @param {import('../oidc-store').Service | null} had */
function readForm(body, had) {
  const typed = str(body.address);
  const clientId = str(body.clientId);
  const secret = str(body.clientSecret);
  const form = { typed, clientId, secret, name: '', callback: '', same: false };
  if (!typed) return { form };
  const refuse = (code, error, detail) => ({ refusal: { code, error, detail } });
  if (!clientId || clientId.length > ID_MAX || /\p{C}/u.test(clientId))
    return refuse('invalid.oidc-client-id', 'A client ID is needed.');
  form.callback = oidc.callbackAddress(body.callback) ?? '';
  if (!form.callback)
    return refuse('invalid.oidc-callback', 'The callback address must use https.', { path: CALLBACK_PATH });
  form.same = !!had && had.clientId === clientId && sameService(had.issuer, typed);
  /* Never send the stored secret to a service it was not stored for. */
  if (!secret && !form.same) return refuse('invalid.oidc-secret', 'A client secret is needed.');
  if (secret.length > SECRET_MAX) return refuse('invalid.oidc-secret', 'The client secret is too long.');
  form.name = [...str(body.name).replace(/\p{C}/gu, '')].slice(0, NAME_MAX).join('');
  return { form };
}

const identity = s => JSON.stringify(s ? [s.issuer, s.clientId, s.callback] : null);

on('POST', '/api/auth/oidc', async (req, res) => {
  if (refusedWrite(req, res)) return;
  const until = oidc.deadline();
  const signal = connectionSignal(res);
  try {
    const body = await readAuthBody(req, res);
    if (!body) return;
    const before = loadConfig();
    const had = storedService(before);
    const { form, refusal } = readForm(body, had);
    if (refusal) return invalid(res, refusal.code, refusal.error, refusal.detail);
    const { typed, clientId, secret, callback, same } = form;
    const given = body.currentPassword;
    /* Keep the password check. With a session alone, someone could point the
       owner's next sign-in at a service of their own. */
    if (had && !(same && had.callback === callback && !secret) && typeof given !== 'string')
      return changedElsewhere(res);
    const { passwordHash } = before.settings.auth;
    if (typeof given === 'string' && (await refuseWrongCurrentPassword(req, res, passwordHash, given, signal))) return;
    const issuer = typed && (same && had ? had.issuer : (await oidc.lookUp(typed, until)).issuer);
    /* Keep. A change stored after the browser was told it failed is never noticed. */
    if (signal.aborted) return;
    const cfg = loadConfigForUpdate();
    const session = authActive(cfg) ? readSession(req, cfg) : null;
    if (!session) return sessionEnded(res);
    const now = storedService(cfg);
    if (identity(now) !== identity(had)) return changedElsewhere(res);
    const kept = !!now && now.issuer === issuer && now.clientId === clientId;
    const removed = kept ? 0 : (now?.accounts.length ?? 0);
    if (!issuer) delete cfg.settings.auth.oidc;
    else
      cfg.settings.auth.oidc = {
        name: form.name || new URL(issuer).hostname,
        issuer,
        clientId,
        clientSecret: secret || now?.clientSecret,
        callback,
        accounts: kept ? now.accounts : [],
      };
    const reissue = removed ? signOutOthers(req, res, cfg, session.createdAt) : null;
    saveConfig(cfg);
    reissue?.();
    log.audit(issuer ? 'login service saved' : 'login service removed', {
      ip: getIp(req),
      ...(issuer ? { issuer } : {}),
      ...(removed ? { accountsRemoved: removed } : {}),
    });
    json(res, 200, { ok: true, ...publicService(cfg) });
  } catch (e) {
    if (/** @type {any} */ (e).busy) return busy(res);
    fail(res, e, { status: 400 });
  }
});

const sameService = (issuer, typed) => typed === issuer || oidc.addressBase(typed) === oidc.addressBase(issuer);

on('POST', '/api/auth/oidc/remove', async (req, res) => {
  if (refusedWrite(req, res)) return;
  try {
    const body = await readAuthBody(req, res);
    if (!body) return;
    const cfg = loadConfigForUpdate();
    const session = readSession(req, cfg);
    if (!session) return sessionEnded(res);
    const s = storedService(cfg);
    const account = s?.accounts.find(a => a.id === body.id);
    if (!s || !account) return invalid(res, 'invalid.oidc-account', 'That account is not connected.', undefined, 404);
    s.accounts = s.accounts.filter(a => a !== account);
    const reissue = signOutOthers(req, res, cfg, session.createdAt);
    saveConfig(cfg);
    reissue();
    log.audit('login account removed', { ip: getIp(req), account: account.label });
    json(res, 200, { ok: true, ...publicService(cfg) });
  } catch (e) {
    fail(res, e, { status: 400 });
  }
});

/* Sends the address, not a redirect. The page's form-action policy refuses a
   form that ends on another site. */
/** @param {import('http').IncomingMessage} req @param {import('http').ServerResponse} res
    @param {import('../oidc-store').Service} service
    @param {{ secret: string, session?: { sessionId: string, createdAt: number, iat: number } | null, dashboard?: boolean, until?: number }} o */
async function begin(req, res, service, { secret, session = null, dashboard = false, until }) {
  if (new URL(service.callback).origin !== req.headers.origin)
    return invalid(res, 'invalid.oidc-wrong-address', 'Open Stackyard at the callback address.', {
      address: new URL(service.callback).origin,
    });
  const p = await oidc.provider(service.issuer, { fresh: !!session, until });
  const attempt = oidc.newAttempt();
  const url = oidc.authorizeUrl(p, { ...service, ...attempt, profile: !!session });
  const ends = session
    ? Math.min(
        ATTEMPT_MS,
        session.iat + SESSION_MAX_AGE_MS - Date.now(),
        session.createdAt + SESSION_ABSOLUTE_MS - Date.now(),
      )
    : ATTEMPT_MS;
  const sealed = oidc.seal(
    {
      ...attempt,
      exp: Date.now() + ends,
      issuer: service.issuer,
      clientId: service.clientId,
      ...(session ? { connect: session.sessionId } : {}),
      ...(dashboard ? { dashboard } : {}),
    },
    secret,
  );
  const { callback } = service;
  for (const name of surplusAttempts(req, callback, secret))
    res.appendHeader('Set-Cookie', attemptCookie(callback, name, '', 0));
  res.appendHeader(
    'Set-Cookie',
    attemptCookie(callback, cookieName(callback, attempt.state), sealed, ATTEMPT_MS / 1000),
  );
  json(res, 200, { ok: true, url });
}

on('POST', '/api/auth/oidc/start', async (req, res) => {
  if (IS_DEMO) return json(res, 403, { error: DEMO_READONLY_MSG, kind: KIND.BLOCKED, code: 'blocked.read-only' });
  if (!checkOrigin(req, res)) return;
  try {
    const body = await readAuthBody(req, res);
    if (!body) return;
    const cfg = loadConfig();
    const service = signInService(req, cfg);
    if (!service) return notSetUp(res);
    /* Keep after the name check. A page on another site that points its name at
       this server must not use up the owner's count. */
    const limit = limited(req, 'oidc-start');
    if (limit) return json(res, 429, { error: limit, kind: KIND.BLOCKED, code: 'blocked.rate-limit' });
    await begin(req, res, service, { secret: cfg.settings.auth.secret, dashboard: body.dashboard === true });
  } catch (e) {
    const request = requestIdOf(res);
    auditService('login failed', { ip: getIp(req), via: 'login service', reason: log.reason(e), request });
    fail(res, e, { status: 502, quiet: true });
  }
});

on('POST', '/api/auth/oidc/connect', async (req, res) => {
  if (refusedWrite(req, res)) return;
  const until = oidc.deadline();
  const signal = connectionSignal(res);
  try {
    const body = await readAuthBody(req, res);
    if (!body) return;
    const before = loadConfig();
    if (!storedService(before)) return notSetUp(res);
    const { passwordHash } = before.settings.auth;
    if (await refuseWrongCurrentPassword(req, res, passwordHash, body.currentPassword, signal)) return;
    const cfg = loadConfig();
    const session = readSession(req, cfg);
    if (!session) return sessionEnded(res);
    const service = storedService(cfg);
    if (!service) return notSetUp(res);
    if (service.accounts.length >= ACCOUNTS_MAX)
      return invalid(res, 'invalid.oidc-too-many', 'Too many accounts are connected.', { max: ACCOUNTS_MAX });
    await begin(req, res, service, { secret: cfg.settings.auth.secret, session, until });
  } catch (e) {
    if (/** @type {any} */ (e).busy) return busy(res);
    fail(res, e, { status: 502 });
  }
});

/* A sign-in works once. Evicting the oldest keeps a flood from filling memory. */
const USED_MAX = 10_000;
/** @type {Map<string, number>} */
const _used = new Map();
function firstUse(state, exp) {
  const now = Date.now();
  for (const [k, until] of _used) {
    if (until > now && _used.size < USED_MAX) break;
    _used.delete(k);
  }
  if (_used.has(state)) return false;
  _used.set(state, exp);
  return true;
}

/** @type {Readonly<Record<string, string>>} */
const REFUSALS = Object.freeze({
  access_denied: 'cancelled',
  unauthorized_client: 'client',
  invalid_scope: 'client',
  invalid_request: 'client',
  unsupported_response_type: 'client',
  server_error: 'failed',
  temporarily_unavailable: 'unreachable',
});

/** @type {Readonly<Record<string, string>>} */
const RESULT_OF = Object.freeze({
  'upstream.oidc-signing-key': 'signing-key',
  'upstream.oidc-algorithm': 'algorithm',
  'upstream.oidc-client': 'client',
  'upstream.oidc-clock': 'clock',
  'upstream.oidc-down': 'unreachable',
  'upstream.oidc-not-found': 'unreachable',
  'network.self-signed': 'certificate',
  'network.self-signed-public': 'certificate',
  'network.tls-untrusted': 'certificate',
  'network.tls-expired': 'certificate',
  'internal.disk-full': 'disk-full',
  'internal.config-not-writable': 'not-writable',
  'internal.config-file-mounted': 'file-mounted',
});

/** What the page says. Only these words reach its address. @param {unknown} e */
function resultOf(e) {
  const code = codeOf(e);
  if (Object.hasOwn(RESULT_OF, code)) return RESULT_OF[code];
  return /^(network|timeout)\b/.test(code) ? 'unreachable' : 'failed';
}

/** The one value of a query field, null when it is absent, undefined when it repeats.
    @param {URLSearchParams} q @param {string} name */
function single(q, name) {
  const all = q.getAll(name);
  return all.length > 1 ? undefined : (all[0] ?? null);
}

/* Whatever happens, this answers with one of a fixed set of local addresses.
   Never build it from the request. */
on('GET', CALLBACK_PATH, async (req, res, u) => {
  const ip = getIp(req);
  let dashboard = false;
  let connecting = false;
  const leave = page => {
    res.writeHead(302, { Location: page, 'Cache-Control': 'no-store', 'Content-Length': 0 });
    res.end();
  };
  const go = result => {
    const word = RESULTS.includes(result) ? result : 'failed';
    leave(`/admin?${dashboard ? 'next=%2F&' : ''}signin=${word}`);
  };
  /* Never put a value from the request in `reason`. */
  const refuse = (result, reason, audit = auditService) => {
    audit(connecting ? 'login account not connected' : 'login failed', { ip, via: 'login service', reason });
    go(result);
  };
  const cfg = loadConfig();
  const service = storedService(cfg);
  if (!service) return refuse('expired', 'no login service is set up', auditStray);
  const q = u.searchParams;
  const state = single(q, 'state');
  const cookies = attemptCookies(req, service.callback);
  const name = cookieName(service.callback, state || '');
  const sealed = cookies.get(name);
  const secret = cfg.settings.auth.secret;
  const attempt = sealed && secret ? oidc.unseal(sealed, secret) : null;
  /* Keep the cookie and the count when the state is wrong. Any site can send a
     browser here, and must not end or block a sign-in under way. */
  if (sealed ? attempt && !oidc.sameText(state, attempt.state) : cookies.size)
    return refuse('expired', 'the reply does not belong to this sign-in', auditStray);
  connecting = !!attempt?.connect;
  if (attempt && limited(req, 'oidc-callback')) return refuse('busy', 'too many replies from this address', auditStray);
  if (sealed) res.appendHeader('Set-Cookie', attemptCookie(service.callback, name, '', 0));
  if (!attempt)
    return refuse('expired', sealed ? 'the sign-in cookie is not valid' : 'no sign-in cookie was sent', auditStray);
  dashboard = attempt.dashboard === true;
  if (!(attempt.exp > Date.now())) return refuse('expired', 'the sign-in took too long');
  if (attempt.issuer !== service.issuer || attempt.clientId !== service.clientId)
    return refuse('expired', 'the login service changed');
  if (!firstUse(attempt.state, attempt.exp)) return refuse('expired', 'the reply was already used', auditStray);
  const responseIss = single(q, 'iss');
  const error = single(q, 'error');
  if (error !== null) {
    const ours = responseIss === null || responseIss === service.issuer;
    const known = ours && error && Object.hasOwn(REFUSALS, error) ? REFUSALS[error] : '';
    return refuse(known || 'failed', `the service answered with an error (${known ? error : 'no known error'})`);
  }
  const code = single(q, 'code');
  if (!code || responseIss === undefined) return refuse('failed', 'the reply has no code');
  try {
    const { sub, label } = await oidc.finish(service.issuer, {
      clientId: service.clientId,
      clientSecret: service.clientSecret,
      callback: service.callback,
      code,
      verifier: attempt.verifier,
      nonce: attempt.nonce,
      responseIss,
      label: connecting,
    });
    /* No await from here. The password, the service or the accounts may have
       changed while the service answered. */
    const fresh = loadConfigForUpdate();
    const now = storedService(fresh);
    if (!now || identity(now) !== identity(service)) return refuse('expired', 'the login service changed');
    if (fresh.settings.auth.secret !== secret) return refuse('expired', 'all sessions were ended');
    if (connecting) {
      if (!(attempt.exp > Date.now()) || Object.hasOwn(fresh.settings.auth.revoked || {}, attempt.connect))
        return refuse('expired', 'the session ended');
      if (!connectAccount(now, sub, label)) return refuse('too-many', 'too many accounts are connected');
      saveConfig(fresh);
      log.audit('login account connected', { ip, account: label || oidc.labelFrom({ name: sub }) });
      return go('connected');
    }
    if (!now.accounts.some(a => a.sub === sub)) return refuse('not-connected', 'account not connected');
    log.audit('login success', { ip, via: 'login service' });
    for (const line of sessionCookies(makeToken(newSessionId(), secret), isHttps(service.callback)))
      res.appendHeader('Set-Cookie', line);
    leave(dashboard ? '/' : '/admin');
  } catch (e) {
    refuse(resultOf(e), log.reason(e));
  }
});

function connectAccount(service, sub, label) {
  const known = service.accounts.find(a => a.sub === sub);
  if (known) {
    known.label = label || known.label;
    return true;
  }
  if (service.accounts.length >= ACCOUNTS_MAX) return false;
  const id = crypto.randomBytes(8).toString('hex');
  service.accounts.push({ id, sub, label: label || oidc.labelFrom({ name: sub }) || id, connectedAt: Date.now() });
  return true;
}

module.exports = { _used, ACCOUNTS_MAX };
