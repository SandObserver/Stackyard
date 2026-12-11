const path = require('node:path');
const { tmpDir } = require('../test-support/tmp');
process.env.CONFIG_PATH = path.join(tmpDir('glances'), 'apps.json');

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeBase } = require('../src/widget-data');
const { dispatchProvider } = require('../src/provider-dispatch');
const { errorParts, runtimeCtx } = require('../test-support/widget-ctx');
const { glancesStub } = require('../test-support/glances-stub');

const dataFn = require(path.join(__dirname, '..', '..', 'ui', 'widgets', 'system-summary', 'data.js'));
const { serviceBase, serviceLink } = require('../../ui/js/service-link.js');

/* Field names from the Glances 4 API documentation (docs/api.rst). */
const PLUGINS = {
  cpu: { total: 12.5, iowait: 3.5, idle: 84 },
  mem: { percent: 61.5, total: 16000000000 },
  fs: [
    { mnt_point: '/', percent: 30, size: 512 * 1024 ** 3 },
    { mnt_point: '/mnt/data', percent: 80, size: 2048 * 1024 ** 3 },
  ],
  sensors: [
    { label: 'Package id 0', value: 47, unit: 'C', type: 'temperature_core' },
    { label: 'Fan 1', value: 1200, unit: 'R', type: 'fan_speed' },
  ],
  processcount: { total: 412, running: 2 },
  uptime: '7 days, 20:30:06',
};

/* Field names from the Glances 5 API documentation (docs/api/restful.rst at v5.0.0). */
const V5_PLUGINS = {
  cpu: { _levels: {}, cpucore: 16, total: 12.5, iowait: 3.5, idle: 84 },
  mem: { _levels: {}, percent: 61.5, total: 16000000000 },
  fs: {
    _key: 'mnt_point',
    _levels: {},
    data: [
      { mnt_point: '/', percent: 30, size: 512 * 1024 ** 3, device_name: '/dev/sda1' },
      { mnt_point: '/mnt/data', percent: 80, size: 2048 * 1024 ** 3, device_name: '/dev/sdb1' },
    ],
    free_space: false,
  },
  sensors: {
    _key: 'label',
    _levels: {},
    data: [
      { label: 'Package id 0', value: 47, unit: 'C', type: 'temperature_core', warning: 0, critical: null },
      { label: 'BAT BAT0', value: 80, unit: '%', type: 'battery', status: 'Not charging' },
    ],
  },
  processcount: { _levels: {}, total: 412, running: 2 },
  uptime: { _levels: {}, seconds: 678606 },
};

let stub;
before(async () => {
  stub = await glancesStub(PLUGINS, { 5: V5_PLUGINS });
});
after(() => stub.close());

/* Each test names its own host, so the remembered API version of one does not
   leak into another. */
function ctxFor(host, extra = {}, { serves = [4], unauthorized = false, endpoint = 'system' } = {}) {
  const config = withGlances({ glancesUrl: stub.url(host, { serves, unauthorized }), ...extra });
  const from = stub.urls.length;
  return { ctx: runtimeCtx(config, endpoint), urls: () => stub.urls.slice(from) };
}

const withGlances = (extra = {}) => ({
  statProvider: 'glances',
  slots: [{ type: 'cpu' }, { type: 'ram' }, { type: 'disk', primary: '/', secondary: '/mnt/data' }],
  ...extra,
});

const plugin = u => u.split('/').pop();

test('every slot type maps to the shape the widget already renders', async () => {
  const { ctx } = ctxFor('slots', {
    slots: [
      { type: 'disk', primary: '/', secondary: '/mnt/data' },
      { type: 'temp', sensor: 'Package id 0' },
      { type: 'procs' },
    ],
  });
  const r = await dataFn(ctx);
  assert.equal(r.cpu, 12.5);
  assert.equal(r.ram, 61.5);
  assert.equal(r.iowait, 3.5);
  assert.equal(r.procs, 412);
  assert.equal(r.uptime, 7 * 86400 + 20 * 3600 + 30 * 60 + 6);
  assert.deepEqual(r.temps, { 'Package id 0': 47 });
  assert.deepEqual(r.disks, [
    { mount: '/', usedPct: 30, totalGb: 512 },
    { mount: '/mnt/data', usedPct: 80, totalGb: 2048 },
  ]);
});

