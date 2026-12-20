const crypto = require('node:crypto');
const { fetchSignIn } = require('./proxy');
const { KIND } = require('./error-kinds');
const { CALLBACK_PATH } = require('./oidc-contract');
const { FETCH_MS } = require('./timeouts');

const WELL_KNOWN = '/.well-known/openid-configuration';
/* Never add a symmetric algorithm or `none`. Anyone holding the client secret,
   or no one at all, could then sign a token. */
const PKCS1 = { padding: crypto.constants.RSA_PKCS1_PADDING };
const PSS = { padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST };
const RAW_EC = { dsaEncoding: /** @type {const} */ ('ieee-p1363') };
const ED25519 = { kty: 'OKP', crv: 'Ed25519', hash: null, options: {}, length: 64, names: ['EdDSA', 'Ed25519'] };
/** @type {Readonly<Record<string, { kty: string, crv?: string, hash: string | null, options: object, length?: number, names?: string[] }>>} */
const ALGS = Object.freeze({
  RS256: { kty: 'RSA', hash: 'sha256', options: PKCS1 },
  RS384: { kty: 'RSA', hash: 'sha384', options: PKCS1 },
  RS512: { kty: 'RSA', hash: 'sha512', options: PKCS1 },
  PS256: { kty: 'RSA', hash: 'sha256', options: PSS },
  PS384: { kty: 'RSA', hash: 'sha384', options: PSS },
  PS512: { kty: 'RSA', hash: 'sha512', options: PSS },
  ES256: { kty: 'EC', crv: 'P-256', hash: 'sha256', options: RAW_EC, length: 64 },
  ES384: { kty: 'EC', crv: 'P-384', hash: 'sha384', options: RAW_EC, length: 96 },
  ES512: { kty: 'EC', crv: 'P-521', hash: 'sha512', options: RAW_EC, length: 132 },
  EdDSA: ED25519,
  Ed25519: ED25519,
});
const RSA_MIN_BITS = 2048;
const CLOCK_SKEW_S = 60;
const DISCOVERY_KEEP_MS = 10 * 60 * 1000;
const FAILURE_KEEP_MS = 5000;
/* Keep below proxy_read_timeout of /api/auth/ in nginx/dashboard.conf. */
const SIGN_IN_BUDGET_MS = 12_000;
const LABEL_MAX = 100;

/** `message` goes to the log only. Never put a code, a token or a secret in it. */
class OidcError extends Error {
  /** @param {string} message @param {string} apiCode @param {Record<string, unknown>} [detail] */
  constructor(message, apiCode, detail) {
    super(message);
    this.name = 'OidcError';
    this.apiCode = apiCode;
    this.kind = apiCode.startsWith('invalid.') ? KIND.INVALID : KIND.UPSTREAM;
    this.status = this.kind === KIND.INVALID ? 400 : 502;
    if (detail) this.detail = detail;
    /** Whether newer signing keys could change the answer. */
    this.staleKeys = false;
  }
}

const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const str = v => (typeof v === 'string' ? v : '');
const badToken = reason => new OidcError(`ID token refused: ${reason}`, 'upstream.oidc-token');
const badClock = reason => new OidcError(`ID token refused: ${reason}`, 'upstream.oidc-clock');
const withStaleKeys = e => Object.assign(e, { staleKeys: true });
const isDown = status => status >= 500 || status === 429;
const down = (what, status) => new OidcError(`${what} (HTTP ${status})`, 'upstream.oidc-down');

/** @param {unknown} value @returns {URL | null} an https URL with no credentials or fragment */
function httpsUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && u.hostname && !u.username && !u.password && !value.includes('#') ? u : null;
  } catch {
    return null;
  }
}

/** The typed address as a comparable base, without final slashes.
    @param {unknown} typed @returns {string | null} */
function addressBase(typed) {
  const u = httpsUrl(str(typed).trim());
  if (!u || u.search) return null;
  const path = u.pathname.endsWith(WELL_KNOWN) ? u.pathname.slice(0, -WELL_KNOWN.length) : u.pathname;
  return u.origin + path.replace(/\/+$/, '');
}

