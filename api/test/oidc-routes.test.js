const { startApp } = require('../test-support/app');
require('../test-support/cheap-scrypt').useCheapScrypt();
const app = startApp({ label: 'oidc-routes' });

const { test, before, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const crypto = require('node:crypto');
const { fakeLoginService } = require('../test-support/fake-login-service');
const { loadConfig, loadConfigForUpdate, saveConfig, CONFIG_PATH } = require('../src/config');
const auth = require('../src/auth');
const oidc = require('../src/oidc');
const routes = require('../src/routes/oidc');
const log = require('../src/log');

const PASSWORD = 'correct-horse';
const SECRET = 'a'.repeat(64);
const PUBLIC_ORIGIN = 'https://stack.example.com';
const CALLBACK_PATH = '/api/auth/oidc/callback';
/** @type {any} */
let s;
let hash;

before(async () => {
  s = await fakeLoginService();
  hash = await auth.hashPassword(PASSWORD);
});
beforeEach(() => {
  Object.assign(s, {
    claims: {},
    doc: {},
    reply: {},
    tokenReply: null,
    idToken: undefined,
    user: { sub: 'user-1', preferred_username: 'sam' },
  });
  s.requests.length = 0;
  oidc._reset();
  routes._used.clear();
  auth._resetRateLimits();
  for (const ip of ['127.0.0.1', '127.0.0.1 unlisted']) auth.clearAttempts(ip);
  setUp();
});

const service = change => ({
  name: 'Home ID',
  issuer: s.issuer,
  clientId: 'stackyard',
  clientSecret: 's3cret',
  callback: app.base + CALLBACK_PATH,
  accounts: [{ id: 'acc1', sub: 'user-1', label: 'sam', connectedAt: 1 }],
  ...change,
});
function setUp(oidcBlock = service(), more = {}) {
  saveConfig({
    items: [],
    settings: {
      auth: { enabled: true, secret: SECRET, passwordHash: hash, ...(oidcBlock ? { oidc: oidcBlock } : {}), ...more },
    },
  });
}
const stored = () => loadConfig().settings.auth.oidc;
const session = (id = 'owner', secret = SECRET) => `ds=${auth.makeToken(id, secret)}`;
const setCookies = r => r.headers['set-cookie'] || [];
const cookieOf = (r, name) => {
  const c = setCookies(r).find(x => x.startsWith(`${name}=`));
  return c?.split(';')[0];
};
const signInCookie = r =>
  setCookies(r)
    .map(c => c.split(';')[0])
    .find(c => /^(__Host-)?sy-signin-[0-9a-f]{16}=./.test(c)) ?? '';
const post = (p, body, opts = {}) => app.request('POST', p, { body, ...opts });
const signedIn = async cookie => (await app.request('GET', '/api/config', { cookie })).status === 200;

/** Starts a sign-in and returns the browser's state. */
async function start({ body = {}, opts = {}, route = 'start' } = {}) {
  const r = await post(`/api/auth/oidc/${route}`, body, opts);
  assert.equal(r.status, 200, r.text);
  return { url: r.body.url, cookie: signInCookie(r) };
}
const arrive = (back, cookie, opts = {}) =>
  app.request('GET', back.pathname + back.search, { cookie, origin: null, ...opts });
const connectStart = (cookie = session()) =>
  start({ route: 'connect', body: { currentPassword: PASSWORD }, opts: { cookie } });

/* ── signing in ───────────────────────────────────────────────────────────── */

test('a connected account signs in and gets a working session', async () => {
  const { url, cookie } = await start();
  assert.equal(new URL(url).searchParams.get('scope'), 'openid');
  const r = await arrive(s.approve(url), cookie);
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, '/admin');
  const ds = setCookies(r).find(c => c.startsWith('ds='));
  assert.match(ds, /HttpOnly;.*SameSite=Strict/);
  assert.ok(
    setCookies(r).some(c => /^sy-signin-[0-9a-f]{16}=;.*Max-Age=0/.test(c)),
    'the sign-in cookie is cleared',
  );
  assert.ok(await signedIn(cookieOf(r, 'ds')));
});

test('a sign-in begun on the dashboard returns there, and nowhere else', async () => {
  for (const [dashboard, want] of [
    [true, '/'],
    ['https://evil.test', '/admin'],
    ['//evil.test', '/admin'],
  ]) {
    const { url, cookie } = await start({ body: { dashboard, next: 'https://evil.test' } });
    const back = s.approve(url);
    back.searchParams.set('next', 'https://evil.test');
    assert.equal((await arrive(back, cookie)).headers.location, want);
  }
});

