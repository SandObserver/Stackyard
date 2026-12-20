/* What the Login Service page refuses before it writes, and what the sign-in
   screen says about an answer from the login service. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { BY_CODE, KIND, loginServiceAdvice, serviceErrorAdvice, signInResult } from '../js/admin-error.js';
import { recoversSession } from '../js/admin-logic.js';

const require = createRequire(import.meta.url);
const en = require('../i18n/en.json');
const { RESULTS } = require('../../api/src/oidc-contract.js');
const named = key => key.split('.').reduce((o, k) => o?.[k], en);
const routes = fs.readFileSync(new URL('../../api/src/routes/oidc.js', import.meta.url), 'utf8');

test('every result the callback can send has wording', () => {
  for (const word of RESULTS) {
    const result = signInResult(`?signin=${word}`);
    assert.ok(result, word);
    assert.equal(typeof named(result.key), 'string', result.key);
    assert.equal(result.ok, word === 'connected');
  }
});

test('a word the callback never sends shows nothing', () => {
  for (const search of ['', '?signin=', '?signin=toString', '?signin=__proto__', '?signin=%3Cb%3Ehi'])
    assert.equal(signInResult(search), null, search);
});

test('every refusal the login service routes send has wording', () => {
  const protocol = fs.readFileSync(new URL('../../api/src/oidc.js', import.meta.url), 'utf8');
  const codes = new Set([...(routes + protocol).matchAll(/'((?:invalid|upstream)\.oidc-[a-z-]+)'/g)].map(m => m[1]));
  /* These only ever reach the browser as a word in the address. */
  for (const code of ['upstream.oidc-client', 'upstream.oidc-token', 'upstream.oidc-clock']) codes.delete(code);
  assert.ok(codes.size >= 12);
  for (const code of codes) assert.equal(typeof named(BY_CODE[code] || ''), 'string', code);
});

test('a login service that is down points back at the password', () => {
  for (const e of [
    { kind: KIND.NETWORK },
    { kind: KIND.TIMEOUT },
    { kind: KIND.UPSTREAM, code: 'upstream.oidc-not-found' },
    { kind: KIND.UPSTREAM, code: 'upstream.oidc-down' },
  ])
    assert.deepEqual(serviceErrorAdvice(e), { key: 'login.resultUnreachable' });
  assert.equal(serviceErrorAdvice(new TypeError('Failed to fetch')).key, 'adminError.offline');
  assert.deepEqual(
    serviceErrorAdvice({
      kind: KIND.INVALID,
      code: 'invalid.oidc-wrong-address',
      detail: { address: 'https://a.example' },
    }),
    { key: 'adminError.oidcWrongAddress', vars: { address: 'https://a.example' } },
  );
});

test('a problem only the owner can fix is marked, so the password is named first', () => {
  for (const code of ['network.self-signed', 'network.tls-untrusted', 'network.tls-expired'])
    assert.deepEqual(serviceErrorAdvice({ kind: KIND.NETWORK, code }), { key: 'login.resultCertificate', owner: true });
  assert.equal(serviceErrorAdvice({ kind: KIND.UPSTREAM, code: 'upstream.oidc-algorithm' }).owner, true);
  for (const word of ['client', 'signing-key', 'algorithm', 'certificate', 'clock', 'disk-full', 'not-writable'])
    assert.equal(signInResult(`?signin=${word}`)?.owner, true, word);
  for (const word of ['cancelled', 'expired', 'connected'])
    assert.equal(signInResult(`?signin=${word}`)?.owner, undefined, word);
});

test('Settings never offers a certificate switch the login service does not have', () => {
  for (const code of ['network.self-signed', 'network.self-signed-public', 'network.tls-untrusted'])
    assert.equal(loginServiceAdvice({ kind: KIND.NETWORK, code }).key, 'adminError.oidcCertificate');
  assert.equal(loginServiceAdvice({ kind: KIND.NETWORK, code: 'network.tls-expired' }).key, 'adminError.tlsExpired');
  assert.equal(loginServiceAdvice({ kind: KIND.NETWORK }).key, 'adminError.oidcUnreachable');
  assert.equal(loginServiceAdvice({ kind: KIND.NETWORK, code: 'network.refused' }).key, BY_CODE['network.refused']);
  assert.equal(loginServiceAdvice(new TypeError('Failed to fetch')).key, 'adminError.offline');
});

test('a refused start does not open a second sign-in box', () => {
  assert.equal(recoversSession('/api/auth/oidc/start', 401), false);
  assert.equal(recoversSession('/api/auth/oidc/connect', 401), true);
});
