const { startApp, fakeUpstream } = require('../test-support/app');
delete process.env.SOCKET_PROXY_URL;
const app = startApp({ label: 'health' });

const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { saveConfig } = require('../src/config');
const latest = require('../src/latest');

let socketBase, targetBase;
let containers = [];
let targetStatus = 200;

const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));
const close = s =>
  new Promise(r => {
    s.closeAllConnections?.();
    s.close(r);
  });

before(async () => {
  /* Stands in for the Docker socket proxy. */
  ({ url: socketBase } = await fakeUpstream((_, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(containers));
  }));

  /* Stands in for the app being pinged. */
  ({ url: targetBase } = await fakeUpstream((_, res) => {
    res.writeHead(targetStatus);
    res.end();
  }));
});

function health() {
  const u = new URL(app.base + '/api/health');
  return new Promise((resolve, reject) => {
    http
      .request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'GET' }, res => {
        let b = '';
        res.on('data', c => {
          b += c;
        });
        res.on('end', () => resolve(JSON.parse(b)));
      })
      .on('error', reject)
      .end();
  });
}

beforeEach(() => latest.reset());

function configure(item, socketProxyUrl = socketBase) {
  saveConfig({
    items: [Object.assign({ id: 'a1', type: 'app', name: 'App' }, item)],
    settings: { server: { socketProxyUrl } },
  });
}

const checks = hc => ({ monitoring: { healthcheck: { enabled: true, ...hc } } });

test('an item with only a container reports its state', async () => {
  containers = [{ Names: ['/myapp'], State: 'exited', Status: 'Exited (1) 2 hours ago' }];
  configure({ container: 'myapp' });
  const r = (await health()).a1;
  assert.equal(r.unhealthy, true);
  assert.equal(r.state, 'exited');
  assert.equal(r.status, 'Exited (1) 2 hours ago');
});

test('an item with only a ping reports its result', async () => {
  containers = [];
  targetStatus = 503;
  configure(checks({ pingUrl: `${targetBase}/` }));
  const r = (await health()).a1;
  assert.equal(r.unhealthy, true);
  assert.equal(r.pingStatus, 503);
});

test('an item with both checks keeps the detail from each', async () => {
  containers = [{ Names: ['/myapp'], State: 'exited', Status: 'Exited (1) 2 hours ago' }];
  targetStatus = 503;
  configure(checks({ container: 'myapp', pingUrl: `${targetBase}/` }));

  const r = (await health()).a1;
  assert.equal(r.unhealthy, true);
  assert.equal(r.state, 'exited', 'the container state must not be dropped');
  assert.equal(r.status, 'Exited (1) 2 hours ago');
  assert.equal(r.pingStatus, 503, 'and the ping result must still be there');
});

test('a healthy container and a good ping report healthy', async () => {
  containers = [{ Names: ['/myapp'], State: 'running', Status: 'Up 3 days' }];
  targetStatus = 200;
  configure(checks({ container: 'myapp', pingUrl: `${targetBase}/` }));

  const r = (await health()).a1;
  assert.equal(r.unhealthy, false);
  assert.equal(r.state, 'running');
});

/* Either check failing marks the item unhealthy. That was already correct, and
   is the part a reader would most expect a merge to break. */
test('a failing ping still marks a running container unhealthy', async () => {
  containers = [{ Names: ['/myapp'], State: 'running', Status: 'Up 3 days' }];
  targetStatus = 500;
  configure(checks({ container: 'myapp', pingUrl: `${targetBase}/` }));
  assert.equal((await health()).a1.unhealthy, true);
});

test('a stopped container still marks the item unhealthy when the ping succeeds', async () => {
  containers = [{ Names: ['/myapp'], State: 'exited', Status: 'Exited (1)' }];
  targetStatus = 200;
  configure(checks({ container: 'myapp', pingUrl: `${targetBase}/` }));
  assert.equal((await health()).a1.unhealthy, true);
});

test('a container the proxy does not know about is reported as unknown', async () => {
  containers = [];
  configure({ container: 'myapp' });
  const r = (await health()).a1;
  assert.equal(r.unhealthy, true);
  assert.equal(r.state, 'unknown');
});