test('the cookies are Secure and __Host- behind https, from the saved address', async () => {
  setUp(service({ callback: PUBLIC_ORIGIN + CALLBACK_PATH }));
  const opts = { host: 'stack.example.com', origin: PUBLIC_ORIGIN };
  const started = await post('/api/auth/oidc/start', {}, opts);
  assert.match(
    setCookies(started)[0],
    /^__Host-sy-signin-[0-9a-f]{16}=[\w-]+; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=600$/,
  );
  const back = s.approve(started.body.url);
  assert.equal(back.origin, PUBLIC_ORIGIN);
  const r = await arrive(back, signInCookie(started), { host: 'stack.example.com' });
  assert.match(
    setCookies(r).find(c => c.startsWith('__Host-ds=')),
    /^__Host-ds=[\w.]+; HttpOnly; Secure; SameSite=Strict;/,
  );
});

test('a forged Host or a different address cannot start a sign-in or move the callback', async () => {
  const r = await post('/api/auth/oidc/start', {}, { host: 'evil.test', origin: 'https://evil.test' });
  assert.equal(r.body.code, 'invalid.oidc-missing');
  setUp(service({ callback: PUBLIC_ORIGIN + CALLBACK_PATH }));
  const plain = await post(
    '/api/auth/oidc/start',
    {},
    { host: 'stack.example.com', origin: 'http://stack.example.com' },
  );
  assert.equal(plain.body.code, 'invalid.oidc-wrong-address');
  assert.equal((await post('/api/auth/oidc/start', {}, { origin: 'https://evil.test' })).status, 403);
  assert.equal(s.requests.length, 0);
});

const ends = async (want, { back, cookie, opts }) => {
  const r = await arrive(back, cookie, opts);
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, `/admin?signin=${want}`);
  assert.equal(cookieOf(r, 'ds'), undefined, 'no session');
  return r;
};

test('an account that is not connected is refused, whatever its name or email', async () => {
  s.user = { sub: 'user-2', preferred_username: 'sam', email: 'sam@example.com' };
  const { url, cookie } = await start();
  await ends('not-connected', { back: s.approve(url), cookie });
  assert.equal(stored().accounts.length, 1);
});

test('the callback works once, and only in the browser that began', async () => {
  const { url, cookie } = await start();
  const back = s.approve(url);
  await ends('expired', { back, cookie: '' });
  const other = await start();
  await ends('expired', { back, cookie: other.cookie });
  assert.equal(s.count('/token'), 0, 'no code was spent');
  assert.equal((await arrive(back, cookie)).headers.location, '/admin');
  await ends('expired', { back, cookie });
  assert.equal(s.count('/token'), 1);
});

test('sign-ins begun in several tabs each finish, in any order', async () => {
  for (const order of [
    [0, 1],
    [1, 0],
  ]) {
    const first = await start();
    const tabs = [first, await start({ opts: { cookie: first.cookie } })];
    let jar = tabs.map(tab => tab.cookie);
    for (const i of order) {
      const r = await arrive(s.approve(tabs[i].url), jar.join('; '));
      assert.equal(r.headers.location, '/admin');
      const cleared = setCookies(r).filter(c => /^sy-signin-.*Max-Age=0/.test(c));
      assert.deepEqual(
        cleared.map(c => c.split('=')[0]),
        [tabs[i].cookie.split('=')[0]],
        'only its own cookie ends',
      );
      jar = jar.filter(c => c !== tabs[i].cookie);
    }
  }
});

test('a browser keeps its three newest sign-ins', async () => {
  const tabs = [];
  for (let i = 0; i < 3; i++) tabs.push(await start({ opts: { cookie: tabs.map(x => x.cookie).join('; ') } }));
  const junk = `sy-signin-${'0'.repeat(16)}=AAAA`;
  const r = await post('/api/auth/oidc/start', {}, { cookie: [junk, ...tabs.map(x => x.cookie)].join('; ') });
  const cleared = setCookies(r).filter(c => c.includes('Max-Age=0'));
  assert.deepEqual(cleared.map(c => c.split('=')[0]).sort(), [junk, tabs[0].cookie].map(c => c.split('=')[0]).sort());
});

test('a sign-in cookie moved under the name of another is refused', async () => {
  const a = await start();
  const b = await start();
  await ends('expired', { back: s.approve(b.url), cookie: `${b.cookie.split('=')[0]}=${a.cookie.split('=')[1]}` });
  assert.equal(s.count('/token'), 0);
});

test('a missing, wrong, empty or repeated state is refused before any request', async () => {
  for (const change of [
    q => q.delete('state'),
    q => q.set('state', 'x'),
    q => q.set('state', ''),
    q => q.append('state', 'x'),
  ]) {
    const { url, cookie } = await start();
    const back = s.approve(url);
    change(back.searchParams);
    await ends('expired', { back, cookie });
  }
  assert.equal(s.count('/token'), 0);
});

test('a sign-in older than ten minutes is refused', async t => {
  const { url, cookie } = await start();
  const back = s.approve(url);
  const real = Date.now;
  t.after(() => {
    Date.now = real;
  });
  Date.now = () => real() + 10 * 60 * 1000 + 1;
  await ends('expired', { back, cookie });
});

