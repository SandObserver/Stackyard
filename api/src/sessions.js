const crypto = require('node:crypto');
const { loadConfig, loadConfigForUpdate, saveConfig } = require('./config');
const { decodeOrRaw } = require('./percent-decode');
const { trustedProxyHttps } = require('./front-proxy');
const { authActive, authBlock } = require('./auth-state');

const SESSION_ID_BYTES = 24;
const newSessionId = () => crypto.randomBytes(SESSION_ID_BYTES).toString('hex');

/* The signed issued-at inside the token is the control. The cookie Max-Age is a
   browser hint that must stay in sync with it. This is an idle window:
   refreshSession reissues a session that is in use. */
const DEFAULT_MAX_AGE_HOURS = 12;
const _maxAgeDays = Number(process.env.SESSION_MAX_AGE_DAYS);
const SESSION_MAX_AGE_MS = _maxAgeDays > 0 ? _maxAgeDays * 24 * 60 * 60 * 1000 : DEFAULT_MAX_AGE_HOURS * 60 * 60 * 1000;

const RENEW_AFTER_MS = SESSION_MAX_AGE_MS / 2;

/* Renewal never extends a session past this, counted from sign-in. */
const SESSION_ABSOLUTE_MS = Math.max(30 * 24 * 60 * 60 * 1000, SESSION_MAX_AGE_MS);

/* `${sessionId}.${createdAt}.${issuedAt}.${sig}`, where sig covers the rest.
   The signed timestamps enforce both lifetimes with no session store. */