test('a mount the host does not report reads as empty rather than missing', async () => {
  const { ctx } = ctxFor('mount', { slots: [{ type: 'disk', primary: '/nope' }] });
  const r = await dataFn(ctx);
  assert.deepEqual(r.disks, [{ mount: '/nope', usedPct: 0, totalGb: 0 }]);
});

test('a plugin is only fetched when a slot asks for it', async () => {
  const { ctx, urls } = ctxFor('only', { slots: [{ type: 'cpu' }, { type: 'ram' }] });
  await dataFn(ctx);
  assert.deepEqual([...new Set(urls().map(plugin))].sort(), ['cpu', 'mem', 'uptime']);
});

test('version 4 is used when it answers, and only probed once per URL', async () => {
  const { ctx, urls } = ctxFor('v4-host');
  await dataFn(ctx);
  const first = urls();
  assert.equal(first.filter(u => u.includes('/api/5/')).length, 1, 'v5 is probed once');
  assert.equal(first.filter(u => u.includes('/api/3/')).length, 0, 'a host answering v4 is never asked for v3');
  await dataFn(ctx);
  const second = urls().slice(first.length);
  assert.ok(
    second.every(u => u.includes('/api/4/')),
    'the remembered version skips the failed probe',
  );
  assert.equal(first.length, second.length + 2, 'only the first poll pays for the probe');
});

test('a version 5 host maps every slot type to the same shape', async () => {
  const { ctx, urls } = ctxFor(
    'v5-host',
    {
      slots: [
        { type: 'disk', primary: '/', secondary: '/mnt/data' },
        { type: 'temp', sensor: 'Package id 0' },
        { type: 'procs' },
      ],
    },
    { serves: [5] },
  );
  const r = await dataFn(ctx);
  assert.ok(
    urls().every(u => u.includes('/api/5/')),
    'a host answering v5 is never asked for v4',
  );
  assert.equal(r.cpu, 12.5);
  assert.equal(r.ram, 61.5);
  assert.equal(r.iowait, 3.5);
  assert.equal(r.procs, 412);
  assert.equal(r.uptime, 678606);
  assert.deepEqual(r.temps, { 'Package id 0': 47 });
  assert.deepEqual(r.disks, [
    { mount: '/', usedPct: 30, totalGb: 512 },
    { mount: '/mnt/data', usedPct: 80, totalGb: 2048 },
  ]);
});

test('the version 5 sensor picker offers the temperature sensors and nothing else', async () => {
  const { ctx } = ctxFor('v5-sensors', {}, { serves: [5], endpoint: 'sensors' });
  const r = await dataFn(ctx);
  assert.deepEqual(r.options, [{ value: 'Package id 0', label: 'Package id 0' }]);
});

test('a host upgraded from version 4 to version 5 is probed again', async () => {
  const { ctx } = ctxFor('upgraded-5', { slots: [{ type: 'cpu' }] });
  assert.equal((await dataFn(ctx)).uptime, 678606);
  stub.url('upgraded-5', { serves: [5] });
  let r;
  for (let poll = 0; poll < 2 && !r; poll++) r = await dataFn(ctx).catch(() => null);
  assert.equal(r?.cpu, 12.5, 'the second poll after the upgrade reads data');
  assert.equal(r?.uptime, 678606);
});

test('a version 3 host is found by falling back, then remembered', async () => {
  const { ctx, urls } = ctxFor('v3-host', {}, { serves: [3] });
  const r = await dataFn(ctx);
  assert.equal(r.cpu, 12.5);
  assert.equal(urls().filter(u => u.includes('/api/4/')).length, 1, 'v4 is probed once');
  const seen = urls().length;
  await dataFn(ctx);
  assert.equal(
    urls()
      .slice(seen)
      .filter(u => u.includes('/api/4/')).length,
    0,
    'the remembered version skips the failed probe',
  );
});

test('a host upgraded from version 3 to version 4 is probed again', async () => {
  const { ctx } = ctxFor('upgraded', {}, { serves: [3] });
  assert.equal((await dataFn(ctx)).cpu, 12.5);
  stub.url('upgraded', { serves: [4] });
  let r;
  for (let poll = 0; poll < 2 && !r; poll++) r = await dataFn(ctx).catch(() => null);
  assert.equal(r?.cpu, 12.5, 'the second poll after the upgrade reads data');
});

