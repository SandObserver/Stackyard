const { startApp } = require('../test-support/app');
require('../test-support/cheap-scrypt').useCheapScrypt();
const app = startApp({ label: 'guess-limit', env: { TRUST_PROXY: 'true' } });

const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { saveConfig } = require('../src/config');
const auth = require('../src/auth');

const PASSWORD = 'quiet otter lantern 42';
let hash;
before(async () => {
  hash = await auth.hashPassword(PASSWORD);
});
beforeEach(() => {
  auth._resetGuesses();
  for (const ip of ['203.0.113.1', '203.0.113.2']) auth.clearAttempts(ip);
  saveConfig({ items: [], settings: { auth: { enabled: true, secret: 'a'.repeat(64), passwordHash: hash } } });
});

const tries = key => {
  let n = 0;
  while (n < 20 && auth.registerLoginAttempt(key) === null) n++;
  return n;
};
const attack = () => {
  for (let i = 0; i < auth.GUESS_MAX; i++) auth.noteFailedPassword();
};

test('many failures from everywhere leave a new address fewer tries, never none', () => {
  assert.equal(tries('203.0.113.1'), auth.LOGIN_MAX);
  attack();
  assert.ok(auth.LOGIN_MAX_GUESSED >= 1);
  assert.equal(tries('203.0.113.2'), auth.LOGIN_MAX_GUESSED);
  assert.ok((auth.loginWaitMinutes('203.0.113.2') ?? 0) > 0);
});

test('an address that gave the right password keeps all its tries', () => {
  auth.notePasswordAccepted('203.0.113.1');
  attack();
  assert.equal(tries('203.0.113.1'), auth.LOGIN_MAX);
});

test('tries already under way keep the limit they began with', () => {
  for (let i = 0; i < 3; i++) auth.registerLoginAttempt('203.0.113.1');
  attack();
  assert.equal(auth.loginWaitMinutes('203.0.113.1'), null);
  assert.equal(tries('203.0.113.1'), auth.LOGIN_MAX - 3);
});

test('a signed-in owner keeps all tries at the current password', async () => {
  attack();
  const cookie = `ds=${auth.makeToken('owner', 'a'.repeat(64))}`;
  const opts = { body: { enabled: false, currentPassword: 'wrong' }, cookie };
  auth.clearAttempts('127.0.0.1');
  for (let i = 0; i < auth.LOGIN_MAX; i++)
    assert.equal((await app.request('POST', '/api/auth/toggle', opts)).status, 403, `try ${i + 1}`);
  assert.equal((await app.request('POST', '/api/auth/toggle', opts)).status, 429);
  auth.clearAttempts('127.0.0.1');
});

test('the count ends with its hour', t => {
  attack();
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 61 * 60_000 });
  assert.equal(tries('203.0.113.2'), auth.LOGIN_MAX);
});

test('the owner gets in from a new address during an attack', async () => {
  attack();
  const r = await app.request('POST', '/api/auth/login', { body: { password: PASSWORD } });
  assert.equal(r.status, 200, r.text);
  assert.equal(auth.noteFailedPassword(), false, 'reported once');
});

test('a wrong password counts, at sign-in and where the current password is asked', async () => {
  const left = async send => {
    auth._resetGuesses();
    for (let i = 0; i < auth.GUESS_MAX - 2; i++) auth.noteFailedPassword();
    assert.equal((await send()).body.error.includes('ncorrect'), true);
    return auth.noteFailedPassword();
  };
  const cookie = `ds=${auth.makeToken('owner', 'a'.repeat(64))}`;
  for (const [path, body] of [
    ['/api/auth/login', { password: 'wrong' }],
    ['/api/auth/toggle', { enabled: false, currentPassword: 'wrong' }],
  ])
    assert.equal(await left(() => app.request('POST', path, { body, cookie })), true, path);
});
