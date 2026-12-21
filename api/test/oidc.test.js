const path = require('node:path');
const { tmpDir } = require('../test-support/tmp');
process.env.CONFIG_PATH = path.join(tmpDir('oidc'), 'apps.json');

const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { fakeLoginService, certificate, newKey, sign } = require('../test-support/fake-login-service');
const oidc = require('../src/oidc');

const CALLBACK = 'https://stack.example.com/api/auth/oidc/callback';
/** @type {any} */
let s;
let key;
let fresh;

before(async () => {
  s = await fakeLoginService();
  key = s.signWith;
  fresh = { ...s };
});
beforeEach(() => {
  Object.assign(s, {
    keys: [key],
    signWith: key,
    claims: {},
    userinfo: null,
    doc: {},
    tokenReply: null,
    reply: {},
    idToken: undefined,
    issuer: fresh.issuer,
    clientSecret: fresh.clientSecret,
    user: { sub: 'user-1', preferred_username: 'sam' },
  });
  s.requests.length = 0;
  oidc._reset();
});

const hasCode = code => e => e instanceof oidc.OidcError && e.apiCode === code;
const refused = (code = 'upstream.oidc-token') => ({ code });

/** A whole sign-in against the fake service. */
async function signIn({ iss = null, label = false, change = {} } = {}) {
  const p = await oidc.provider(s.issuer);
  const a = oidc.newAttempt();
  const client = { clientId: s.clientId, callback: CALLBACK };
  const back = s.approve(oidc.authorizeUrl(p, { ...client, ...a }));
  return oidc.finish(s.issuer, {
    ...client,
    clientSecret: s.clientSecret,
    code: back.searchParams.get('code') ?? '',
    verifier: a.verifier,
    nonce: a.nonce,
    responseIss: iss,
    label,
    ...change,
  });
}

/* ── looking a service up ─────────────────────────────────────────────────── */

test('a missing or extra final slash finds the service and keeps its exact issuer', async () => {
  for (const issuer of [s.url, `${s.url}/`])
    for (const typed of [s.url, `${s.url}/`, `${s.url}/.well-known/openid-configuration`, ` ${s.url} `]) {
      s.issuer = issuer;
      assert.equal((await oidc.lookUp(typed)).issuer, issuer, `${typed} for ${issuer}`);
    }
});

test('an address that is not plain https is refused before any request', async () => {
  for (const bad of ['', 'http://127.0.0.1', 'ftp://a', 'nonsense', 'https://u:p@a.test', 'https://a.test/?x=1', null])
    await assert.rejects(oidc.lookUp(bad), hasCode('invalid.oidc-address'), String(bad));
  assert.equal(s.requests.length, 0);
});

test('a discovery document for another issuer is refused', async () => {
  for (const issuer of ['https://evil.test', `${s.url}/other`, 'http://127.0.0.1', undefined, 7]) {
    s.doc = { issuer };
    await assert.rejects(oidc.lookUp(s.url), hasCode('upstream.oidc-issuer'));
  }
});

test('once stored, the issuer must match to the final slash', async () => {
  s.issuer = `${s.url}/`;
  await assert.rejects(oidc.provider(s.url), hasCode('upstream.oidc-issuer'));
  assert.equal((await oidc.provider(`${s.url}/`)).issuer, `${s.url}/`);
});

test('a service that signs only with the client secret names the fix', async () => {
  s.doc = { id_token_signing_alg_values_supported: ['HS256'] };
  await assert.rejects(oidc.lookUp(s.url), hasCode('upstream.oidc-signing-key'));
});

test('a service that offers no signing algorithm in use here is refused', async () => {
  for (const algs of [['none'], ['ES256K'], []]) {
    s.doc = { id_token_signing_alg_values_supported: algs };
    await assert.rejects(oidc.lookUp(s.url), hasCode('upstream.oidc-algorithm'), algs.join());
  }
  for (const alg of Object.keys(oidc.ALGS)) {
    s.doc = { id_token_signing_alg_values_supported: [alg] };
    assert.equal((await oidc.lookUp(s.url)).issuer, s.issuer, alg);
  }
});