test('basic auth is sent only when a credential is set', async () => {
  const from = stub.headers.length;
  await dataFn(ctxFor('auth', { glancesUser: 'admin', glancesPass: 'pw' }).ctx);
  const sent = stub.headers.slice(from);
  assert.ok(sent.length > 0);
  for (const h of sent) assert.equal(h.authorization, 'Basic ' + Buffer.from('admin:pw').toString('base64'));

  const plainFrom = stub.headers.length;
  await dataFn(ctxFor('noauth').ctx);
  for (const h of stub.headers.slice(plainFrom)) assert.equal(h.authorization, undefined);
});

test('a rejected credential is reported as an auth failure, not a bad host', async () => {
  const { ctx } = ctxFor('locked', {}, { unauthorized: true });
  await assert.rejects(dataFn(ctx), e => {
    assert.match(e.message, /401/);
    assert.equal(e.kind, 'auth');
    return true;
  });
});

test('a host answering neither version reports the upstream status', async () => {
  const { ctx } = ctxFor('dead', {}, { serves: [] });
  await assert.rejects(dataFn(ctx), /Glances HTTP 404/);
});

test('a missing URL is reported as a configuration problem', async () => {
  const ctx = runtimeCtx({ statProvider: 'glances', slots: [] }, 'system');
  await assert.rejects(dataFn(ctx), e => {
    assert.equal(e.kind, 'invalid');
    return true;
  });
});

test('the sensor picker offers the temperature sensors and nothing else', async () => {
  const { ctx } = ctxFor('sensors', {}, { endpoint: 'sensors' });
  const r = await dataFn(ctx);
  assert.deepEqual(r.options, [{ value: 'Package id 0', label: 'Package id 0' }]);
});

test('the uptime string is read in both forms Glances returns', async () => {
  const { ctx } = ctxFor('up');
  const cases = { '1:27:01': 5221, '7 days, 20:30:06': 678606, '1 day, 0:00:00': 86400, nonsense: null };
  try {
    for (const [text, want] of Object.entries(cases)) {
      PLUGINS.uptime = text;
      const r = await dataFn(ctx);
      assert.equal(r.uptime, want, text);
    }
  } finally {
    PLUGINS.uptime = '7 days, 20:30:06';
  }
});

test('the local source is still the default when no provider is saved', async () => {
  const metrics = {
    cpuSample: async () => ({ cpu: 5, iowait: 1 }),
    ramPercent: () => 50,
    sensorTemps: () => ({}),
    diskStats: () => ({ usedPct: 10, totalGb: 100 }),
    procCount: () => 200,
    uptimeSeconds: () => 60,
  };
  const ctx = {
    endpoint: 'system',
    config: { slots: [{ type: 'cpu' }] },
    settings: {},
    metrics,
    normalizeBase,
    serviceBase,
    serviceLink,
    ...errorParts(),
  };
  ctx.dispatchProvider = (handlers, opts) => dispatchProvider(ctx, handlers, opts);
  const r = await dataFn(ctx);
  assert.equal(r.cpu, 5);
  assert.equal(r.procs, 200);
});

test('a temperature slot with no sensor reads the CPU, not the first sensor listed', async () => {
  const saved = PLUGINS.sensors;
  PLUGINS.sensors = [
    { label: 'iwlwifi_1 0', value: 44, unit: 'C', type: 'temperature_core' },
    { label: 'Package id 0', value: 56, unit: 'C', type: 'temperature_core' },
    { label: 'Core 0', value: 53, unit: 'C', type: 'temperature_core' },
  ];
  try {
    const { ctx } = ctxFor('cpu-first', { slots: [{ type: 'temp' }] });
    assert.equal((await dataFn(ctx)).temp, 56);
    const picker = ctxFor('cpu-first-picker', {}, { endpoint: 'sensors' });
    assert.deepEqual(
      (await dataFn(picker.ctx)).options.map(o => o.value),
      ['Package id 0', 'Core 0', 'iwlwifi_1 0'],
    );
  } finally {
    PLUGINS.sensors = saved;
  }
});

test('with no CPU sensor the first temperature stands', async () => {
  const saved = PLUGINS.sensors;
  PLUGINS.sensors = [
    { label: 'acpitz 0', value: 40, unit: 'C' },
    { label: 'nvme Composite', value: 35, unit: 'C' },
  ];
  try {
    const { ctx } = ctxFor('no-cpu', { slots: [{ type: 'temp' }] });
    assert.equal((await dataFn(ctx)).temp, 40);
  } finally {
    PLUGINS.sensors = saved;
  }
});
