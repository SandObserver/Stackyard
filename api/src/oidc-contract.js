const CALLBACK_PATH = '/api/auth/oidc/callback';

/* The words the callback puts in the address. The sign-in screen has a message
   for each. */
const RESULTS = Object.freeze([
  'busy',
  'connected',
  'cancelled',
  'expired',
  'not-connected',
  'too-many',
  'signing-key',
  'algorithm',
  'certificate',
  'client',
  'unreachable',
  'clock',
  'disk-full',
  'not-writable',
  'file-mounted',
  'failed',
]);

module.exports = { CALLBACK_PATH, RESULTS };