test('a cancelled sign-in and other refusals say so, and spend nothing', async () => {
  for (const [error, want] of [
    ['access_denied', 'cancelled'],
    ['unauthorized_client', 'client'],
    ['invalid_scope', 'client'],
    ['temporarily_unavailable', 'unreachable'],
    ['server_error', 'failed'],
    ['<script>', 'failed'],
    ['toString', 'failed'],
  ]) {
    const { url, cookie } = await start();
    const back = s.approve(url);
    back.searchParams.delete('code');
    back.searchParams.set('error', error);
    await ends(want, { back, cookie });
  }
  const { url, cookie } = await start();
  const back = s.approve(url);
  back.searchParams.delete('code');
  await ends('failed', { back, cookie });
  assert.equal(s.count('/token'), 0);
});

test('each failure at the service maps to its own page message', async () => {
  for (const [change, want] of [
    [{ claims: { nonce: 'x' } }, 'failed'],
    [{ claims: { aud: 'x' } }, 'failed'],
    [{ tokenReply: { status: 401, body: { error: 'invalid_client' } } }, 'client'],
    [{ idToken: () => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.e30.AA` }, 'signing-key'],
    [{ idToken: () => `${Buffer.from('{"alg":"ES256K"}').toString('base64url')}.e30.AA` }, 'algorithm'],
    [{ tokenReply: { status: 503, body: {} } }, 'unreachable'],
    [{ reply: { '/token': req => req.socket.destroy() } }, 'unreachable'],
    [{ reply: { '/token': (_q, r) => r.writeHead(302, { Location: 'https://evil.test' }).end() } }, 'failed'],
  ]) {
    const { url, cookie } = await start();
    Object.assign(s, { claims: {}, tokenReply: null, reply: {}, idToken: undefined }, change);
    await ends(want, { back: s.approve(url), cookie });
    Object.assign(s, { claims: {}, tokenReply: null, reply: {}, idToken: undefined });
  }
});

test('anything that ends sessions midway ends a sign-in under way', async () => {
  for (const change of [
    c => auth.storePassword(c, hash),
    c => {
      c.settings.auth.secret = 'b'.repeat(64);
    },
    c => {
      c.settings.auth.enabled = false;
      auth.stripDisabledCredentials(c.settings.auth);
    },
    c => {
      c.settings.auth.oidc.clientId = 'other';
    },
    c => {
      c.settings.auth.oidc.issuer = 'https://other.test';
    },
    c => {
      delete c.settings.auth.oidc;
    },
  ]) {
    /* Changed before the browser returns. */
    setUp();
    const a = await start();
    const c = loadConfigForUpdate();
    change(c);
    saveConfig(c);
    await ends('expired', { back: s.approve(a.url), cookie: a.cookie });
    /* Changed while the service answers. */
    setUp();
    const b = await start();
    s.idToken = claims => {
      const d = loadConfigForUpdate();
      change(d);
      saveConfig(d);
      return s.sign(s.signWith, claims);
    };
    await ends('expired', { back: s.approve(b.url), cookie: b.cookie });
    s.idToken = undefined;
  }
});

test('an account removed while the service answers does not get in', async () => {
  const { url, cookie } = await start();
  s.idToken = claims => {
    const c = loadConfigForUpdate();
    c.settings.auth.oidc.accounts = [];
    saveConfig(c);
    return s.sign(s.signWith, claims);
  };
  await ends('not-connected', { back: s.approve(url), cookie });
});

test('floods are limited, and the password still works meanwhile', async () => {
  const codes = [];
  for (let i = 0; i < 35; i++) codes.push((await post('/api/auth/oidc/start', {})).status);
  assert.equal(codes.filter(c => c === 200).length, 30);
  assert.equal(s.count('/.well-known/openid-configuration'), 1, 'the service is asked once');
  auth._resetRateLimits();
  const { url, cookie } = await start();
  const back = s.approve(url);
  back.searchParams.delete('code');
  let busy = 0;
  for (let i = 0; i < 35; i++) if ((await arrive(back, cookie)).headers.location === '/admin?signin=busy') busy++;
  assert.equal(busy, 5);
  assert.equal((await post('/api/auth/login', { password: PASSWORD })).status, 200);
});

test('requests from another site neither block nor end a sign-in under way', async () => {
  const { url, cookie: first } = await start();
  const other = await start({ opts: { cookie: first } });
  const cookie = `${first}; ${other.cookie}`;
  for (let i = 0; i < 35; i++) await app.request('GET', `${CALLBACK_PATH}?state=junk`, { cookie, origin: null });
  const junk = await app.request('GET', `${CALLBACK_PATH}?state=junk`, { cookie, origin: null });
  assert.deepEqual(setCookies(junk), [], 'the sign-in cookie stays');
  for (let i = 0; i < 35; i++)
    await post('/api/auth/oidc/start', {}, { host: 'evil.test', origin: 'http://evil.test' });
  await start();
  assert.equal((await arrive(s.approve(url), cookie)).headers.location, '/admin');
  assert.equal((await arrive(s.approve(other.url), cookie)).headers.location, '/admin');
});

test('a service that is down is asked once for a burst of sign-ins', async () => {
  s.reply = { '/.well-known/openid-configuration': (_q, r) => r.writeHead(500).end() };
  for (let i = 0; i < 10; i++) assert.equal((await post('/api/auth/oidc/start', {})).status, 502);
  assert.equal(s.count('/.well-known/openid-configuration'), 1);
});

test('an account with no name shows its ID without control characters', async () => {
  setUp(service({ accounts: [] }));
  s.claims = { sub: 'a\u202eb\u009bc', preferred_username: undefined };
  s.user = { sub: 'other' };
  const { url, cookie } = await connectStart();
  assert.equal((await arrive(s.approve(url), cookie)).headers.location, '/admin?signin=connected');
  assert.equal(stored().accounts[0].label, 'abc');
  assert.equal(stored().accounts[0].sub, 'a\u202eb\u009bc');
});

test('replacing a damaged password removes the service and its accounts', async () => {
  setUp(service(), { passwordHash: 'broken' });
  const cfg = loadConfigForUpdate();
  auth.storePassword(cfg, hash);
  assert.equal(cfg.settings.auth.oidc, undefined);
});

test('the password works with the service down, and the button reports it', async () => {
  s.reply = { '/.well-known/openid-configuration': req => req.socket.destroy() };
  const r = await post('/api/auth/oidc/start', {});
  assert.equal(r.status, 502);
  assert.equal(r.body.code, 'network.reset');
  assert.equal((await post('/api/auth/login', { password: PASSWORD })).status, 200);
});

/* ── what is said before sign-in ──────────────────────────────────────────── */

test('the sign-in screen learns the name, and whether the button works at this address', async () => {
  const check = async (opts = {}) => (await app.request('GET', '/api/auth/check', opts)).body.signIn;
  assert.deepEqual(await check(), { name: 'Home ID' });
  assert.deepEqual(await check({ host: 'other.test' }), { name: 'Home ID', elsewhere: true });
  assert.equal(await check({ cookie: session() }), undefined);
  setUp(service({ accounts: [] }));
  assert.equal(await check(), undefined, 'no account is connected');
  setUp(service(), { passwordHash: 'broken' });
  assert.equal(await check(), undefined, 'a damaged password needs the setup code first');
  assert.equal((await post('/api/auth/oidc/start', {})).body.code, 'invalid.oidc-missing');
  setUp(null);
  assert.equal(await check(), undefined);
});

/* ── connecting ───────────────────────────────────────────────────────────── */

test('connecting needs a session and the current password', async () => {
  s.user = { sub: 'user-2', preferred_username: 'alex' };
  assert.equal((await post('/api/auth/oidc/connect', { currentPassword: PASSWORD })).status, 401);
  const wrong = await post('/api/auth/oidc/connect', { currentPassword: 'no' }, { cookie: session() });
  assert.equal(wrong.body.code, 'invalid.current-password');
  const { url, cookie } = await connectStart();
  assert.equal(new URL(url).searchParams.get('scope'), 'openid profile');
  const r = await ends('connected', { back: s.approve(url), cookie });
  assert.equal(r.status, 302);
  assert.deepEqual(
    stored().accounts.map(a => [a.sub, a.label]),
    [
      ['user-1', 'sam'],
      ['user-2', 'alex'],
    ],
  );
  const again = await start();
  assert.equal((await arrive(s.approve(again.url), again.cookie)).headers.location, '/admin');
});

test('connecting the same account twice keeps one', async () => {
  s.user = { sub: 'user-1', preferred_username: 'samantha' };
  const { url, cookie } = await connectStart();
  await ends('connected', { back: s.approve(url), cookie });
  assert.deepEqual(
    stored().accounts.map(a => a.label),
    ['samantha'],
  );
});

test('a plain sign-in never connects, and a session signed out midway cannot', async () => {
  s.user = { sub: 'attacker' };
  const plain = await start({ opts: { cookie: session() } });
  await ends('not-connected', { back: s.approve(plain.url), cookie: `${plain.cookie}; ${session()}` });
  const { url, cookie } = await connectStart();
  await post('/api/auth/logout', {}, { cookie: session() });
  await ends('expired', { back: s.approve(url), cookie });
  assert.deepEqual(
    stored().accounts.map(a => a.sub),
    ['user-1'],
  );
});

test('an attacker cannot hand over a callback for their own account', async () => {
  s.user = { sub: 'attacker' };
  const theirs = await start();
  const back = s.approve(theirs.url);
  const mine = await connectStart();
  await ends('expired', { back, cookie: mine.cookie });
  await ends('expired', { back, cookie: session() });
  assert.deepEqual(
    stored().accounts.map(a => a.sub),
    ['user-1'],
  );
});

test('a connect does not outlive its session', async t => {
  const real = Date.now;
  t.after(() => {
    Date.now = real;
  });
  Date.now = () => real() - auth.SESSION_MAX_AGE_MS + 60_000;
  const old = session('old');
  Date.now = real;
  const { url, cookie } = await connectStart(old);
  const back = s.approve(url);
  Date.now = () => real() + 2 * 60_000;
  await ends('expired', { back, cookie });
});

test('a connect is refused when its session ends while the service answers', async t => {
  const real = Date.now;
  t.after(() => {
    Date.now = real;
  });
  Date.now = () => real() - auth.SESSION_MAX_AGE_MS + 60_000;
  const old = session('old');
  Date.now = real;
  const { url, cookie } = await connectStart(old);
  s.user = { sub: 'user-2', preferred_username: 'kim' };
  s.reply['/jwks'] = (_, res) => {
    Date.now = () => real() + 2 * 60_000;
    res.end(JSON.stringify({ keys: s.keys.map(k => k.jwk) }));
  };
  await ends('expired', { back: s.approve(url), cookie });
  assert.equal(stored().accounts.length, 1);
});

test('the account list has a limit', async () => {
  const accounts = Array.from({ length: routes.ACCOUNTS_MAX }, (_, i) => ({
    id: `a${i}`,
    sub: `s${i}`,
    label: 'x',
    connectedAt: 1,
  }));
  setUp(service({ accounts }));
  const r = await post('/api/auth/oidc/connect', { currentPassword: PASSWORD }, { cookie: session() });
  assert.equal(r.body.code, 'invalid.oidc-too-many');
});

test('a connect that meets the limit on its way back says so', async () => {
  s.user = { sub: 'one-more' };
  const { url, cookie } = await connectStart();
  const accounts = Array.from({ length: routes.ACCOUNTS_MAX }, (_, i) => ({
    id: `a${i}`,
    sub: `s${i}`,
    label: 'x',
    connectedAt: 1,
  }));
  setUp(service({ accounts }));
  await ends('too-many', { back: s.approve(url), cookie });
  assert.equal(stored().accounts.length, routes.ACCOUNTS_MAX);
});

/* ── saving and removing ──────────────────────────────────────────────────── */

const form = change => ({
  name: 'Home ID',
  address: s.issuer,
  clientId: 'stackyard',
  clientSecret: 's3cret',
  callback: app.base + CALLBACK_PATH,
  currentPassword: PASSWORD,
  ...change,
});

test('saving looks the service up and never returns the secret', async () => {
  setUp(null);
  s.issuer = `${s.url}/`;
  const r = await post('/api/auth/oidc', form({ address: s.url, name: '' }), { cookie: session() });
  s.issuer = s.url;
  assert.equal(r.status, 200, r.text);
  assert.equal(stored().issuer, `${s.url}/`, 'the exact issuer');
  assert.equal(r.body.name, '127.0.0.1', 'a blank name takes the host');
  for (const text of [
    r.text,
    (await app.request('GET', '/api/auth/oidc', { cookie: session() })).text,
    (await app.request('GET', '/api/config', { cookie: session() })).text,
    (await app.request('GET', '/api/config/export', { cookie: session() })).text,
  ])
    assert.ok(!text.includes('s3cret'), text.slice(0, 200));
});

test('no auth field but the listed ones leaves in the config or the export', async () => {
  setUp(service(), { somethingNew: 'leak' });
  for (const p of ['/api/config', '/api/config/export']) {
    const { body } = await app.request('GET', p, { cookie: session() });
    assert.deepEqual(body.settings.auth, { enabled: true }, p);
  }
});

test('a config save or import cannot add, change or drop the service', async () => {
  const opts = { cookie: session() };
  const { body } = await app.request('GET', '/api/config', opts);
  for (const value of [
    undefined,
    { enabled: true, oidc: service({ issuer: 'https://evil.test' }) },
    { enabled: false },
  ]) {
    const cur = (await app.request('GET', '/api/config', opts)).body;
    const r = await post('/api/config', { ...body, _rev: cur._rev, settings: { ...body.settings, auth: value } }, opts);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(stored(), service());
  }
});

test('the stored secret stays for a rename, and is never sent to another service', async () => {
  const opts = { cookie: session() };
  const r = await post(
    '/api/auth/oidc',
    form({ name: 'New', clientSecret: '', address: `${s.url}/`, currentPassword: undefined }),
    opts,
  );
  assert.equal(r.status, 200, r.text);
  assert.equal(stored().clientSecret, 's3cret');
  assert.equal(stored().accounts.length, 1);
  assert.ok(await signedIn(session()), 'a rename signs no one out');
  assert.equal(s.requests.length, 0, 'a rename needs no answer from the service');
  for (const change of [{ address: 'https://evil.test' }, { clientId: 'other' }]) {
    const bad = await post('/api/auth/oidc', form({ clientSecret: '', ...change }), opts);
    assert.equal(bad.body.code, 'invalid.oidc-secret');
  }
  assert.equal(stored().issuer, s.issuer);
});

test('another client ID, and removing the service, drop the accounts and sign others out', async () => {
  for (const change of [{ clientId: 'other' }, { address: '' }]) {
    setUp();
    const r = await post('/api/auth/oidc', form(change), { cookie: session() });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.body.accounts, []);
    assert.equal(stored()?.clientId, change.clientId);
    assert.equal(await signedIn(session('someone')), false);
    assert.ok(await signedIn(cookieOf(r, 'ds')), 'the caller stays signed in');
  }
});

test('changing or removing the service needs the current password', async () => {
  for (const change of [
    { address: '' },
    { clientId: 'other' },
    { address: 'https://evil.test' },
    { callback: 'https://other.example.com/api/auth/oidc/callback' },
    { clientSecret: 'replaced' },
  ]) {
    auth.clearAttempts('127.0.0.1');
    for (const [currentPassword, code] of [
      [undefined, 'invalid.oidc-changed'],
      [{ a: 1 }, 'invalid.oidc-changed'],
      ['wrong', 'invalid.current-password'],
    ]) {
      const r = await post('/api/auth/oidc', form({ ...change, currentPassword }), { cookie: session() });
      assert.equal(r.body.code, code, r.text);
      assert.deepEqual(stored(), service());
    }
  }
  const named = await post('/api/auth/oidc', form({ name: 'New', currentPassword: 'wrong' }), { cookie: session() });
  assert.equal(named.body.code, 'invalid.current-password', 'a password that is sent is checked');
  assert.equal(s.requests.length, 0, 'the new service is not asked first');
});

const discovery = '/.well-known/openid-configuration';
/** Holds the service's discovery reply. `arrived` settles once it was asked. */
function holdDiscovery() {
  let release = () => {};
  const arrived = new Promise(resolve => {
    s.reply = {
      [discovery]: (_q, r) => {
        release = () => {
          s.reply = {};
          r.writeHead(200, { 'Content-Type': 'application/json' });
          r.end(
            JSON.stringify({
              issuer: s.issuer,
              authorization_endpoint: `${s.url}/authorize`,
              token_endpoint: `${s.url}/token`,
              jwks_uri: `${s.url}/jwks`,
            }),
          );
        };
        resolve(undefined);
      },
    };
  });
  return { arrived, release: () => release() };
}

test('a save whose browser has gone stores nothing', async () => {
  setUp(null);
  const held = holdDiscovery();
  const body = JSON.stringify(form());
  const u = new URL(app.base);
  const closed = new Promise(resolve => app.server.once('request', (_q, r) => r.once('close', resolve)));
  const req = http.request({
    host: u.hostname,
    port: u.port,
    path: '/api/auth/oidc',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      Origin: app.base,
      Cookie: session(),
    },
  });
  req.on('error', () => {});
  req.end(body);
  await held.arrived;
  req.destroy();
  await closed;
  held.release();
  await new Promise(r => setTimeout(r, 100));
  assert.equal(stored(), undefined);
});

test('a save is refused when another tab changed the service meanwhile', async () => {
  setUp(null);
  const held = holdDiscovery();
  const saving = post('/api/auth/oidc', form(), { cookie: session() });
  await held.arrived;
  const other = service({ clientId: 'from-another-tab' });
  setUp(other);
  held.release();
  const r = await saving;
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'invalid.oidc-changed');
  assert.deepEqual(stored(), other);
});

test('a session that ends during a save or a connect asks for sign-in again', async () => {
  for (const route of ['', '/connect']) {
    setUp(route ? service() : null);
    const real = crypto.scrypt;
    const m = mock.method(crypto, 'scrypt', (...args) => {
      const cfg = loadConfigForUpdate();
      cfg.settings.auth.secret = 'c'.repeat(64);
      saveConfig(cfg);
      real(.../** @type {Parameters<typeof real>} */ (args));
    });
    const r = await post(`/api/auth/oidc${route}`, form(), { cookie: session() });
    m.mock.restore();
    assert.equal(r.status, 401, route);
    assert.equal(r.body.code, 'auth.session');
    assert.equal(setCookies(r).length, 0);
  }
});

test('a full password queue answers busy, and costs no attempt', async () => {
  const held = [];
  const real = crypto.scrypt;
  const m = mock.method(crypto, 'scrypt', (...args) => held.push(args));
  const waiting = Array.from({ length: 17 }, () => auth.verifyPassword(PASSWORD, hash));
  for (const route of ['', '/connect']) {
    const r = await post(`/api/auth/oidc${route}`, form(), { cookie: session() });
    assert.equal(r.status, 503, route);
    assert.equal(r.body.code, 'blocked.busy');
  }
  m.mock.restore();
  for (const args of held) real(.../** @type {Parameters<typeof real>} */ (args));
  await Promise.all(waiting);
  assert.equal((await connectStart()).url.startsWith(s.url), true);
});

test('a wrong service, callback or client ID changes nothing', async () => {
  const opts = { cookie: session() };
  for (const [change, code] of [
    [{ address: 'http://127.0.0.1' }, 'invalid.oidc-address'],
    [{ address: `${s.url}/nothing` }, 'upstream.oidc-not-found'],
    [{ callback: 'http://10.0.0.9/api/auth/oidc/callback' }, 'invalid.oidc-callback'],
    [{ callback: 'https://evil.test/x' }, 'invalid.oidc-callback'],
    [{ clientId: '' }, 'invalid.oidc-client-id'],
    [{ clientId: 'a\nb' }, 'invalid.oidc-client-id'],
  ]) {
    const r = await post('/api/auth/oidc', form(change), opts);
    assert.equal(r.body.code, code, r.text);
    assert.deepEqual(stored(), service());
  }
});

test('removing an account signs out other devices, not this one', async () => {
  const r = await post('/api/auth/oidc/remove', { id: 'acc1' }, { cookie: session() });
  assert.equal(r.status, 200);
  assert.deepEqual(stored().accounts, []);
  assert.equal(await signedIn(session('phone')), false);
  assert.ok(await signedIn(cookieOf(r, 'ds')));
  const again = await post('/api/auth/oidc/remove', { id: 'acc1' }, { cookie: cookieOf(r, 'ds') });
  assert.equal(again.body.code, 'invalid.oidc-account');
});

test('removing an account does not extend the session past its 30 days', async () => {
  const createdAt = Date.now() - auth.SESSION_ABSOLUTE_MS + 60_000;
  const old = `ds=${auth.makeToken('owner', SECRET, createdAt)}`;
  const r = await post('/api/auth/oidc/remove', { id: 'acc1' }, { cookie: old });
  assert.equal(r.status, 200);
  const token = (cookieOf(r, 'ds') ?? '').slice(3);
  assert.equal(auth.readToken(token, loadConfig().settings.auth.secret)?.createdAt, createdAt);
  const maxAge = Number(/Max-Age=(\d+)/.exec(setCookies(r).find(c => c.startsWith('ds=')) ?? '')?.[1]);
  assert.ok(maxAge > 0 && maxAge <= 60, `Max-Age=${maxAge}`);
});

test('an account stays, and other devices stay signed in, when the removal cannot be stored', async t => {
  const m = t.mock.method(fs, 'renameSync', () => {
    throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
  });
  const r = await post('/api/auth/oidc/remove', { id: 'acc1' }, { cookie: session() });
  m.mock.restore();
  assert.ok(r.status >= 400, r.text);
  assert.equal(setCookies(r).length, 0);
  assert.equal(stored().accounts.length, 1);
  assert.ok(await signedIn(session()));
});

test('an account that cannot be stored names the cause, and nothing changes', async t => {
  for (const [code, word] of [
    ['ENOSPC', 'disk-full'],
    ['EROFS', 'not-writable'],
    ['EBUSY', 'file-mounted'],
  ]) {
    s.user = { sub: 'user-2', preferred_username: 'kim' };
    const { url, cookie } = await connectStart();
    const m = t.mock.method(fs, 'renameSync', () => {
      throw Object.assign(new Error('refused'), { code });
    });
    const r = await arrive(s.approve(url), cookie);
    m.mock.restore();
    assert.equal(r.headers.location, `/admin?signin=${word}`);
    assert.deepEqual(
      stored().accounts.map(a => a.sub),
      ['user-1'],
    );
  }
});

test('a clock that differs is named', async () => {
  s.claims = { iat: Math.floor(Date.now() / 1000) + 600 };
  const { url, cookie } = await start();
  assert.equal((await arrive(s.approve(url), cookie)).headers.location, '/admin?signin=clock');
});

test('without password protection nothing can be set up', async () => {
  saveConfig({ items: [], settings: {} });
  for (const p of ['', '/connect', '/remove'])
    assert.equal((await post(`/api/auth/oidc${p}`, form())).body.code, 'invalid.oidc-needs-password');
  await ends('expired', { back: new URL(`${app.base}${CALLBACK_PATH}?code=a&state=b`), cookie: '' });
});

/* ── the other sign-in paths ──────────────────────────────────────────────── */

test('a password change and Sign Out All keep the accounts', async () => {
  const r = await post(
    '/api/auth/set-password',
    { password: 'another long passphrase', currentPassword: PASSWORD },
    { cookie: session() },
  );
  assert.equal(r.status, 200, r.text);
  assert.equal(stored().accounts.length, 1);
  assert.equal((await post('/api/auth/revoke-sessions', {}, { cookie: cookieOf(r, 'ds') })).status, 200);
  assert.equal(stored().accounts.length, 1);
  const { url, cookie } = await start();
  assert.ok(await signedIn(cookieOf(await arrive(s.approve(url), cookie), 'ds')));
});

test('turning protection off deletes the service, secret included', async () => {
  const r = await post('/api/auth/toggle', { enabled: false, currentPassword: PASSWORD }, { cookie: session() });
  assert.equal(r.status, 200, r.text);
  assert.equal(stored(), undefined);
  assert.ok(!fs.readFileSync(CONFIG_PATH, 'utf8').includes('s3cret'));
});

test('a first password after a reset by hand drops accounts left in the file', () => {
  const c = loadConfigForUpdate();
  delete c.settings.auth.passwordHash;
  auth.storePassword(c, hash);
  assert.equal(c.settings.auth.oidc, undefined);
});

test('the callback redirects even when the config file is damaged', async () => {
  const good = fs.readFileSync(CONFIG_PATH, 'utf8');
  const { url, cookie } = await start();
  fs.writeFileSync(CONFIG_PATH, '{');
  await require('node:timers/promises').setTimeout(0);
  const real = Date.now;
  Date.now = () => real() + 6000;
  try {
    await ends('expired', { back: s.approve(url), cookie });
  } finally {
    Date.now = real;
    fs.writeFileSync(CONFIG_PATH, good);
  }
});

/* ── the log ──────────────────────────────────────────────────────────────── */

let minutes = 0;
/** Collects the log in a fresh minute. Earlier tests used up their own. */
function watchLog(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + ++minutes * 61_000 });
  const lines = [];
  const write = process.stdout.write;
  const stop = () => {
    process.stdout.write = write;
    log.setLevel('info');
  };
  t.after(stop);
  log.setLevel('debug');
  process.stdout.write = (chunk, ...rest) => {
    /* The test runner sends its results as buffers on this stream. */
    if (typeof chunk !== 'string') return write.call(process.stdout, chunk, ...rest);
    lines.push(chunk);
    return true;
  };
  return () => {
    stop();
    return lines.join('');
  };
}

test('every refused reply is logged with its reason', async t => {
  const text = watchLog(t);
  await arrive(new URL(app.base + CALLBACK_PATH), '');
  const a = await start();
  await arrive(s.approve(a.url), `${a.cookie.split('=')[0]}=AAAA`);
  const back = s.approve(a.url);
  const wrong = new URL(back);
  wrong.searchParams.set('state', 'zz-private-zz');
  await arrive(wrong, a.cookie);
  await arrive(back, a.cookie);
  await arrive(back, a.cookie);
  const b = await start();
  const noCode = s.approve(b.url);
  noCode.searchParams.delete('code');
  await arrive(noCode, b.cookie);
  const c = await start();
  setUp(service({ clientId: 'other' }));
  await arrive(s.approve(c.url), c.cookie);
  setUp();
  s.claims = { nonce: 'x' };
  const d = await connectStart();
  await arrive(s.approve(d.url), d.cookie);
  s.claims = {};
  setUp(null);
  await arrive(back, a.cookie);
  const out = text();
  for (const reason of [
    'no sign-in cookie was sent',
    'the sign-in cookie is not valid',
    'the reply does not belong to this sign-in',
    'the reply was already used',
    'the reply has no code',
    'the login service changed',
    'no login service is set up',
  ])
    assert.ok(out.includes(reason), reason);
  assert.match(out, /login account not connected.*ID token refused: nonce/);
  assert.ok(!out.includes('zz-private-zz'));
});

test('stray replies cannot use up the log lines kept for real sign-ins', async t => {
  const text = watchLog(t);
  for (let i = 0; i < 60; i++) await arrive(new URL(app.base + CALLBACK_PATH), '');
  s.user = { sub: 'stranger' };
  const { url, cookie } = await start();
  await arrive(s.approve(url), cookie);
  const out = text();
  assert.equal(out.split('no sign-in cookie was sent').length - 1, 5);
  assert.match(out, /account not connected/);
});

test('a flood at the login service cannot hide a wrong password from the log', async t => {
  const text = watchLog(t);
  const { url, cookie } = await start();
  const back = s.approve(url);
  for (let i = 0; i < 45; i++) await arrive(back, cookie);
  await post('/api/auth/login', { password: 'wrong' });
  const out = text();
  assert.ok(out.split('\n').some(l => l.includes('login failed') && !l.includes('reason')));
  assert.ok(out.split('the reply was already used').length - 1 <= 5);
});

test('no code, token, secret, state or verifier is logged', async t => {
  const logged = watchLog(t);
  const a = await start();
  const back = s.approve(a.url);
  const ok = await arrive(back, a.cookie);
  const b = await start();
  s.claims = { nonce: 'x' };
  await arrive(s.approve(b.url), b.cookie);
  s.claims = {};
  s.tokenReply = { status: 400, body: { error: 'invalid_grant', error_description: 'echo s3cret' } };
  const c = await start();
  await arrive(s.approve(c.url), c.cookie);
  const text = logged();
  assert.match(text, /login success/);
  assert.match(text, /ID token refused: nonce/);
  for (const q of ['code', 'state']) assert.ok(!text.includes(back.searchParams.get(q) ?? '-'), q);
  for (const v of ['s3cret', 'access-1', a.cookie.split('=')[1], cookieOf(ok, 'ds')?.split('=')[1]])
    assert.ok(!text.includes(v ?? '-'));
  assert.ok(!/eyJ/.test(text), 'no token');
});
