const path = require('node:path');
const { tmpDir } = require('../test-support/tmp');
process.env.CONFIG_PATH = path.join(tmpDir('disk-health'), 'apps.json');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { dispatchProvider } = require(path.join(__dirname, '..', 'src', 'provider-dispatch.js'));
const { normalizeBase, dataFnContext } = require(path.join(__dirname, '..', 'src', 'widget-data.js'));
const { fetchUnchecked } = require(path.join(__dirname, '..', 'src', 'proxy.js'));

const dataFn = require(path.join(__dirname, '..', '..', 'ui', 'widgets', 'disk-health', 'data.js'));
const { serviceBase, serviceLink } = require('../../ui/js/service-link.js');

const KIND = { INVALID: 'invalid', AUTH: 'auth' };

function makeCtx(endpoint, config, fetchJSON) {
  const ctx = {
    endpoint,
    config,
    fetchJSON,
    normalizeBase,
    serviceBase,
    serviceLink,
    KIND,
    fail: (message, opts) => {
      const e = new Error(message);
      e.kind = opts?.kind;
      throw e;
    },
  };
  ctx.dispatchProvider = (handlers, opts) => dispatchProvider(ctx, handlers, opts);
  return ctx;
}

/* One device, as each Scrutiny build describes it. */
const FORK = { '2f18a4f8-9ae8': { device: { device_id: '2f18a4f8-9ae8', model_name: 'WD Red', wwn: '0x5001' } } };
const ORIGINAL_UUID = { 'a1b2-c3d4': { device: { scrutiny_uuid: 'a1b2-c3d4', model_name: 'WD Red', wwn: '0x5001' } } };
const ORIGINAL_WWN = { '0x5001': { device: { wwn: '0x5001', model_name: 'WD Red' } } };
const NO_ID = { 'key-only': { device: { model_name: 'WD Red' } } };

const summaryFetch = summary => async () => ({ status: 200, data: { data: { summary } } });

