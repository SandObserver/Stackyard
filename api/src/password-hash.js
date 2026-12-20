const crypto = require('node:crypto');
const log = require('./log');

/* Password hashing, PHC format: $scrypt$ln=14,r=8,p=5$<b64 salt>$<b64 key>.
   Each hash records the parameters it was made with. */

const SCRYPT_KEYLEN = 64;
const SALT_BYTES = 16;

/* Whole rows only. The parameters must not be set to an unbalanced pair. */
const HASH_PROFILES = Object.freeze({
  '8mib': { ln: 13, r: 8, p: 10 },
  '16mib': { ln: 14, r: 8, p: 5 },
  '32mib': { ln: 15, r: 8, p: 3 },
  '64mib': { ln: 16, r: 8, p: 2 },
  '128mib': { ln: 17, r: 8, p: 1 },
});
const DEFAULT_PROFILE = '16mib';

/* scrypt needs roughly 128 * N * r bytes. node:crypto refuses above maxmem,
   which defaults to 32 MiB. */
const _maxmemFor = ({ ln, r }) => Math.max(33554432, 128 * 2 ** ln * r * 2);

function _activeProfile() {
  const want = String(process.env.PASSWORD_HASH_MEMORY || DEFAULT_PROFILE).toLowerCase();
  const chosen = HASH_PROFILES[want];
  if (chosen) return chosen;
  log.warn('PASSWORD_HASH_MEMORY is not a recognised setting, using the default', {
    value: want,
    allowed: Object.keys(HASH_PROFILES).join(','),
    using: DEFAULT_PROFILE,
  });
  return HASH_PROFILES[DEFAULT_PROFILE];
}

/* PHC uses base64 without padding. */
const _b64 = buf => buf.toString('base64').replace(/=+$/, '');
const _unb64 = str => Buffer.from(str, 'base64');

/* Keep one hash at a time. From 64mib up, parallel hashes exceed the
   container's memory limit: the kernel kills the API and every login counter
   resets. */
const HASH_QUEUE_MAX = 16;
/* Keep well below proxy_read_timeout of /api/auth/ in nginx/dashboard.conf. A
   longer wait stores a password change after nginx answered 504. */
const HASH_QUEUE_WAIT_MS = 10_000;
let _hashing = false;
/** @type {Array<() => void>} */
const _hashQueue = [];

class HashBusyError extends Error {
  constructor() {
    super('too many password checks are waiting');
    this.busy = true;
  }
}

const hashQueueFull = () => _hashing && _hashQueue.length >= HASH_QUEUE_MAX;

function _runNext() {
  const next = _hashQueue.shift();
  if (next) next();
  else _hashing = false;
}

/** @template T @param {() => Promise<T>} task @param {AbortSignal} [signal]
    @returns {Promise<T>} */
function _oneAtATime(task, signal) {
  if (hashQueueFull()) return Promise.reject(new HashBusyError());
  const queuedAt = Date.now();
  return new Promise((resolve, reject) => {
    const run = () => {
      if (signal?.aborted || Date.now() - queuedAt > HASH_QUEUE_WAIT_MS) {
        reject(new HashBusyError());
        _runNext();
        return;
      }
      _hashing = true;
      task()
        .then(value => (signal?.aborted ? reject(new HashBusyError()) : resolve(value)), reject)
        .finally(_runNext);
    };
    if (_hashing) _hashQueue.push(run);
    else run();
  });
}

const _scrypt = (password, salt, params, signal) =>
  _oneAtATime(
    () =>
      new Promise((resolve, reject) => {
        const { ln, r, p } = params;
        crypto.scrypt(password, salt, SCRYPT_KEYLEN, { N: 2 ** ln, r, p, maxmem: _maxmemFor(params) }, (err, key) =>
          err ? reject(err) : resolve(key),
        );
      }),
    signal,
  );

/* Do not change the form. Every stored hash depends on it. */
const _nfc = password => password.normalize('NFC');

/** @param {string} password @param {{ signal?: AbortSignal }} [opts] @returns {Promise<string>} */
async function hashPassword(password, { signal } = {}) {
  const params = _activeProfile();
  const salt = crypto.randomBytes(SALT_BYTES);
  const key = await _scrypt(_nfc(password), salt, params, signal);
  return `$scrypt$ln=${params.ln},r=${params.r},p=${params.p}$${_b64(salt)}$${_b64(key)}`;
}

