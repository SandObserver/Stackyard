const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const dataFn = require(path.join(__dirname, '..', '..', 'ui', 'widgets', 'connections', 'data.js'));
const { errorParts } = require('../test-support/widget-ctx');

function ctxFor(fetchJSON) {
  return {
    endpoint: 'map',
    config: {
      services: [
        { enabled: true, type: 'plausible', url: 'http://plausible.local', siteId: 'site.example', apiKey: 'k' },
      ],
    },
    fetchJSON,
    ...errorParts(),
  };
}

const results = {
  results: [
    { metrics: [2], dimensions: ['us'] },
    { metrics: [1], dimensions: ['jp'] },
  ],
};

test('plausible asks for the last seven days up to now, so today counts', async () => {
  const bodies = [];
  const before = Date.now();
  const r = await dataFn(
    ctxFor(async (_url, opts) => {
      bodies.push(JSON.parse(opts.body));
      return { status: 200, data: results };
    }),
  );
  assert.equal(bodies.length, 1);
  const [from, to] = bodies[0].date_range.map(Date.parse);
  assert.ok(to >= before && to <= Date.now());
  assert.equal(to - from, 7 * 24 * 3600 * 1000);
  const svc = r.services.find(s => s.type === 'plausible');
  assert.deepEqual(svc.regions, { US: 2, JP: 1 });
  assert.equal(svc.connected, 3);
});

test('a plausible 400 shows the status after one request', async () => {
  let calls = 0;
  const r = await dataFn(
    ctxFor(async () => {
      calls++;
      return { status: 400, data: { error: 'Invalid metric' } };
    }),
  );
  assert.equal(calls, 1);
  assert.equal(r.services.find(s => s.type === 'plausible').error, 'HTTP 400');
});

test('a rejected plausible request names the key and the site id', async () => {
  const r = await dataFn(ctxFor(async () => ({ status: 401, data: { error: 'Invalid API key or site ID.' } })));
  const svc = r.services.find(s => s.type === 'plausible');
  assert.equal(svc.error, 'Auth required — check the API key and site ID');
  assert.equal(svc.errorKind, 'auth');
});