test('a service without a usable flow, endpoint or client authentication is refused', async () => {
  for (const doc of [
    { response_types_supported: ['id_token'] },
    { token_endpoint_auth_methods_supported: ['private_key_jwt'] },
    { token_endpoint: 'http://127.0.0.1/token' },
    { authorization_endpoint: 'javascript:alert(1)' },
    { jwks_uri: undefined },
  ]) {
    s.doc = doc;
    await assert.rejects(oidc.lookUp(s.url), hasCode('upstream.oidc-unsupported'), JSON.stringify(doc));
  }
});

test('a reply that is missing, broken, huge, slow or a redirect is refused', async t => {
  const at = '/.well-known/openid-configuration';
  const reply = fn => {
    s.reply = { [at]: fn };
  };
  reply((_q, r) => r.writeHead(404).end());
  await assert.rejects(oidc.lookUp(s.url), hasCode('upstream.oidc-not-found'));
  for (const status of [429, 500, 503]) {
    reply((_q, r) => r.writeHead(status).end());
    await assert.rejects(oidc.lookUp(s.url), hasCode('upstream.oidc-down'), String(status));
  }
  reply((_q, r) => r.end('<html>'));
  await assert.rejects(oidc.lookUp(s.url), hasCode('upstream.oidc-not-found'));
  reply((_q, r) => r.end('[]'));
  await assert.rejects(oidc.lookUp(s.url), hasCode('upstream.oidc-not-found'));
  reply((_q, r) => r.end('x'.repeat(300 * 1024)));
  await assert.rejects(oidc.lookUp(s.url), { apiCode: 'upstream.too-large' });
  reply((_q, r) => r.writeHead(302, { Location: 'https://169.254.169.254/' }).end());
  await assert.rejects(oidc.lookUp(s.url), { apiCode: 'upstream.redirect' });
  reply((q, _r) => q.socket.destroy());
  await assert.rejects(oidc.lookUp(s.url));
  reply(() => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const slow = assert.rejects(oidc.lookUp(s.url), /Timed out/);
  t.mock.timers.tick(8001);
  await slow;
});

test('metadata addresses are refused, private ones are not', async () => {
  await assert.rejects(oidc.lookUp('https://169.254.169.254'), { name: 'SsrfBlockedError' });
  s.doc = { token_endpoint: 'https://169.254.169.254/token' };
  await assert.rejects(signIn(), { name: 'SsrfBlockedError' });
  s.doc = {};
  assert.equal((await oidc.lookUp(s.url)).issuer, s.url);
});

test('the certificate is always checked, and a private CA works through the Node setting', async () => {
  const code = `require('${path.resolve(__dirname, '../src/oidc')}').lookUp('${s.url}').then(p=>console.log(p.issuer),e=>console.log(e.code))`;
  const run = env =>
    new Promise(resolve =>
      execFile(process.execPath, ['-e', code], { env: { ...process.env, ...env } }, (_e, out) => resolve(out.trim())),
    );
  require('node:fs').writeFileSync(
    process.env.CONFIG_PATH ?? '',
    JSON.stringify({ items: [], settings: { server: { skipTlsVerify: true } } }),
  );
  assert.equal(await run({}), 'DEPTH_ZERO_SELF_SIGNED_CERT', 'the global skip setting must not apply');
  assert.equal(await run({ NODE_EXTRA_CA_CERTS: certificate().certFile }), s.url);
});

/* ── the request to the service ───────────────────────────────────────────── */

test('the browser is sent with S256, state, nonce and the openid scope only', async () => {
  s.doc = { authorization_endpoint: `${s.url}/authorize?tenant=1` };
  const p = await oidc.provider(s.issuer);
  const a = oidc.newAttempt();
  const o = { clientId: 'a b&c', callback: CALLBACK, ...a };
  const q = new URL(oidc.authorizeUrl(p, o)).searchParams;
  assert.deepEqual(Object.fromEntries(q), {
    tenant: '1',
    response_type: 'code',
    client_id: 'a b&c',
    redirect_uri: CALLBACK,
    scope: 'openid',
    state: a.state,
    nonce: a.nonce,
    code_challenge: crypto.createHash('sha256').update(a.verifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  assert.ok(a.verifier.length >= 43);
  assert.equal(new URL(oidc.authorizeUrl(p, { ...o, profile: true })).searchParams.get('scope'), 'openid profile');
});

test('Basic is used when offered or nothing is said, with both halves form-encoded', async () => {
  s.clientSecret = 'p:a+s %/é';
  for (const methods of [undefined, ['client_secret_post', 'client_secret_basic']]) {
    oidc._reset();
    s.requests.length = 0;
    s.doc = { token_endpoint_auth_methods_supported: methods };
    assert.equal((await signIn()).sub, 'user-1');
    const sent = s.requests.find(r => r.path === '/token');
    assert.equal(
      Buffer.from(sent.headers.authorization.slice(6), 'base64').toString(),
      'stackyard:p%3Aa%2Bs+%25%2F%C3%A9',
    );
    assert.ok(!sent.body.includes('client_secret'));
  }
});

test('POST is used when only that is offered', async () => {
  s.doc = { token_endpoint_auth_methods_supported: ['client_secret_post'] };
  assert.equal((await signIn()).sub, 'user-1');
  const sent = s.requests.find(r => r.path === '/token');
  assert.equal(sent.headers.authorization, undefined);
  assert.equal(new URLSearchParams(sent.body).get('client_secret'), 's3cret');
});

test('a wrong client secret and a refused code are told apart', async () => {
  await assert.rejects(signIn({ change: { clientSecret: 'wrong' } }), hasCode('upstream.oidc-client'));
  await assert.rejects(signIn({ change: { code: 'wrong' } }), hasCode('upstream.oidc-token'));
  await assert.rejects(signIn({ change: { verifier: 'wrong' } }), hasCode('upstream.oidc-token'));
});

test('a service that fails at the token step is down, and a client it names as wrong is not', async () => {
  for (const [status, body, code] of [
    [500, {}, 'upstream.oidc-down'],
    [503, { error: 'temporarily_unavailable' }, 'upstream.oidc-down'],
    [500, { error: 'invalid_client' }, 'upstream.oidc-client'],
    [400, { error: 'unauthorized_client' }, 'upstream.oidc-client'],
    [400, { error: 'invalid_grant' }, 'upstream.oidc-token'],
  ]) {
    s.tokenReply = { status, body };
    await assert.rejects(signIn(), hasCode(code), `${status} ${JSON.stringify(body)}`);
  }
  s.tokenReply = null;
  s.reply = { '/jwks': (_q, r) => r.writeHead(502).end() };
  await assert.rejects(signIn(), hasCode('upstream.oidc-down'));
});

test('an upstream error text never reaches the error', async () => {
  s.tokenReply = { status: 400, body: { error: 'leak-me', error_description: 'leak-me-too' } };
  await assert.rejects(signIn(), e => !/leak-me/.test(JSON.stringify([e.message, e.detail, e.apiCode])));
});

/* ── the ID token ─────────────────────────────────────────────────────────── */

for (const alg of Object.keys(oidc.ALGS))
  test(`a token signed with ${alg} is accepted, and refused once altered`, async () => {
    s.signWith = newKey(alg, 'other-1');
    s.keys = [key, s.signWith];
    assert.equal((await signIn()).sub, 'user-1');
    s.idToken = c => {
      const [h, , g] = sign(s.signWith, c).split('.');
      return `${h}.${part({ ...c, sub: 'admin' })}.${g}`;
    };
    await assert.rejects(signIn(), hasCode('upstream.oidc-token'));
  });

test('the two names for an Ed25519 key are the same algorithm', async () => {
  for (const [named, inKey] of [
    ['EdDSA', 'Ed25519'],
    ['Ed25519', 'EdDSA'],
    ['EdDSA', undefined],
  ]) {
    oidc._reset();
    const k = newKey(named, 'ed-1');
    s.keys = [{ jwk: { ...k.jwk, alg: inKey } }];
    s.signWith = k;
    assert.equal((await signIn()).sub, 'user-1', `${named} ${inKey}`);
  }
});

test('a key is used only with the algorithm and curve it is for', async () => {
  const p384 = newKey('ES384', 'x');
  for (const [jwk, alg, signer = newKey(alg, 'x')] of [
    [{ ...p384.jwk, alg: undefined }, 'ES256'],
    [{ ...key.jwk, kid: 'x', alg: 'RS256' }, 'PS256', { ...key, kid: 'x', alg: 'PS256' }],
    [{ ...newKey('EdDSA', 'x').jwk, crv: 'X25519' }, 'EdDSA'],
  ]) {
    oidc._reset();
    s.keys = [{ jwk }];
    s.idToken = c => sign(signer, c);
    await assert.rejects(signIn(), hasCode('upstream.oidc-token'), alg);
  }
});

test('a token signed with the client secret is refused before the keys are fetched', async () => {
  s.reply = { '/jwks': (_q, r) => r.writeHead(404).end() };
  s.idToken = c => sign(key, c, { alg: 'HS256' });
  await assert.rejects(signIn(), hasCode('upstream.oidc-signing-key'));
  assert.equal(s.count('/jwks'), 0);
});

test('the log names an unsupported algorithm, but never free text from a token', async () => {
  s.idToken = c => sign(key, c, { alg: 'ES256K' });
  await assert.rejects(signIn(), { message: 'ID token refused: signing algorithm ES256K' });
  s.idToken = c => sign(key, c, { alg: 'x\n"level":"audit"' });
  await assert.rejects(signIn(), { message: 'ID token refused: signing algorithm not named' });
});

const now = () => Math.floor(Date.now() / 1000);
/** @type {Array<[string, object, string?]>} */
const BAD_CLAIMS = [
  ['another issuer', { iss: 'https://evil.test' }],
  ['the issuer with a slash', { iss: 'slash' }],
  ['no issuer', { iss: undefined }],
  ['another audience', { aud: 'other' }],
  ['no audience', { aud: undefined }],
  ['an audience list without this client', { aud: ['other'] }],
  ['several audiences and no azp', { aud: ['stackyard', 'other'] }],
  ['another azp', { azp: 'other' }],
  ['several audiences and another azp', { aud: ['stackyard', 'other'], azp: 'other' }],
  ['an expiry in the past', { exp: now() - 120 }, 'upstream.oidc-clock'],
  ['no expiry', { exp: undefined }],
  ['a text expiry', { exp: '9999999999' }],
  ['an issue time in the future', { iat: now() + 600 }, 'upstream.oidc-clock'],
  ['no issue time', { iat: undefined }],
  ['a start in the future', { nbf: now() + 600 }, 'upstream.oidc-clock'],
  ['a text start', { nbf: '1' }],
  ['another nonce', { nonce: 'other' }],
  ['no nonce', { nonce: undefined }],
  ['no subject', { sub: undefined }],
  ['an empty subject', { sub: '' }],
  ['a subject that is not text', { sub: 5 }],
  ['a subject that is too long', { sub: 'x'.repeat(256) }],
];
for (const [name, claims, code] of BAD_CLAIMS)
  test(`a token with ${name} is refused`, async () => {
    s.claims = claims.iss === 'slash' ? { iss: `${s.issuer}/` } : claims;
    await assert.rejects(signIn(), hasCode(refused(code).code));
  });

test('a small clock difference is allowed, in both directions', async () => {
  s.claims = { exp: now() - 30 };
  assert.equal((await signIn()).sub, 'user-1');
  s.claims = { iat: now() + 30, nbf: now() + 30 };
  assert.equal((await signIn()).sub, 'user-1');
});

test('several audiences are accepted when azp names this client', async () => {
  s.claims = { aud: ['project', 'stackyard'], azp: 'stackyard' };
  assert.equal((await signIn()).sub, 'user-1');
});

const part = v => Buffer.from(JSON.stringify(v)).toString('base64url');
const hmac = (claims, secret, head = {}) => {
  const data = `${part({ alg: 'HS256', ...head })}.${part(claims)}`;
  return `${data}.${crypto.createHmac('sha256', secret).update(data).digest('base64url')}`;
};
/** @type {Array<[string, (claims: any) => string, string?]>} */
const BAD_TOKENS = [
  ['unsigned', c => `${part({ alg: 'none' })}.${part(c)}.`, 'upstream.oidc-algorithm'],
  ['unsigned with a signature', c => `${part({ alg: 'none' })}.${part(c)}.AAAA`, 'upstream.oidc-algorithm'],
  ['with no algorithm', c => `${part({})}.${part(c)}.AAAA`, 'upstream.oidc-algorithm'],
  ['signed with the client secret', c => hmac(c, 's3cret'), 'upstream.oidc-signing-key'],
  [
    'signed with the public key as a secret',
    c => hmac(c, key.pair.publicKey.export({ type: 'spki', format: 'pem' }), { kid: key.kid }),
    'upstream.oidc-signing-key',
  ],
  [
    'altered after signing',
    c => {
      const [h, , g] = sign(key, c).split('.');
      return `${h}.${part({ ...c, sub: 'admin' })}.${g}`;
    },
  ],
  ['signed by another key with the same ID', c => sign(newKey('RS256', key.kid), c)],
  ['signed by another key', c => sign(newKey('RS256', 'unknown'), c)],
  ['naming another algorithm', c => sign(key, c, { alg: 'ES256' })],
  ['naming RS512', c => sign(key, c, { alg: 'RS512' })],
  ['naming a prototype property', c => sign(key, c, { alg: 'constructor' }), 'upstream.oidc-algorithm'],
  ['with a critical header', c => sign(key, c, { crit: ['exp'] })],
  ['carrying its own key', c => sign(newKey('RS256', 'own'), c, { jwk: newKey('RS256', 'own').jwk })],
  ['with an empty signature', c => `${sign(key, c).split('.').slice(0, 2).join('.')}.`],
  ['in two parts', c => sign(key, c).split('.').slice(0, 2).join('.')],
  ['in five parts', () => 'a.b.c.d.e'],
  ['that is not JSON', () => 'AAAA.AAAA.AAAA'],
];
for (const [name, make, code] of BAD_TOKENS)
  test(`a token ${name} is refused`, async () => {
    s.idToken = make;
    await assert.rejects(signIn(), hasCode(code ?? 'upstream.oidc-token'));
  });

test('a short RSA key, an encryption key and an ambiguous key are refused', async () => {
  s.signWith = newKey('RS256', 'short', 1024);
  s.keys = [s.signWith];
  await assert.rejects(signIn(), hasCode('upstream.oidc-token'));
  oidc._reset();
  s.signWith = key;
  s.keys = [{ jwk: { ...key.jwk, use: 'enc' } }];
  await assert.rejects(signIn(), hasCode('upstream.oidc-token'));
  oidc._reset();
  s.keys = [key, newKey('RS256', 'rs-2')];
  s.idToken = c => sign(key, c, { kid: undefined });
  await assert.rejects(signIn(), hasCode('upstream.oidc-token'));
  oidc._reset();
  s.keys = [key];
  assert.equal((await signIn()).sub, 'user-1', 'no key ID is fine when one key fits');
});

test('new signing keys are fetched once when the kept ones do not fit', async () => {
  await signIn();
  await signIn();
  assert.equal(s.count('/jwks'), 1, 'keys are kept');
  for (const kid of ['rs-2', 'rs-2', undefined, undefined]) {
    s.requests.length = 0;
    s.signWith = newKey('RS256', kid);
    s.keys = [s.signWith];
    assert.equal((await signIn()).sub, 'user-1', `replaced under ${kid}`);
    assert.equal(s.count('/jwks'), 1);
  }
  s.requests.length = 0;
  s.signWith = newKey('RS256', 'rs-3');
  await assert.rejects(signIn(), hasCode('upstream.oidc-token'));
  assert.equal(s.count('/jwks'), 1, 'one more fetch, then refused');
  oidc._reset();
  s.requests.length = 0;
  await assert.rejects(signIn(), hasCode('upstream.oidc-token'));
  assert.equal(s.count('/jwks'), 1, 'keys just fetched are not fetched again');
  s.requests.length = 0;
  s.signWith = s.keys[0];
  s.claims = { aud: 'other' };
  await assert.rejects(signIn(), hasCode('upstream.oidc-token'));
  assert.equal(s.count('/jwks'), 0, 'a wrong claim fetches nothing');
});

/* ── the issuer in the reply ──────────────────────────────────────────────── */

test('the issuer in the reply must match, and must be there when advertised', async () => {
  assert.equal((await signIn({ iss: s.issuer })).sub, 'user-1');
  await assert.rejects(signIn({ iss: 'https://evil.test' }), hasCode('upstream.oidc-token'));
  await assert.rejects(signIn({ iss: '' }), hasCode('upstream.oidc-token'));
  oidc._reset();
  s.doc = { authorization_response_iss_parameter_supported: true };
  s.requests.length = 0;
  await assert.rejects(signIn(), hasCode('upstream.oidc-token'));
  assert.equal(s.count('/token'), 0, 'the code is not spent');
  assert.equal((await signIn({ iss: s.issuer })).sub, 'user-1');
});

/* ── the account name ─────────────────────────────────────────────────────── */

test('the name comes from the token, else from userinfo for the same account', async () => {
  assert.equal((await signIn({ label: true })).label, 'sam');
  assert.equal(s.count('/userinfo'), 0);
  s.userinfo = { sub: 'user-1', name: 'Sam Doe' };
  assert.equal((await signIn({ label: true })).label, 'Sam Doe');
  s.userinfo = { sub: 'someone-else', name: 'Mallory' };
  assert.equal((await signIn({ label: true })).label, '');
  s.reply = { '/userinfo': (_q, r) => r.writeHead(500).end() };
  assert.equal((await signIn({ label: true })).sub, 'user-1', 'a failure there costs only the name');
  s.requests.length = 0;
  await signIn();
  assert.equal(s.count('/userinfo'), 0, 'a sign-in does not ask for it');
});

test('a name cannot carry control or direction characters, or run long', () => {
  assert.equal(oidc.labelFrom({ preferred_username: '\u202Emas\u0000\n ' }), 'mas');
  assert.equal(oidc.labelFrom({ preferred_username: ' ', name: 'x'.repeat(500) }).length, 100);
  assert.equal(oidc.labelFrom({ name: { a: 1 } }), '');
});

/* ── the callback address and the sealed cookie ───────────────────────────── */

test('the callback address is https, or http on this machine, with the fixed path', () => {
  const ok = oidc.callbackAddress;
  assert.equal(ok(CALLBACK), CALLBACK);
  assert.equal(ok('http://localhost:8700/api/auth/oidc/callback'), 'http://localhost:8700/api/auth/oidc/callback');
  for (const bad of [
    'http://stack.example.com/api/auth/oidc/callback',
    'http://10.0.0.5/api/auth/oidc/callback',
    'https://stack.example.com/elsewhere',
    `${CALLBACK}?x=1`,
    `${CALLBACK}#x`,
    'https://u:p@stack.example.com/api/auth/oidc/callback',
    'nonsense',
    5,
  ])
    assert.equal(ok(bad), null, String(bad));
});

test('sealed data opens only with the same secret and unaltered', () => {
  const text = oidc.seal({ state: 'x' }, 'a'.repeat(64));
  assert.deepEqual(oidc.unseal(text, 'a'.repeat(64)), { state: 'x' });
  assert.equal(oidc.unseal(text, 'b'.repeat(64)), null);
  for (let i = 0; i < text.length - 1; i += 7) {
    const c = text[i] === 'A' ? 'B' : 'A';
    assert.equal(oidc.unseal(text.slice(0, i) + c + text.slice(i + 1), 'a'.repeat(64)), null);
  }
  for (const bad of ['', 'AAAA', 'x'.repeat(9000)]) assert.equal(oidc.unseal(bad, 'a'.repeat(64)), null);
  assert.ok(!Buffer.from(text, 'base64url').includes('state'));
});
