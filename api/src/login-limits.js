const net = require('node:net');

/* Count this hit against `key`, and say how much of the window is left if it is
   refused.

   Keep checking and counting one synchronous step. With an await between, a
   burst of requests all clears the check before any is counted. Do not export a
   way to ask without counting.

   @param {Map<string, {count:number, first:number, max:number}>} store
   @param {string} key @param {number} max @param {number} windowMs
   @returns {number|null} ms remaining while refused, null when allowed */
function hit(store, key, max, windowMs) {
  const now = Date.now();
  /* A fresh window counts the hit that opened it. Without this, a ceiling of
     zero lets one request through. */
  if (max < 1) return windowMs;
  const rec = store.get(key);
  if (!rec || now - rec.first > windowMs) {
    store.set(key, { count: 1, first: now, max });
    return null;
  }
  if (rec.count >= rec.max) return windowMs - (now - rec.first);
  rec.count += 1;
  return null;
}

const _loginAttempts = new Map();
const LOGIN_MAX = 5,
  LOGIN_WINDOW_MS = 15 * 60 * 1000;

/* Keep the /64 grouping. Counting each IPv6 address apart gives one client
   unlimited guesses. */
function attemptAddress(ip) {
  if (!net.isIPv6(ip)) return ip;
  const g = _ipv6Groups(ip.split('%')[0]);
  if (g.slice(0, 5).every(n => n === 0) && g[5] === 0xffff)
    return `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  return `${g
    .slice(0, 4)
    .map(n => n.toString(16))
    .join(':')}::/64`;
}

/** @param {string} ip a valid IPv6 address @returns {number[]} the eight groups */
function _ipv6Groups(ip) {
  const fromV4 = s => {
    const [a, b, c, d] = s.split('.').map(Number);
    return [(a << 8) | b, (c << 8) | d];
  };
  const parse = part => (part ? part.split(':').flatMap(x => (x.includes('.') ? fromV4(x) : [parseInt(x, 16)])) : []);
  const [head, tail] = ip.split('::');
  const h = parse(head);
  if (tail === undefined) return h;
  const t = parse(tail);
  return [...h, ...new Array(8 - h.length - t.length).fill(0), ...t];
}

/* Guesses from many addresses add up here. Keep at least one try for each
   address. With none, strangers could lock the owner out. */
const GUESS_MAX = 100,
  GUESS_WINDOW_MS = 60 * 60 * 1000,
  LOGIN_MAX_GUESSED = 2,
  KNOWN_MAX = 1000;
let _guesses = { count: 0, first: 0 };
/** @type {Set<string>} */
const _known = new Set();

const _underAttack = () => _guesses.count >= GUESS_MAX && Date.now() - _guesses.first <= GUESS_WINDOW_MS;
const _triesFor = (key, known) => (_underAttack() && !known && !_known.has(key) ? LOGIN_MAX_GUESSED : LOGIN_MAX);

/** @returns {boolean} whether new addresses get fewer tries from here on */
function noteFailedPassword() {
  const now = Date.now();
  if (now - _guesses.first > GUESS_WINDOW_MS) _guesses = { count: 0, first: now };
  return ++_guesses.count === GUESS_MAX;
}

/** Clears the count. The address keeps all its tries during an attack. @param {string} key */
function notePasswordAccepted(key) {
  clearAttempts(key);
  _known.delete(key);
  _known.add(key);
  if (_known.size > KNOWN_MAX) _known.delete(_known.values().next().value ?? '');
}

/** The limit is fixed when the window opens. `known` is a caller with a session.
    @param {string} ip @param {{ known?: boolean }} [opts] */
function registerLoginAttempt(ip, { known = false } = {}) {
  const left = hit(_loginAttempts, ip, _triesFor(ip, known), LOGIN_WINDOW_MS);
  if (left === null) return null;
  const minutes = Math.ceil(left / 60000);
  return `Too many attempts. Try again in ${minutes} minute${minutes !== 1 ? 's' : ''}.`;
}

function loginWaitMinutes(ip) {
  const rec = _loginAttempts.get(ip);
  if (!rec || rec.count < rec.max) return null;
  const left = LOGIN_WINDOW_MS - (Date.now() - rec.first);
  return left > 0 ? Math.ceil(left / 60000) : null;
}

function clearAttempts(ip) {
  _loginAttempts.delete(ip);
}

function refundLoginAttempt(ip) {
  const rec = _loginAttempts.get(ip);
  if (rec && rec.count > 0) rec.count -= 1;
}

const _rateBuckets = new Map();

function rateLimit(ip, key, max, windowMs) {
  const left = hit(_rateBuckets, `${ip}:${key}`, max, windowMs);
  if (left === null) return null;
  return `Rate limit exceeded. Try again in ${Math.ceil(left / 1000)}s.`;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of _rateBuckets) if (now - v.first > 3_600_000) _rateBuckets.delete(k);
  for (const [k, v] of _loginAttempts) if (now - v.first > LOGIN_WINDOW_MS) _loginAttempts.delete(k);
}, 600_000).unref();

const _resetGuesses = () => {
  _guesses = { count: 0, first: 0 };
  _known.clear();
};

module.exports = {
  attemptAddress,
  registerLoginAttempt,
  loginWaitMinutes,
  clearAttempts,
  refundLoginAttempt,
  noteFailedPassword,
  notePasswordAccepted,
  GUESS_MAX,
  LOGIN_MAX_GUESSED,
  _resetGuesses,
  rateLimit,
  _resetRateLimits: () => _rateBuckets.clear(),
  _rateBucketCount: () => _rateBuckets.size,
  LOGIN_MAX,
  LOGIN_WINDOW_MS,
};