const isLoopback = host => host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

/** @param {unknown} value @returns {string | null} the callback address as stored, or null when it is not usable */
function callbackAddress(value) {
  if (typeof value !== 'string' || value.length > 512) return null;
  let u;
  try {
    u = new URL(value.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLoopback(u.hostname))) return null;
  if (u.username || u.password || u.search || u.hash || u.pathname !== CALLBACK_PATH) return null;
  return u.origin + CALLBACK_PATH;
}

const deadline = (ms = SIGN_IN_BUDGET_MS) => Date.now() + ms;

/** @param {string} url @param {number} until @param {{ method?: string, headers?: Record<string, string>, body?: string }} [opts]
    @returns {Promise<{ status: number, body: any }>} body is null when it is not a JSON object */
async function call(url, until, opts = {}) {
  const left = until - Date.now();
  if (left <= 0) throw new Error('Timed out');
  const reply = await fetchSignIn(url, {
    ...opts,
    headers: { Accept: 'application/json', ...opts.headers },
    timeout: Math.min(FETCH_MS, left),
  });
  let body = null;
  try {
    body = JSON.parse(reply.data);
  } catch {
    /* Never log the body. A token reply holds tokens. */
  }
  return { status: reply.status, body: isPlain(body) ? body : null };
}

/** @typedef {{ issuer: string, authorize: string, token: string, jwks: string, userinfo: string | null,
               auth: 'basic' | 'post', issInResponse: boolean }} Provider */

/** @param {any} doc @param {(issuer: string) => boolean} issuerOk @returns {Provider} */
function readDiscovery(doc, issuerOk) {
  const issuer = str(doc.issuer);
  if (!httpsUrl(issuer) || !issuerOk(issuer))
    throw new OidcError('the service names another issuer', 'upstream.oidc-issuer', {
      issuer: issuer.slice(0, 200),
    });
  const endpoint = name => {
    if (!httpsUrl(doc[name])) throw new OidcError(`no https ${name}`, 'upstream.oidc-unsupported');
    return doc[name];
  };
  const list = name => (Array.isArray(doc[name]) ? doc[name] : null);
  const responses = list('response_types_supported');
  if (responses && !responses.includes('code')) throw new OidcError('no code flow', 'upstream.oidc-unsupported');
  const algs = list('id_token_signing_alg_values_supported');
  if (algs && !algs.some(a => Object.hasOwn(ALGS, a)))
    throw new OidcError(
      'no supported signing algorithm',
      algs.includes('HS256') ? 'upstream.oidc-signing-key' : 'upstream.oidc-algorithm',
    );
  const methods = list('token_endpoint_auth_methods_supported') ?? ['client_secret_basic'];
  const auth = methods.includes('client_secret_basic')
    ? 'basic'
    : methods.includes('client_secret_post')
      ? 'post'
      : null;
  if (!auth) throw new OidcError('no supported client authentication', 'upstream.oidc-unsupported');
  return {
    issuer,
    authorize: endpoint('authorization_endpoint'),
    token: endpoint('token_endpoint'),
    jwks: endpoint('jwks_uri'),
    userinfo: httpsUrl(doc.userinfo_endpoint) ? doc.userinfo_endpoint : null,
    auth,
    issInResponse: doc.authorization_response_iss_parameter_supported === true,
  };
}

/** @param {string} base @param {(issuer: string) => boolean} issuerOk @param {number} until */
async function fetchDiscovery(base, issuerOk, until) {
  const { status, body } = await call(base + WELL_KNOWN, until);
  if (isDown(status)) throw down('no discovery document', status);
  if (status !== 200 || !body) throw new OidcError(`no discovery document (HTTP ${status})`, 'upstream.oidc-not-found');
  return readDiscovery(body, issuerOk);
}

/** Looks a typed address up. The issuer may differ from it by final slashes only.
    @param {unknown} typed @param {number} [until] @returns {Promise<Provider>} */
