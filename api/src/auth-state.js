const crypto = require('node:crypto');
const { loadConfigForUpdate, saveConfig } = require('./config');
const { parseHash } = require('./password-hash');

const SECRET_BYTES = 32;
const newSessionSecret = () => crypto.randomBytes(SECRET_BYTES).toString('hex');

function _authBlock(cfg) {
  cfg.settings = cfg.settings || {};
  cfg.settings.auth = cfg.settings.auth || {};
  return cfg.settings.auth;
}

function resetSessions(auth) {
  auth.secret = newSessionSecret();
  delete auth.revoked;
}

/* Invalidates every outstanding session, including the caller's own. */
function rotateSessionSecret() {
  const cfg = loadConfigForUpdate();
  const auth = _authBlock(cfg);
  resetSessions(auth);
  saveConfig(cfg);
  return auth.secret;
}

/* Keep an existing secret. Rotating here signs out every device. */
function getOrCreateSecret() {
  const cfg = loadConfigForUpdate();
  if (cfg.settings?.auth?.secret) return cfg.settings.auth.secret;
  const auth = _authBlock(cfg);
  auth.secret = newSessionSecret();
  saveConfig(cfg);
  return auth.secret;
}

/* Auth on with no password stored locks the install out: every login is refused
   while every route is gated. With no hash there is no credential to present and
   no session to forge, so treating it as off is not a bypass. */
function authActive(cfg) {
  const auth = cfg?.settings?.auth;
  return !!(auth?.enabled && auth?.passwordHash);
}

function passwordDamaged(cfg) {
  return authActive(cfg) && !parseHash(cfg.settings.auth.passwordHash);
}

/* Keep the new secret. Without it, other devices stay signed in. */
function storePassword(cfg, passwordHash) {
  const auth = _authBlock(cfg);
  /* Keep. Accounts left from an earlier password must not open the new one. */
  if (!auth.passwordHash || passwordDamaged(cfg)) delete auth.oidc;
  auth.passwordHash = passwordHash;
  resetSessions(auth);
  auth.enabled = true;
  auth.setupPrompted = true;
}

/* Leave nothing behind. A password left here cannot be replaced while
   protection is off, and accounts left here could open the next password.
   Returns whether anything was removed. */
function stripDisabledCredentials(auth) {
  if (!auth || auth.enabled) return false;
  const had = !!auth.passwordHash || !!auth.secret || !!auth.oidc;
  delete auth.oidc;
  delete auth.passwordHash;
  delete auth.secret;
  delete auth.revoked;
  return had;
}

module.exports = {
  getOrCreateSecret,
  rotateSessionSecret,
  resetSessions,
  newSessionSecret,
  authBlock: _authBlock,
  authActive,
  passwordDamaged,
  storePassword,
  stripDisabledCredentials,
};