/* The pre-PHC format: two hex fields, scrypt with node's defaults. */
const LEGACY_RE = /^([0-9a-f]+):([0-9a-f]{128})$/i;
const LEGACY_PARAMS = Object.freeze({ ln: 14, r: 8, p: 1 });

const PHC_RE = /^\$scrypt\$ln=(\d{1,2}),r=(\d{1,3}),p=(\d{1,3})\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

/* A corrupted hash must fail the login, not ask for an allocation that takes
   the process down. ln=20 with r=8 is already 1 GiB. */
const LN_MAX = 20;
const R_MAX = 32;
const P_MAX = 64;

/** @param {unknown} stored
    @returns {{ params:{ln:number,r:number,p:number}, salt:Buffer, key:Buffer, legacy:boolean }|null} */
function parseHash(stored) {
  const str = typeof stored === 'string' ? stored : '';

  const phc = PHC_RE.exec(str);
  if (phc) {
    const ln = Number(phc[1]);
    const r = Number(phc[2]);
    const p = Number(phc[3]);
    if (ln < 1 || ln > LN_MAX || r < 1 || r > R_MAX || p < 1 || p > P_MAX) return null;
    const salt = _unb64(phc[4]);
    const key = _unb64(phc[5]);
    if (!salt.length || key.length !== SCRYPT_KEYLEN) return null;
    return { params: { ln, r, p }, salt, key, legacy: false };
  }

  const legacy = LEGACY_RE.exec(str);
  if (legacy) {
    /* The salt was fed to scrypt as the hex string, not as decoded bytes. It
       must be passed the same way to reproduce the key. */
    return {
      params: LEGACY_PARAMS,
      salt: Buffer.from(legacy[1], 'utf8'),
      key: Buffer.from(legacy[2], 'hex'),
      legacy: true,
    };
  }

  return null;
}

/** @param {string} password @param {unknown} hash @param {{ signal?: AbortSignal }} [opts]
    @returns {Promise<boolean>} */
async function verifyPassword(password, hash, opts) {
  return (await matchPassword(password, hash, opts)) !== null;
}

async function _derivedMatches(password, parsed, signal) {
  let derived;
  try {
    derived = await _scrypt(password, parsed.salt, parsed.params, signal);
  } catch (e) {
    if (e.busy) throw e;
    log.error('password verification failed', { error: e.message });
    return false;
  }
  return crypto.timingSafeEqual(parsed.key, derived);
}

/** Must never throw. A damaged hash fails the login rather than taking the
    server down. `unnormalized` is true when the hash was made from the
    password as typed, before hashes were normalized; it needs a rehash.
    @param {string} password @param {unknown} hash @param {{ signal?: AbortSignal }} [opts]
    @returns {Promise<{ unnormalized: boolean }|null>} null when it does not match */
async function matchPassword(password, hash, { signal } = {}) {
  const parsed = parseHash(hash);
  if (!parsed) {
    if (hash) log.error('stored password hash is malformed, login cannot succeed', { reason: 'bad_hash_format' });
    return null;
  }
  const nfc = _nfc(password);
  if (await _derivedMatches(nfc, parsed, signal)) return { unnormalized: false };
  /* Keep. A hash stored before normalization only matches the typed form. */
  if (nfc !== password && (await _derivedMatches(password, parsed, signal))) return { unnormalized: true };
  return null;
}

/** True when a verified hash should be rewritten. Only a successful login can
    act on it: that is the one moment the password is known.
    @param {unknown} hash @returns {boolean} */
function needsRehash(hash) {
  const parsed = parseHash(hash);
  if (!parsed) return false;
  if (parsed.legacy) return true;
  const want = _activeProfile();
  const work = ({ ln, r, p }) => 2 ** ln * r * p;
  return work(parsed.params) < work(want);
}

module.exports = {
  hashPassword,
  hashQueueFull,
  HASH_QUEUE_WAIT_MS,
  _hashQueueLength: () => _hashQueue.length,
  verifyPassword,
  matchPassword,
  needsRehash,
  HASH_PROFILES,
  DEFAULT_PROFILE,
  parseHash,
};