async function lookUp(typed, until = deadline()) {
  const base = addressBase(typed);
  if (!base) throw new OidcError('the address is not an https URL', 'invalid.oidc-address');
  return fetchDiscovery(base, issuer => addressBase(issuer) === base, until);
}

/** One service is stored at a time, so one entry is kept.
    @type {{ issuer: string, at: number, keepMs: number, pending: Promise<Provider>, keys: any[] | null } | null} */
let _cached = null;

/** The stored service. The issuer must be exactly the stored one.
    @param {string} issuer @param {{ fresh?: boolean, until?: number }} [opts] @returns {Promise<Provider>} */
function provider(issuer, { fresh = false, until = deadline() } = {}) {
  const age = _cached ? Date.now() - _cached.at : -1;
  if (!fresh && _cached?.issuer === issuer && age >= 0 && age < _cached.keepMs) return _cached.pending;
  const entry = {
    issuer,
    at: Date.now(),
    keepMs: DISCOVERY_KEEP_MS,
    pending: fetchDiscovery(addressBase(issuer) ?? issuer, found => found === issuer, until),
    keys: null,
  };
  _cached = entry;
  entry.pending.catch(() => {
    entry.at = Date.now();
    entry.keepMs = FAILURE_KEEP_MS;
  });
  return entry.pending;
}

/** @param {Provider} p @param {number} until @param {boolean} [refetch]
    @returns {Promise<{ keys: any[], cached: boolean }>} */
async function signingKeys(p, until, refetch = false) {
  const entry = _cached?.issuer === p.issuer ? _cached : null;
  if (!refetch && entry?.keys) return { keys: entry.keys, cached: true };
  const { status, body } = await call(p.jwks, until);
  if (isDown(status)) throw down('no signing keys', status);
  if (status !== 200 || !Array.isArray(body?.keys))
    throw new OidcError(`no signing keys (HTTP ${status})`, 'upstream.oidc-unsupported');
  const keys = body.keys.filter(isPlain);
  if (entry) entry.keys = keys;
  return { keys, cached: false };
}

const random = () => crypto.randomBytes(32).toString('base64url');
const newAttempt = () => ({ state: random(), nonce: random(), verifier: random() });
const challengeOf = verifier => crypto.createHash('sha256').update(verifier).digest('base64url');

/** @param {Provider} p
    @param {{ clientId: string, callback: string, state: string, nonce: string, verifier: string, profile?: boolean }} o */
function authorizeUrl(p, { clientId, callback, state, nonce, verifier, profile = false }) {
  const u = new URL(p.authorize);
  const params = {
    response_type: 'code',
    client_id: clientId,
    redirect_uri: callback,
    scope: profile ? 'openid profile' : 'openid',
    state,
    nonce,
    code_challenge: challengeOf(verifier),
    code_challenge_method: 'S256',
  };
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.href;
}

/* RFC 6749 section 2.3.1: form-encode each half before base64. */
const formEncode = s => new URLSearchParams({ v: s }).toString().slice(2);

/** @param {Provider} p
    @param {{ clientId: string, clientSecret: string, callback: string, code: string, verifier: string }} o @param {number} until
    @returns {Promise<{ idToken: string, accessToken: string }>} */
async function exchangeCode(p, { clientId, clientSecret, callback, code, verifier }, until) {
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: callback,
    code_verifier: verifier,
  });
  /** @type {Record<string, string>} */
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  if (p.auth === 'basic') {
    const pair = `${formEncode(clientId)}:${formEncode(clientSecret)}`;
    headers.Authorization = `Basic ${Buffer.from(pair).toString('base64')}`;
  } else {
    form.set('client_id', clientId);
    form.set('client_secret', clientSecret);
  }
  const { status, body } = await call(p.token, until, { method: 'POST', headers, body: form.toString() });
  if (status !== 200 || !body) {
    const known = ['invalid_client', 'invalid_grant', 'unauthorized_client', 'invalid_request'];
    const error = known.includes(body?.error) ? body.error : 'no known error';
    const clientRefused = ['invalid_client', 'unauthorized_client'].includes(error) || status === 401;
    if (!clientRefused && isDown(status)) throw down('no token reply', status);
    throw new OidcError(
      `the token request was refused (HTTP ${status}, ${error})`,
      clientRefused ? 'upstream.oidc-client' : 'upstream.oidc-token',
    );
  }
  if (!str(body.id_token)) throw badToken('the reply has none');
  return { idToken: body.id_token, accessToken: str(body.access_token) };
}

