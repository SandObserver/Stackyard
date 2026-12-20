const { authActive, passwordDamaged } = require('./auth-state');
const { IS_DEMO } = require('./demo');

/** @typedef {{ id: string, sub: string, label: string, connectedAt: number }} Account */
/** @typedef {{ name: string, issuer: string, clientId: string, clientSecret: string, callback: string,
               accounts: Account[] }} Service */

/** The stored login service while it may be used, or null.
    @param {any} cfg @returns {Service | null} */
function storedService(cfg) {
  if (IS_DEMO || !authActive(cfg) || passwordDamaged(cfg)) return null;
  const o = cfg.settings.auth.oidc;
  if (!o || typeof o !== 'object' || !o.issuer || !o.clientId || !o.clientSecret || !o.callback) return null;
  return Array.isArray(o.accounts) ? o : null;
}

/** The service while this address can use it, or null. The Host header decides
    only whether the button shows.
    @param {import('http').IncomingMessage} req @param {any} cfg */
function signInService(req, cfg) {
  const service = storedService(cfg);
  return service?.accounts.length && servedHere(req, service) ? service : null;
}

const servedHere = (req, service) => URL.parse(service.callback)?.host === String(req.headers.host || '').toLowerCase();

/** What the sign-in screen may know before sign-in. It never gets the address.
    @param {import('http').IncomingMessage} req @param {any} cfg
    @returns {{ name: string, elsewhere?: true } | null} */
function signInOffer(req, cfg) {
  const service = storedService(cfg);
  if (!service?.accounts.length) return null;
  return servedHere(req, service) ? { name: service.name } : { name: service.name, elsewhere: true };
}

module.exports = { storedService, signInService, signInOffer };
