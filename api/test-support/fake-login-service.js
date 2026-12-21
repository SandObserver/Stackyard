const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const tls = require('node:tls');
const { execFileSync } = require('node:child_process');
const { after } = require('node:test');
const { tmpDir } = require('./tmp');

const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

/** A certificate for 127.0.0.1, made once per process. */
let _cert = null;
function certificate() {
  if (_cert) return _cert;
  const dir = tmpDir('login-service-cert');
  const keyFile = path.join(dir, 'key.pem');
  const certFile = path.join(dir, 'cert.pem');
  const args = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=login-service-test'];
  args.push('-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost', '-keyout', keyFile, '-out', certFile);
  execFileSync('openssl', args, { stdio: 'pipe' });
  _cert = { key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile, 'utf8'), certFile };
  return _cert;
}

const trust = () => tls.setDefaultCACertificates([...tls.getCACertificates('default'), certificate().cert]);

const { RSA_PKCS1_PADDING, RSA_PKCS1_PSS_PADDING } = crypto.constants;
const CURVES = { ES256: 'P-256', ES384: 'P-384', ES512: 'P-521', ES256K: 'secp256k1' };

/** @param {string} alg @param {string} kid @param {number} [bits] */
function newKey(alg, kid, bits = 2048) {
  const pair = Object.hasOwn(CURVES, alg)
    ? crypto.generateKeyPairSync('ec', { namedCurve: CURVES[alg] })
    : alg.startsWith('Ed')
      ? crypto.generateKeyPairSync('ed25519')
      : crypto.generateKeyPairSync('rsa', { modulusLength: bits });
  return { alg, kid, pair, jwk: { ...pair.publicKey.export({ format: 'jwk' }), kid, alg, use: 'sig' } };
}

function sign(key, claims, header = {}) {
  const head = { alg: key.alg, kid: key.kid, typ: 'JWT', ...header };
  const data = `${b64(head)}.${b64(claims)}`;
  const bits = /\d{3}/.exec(key.alg)?.[0];
  const hash = key.alg.startsWith('Ed') ? null : `sha${bits}`;
  const options = {
    R: { padding: RSA_PKCS1_PADDING },
    P: { padding: RSA_PKCS1_PSS_PADDING, saltLength: Number(bits) / 8 },
    E: { dsaEncoding: 'ieee-p1363' },
  }[key.alg[0]];
  const sig = crypto.sign(hash, Buffer.from(data), { key: key.pair.privateKey, ...options });
  return `${data}.${sig.toString('base64url')}`;
}

/** A login service on https://127.0.0.1. Change `service.*` between requests to
    make it misbehave. `service.reply[path]` replaces one endpoint.
    @param {{ clientId?: string, clientSecret?: string, trusted?: boolean, slash?: boolean }} [opts] */
async function fakeLoginService({
  clientId = 'stackyard',
  clientSecret = 's3cret',
  trusted = true,
  slash = false,
} = {}) {
  const { key, cert } = certificate();
  if (trusted) trust();
  const rs = newKey('RS256', 'rs-1');
  const codes = new Map();
  const service = {
    url: '',
    issuer: '',
    clientId,
    clientSecret,
    keys: [rs],
    signWith: rs,
    user: { sub: 'user-1', preferred_username: 'sam' },
    claims: {},
    userinfo: null,
    doc: {},
    tokenReply: null,
    reply: {},
    /** @type {Array<{ method: string, path: string, headers: any, body: string }>} */
    requests: [],
    newKey,
    sign,
    count: p => service.requests.filter(r => r.path === p).length,
    baseClaims: nonce => ({
      iss: service.issuer,
      sub: service.user.sub,
      aud: clientId,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 300,
      nonce,
    }),
    /** What the login page does: takes the browser's address, returns the callback address. */
    approve(authorizeAddress, { iss = undefined } = {}) {
      const q = new URL(authorizeAddress).searchParams;
      const code = crypto.randomBytes(16).toString('hex');
      codes.set(code, { challenge: q.get('code_challenge'), nonce: q.get('nonce'), redirect: q.get('redirect_uri') });
      const back = new URL(q.get('redirect_uri') ?? '');
      back.searchParams.set('code', code);
      back.searchParams.set('state', q.get('state') ?? '');
      if (iss !== undefined) back.searchParams.set('iss', iss);
      return back;
    },
    close: () =>
      new Promise(resolve => {
        server.closeAllConnections();
        server.close(() => resolve(undefined));
      }),
  };

  const json = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  function token(req, body, res) {
    if (service.tokenReply) return json(res, service.tokenReply.status ?? 200, service.tokenReply.body);
    const form = new URLSearchParams(body);
    const basic = /^Basic (.+)$/.exec(req.headers.authorization || '');
    const [id, secret] = basic
      ? Buffer.from(basic[1], 'base64')
          .toString()
          .split(':')
          .map(v => decodeURIComponent(v.replace(/\+/g, ' ')))
      : [form.get('client_id'), form.get('client_secret')];
    if (id !== clientId || secret !== service.clientSecret) return json(res, 401, { error: 'invalid_client' });
    const code = codes.get(form.get('code'));
    codes.delete(form.get('code'));
    const challenge = crypto
      .createHash('sha256')
      .update(form.get('code_verifier') || '')
      .digest('base64url');
    if (!code || code.challenge !== challenge || code.redirect !== form.get('redirect_uri'))
      return json(res, 400, { error: 'invalid_grant' });
    const claims = {
      ...service.baseClaims(code.nonce),
      ...(service.userinfo ? {} : service.user),
      ...service.claims,
    };
    for (const k of Object.keys(claims)) if (claims[k] === undefined) delete claims[k];
    const idToken = service.idToken ? service.idToken(claims) : sign(service.signWith, claims);
    json(res, 200, { access_token: 'access-1', token_type: 'Bearer', id_token: idToken });
  }

  const server = https.createServer({ key, cert }, (req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const p = (req.url || '').split('?')[0];
      const body = Buffer.concat(chunks).toString();
      service.requests.push({ method: req.method ?? '', path: p, headers: req.headers, body });
      const replaced = Object.entries(service.reply).find(([at]) => at === p)?.[1];
      if (replaced) return replaced(req, res);
      if (p === '/.well-known/openid-configuration')
        return json(res, 200, {
          issuer: service.issuer,
          authorization_endpoint: `${service.url}/authorize`,
          token_endpoint: `${service.url}/token`,
          jwks_uri: `${service.url}/jwks`,
          userinfo_endpoint: `${service.url}/userinfo`,
          response_types_supported: ['code'],
          id_token_signing_alg_values_supported: ['RS256', 'ES256'],
          token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
          ...service.doc,
        });
      if (p === '/jwks') return json(res, 200, { keys: service.keys.map(k => k.jwk) });
      if (p === '/token') return token(req, body, res);
      if (p === '/userinfo') return json(res, 200, service.userinfo || service.user);
      json(res, 404, { error: 'not found' });
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
  service.url = `https://127.0.0.1:${port}`;
  service.issuer = service.url + (slash ? '/' : '');
  return service;
}

/* Closed with the process, not per test: a file shares one service. */
const _open = new Set();
after(() => Promise.all([..._open].map(s => s.close())));
const tracked = async opts => {
  const s = await fakeLoginService(opts);
  _open.add(s);
  return s;
};

module.exports = { fakeLoginService: tracked, certificate, newKey, sign };