/** @param {string} part */
function decodePart(part) {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) throw badToken('not base64url');
  let v;
  try {
    v = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    throw badToken('not JSON');
  }
  if (!isPlain(v)) throw badToken('not a JSON object');
  return v;
}

/** @param {any[]} keys @param {string} alg @param {unknown} kid */
function pickKey(keys, alg, kid) {
  const want = ALGS[alg];
  const usable = keys.filter(
    k =>
      k.kty === want.kty &&
      (!want.crv || k.crv === want.crv) &&
      (k.use === undefined || k.use === 'sig') &&
      (k.alg === undefined || (want.names ?? [alg]).includes(k.alg)) &&
      (!Array.isArray(k.key_ops) || k.key_ops.includes('verify')),
  );
  const found = kid === undefined ? usable : usable.filter(k => k.kid === kid);
  if (found.length === 1) return found[0];
  throw withStaleKeys(badToken(found.length ? 'more than one key matches' : 'no key matches'));
}

function signatureOk(alg, jwk, data, sig) {
  const { kty, hash, options, length } = ALGS[alg];
  let key;
  try {
    key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  } catch {
    return false;
  }
  if (kty === 'RSA' && (key.asymmetricKeyDetails?.modulusLength ?? 0) < RSA_MIN_BITS) return false;
  if (length && sig.length !== length) return false;
  return crypto.verify(hash, data, { key, ...options }, sig);
}

const sameText = (a, b) => {
  const x = Buffer.from(str(a));
  const y = Buffer.from(str(b));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Refuses a token no key could make acceptable. @param {string} token */
function readHeader(token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw badToken('not a signed token');
  const header = decodePart(parts[0]);
  const alg = str(header.alg);
  if (/^HS\d+$/.test(alg))
    throw new OidcError('ID token refused: signed with the client secret', 'upstream.oidc-signing-key');
  if (!Object.hasOwn(ALGS, alg))
    throw new OidcError(
      `ID token refused: signing algorithm ${/^[\w-]{1,20}$/.test(alg) ? alg : 'not named'}`,
      'upstream.oidc-algorithm',
    );
  if (header.crit !== undefined) throw badToken('critical header');
  return { parts, alg, kid: header.kid };
}

/** OpenID Connect Core 3.1.3.7. Every check is required.
    @param {string} token @param {any[]} keys
    @param {{ issuer: string, clientId: string, nonce: string, now?: number }} want
    @returns {Record<string, any>} the claims */
function verifyIdToken(token, keys, { issuer, clientId, nonce, now = Date.now() }) {
  const { parts, alg, kid } = readHeader(token);
  const jwk = pickKey(keys, alg, kid);
  if (!/^[A-Za-z0-9_-]+$/.test(parts[2])) throw badToken('not base64url');
  if (!signatureOk(alg, jwk, Buffer.from(`${parts[0]}.${parts[1]}`), Buffer.from(parts[2], 'base64url')))
    throw withStaleKeys(badToken('signature'));

  const c = decodePart(parts[1]);
  if (c.iss !== issuer) throw badToken('issuer');
  if (typeof c.sub !== 'string' || !c.sub || c.sub.length > 255) throw badToken('subject');
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(clientId)) throw badToken('audience');
  if (aud.length > 1 && c.azp === undefined) throw badToken('authorized party');
  if (c.azp !== undefined && c.azp !== clientId) throw badToken('authorized party');
  const at = now / 1000;
  if (!sameText(c.nonce, nonce)) throw badToken('nonce');
  if (!Number.isFinite(c.exp)) throw badToken('no expiry');
  if (!Number.isFinite(c.iat)) throw badToken('no issue time');
  if (c.nbf !== undefined && !Number.isFinite(c.nbf)) throw badToken('start time');
  if (at >= c.exp + CLOCK_SKEW_S) throw badClock('expired');
  if (c.iat > at + CLOCK_SKEW_S) throw badClock('issue time');
  if (c.nbf !== undefined && c.nbf > at + CLOCK_SKEW_S) throw badClock('not yet valid');
  return c;
}

