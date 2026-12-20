const { json, readBody, getIp, AUTH_BODY_LIMIT } = require('./router');
const { loadConfig } = require('./config');
const log = require('./log');
const { KIND } = require('./error-kinds');
const { knownHost } = require('./host-check');
const { hashQueueFull, verifyPassword } = require('./password-hash');
const { hasValidSession } = require('./sessions');
const {
  attemptAddress,
  registerLoginAttempt,
  loginWaitMinutes,
  refundLoginAttempt,
  noteFailedPassword,
  notePasswordAccepted,
  GUESS_MAX,
  LOGIN_WINDOW_MS,
} = require('./login-limits');

const CURRENT_PASSWORD_CODE = 'invalid.current-password';

/* Anyone can post to these routes. A body that is too large or not a JSON
   object gets a 400 with no log line, or strangers can fill the log. */
/** @returns {Promise<Record<string, any> | null>} null when the reply was sent */
async function readAuthBody(req, res) {
  let body = null;
  try {
    body = JSON.parse(await readBody(req, AUTH_BODY_LIMIT));
  } catch {}
  if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  json(res, 400, { error: 'The request body must be a JSON object.', kind: KIND.INVALID });
  return null;
}

/** @param {import('http').ServerResponse} res */
function connectionSignal(res) {
  const ac = new AbortController();
  res.once('close', () => ac.abort());
  return ac.signal;
}

/** The session ended while the request ran. @param {import('http').ServerResponse} res */
const sessionEnded = res =>
  json(res, 401, { error: 'Unauthorised', auth: true, kind: KIND.AUTH, code: 'auth.session' });

function busy(res) {
  return json(res, 503, {
    error: 'Too many passwords are being checked. Try again in a moment.',
    kind: KIND.BLOCKED,
    code: 'blocked.busy',
  });
}

/* Anyone can cause these lines. Without a cap, a flood rotates the record of
   the guessing out of the container log. */
const AUDIT_PER_MINUTE = 30;
const STRAY_PER_MINUTE = 5;
/* Keep the password count apart. One stranger can fill the login service's. */
const _caps = [AUDIT_PER_MINUTE, AUDIT_PER_MINUTE, STRAY_PER_MINUTE].map(max => ({
  max,
  minute: 0,
  lines: 0,
  unlogged: 0,
}));
const [_attempts, _service, _strays] = _caps;
/** @type {Map<string, number>} */
const _blockLogged = new Map();

function flushAudit(now = Date.now()) {
  for (const cap of _caps) {
    /* Keep the lower bound. A clock set back would stop the log until it caught up. */
    if (now >= cap.minute && now - cap.minute < 60_000) continue;
    if (cap.unlogged) log.audit('sign-in events not logged one by one', { count: cap.unlogged });
    Object.assign(cap, { minute: now, lines: 0, unlogged: 0 });
  }
}
setInterval(flushAudit, 60_000).unref();

function capped(cap, message, fields) {
  flushAudit();
  if (cap.lines >= cap.max) {
    cap.unlogged++;
    return;
  }
  cap.lines++;
  log.audit(message, fields);
}

const auditAttempt = (message, fields) => capped(_attempts, message, fields);
const auditService = (message, fields) => capped(_service, message, fields);
/** For a request that shows no sign of a sign-in begun here, or repeats one. */
const auditStray = (message, fields) => capped(_strays, message, fields);

function auditBlocked(message, ip, key) {
  const now = Date.now();
  const at = _blockLogged.get(key);
  if (at !== undefined && now - at < LOGIN_WINDOW_MS) {
    flushAudit(now);
    _attempts.unlogged++;
    return;
  }
  if (_blockLogged.size >= 10_000) _blockLogged.clear();
  _blockLogged.set(key, now);
  auditAttempt(message, { ip, reason: 'rate_limit' });
}

/* Keep unlisted names on a count of their own. A page on another site that
   points its name at this server could otherwise lock the owner out. */
function attemptKey(req, cfg) {
  const ip = attemptAddress(getIp(req));
  return knownHost(req, cfg) ? ip : `${ip} unlisted`;
}

/** Counts the attempt, or answers 429. @returns {boolean} whether it was refused */
function refuseAttempt(req, res, key, blockedMessage) {
  const error = registerLoginAttempt(key, { known: hasValidSession(req) });
  if (!error) return false;
  auditBlocked(blockedMessage, getIp(req), key);
  const minutes = loginWaitMinutes(key);
  json(res, 429, {
    error,
    kind: KIND.BLOCKED,
    code: 'blocked.rate-limit',
    ...(minutes ? { detail: { minutes } } : {}),
  });
  return true;
}

function passwordFailed(ip, message) {
  auditAttempt(message, { ip });
  if (noteFailedPassword()) log.audit('many wrong passwords, new addresses get fewer tries', { count: GUESS_MAX });
}

/* Keep the lockout count. Without it a session can brute-force the password. */
async function refuseWrongCurrentPassword(req, res, hash, currentPassword, signal = connectionSignal(res)) {
  const ip = getIp(req);
  const key = attemptKey(req, loadConfig());
  if (refuseAttempt(req, res, key, 'password check blocked')) return true;
  if (hashQueueFull()) {
    refundLoginAttempt(key);
    busy(res);
    return true;
  }
  const matches = await verifyPassword(typeof currentPassword === 'string' ? currentPassword : '', hash, {
    signal,
  }).catch(e => {
    if (e.busy) refundLoginAttempt(key);
    throw e;
  });
  if (!matches) {
    passwordFailed(ip, 'password check failed');
    json(res, 403, { error: 'Current password is incorrect.', kind: KIND.INVALID, code: CURRENT_PASSWORD_CODE });
    return true;
  }
  notePasswordAccepted(key);
  return false;
}

process.on('exit', () => flushAudit(Number.MAX_SAFE_INTEGER));

module.exports = {
  readAuthBody,
  connectionSignal,
  busy,
  sessionEnded,
  auditAttempt,
  auditService,
  auditStray,
  attemptKey,
  refuseAttempt,
  passwordFailed,
  refuseWrongCurrentPassword,
};