for (const [name, summary, expected] of [
  ['the fork, which sends device_id', FORK, '2f18a4f8-9ae8'],
  ['the original from 0.9.0, which sends scrutiny_uuid', ORIGINAL_UUID, 'a1b2-c3d4'],
  ['the original before 0.9.0, which sends wwn', ORIGINAL_WWN, '0x5001'],
  ['a build that sends no identifier field', NO_ID, 'key-only'],
]) {
  test(`the bay picker offers a device from ${name}`, async () => {
    const ctx = makeCtx('devices', { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local' }, summaryFetch(summary));
    const r = await dataFn(ctx);
    assert.deepEqual(r.options, [{ value: expected, label: 'WD Red' }]);
  });

  test(`a configured bay resolves against ${name}`, async () => {
    const config = { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local', bays: [expected] };
    const r = await dataFn(makeCtx('', config, summaryFetch(summary)));
    assert.equal(r.bays[0].device_id, expected);
    assert.equal(r.bays[0].error, undefined);
    assert.equal(r.bays[0].model_name, 'WD Red');
  });
}

test('device_id wins when a build sends more than one identifier', async () => {
  const summary = { key: { device: { device_id: 'the-id', scrutiny_uuid: 'the-uuid', wwn: '0x1', model_name: 'D' } } };
  const ctx = makeCtx('devices', { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local' }, summaryFetch(summary));
  const r = await dataFn(ctx);
  assert.deepEqual(r.options, [{ value: 'the-id', label: 'D' }]);
});

test('a bay that no device matches is reported as not found', async () => {
  const config = { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local', bays: ['gone'] };
  const r = await dataFn(makeCtx('', config, summaryFetch(FORK)));
  assert.equal(r.bays[0].error, 'not found');
  assert.equal(r.bays[0].device_status, 0);
});

test('a bay saved as a wwn still resolves once the server sends a scrutiny_uuid', async () => {
  const config = { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local', bays: ['0x5001'] };
  const r = await dataFn(makeCtx('', config, summaryFetch(ORIGINAL_UUID)));
  assert.equal(r.bays[0].error, undefined, 'the disk was not found by its older identifier');
  assert.equal(r.bays[0].model_name, 'WD Red');
});

test('a bay saved as a wwn still resolves against the fork, which prefers device_id', async () => {
  const config = { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local', bays: ['0x5001'] };
  const r = await dataFn(makeCtx('', config, summaryFetch(FORK)));
  assert.equal(r.bays[0].error, undefined);
  assert.equal(r.bays[0].model_name, 'WD Red');
});

test("one disk's alternate identifier never shadows another disk's preferred one", async () => {
  const summary = {
    a: { device: { device_id: 'shared', model_name: 'Disk A' } },
    b: { device: { device_id: 'b-id', wwn: 'shared', model_name: 'Disk B' } },
  };
  const config = { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local', bays: ['shared', 'b-id'] };
  const r = await dataFn(makeCtx('', config, summaryFetch(summary)));
  assert.equal(r.bays[0].model_name, 'Disk A');
  assert.equal(r.bays[1].model_name, 'Disk B');
});

for (const [status, kind, match] of [
  [401, 'auth', /auth failed/],
  [403, 'auth', /auth failed/],
  [500, undefined, /Scrutiny HTTP 500/],
]) {
  test(`the bay list reports HTTP ${status} instead of an empty summary`, async () => {
    const config = { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local', bays: ['x'] };
    await assert.rejects(
      () => dataFn(makeCtx('', config, async () => ({ status, data: {} }))),
      e => match.test(e.message) && e.kind === kind,
    );
  });

  test(`the bay picker reports HTTP ${status}`, async () => {
    const config = { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local' };
    await assert.rejects(
      () => dataFn(makeCtx('devices', config, async () => ({ status, data: {} }))),
      e => match.test(e.message) && e.kind === kind,
    );
  });
}

test('an entry carrying no device object is skipped', async () => {
  const summary = { a: {}, b: { device: { device_id: 'b1', model_name: 'D' } } };
  const ctx = makeCtx('devices', { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local' }, summaryFetch(summary));
  const r = await dataFn(ctx);
  assert.deepEqual(r.options, [{ value: 'b1', label: 'D' }]);
});

for (const [status, failed] of [
  [0, false],
  [1, true],
  [2, true],
  [3, true],
  [4, true],
  [8, false],
  [9, true],
  [10, true],
]) {
  test(`Scrutiny status ${status} is ${failed ? 'a failed' : 'a healthy'} drive`, async () => {
    const summary = { d: { device: { device_id: 'd', device_status: status }, smart: { temp: 30 } } };
    const config = { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local', bays: ['d'] };
    const [bay] = (await dataFn(makeCtx('', config, summaryFetch(summary)))).bays;
    assert.equal(bay.hasSmart, true);
    assert.equal(bay.device_status, failed ? 2 : 0);
  });
}

for (const status of ['2', 4.5, -1, null, undefined]) {
  test(`Scrutiny status ${JSON.stringify(status)} is not read as healthy`, async () => {
    const summary = { d: { device: { device_id: 'd', device_status: status }, smart: { temp: 30 } } };
    const config = { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local', bays: ['d'] };
    const [bay] = (await dataFn(makeCtx('', config, summaryFetch(summary)))).bays;
    assert.equal(bay.hasSmart, false);
  });
}

test('with no link set the widget opens the Scrutiny address the browser can reach', async () => {
  const run = (scrutinyUrl, extra = {}) =>
    dataFn(makeCtx(undefined, { diskProvider: 'scrutiny', scrutinyUrl, bays: [], ...extra }, summaryFetch(FORK)));
  assert.equal((await run('http://10.0.0.5:8080')).href, 'http://10.0.0.5:8080');
  assert.equal((await run('http://scrutiny:8080')).href, '');
  assert.equal(
    (await run('http://10.0.0.5:8080', { scrutinyHref: 'https://disks.example.com' })).href,
    'https://disks.example.com',
  );
});

for (const endpoint of ['', 'devices']) {
  test(`${endpoint || 'the bay list'} sends the Scrutiny token as a Bearer header only when one is set`, async () => {
    const seen = [];
    const fetchJSON = async (url, opts) => {
      seen.push(opts.headers);
      return { status: 200, data: { data: { summary: FORK } } };
    };
    const base = { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local', bays: [] };
    await dataFn(makeCtx(endpoint, { ...base, scrutinyToken: 'tok' }, fetchJSON));
    await dataFn(makeCtx(endpoint, base, fetchJSON));
    assert.deepEqual(seen, [{ Authorization: 'Bearer tok' }, {}]);
  });
}

const UNRAID = { diskProvider: 'unraid', unraidUrl: 'http://tower.local', unraidApiKey: 'key' };

const unraidSlot = (name, status, extra = {}) => ({
  name,
  device: 'sd' + name.at(-1),
  size: 1000,
  status,
  temp: 30,
  ...extra,
});

function unraidFetch(array, seen = []) {
  return async (url, opts) => {
    seen.push({ url, opts });
    return { status: 200, data: { data: { array } } };
  };
}

test('the Unraid bay picker lists parity, data and cache drives and skips unassigned slots', async () => {
  const array = {
    parities: [unraidSlot('parity', 'DISK_OK')],
    disks: [unraidSlot('disk1', 'DISK_OK'), { name: 'disk2', device: '', status: 'DISK_NP' }],
    caches: [unraidSlot('cache', 'DISK_OK', { device: 'nvme0n1' })],
  };
  const r = await dataFn(makeCtx('devices', UNRAID, unraidFetch(array)));
  assert.deepEqual(r.options, [
    { value: 'parity', label: 'parity (sdy)' },
    { value: 'disk1', label: 'disk1 (sd1)' },
    { value: 'cache', label: 'cache (nvme0n1)' },
  ]);
});

for (const endpoint of ['', 'devices']) {
  test(`${endpoint || 'the bay list'} posts the array query to Unraid with the key`, async () => {
    const seen = [];
    await dataFn(makeCtx(endpoint, { ...UNRAID, bays: [] }, unraidFetch({}, seen)));
    assert.equal(seen[0].url, 'http://tower.local/graphql');
    assert.equal(seen[0].opts.method, 'POST');
    assert.equal(seen[0].opts.headers['x-api-key'], 'key');
    assert.match(JSON.parse(seen[0].opts.body).query, /array \{ parities/);
  });
}

async function unraidRuntime(array, bays) {
  const srv = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: { array } }));
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const config = { ...UNRAID, unraidUrl: `http://127.0.0.1:${srv.address().port}`, bays };
  try {
    return await dataFn(dataFnContext(config, '', new URLSearchParams(), fetchUnchecked));
  } finally {
    srv.closeAllConnections();
    srv.close();
  }
}

for (const [status, health] of [
  ['DISK_OK', 'healthy'],
  ['DISK_NEW', 'healthy'],
  ['DISK_NP', 'failed'],
  ['DISK_NP_MISSING', 'failed'],
  ['DISK_INVALID', 'failed'],
  ['DISK_WRONG', 'failed'],
  ['DISK_DSBL', 'failed'],
  ['DISK_NP_DSBL', 'failed'],
  ['DISK_DSBL_NEW', 'failed'],
  ['SOMETHING_NEW', 'unknown'],
  [null, 'unknown'],
]) {
  test(`Unraid state ${status} is a ${health} drive`, async () => {
    const array = { parities: [], disks: [unraidSlot('disk1', status)], caches: [] };
    const [bay] = (await unraidRuntime(array, ['disk1'])).bays;
    assert.equal(bay.error, undefined);
    assert.equal(bay.hasSmart, health !== 'unknown');
    if (health !== 'unknown') assert.equal(bay.device_status, health === 'failed' ? 2 : 0);
  });
}

test('a degraded Unraid array reports its missing and disabled drives as failed', async () => {
  const array = {
    parities: [unraidSlot('parity', 'DISK_OK')],
    disks: [
      unraidSlot('disk1', 'DISK_OK'),
      { name: 'disk2', device: null, size: null, status: 'DISK_NP_MISSING', temp: null },
      unraidSlot('disk3', 'DISK_NP_DSBL', { temp: null }),
    ],
    caches: [],
  };
  const bays = (await unraidRuntime(array, ['parity', 'disk1', 'disk2', 'disk3'])).bays;
  assert.deepEqual(
    bays.map(b => [b.device_id, b.hasSmart, b.device_status]),
    [
      ['parity', true, 0],
      ['disk1', true, 0],
      ['disk2', true, 2],
      ['disk3', true, 2],
    ],
  );
});

test('an Unraid drive reports its size in bytes and no temperature while spun down', async () => {
  const array = { disks: [unraidSlot('disk1', 'DISK_OK', { size: 1953514552, temp: null })] };
  const [bay] = (await dataFn(makeCtx('', { ...UNRAID, bays: ['disk1'] }, unraidFetch(array)))).bays;
  assert.equal(bay.capacity, 1953514552 * 1024);
  assert.equal(bay.temp, null);
  assert.equal(bay.device_name, 'disk1');
});

test('an Unraid bay left out of the reply is a failed drive', async () => {
  const array = { disks: [unraidSlot('disk1', 'DISK_OK')] };
  const [, bay] = (await dataFn(makeCtx('', { ...UNRAID, bays: ['disk1', 'disk2'] }, unraidFetch(array)))).bays;
  assert.equal(bay.error, undefined);
  assert.equal(bay.hasSmart, true);
  assert.equal(bay.device_status, 2);
  assert.equal(bay.device_name, 'disk2');
});

test('a key without array access is reported as an auth failure', async () => {
  const fetchJSON = async () => ({
    status: 200,
    data: { errors: [{ message: 'Forbidden resource', extensions: { code: 'FORBIDDEN' } }], data: null },
  });
  await assert.rejects(dataFn(makeCtx('', { ...UNRAID, bays: ['disk1'] }, fetchJSON)), { kind: 'auth' });
});

test('the Unraid picker asks for the key before calling the server', async () => {
  let called = false;
  const fetchJSON = async () => {
    called = true;
  };
  await assert.rejects(dataFn(makeCtx('devices', { ...UNRAID, unraidApiKey: '' }, fetchJSON)), {
    kind: 'invalid',
    message: 'Enter the Unraid API key first.',
  });
  assert.equal(called, false);
});

test('with no link set the widget opens the Unraid address the browser can reach', async () => {
  const r = await dataFn(makeCtx('', { ...UNRAID, unraidUrl: 'http://10.0.0.9', bays: [] }, unraidFetch({})));
  assert.equal(r.href, 'http://10.0.0.9');
  assert.equal(r.provider, 'unraid');
});

const { fakeJsonRpc, refusedUpgrade } = require('../test-support/fake-json-rpc');

const TRUENAS_KEY = '1-Qm9vdGVkVGhlS2V5';
const POOLS = [
  { name: 'tank', healthy: true, size: 4000 },
  { name: 'backup', healthy: false, size: 1000 },
];

function truenasCtx(endpoint, config, { methods, jsonRpc, rest } = {}) {
  const rpc = fakeJsonRpc(
    methods || { 'auth.login_with_api_key': ([key]) => key === TRUENAS_KEY, 'pool.query': POOLS },
  );
  const fetched = [];
  const ctx = makeCtx(
    endpoint,
    { diskProvider: 'truenas', truenasUrl: 'nas.local', truenasKey: TRUENAS_KEY, ...config },
    async (url, opts) => {
      fetched.push({ url, opts });
      return rest ? rest(url) : { status: 404, data: null };
    },
  );
  ctx.jsonRpc = jsonRpc || rpc.jsonRpc;
  return { ctx, fetched, ...rpc };
}

test('TrueNAS pools are read over the WebSocket API at an https address', async () => {
  const { ctx, opened, fetched } = truenasCtx('', { bays: ['tank', 'backup'], truenasSkipTls: true });
  const r = await dataFn(ctx);
  assert.equal(opened[0].url, 'https://nas.local/api/current');
  assert.equal(opened[0].opts.skipTls, true);
  assert.equal(fetched.length, 0);
  assert.deepEqual(
    r.bays.map(b => [b.device_id, b.device_status]),
    [
      ['tank', 0],
      ['backup', 2],
    ],
  );
  assert.equal(r.href, 'https://nas.local');
});

test('the TrueNAS bay picker lists pools from the WebSocket API', async () => {
  const { ctx } = truenasCtx('devices', {});
  assert.deepEqual((await dataFn(ctx)).options, [
    { value: 'tank', label: 'tank' },
    { value: 'backup', label: 'backup' },
  ]);
});

test('an http TrueNAS address is refused before the key is sent', async () => {
  const { ctx, opened, fetched } = truenasCtx('', { truenasUrl: 'http://nas.local', bays: ['tank'] });
  await assert.rejects(
    () => dataFn(ctx),
    e => e.kind === 'invalid' && /https/.test(e.message),
  );
  assert.equal(opened.length + fetched.length, 0);
});

test('a refused TrueNAS key is an auth error and REST is not tried', async () => {
  const { ctx, fetched } = truenasCtx('', { truenasKey: '1-wrong', bays: ['tank'] });
  await assert.rejects(
    () => dataFn(ctx),
    e => e.kind === 'auth',
  );
  assert.equal(fetched.length, 0);
});

test('TrueNAS before 25.04 falls back to REST with the same key', async () => {
  const { ctx, fetched } = truenasCtx(
    '',
    { bays: ['tank'] },
    {
      jsonRpc: async () => {
        throw refusedUpgrade(404);
      },
      rest: () => ({ status: 200, data: POOLS }),
    },
  );
  const r = await dataFn(ctx);
  assert.equal(fetched[0].url, 'https://nas.local/api/v2.0/pool');
  assert.equal(fetched[0].opts.headers.Authorization, 'Bearer ' + TRUENAS_KEY);
  assert.equal(r.bays[0].device_status, 0);
});

test('a network failure on the WebSocket API does not fall back to REST', async () => {
  const { ctx, fetched } = truenasCtx(
    '',
    { bays: ['tank'] },
    {
      jsonRpc: async () => {
        throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
      },
    },
  );
  await assert.rejects(
    () => dataFn(ctx),
    e => e.code === 'ECONNREFUSED',
  );
  assert.equal(fetched.length, 0);
});

test('an address with neither TrueNAS API is named as not TrueNAS', async () => {
  const { ctx } = truenasCtx(
    '',
    { bays: ['tank'] },
    {
      jsonRpc: async () => {
        throw refusedUpgrade(404);
      },
    },
  );
  await assert.rejects(
    () => dataFn(ctx),
    e => /not TrueNAS/.test(e.message),
  );
});

test('a TrueNAS pool that is gone reads as not found', async () => {
  const { ctx } = truenasCtx('', { bays: ['gone'] });
  assert.equal((await dataFn(ctx)).bays[0].error, 'not found');
});

const fsOn = (devices, total, available) => ({
  backing_devices: devices,
  total_bytes: total,
  available_bytes: available,
});
const bayWith = async filesystems => {
  const summary = {
    d1: { device: { device_id: 'd1', model_name: 'D', capacity: 4e12 }, ...(filesystems && { filesystems }) },
  };
  const config = { diskProvider: 'scrutiny', scrutinyUrl: 'http://s.local', bays: ['d1'] };
  return (await dataFn(makeCtx('', config, summaryFetch(summary)))).bays[0];
};

test('a drive with one filesystem of its own reports its free space', async () => {
  const bay = await bayWith([fsOn(['/dev/sda'], 3.9e12, 2.6e12)]);
  assert.equal(bay.free, 2.6e12);
  assert.equal(bay.fsTotal, 3.9e12);
});

for (const [name, value] of [
  ['null', null],
  ['empty', ''],
  ['true', true],
]) {
  test(`a drive whose free space is ${name} reports none`, async () => {
    const bay = await bayWith([fsOn(['/dev/sda'], 4e12, value)]);
    assert.equal(bay.free, undefined);
  });
}

test('free space given as a number string is read', async () => {
  const bay = await bayWith([fsOn(['/dev/sda'], '4000000000000', '2600000000000')]);
  assert.equal(bay.free, 2.6e12);
});

test('free space adds up every filesystem on the drive', async () => {
  const bay = await bayWith([fsOn(['/dev/sdd'], 480e9, 358e9), fsOn(['/dev/sdd'], 450e9, 149e9)]);
  assert.equal(bay.free, 507e9);
  assert.equal(bay.fsTotal, 930e9);
});

test('a drive that shares a filesystem with other drives reports no free space', async () => {
  const bay = await bayWith([fsOn(['/dev/sda'], 1e12, 5e11), fsOn(['/dev/sda', '/dev/sdb'], 8e12, 2e12)]);
  assert.equal(bay.free, undefined);
});

test('a drive with a btrfs filesystem reports no free space', async () => {
  const bay = await bayWith([
    fsOn(['/dev/sda'], 1e12, 5e11),
    { ...fsOn(['/dev/sda'], 4e12, 3.2e12), filesystem_type: 'btrfs' },
  ]);
  assert.equal(bay.free, undefined);
});

for (const [name, filesystems] of [
  ['Scrutiny before 1.78.0 sends no filesystems', undefined],
  ['the filesystem collector is off', []],
  ['a filesystem has no backing devices', [fsOn([], 1e12, 5e11)]],
  ['a filesystem has no available bytes', [{ backing_devices: ['/dev/sda'], total_bytes: 1e12 }]],
]) {
  test(`no free space is reported when ${name}`, async () => {
    const bay = await bayWith(filesystems);
    assert.equal(bay.free, undefined);
    assert.equal(bay.model_name, 'D');
  });
}