function makeToken(sessionId, secret, createdAt = Date.now()) {
  const payload = `${sessionId}.${createdAt}.${Date.now()}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

/** @param {string} token @param {string} secret
    @returns {{ sessionId: string, createdAt: number, iat: number }|null} */
function readToken(token, secret) {
  const parts = token.split('.');
  /* Three parts is the format before createdAt. Its issued-at stands in. */
  if (parts.length !== 3 && parts.length !== 4) return null;
  const [sessionId, ...times] = parts;
  const sig = times.pop() ?? '';
  if (sig.length !== 64 || !/^[0-9a-f]+$/.test(sig)) return null;
  if (!times.every(t => /^[0-9]+$/.test(t))) return null;
  const expected = crypto
    .createHmac('sha256', secret)
    .update([sessionId, ...times].join('.'))
    .digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'))) return null;
  const iat = Number(times.at(-1));
  const createdAt = Number(times[0]);
  const now = Date.now();
  if (now - iat > SESSION_MAX_AGE_MS || now - createdAt > SESSION_ABSOLUTE_MS) return null;
  return { sessionId, createdAt, iat };
}

function verifyToken(token, secret) {
  return readToken(token, secret)?.sessionId ?? null;
}

const TRUST_PROXY = process.env.TRUST_PROXY === 'true';

/* A Secure cookie set over plain HTTP, the normal case on a LAN, is dropped by
   the browser and breaks login with no visible error. */
function isSecureRequest(req) {
  if (req.socket?.encrypted) return true;
  if (trustedProxyHttps(req)) return true;
  if (TRUST_PROXY) {
    const proto = req.headers['x-forwarded-proto'];
    if (proto && proto.split(',')[0].trim().toLowerCase() === 'https') return true;
  }
  return pageScheme(req) === 'https:';
}

function pageScheme(req) {
  const source = req.headers.origin || req.headers.referer;
  if (typeof source !== 'string') return null;
  try {
    return new URL(source).protocol;
  } catch {
    return null;
  }
}

/* The __Host- name stops a page on a sibling name from planting a session.
   Browsers accept it only with Secure. */
const COOKIE = 'ds';
const SECURE_COOKIE = '__Host-ds';
const cookieLine = (name, value, secure, maxAge) =>
  `${name}=${value}; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Strict; Path=/; Max-Age=${maxAge}`;

/** @returns {string[]} */
function sessionCookies(token, secure, maxAgeMs = SESSION_MAX_AGE_MS) {
  const maxAge = Math.floor(maxAgeMs / 1000);
  if (!secure) return [cookieLine(COOKIE, token, false, maxAge)];
  /* Keep the second line. An earlier release set the plain name here, and that
     session would outlive this one. */
  return [cookieLine(SECURE_COOKIE, token, true, maxAge), cookieLine(COOKIE, '', true, 0)];
}

function setSessionCookie(res, token, secure, maxAgeMs) {
  res.setHeader('Set-Cookie', sessionCookies(token, secure, maxAgeMs));
}

function clearSessionCookie(res, secure) {
  const lines = [cookieLine(COOKIE, '', secure, 0)];
  if (secure) lines.unshift(cookieLine(SECURE_COOKIE, '', true, 0));
  res.setHeader('Set-Cookie', lines);
}

/* Every session cookie the request carries. Do not keep only one: a host on the parent
   domain can set its own, and the owner then fails every request. Decode
   without throwing: a stray '%' in any cookie on the domain would otherwise
   fail every authenticated request. */
function sessionTokens(req) {
  const out = [];
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k.trim() === COOKIE || k.trim() === SECURE_COOKIE) out.push(decodeOrRaw(v.join('=')));
  }
  return out;
}

function readSessions(req, cfg) {
  const auth = cfg.settings?.auth;
  if (!auth?.secret) return [];
  return sessionTokens(req).flatMap(token => {
    const read = readToken(token, auth.secret);
    return read && !Object.hasOwn(auth.revoked || {}, read.sessionId) ? [read] : [];
  });
}

const readSession = (req, cfg) => readSessions(req, cfg)[0] ?? null;

/* A record is pruned only once every copy of its session has expired. Pruning
   earlier makes a signed-out token valid again. Copies renewed from a
   three-part token can carry a later sign-in time than the caller's. */
function revokeSession(req) {
  const live = readSessions(req, loadConfig());
  if (!live.length) return false;
  const cfg = loadConfigForUpdate();
  const auth = authBlock(cfg);
  const now = Date.now();
  const revoked = {};
  for (const [id, until] of Object.entries(auth.revoked || {})) if (until > now) revoked[id] = until;
  for (const { sessionId } of live) revoked[sessionId] = now + SESSION_ABSOLUTE_MS;
  auth.revoked = revoked;
  saveConfig(cfg, { keepRev: true });
  return true;
}

function isAuthenticated(req) {
  const cfg = loadConfig();
  if (!authActive(cfg)) return true;
  return !!readSession(req, cfg);
}

const sessionTimeLeft = createdAt => Math.min(SESSION_MAX_AGE_MS, createdAt + SESSION_ABSOLUTE_MS - Date.now());

/* Extend a session that is still in use. The identifier and sign-in time are
   carried over and only the issued-at moves, so this lengthens a session rather
   than starting one. A handler that sets its own cookie runs after this and
   replaces the header. */
function refreshSession(req, res) {
  const cfg = loadConfig();
  if (!authActive(cfg)) return false;
  const read = readSession(req, cfg);
  if (!read || Date.now() - read.iat < RENEW_AFTER_MS) return false;
  /* Keep. With no signal of the page's scheme, a renewal would replace a Secure cookie with a plain one. */
  if (!isSecureRequest(req) && pageScheme(req) === null) return false;
  setSessionCookie(
    res,
    makeToken(read.sessionId, cfg.settings.auth.secret, read.createdAt),
    isSecureRequest(req),
    sessionTimeLeft(read.createdAt),
  );
  return true;
}

/* Unlike isAuthenticated, requires a real session even when auth is off. */
function hasValidSession(req) {
  return !!readSession(req, loadConfig());
}

module.exports = {
  newSessionId,
  makeToken,
  verifyToken,
  readToken,
  refreshSession,
  sessionTimeLeft,
  revokeSession,
  sessionTokens,
  readSession,
  sessionCookies,
  setSessionCookie,
  clearSessionCookie,
  isSecureRequest,
  isAuthenticated,
  hasValidSession,
  SESSION_MAX_AGE_MS,
  SESSION_ABSOLUTE_MS,
  RENEW_AFTER_MS,
};