/* ── P6-8: the container map answered with inherited properties ──────────────
   The map was an object literal keyed by container name, and looked up by the
   name stored on the item. Every such object already carries "constructor",
   "toString" and the rest, so an item naming one matched a truthy value that is
   not a container entry: `unhealthy` read as undefined, and a container that
   does not exist reported healthy. A null-prototype map has nothing to inherit. */

test('an item naming an inherited member as its container is reported as unknown', async () => {
  containers = [{ Names: ['/myapp'], State: 'running', Status: 'Up 3 days' }];
  for (const name of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
    configure({ container: name });
    const r = (await health()).a1;
    assert.equal(r.unhealthy, true, `${name} must not report healthy`);
    assert.equal(r.state, 'unknown', name);
  }
});

test('a container actually named __proto__ is matched, not discarded', async () => {
  containers = [{ Names: ['/__proto__'], State: 'exited', Status: 'Exited (1)' }];
  configure({ container: '__proto__' });
  const r = (await health()).a1;
  assert.equal(r.unhealthy, true);
  assert.equal(r.state, 'exited');
});

test('a container check is skipped while no socket proxy is configured', async () => {
  containers = [];
  configure({ container: 'myapp', monitoring: { healthcheck: { enabled: true, container: 'myapp' } } }, '');
  assert.equal((await health()).a1, undefined);
});

test('a ping check still runs while no socket proxy is configured', async () => {
  containers = [];
  targetStatus = 200;
  configure(checks({ container: 'myapp', pingUrl: `${targetBase}/` }), '');
  const r = (await health()).a1;
  assert.equal(r.unhealthy, false);
  assert.equal(r.pingStatus, 200);
  assert.equal(r.state, undefined);
});

test('a stalled socket proxy delays the health reply by at most the batch timeout', async t => {
  const { BATCH_MS } = require('../src/timeouts');
  const stalled = http.createServer(() => {});
  const stalledBase = await listen(stalled);
  t.after(() => close(stalled));
  targetStatus = 200;
  configure(checks({ container: 'myapp', pingUrl: `${targetBase}/` }), stalledBase);

  const t0 = Date.now();
  const r = (await health()).a1;
  const took = Date.now() - t0;
  assert.ok(took < BATCH_MS + 1000, `${took} ms`);
  assert.equal(r.pingStatus, 200, 'the ping ran while the proxy stalled');
  assert.equal(r.state, 'unknown');
});

async function deadUrl() {
  const s = http.createServer();
  const url = await listen(s);
  await close(s);
  return url;
}

test('a socket proxy that does not answer is named, not reported as a missing container', async () => {
  configure({ container: 'myapp' }, await deadUrl());
  const r = (await health()).a1;
  assert.equal(r.state, 'unknown');
  assert.equal(r.containerCode, 'network.refused');
});

test('a ping that is refused sends the reason as a code', async () => {
  configure(checks({ pingUrl: `${await deadUrl()}/` }), '');
  const r = (await health()).a1;
  assert.equal(r.pingCode, 'network.refused');
});

test('a socket proxy that answers with an HTTP error is named by its status', async () => {
  const { url } = await fakeUpstream((_, res) => {
    res.writeHead(503, { 'Content-Type': 'text/html' });
    res.end('<html>503 Service Unavailable</html>');
  });
  configure({ container: 'myapp' }, url);
  const r = (await health()).a1;
  assert.equal(r.state, 'unknown');
  assert.equal(r.containerCode, 'upstream.status');
  assert.equal(r.containerStatus, 503);
});

test('open dashboards share one check while it is fresh', async () => {
  let asked = 0;
  const { url } = await fakeUpstream((_, res) => {
    asked++;
    res.writeHead(200);
    res.end();
  });
  configure(checks({ pingUrl: `${url}/` }), '');
  const [a, b] = await Promise.all([health(), health()]);
  const c = await health();
  assert.equal(asked, 1);
  assert.deepEqual(a, b);
  assert.deepEqual(a, c);
});

test('a config change starts a new check at once', async () => {
  let asked = 0;
  const { url } = await fakeUpstream((_, res) => {
    asked++;
    res.writeHead(200);
    res.end();
  });
  configure(checks({ pingUrl: `${url}/` }), '');
  await health();
  configure(checks({ pingUrl: `${url}/other` }), '');
  assert.equal((await health()).a1.pingStatus, 200);
  assert.equal(asked, 2);
});