/** Format and control characters are dropped: they can reorder or hide text.
    @param {any} claims @returns {string} */
function labelFrom(claims) {
  for (const k of ['preferred_username', 'name', 'nickname']) {
    const text = str(claims?.[k])
      .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
      .trim();
    if (text) return [...text].slice(0, LABEL_MAX).join('');
  }
  return '';
}

/** Some services put no name in the ID token. A failure here costs the label only.
    @param {Provider} p @param {string} accessToken @param {string} sub @param {number} until */
async function labelFromUserinfo(p, accessToken, sub, until) {
  if (!p.userinfo || !accessToken) return '';
  try {
    const { status, body } = await call(p.userinfo, until, { headers: { Authorization: `Bearer ${accessToken}` } });
    return status === 200 && body?.sub === sub ? labelFrom(body) : '';
  } catch {
    return '';
  }
}

/** @param {string} issuer
    @param {{ clientId: string, clientSecret: string, callback: string, code: string, verifier: string,
              nonce: string, responseIss: string | null, label?: boolean }} o
    @returns {Promise<{ sub: string, label: string }>} */
async function finish(issuer, o) {
  const until = deadline();
  const p = await provider(issuer, { until });
  checkResponseIssuer(p, o.responseIss);
  const { idToken, accessToken } = await exchangeCode(p, o, until);
  const want = { issuer, clientId: o.clientId, nonce: o.nonce };
  readHeader(idToken);
  const { keys, cached } = await signingKeys(p, until);
  let claims;
  try {
    claims = verifyIdToken(idToken, keys, want);
  } catch (e) {
    if (!cached || !(e instanceof OidcError) || !e.staleKeys) throw e;
    claims = verifyIdToken(idToken, (await signingKeys(p, until, true)).keys, want);
  }
  const label = o.label ? labelFrom(claims) || (await labelFromUserinfo(p, accessToken, claims.sub, until)) : '';
  return { sub: claims.sub, label };
}

/* RFC 9207. Without it a code from another service can be sent to this one. */
function checkResponseIssuer(p, iss) {
  if (iss === null ? p.issInResponse : iss !== p.issuer)
    throw new OidcError('the reply names another issuer or none', 'upstream.oidc-token');
}

/* Derived from the session secret. Replacing that secret must end every
   sign-in under way. */
const sealKey = secret => Buffer.from(crypto.hkdfSync('sha256', secret, '', 'stackyard oidc sign-in', 32));

/** @param {object} data @param {string} secret */
function seal(data, secret) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', sealKey(secret), iv);
  return Buffer.concat([iv, c.update(JSON.stringify(data)), c.final(), c.getAuthTag()]).toString('base64url');
}

/** @param {string} text @param {string} secret @returns {any} null when it was not sealed with this secret */
function unseal(text, secret) {
  const raw = Buffer.from(text, 'base64url');
  if (raw.length < 29 || raw.length > 4096) return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', sealKey(secret), raw.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(raw.subarray(-16));
    return JSON.parse(Buffer.concat([d.update(raw.subarray(12, -16)), d.final()]).toString('utf8'));
  } catch {
    return null;
  }
}

module.exports = {
  OidcError,
  deadline,
  addressBase,
  callbackAddress,
  lookUp,
  provider,
  newAttempt,
  authorizeUrl,
  finish,
  verifyIdToken,
  ALGS,
  labelFrom,
  sameText,
  seal,
  unseal,
  _reset: () => {
    _cached = null;
  },
};
