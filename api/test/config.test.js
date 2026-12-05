const fs = require('node:fs');
const path = require('node:path');

const { tmpPath } = require('../test-support/tmp');
const TMP = tmpPath('apps.json', 'config');
process.env.CONFIG_PATH = TMP;
process.env.WIDGETS_PATH = path.join(__dirname, '../../ui/widgets');

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  migrate,
  saveConfig,
  loadConfig,
  loadConfigForUpdate,
  SCHEMA_VERSION,
  SCHEMA_MINOR,
  missingPathDirs,
} = require('../src/config');

after(() => {
  try {
    fs.unlinkSync(TMP);
  } catch {}
});

test('migrate stamps an unversioned config to the current version', () => {
  const cfg = migrate({ items: [], settings: {} });
  assert.equal(cfg._schemaVersion, SCHEMA_VERSION);
  assert.equal(cfg._schemaMinor, SCHEMA_MINOR);
});

test('migrate is idempotent on an already-current config', () => {
  const cfg = {
    _schemaVersion: SCHEMA_VERSION,
    _schemaMinor: SCHEMA_MINOR,
    items: [{ id: 'a', type: 'app' }],
    settings: { theme: 'dark' },
  };
  const before = JSON.stringify(cfg);
  migrate(cfg);
  assert.equal(JSON.stringify(cfg), before);
});

test('migrate turns a saved error log level from before version 11 into warn', () => {
  assert.equal(migrate({ _schemaVersion: 10, items: [], settings: { logLevel: 'error' } }).settings.logLevel, 'warn');
  assert.equal(migrate({ _schemaVersion: 10, items: [], settings: { logLevel: 'info' } }).settings.logLevel, 'info');
  assert.equal(migrate({ _schemaVersion: 11, items: [], settings: { logLevel: 'error' } }).settings.logLevel, 'error');
});

test('migrate rewrites a tcp Docker socket URL to http', () => {
  const cfg = migrate({ items: [], settings: { server: { socketProxyUrl: 'tcp://socket-proxy:2375' } } });
  assert.equal(cfg.settings.server.socketProxyUrl, 'http://socket-proxy:2375');
});

test('migrate rewrites the scheme whatever its case, and keeps the rest of the URL', () => {
  const cfg = migrate({ items: [], settings: { server: { socketProxyUrl: 'TCP://Socket-Proxy:2375/v1.41' } } });
  assert.equal(cfg.settings.server.socketProxyUrl, 'http://Socket-Proxy:2375/v1.41');
});

test('migrate leaves a Docker socket URL that is already http or https alone', () => {
  for (const url of ['http://socket-proxy:2375', 'https://socket-proxy:2376']) {
    const cfg = migrate({ items: [], settings: { server: { socketProxyUrl: url } } });
    assert.equal(cfg.settings.server.socketProxyUrl, url);
  }
});

test('migrate tolerates a config with no server settings or a non-string URL', () => {
  assert.doesNotThrow(() => migrate({ items: [], settings: {} }));
  assert.doesNotThrow(() => migrate({ items: [], settings: { server: {} } }));
  const cfg = migrate({ items: [], settings: { server: { socketProxyUrl: 42 } } });
  assert.equal(cfg.settings.server.socketProxyUrl, 42);
});

test('a config already at the current version is not rewritten again', () => {
  const cfg = {
    _schemaVersion: SCHEMA_VERSION,
    items: [],
    settings: { server: { socketProxyUrl: 'tcp://socket-proxy:2375' } },
  };
  migrate(cfg);
  assert.equal(cfg.settings.server.socketProxyUrl, 'tcp://socket-proxy:2375');
});

test('migrate turns each stats view into its own widget type', () => {
  const cfg = migrate({
    items: [
      { id: 'a', type: 'widget', widgetType: 'stats', widgetConfig: { widgetSubType: 'disk-health', bays: ['sda'] } },
      { id: 'b', type: 'widget', widgetType: 'stats', widgetConfig: { widgetSubType: 'system-summary' } },
    ],
    settings: {},
  });
  assert.equal(cfg.items[0].widgetType, 'disk-health');
  assert.deepEqual(cfg.items[0].widgetConfig, { bays: ['sda'] });
  assert.equal(cfg.items[1].widgetType, 'system-summary');
  assert.deepEqual(cfg.items[1].widgetConfig, {});
});

test('migrate treats a stats widget with no view as the system summary', () => {
  const cfg = migrate({
    items: [
      { id: 'a', type: 'widget', widgetType: 'stats', widgetConfig: { slots: [{ type: 'cpu' }] } },
      { id: 'b', type: 'widget', widgetType: 'stats' },
    ],
    settings: {},
  });
  assert.equal(cfg.items[0].widgetType, 'system-summary');
  assert.deepEqual(cfg.items[0].widgetConfig.slots, [{ type: 'cpu' }]);
  assert.equal(cfg.items[1].widgetType, 'system-summary');
});

test('migrate leaves an already-split widget and every other type alone', () => {
  const items = [
    { id: 'a', type: 'widget', widgetType: 'disk-health', widgetConfig: { bays: ['sda'] } },
    { id: 'b', type: 'widget', widgetType: 'weather', widgetConfig: { units: 'c' } },
    { id: 'c', type: 'app', label: 'Radarr' },
  ];
  const cfg = migrate({ items: JSON.parse(JSON.stringify(items)), settings: {} });
  assert.deepEqual(cfg.items, items);
});

test('migrate downsizes a medium DNS widget to small', () => {
  const cfg = migrate({
    items: [
      { id: 'a', type: 'widget', widgetType: 'dns', widgetSize: 'medium' },
      { id: 'b', type: 'widget', widgetType: 'dns', widgetSize: 'small' },
      { id: 'c', type: 'widget', widgetType: 'system-summary', widgetSize: 'medium' },
    ],
    settings: {},
  });
  assert.equal(cfg.items[0].widgetSize, 'small');
  assert.equal(cfg.items[1].widgetSize, 'small');
  assert.equal(cfg.items[2].widgetSize, 'medium');
});

test('migrate downsizes an extra large GitHub widget to large', () => {
  const cfg = migrate({
    items: [
      { id: 'a', type: 'widget', widgetType: 'github', widgetSize: 'xlarge' },
      { id: 'b', type: 'widget', widgetType: 'github', widgetSize: 'large' },
      { id: 'c', type: 'widget', widgetType: 'connections', widgetSize: 'xlarge' },
    ],
    settings: {},
  });
  assert.equal(cfg.items[0].widgetSize, 'large');
  assert.equal(cfg.items[1].widgetSize, 'large');
  assert.equal(cfg.items[2].widgetSize, 'xlarge');
});

test('migrate moves a books widget onto a shelf row', () => {
  const cfg = migrate({
    items: [
      {
        id: 'a',
        type: 'widget',
        widgetType: 'books',
        widgetConfig: { absUrl: 'http://b', source: 'list', listId: 'c:1' },
      },
      { id: 'b', type: 'widget', widgetType: 'books', widgetConfig: { absUrl: 'http://b' } },
      { id: 'c', type: 'widget', widgetType: 'books', widgetConfig: { shelves: [{ source: 'unread' }] } },
    ],
    settings: {},
  });
  assert.deepEqual(cfg.items[0].widgetConfig.shelves, [{ source: 'list', listId: 'c:1' }]);
  assert.equal(cfg.items[0].widgetConfig.source, undefined);
  assert.equal(cfg.items[0].widgetConfig.listId, undefined);
  assert.equal(cfg.items[0].widgetConfig.absUrl, 'http://b');
  assert.deepEqual(cfg.items[1].widgetConfig.shelves, [{}]);
  assert.deepEqual(cfg.items[2].widgetConfig.shelves, [{ source: 'unread' }]);
});

test('migrating a books widget twice changes nothing the second time', () => {
  const cfg = migrate({
    items: [{ id: 'a', type: 'widget', widgetType: 'books', widgetConfig: { source: 'unread' } }],
    settings: {},
  });
  const once = JSON.parse(JSON.stringify(cfg));
  migrate(cfg);
  assert.deepEqual(cfg, once);
});

test('migrating a stats widget twice changes nothing the second time', () => {
  const cfg = migrate({
    items: [{ id: 'a', type: 'widget', widgetType: 'stats', widgetConfig: { widgetSubType: 'disk-health' } }],
    settings: {},
  });
  const once = JSON.parse(JSON.stringify(cfg));
  migrate(cfg);
  assert.deepEqual(cfg, once);
});

const legacyApp = () => ({
  id: 'a',
  type: 'app',
  badge: {
    enabled: true,
    url: 'http://sonarr:8989/api/queue',
    extract: 'totalRecords',
    headers: [{ key: 'X-Api-Key', value: 'k', secret: true }],
    interval: 60,
  },
});

test('migrate moves a top-level badge into Live Activity with its headers', () => {
  const [item] = migrate({ _schemaVersion: 7, items: [legacyApp()], settings: {} }).items;
  assert.equal(item.badge, undefined);
  assert.deepEqual(item.monitoring.activity, legacyApp().badge);
});

test('migrate keeps a top-level badge when Live Activity is already in use', () => {
  const app = { ...legacyApp(), monitoring: { activity: { enabled: true, url: 'http://other/api' } } };
  const [item] = migrate({ _schemaVersion: 7, items: [app], settings: {} }).items;
  assert.equal(item.monitoring.activity.url, 'http://other/api');
  assert.equal(item.badge.url, 'http://sonarr:8989/api/queue');
});

test('migrate moves a top-level badge over an empty Live Activity block', () => {
  const app = { ...legacyApp(), monitoring: { healthcheck: { enabled: true }, activity: { enabled: false } } };
  const [item] = migrate({ _schemaVersion: 7, items: [app], settings: {} }).items;
  assert.equal(item.monitoring.activity.url, 'http://sonarr:8989/api/queue');
  assert.equal(item.monitoring.healthcheck.enabled, true);
});

const pingApp = () => ({ id: 'nas', type: 'app', href: 'http://10.0.0.5', ping: 'http://10.0.0.5' });

test('migrate moves a top-level ping into an enabled ping check', () => {
  const [item] = migrate({ _schemaVersion: 8, items: [pingApp()], settings: {} }).items;
  assert.equal('ping' in item, false);
  assert.deepEqual(item.monitoring, { healthcheck: { enabled: true, container: '', pingUrl: 'http://10.0.0.5' } });
});

test('migrate keeps a top-level container next to the moved ping', () => {
  const app = { ...pingApp(), container: 'nas', monitoring: { activity: { enabled: true, url: 'http://x' } } };
  const [item] = migrate({ _schemaVersion: 8, items: [app], settings: {} }).items;
  assert.deepEqual(item.monitoring.healthcheck, { enabled: true, container: 'nas', pingUrl: 'http://10.0.0.5' });
  assert.equal(item.monitoring.activity.url, 'http://x');
});

test('migrate keeps an existing health check and drops the top-level ping', () => {
  const hc = { enabled: true, container: 'nas', pingUrl: '' };
  const app = { ...pingApp(), monitoring: { healthcheck: { ...hc } } };
  const [item] = migrate({ _schemaVersion: 8, items: [app], settings: {} }).items;
  assert.equal('ping' in item, false);
  assert.deepEqual(item.monitoring.healthcheck, hc);
});

test('migrate drops an empty top-level ping without adding a check', () => {
  const [item] = migrate({ _schemaVersion: 8, items: [{ ...pingApp(), ping: ' ' }], settings: {} }).items;
  assert.equal('ping' in item, false);
  assert.equal(item.monitoring, undefined);
});

test('migrate leaves an app with no top-level ping unchanged', () => {
  const app = { id: 'a', type: 'app', href: 'http://a', monitoring: { healthcheck: { enabled: false } } };
  const cfg = migrate({ _schemaVersion: 8, items: [structuredClone(app)], settings: {} });
  assert.deepEqual(cfg.items[0], app);
});

const summary = (widgetConfig, extra = {}) => ({
  id: 's',
  type: 'widget',
  widgetType: 'system-summary',
  widgetConfig,
  ...extra,
});

test('migrate names a saved thermal zone as a sensor on the local source', () => {
  const slots = [
    { type: 'temp', thermalZone: 1, color: '#f00' },
    { type: 'temp', thermalZone: 0 },
    { type: 'temp' },
    { type: 'temp', thermalZone: '2' },
    { type: 'cpu' },
  ];
  const [item] = migrate({ _schemaVersion: 9, items: [summary({ slots })], settings: {} }).items;
  assert.deepEqual(item.widgetConfig.slots, [
    { type: 'temp', localSensor: 'thermal_zone1', color: '#f00' },
    { type: 'temp', localSensor: 'thermal_zone0' },
    { type: 'temp', localSensor: 'thermal_zone0' },
    { type: 'temp', localSensor: 'thermal_zone0' },
    { type: 'cpu' },
  ]);
});

test('migrate leaves temperature slots of other sources and named sensors alone', () => {
  const glances = { statProvider: 'glances', slots: [{ type: 'temp', sensor: 'Core 0' }, { type: 'temp' }] };
  const local = { statProvider: 'system', slots: [{ type: 'temp', localSensor: 'cpu', thermalZone: 3 }] };
  const items = [summary(structuredClone(glances)), summary(structuredClone(local), { id: 't' })];
  const cfg = migrate({ _schemaVersion: 9, items, settings: {} });
  assert.deepEqual(cfg.items[0].widgetConfig, glances);
  assert.deepEqual(cfg.items[1].widgetConfig, local);
});

test('migrate gives a local slot its own sensor field beside one left by another source', () => {
  const slots = [{ type: 'temp', sensor: 'Core 0', thermalZone: 2 }];
  const [item] = migrate({ _schemaVersion: 9, items: [summary({ slots })], settings: {} }).items;
  assert.deepEqual(item.widgetConfig.slots, [{ type: 'temp', sensor: 'Core 0', localSensor: 'thermal_zone2' }]);
});

test('migrate runs the thermal zone step once', () => {
  const cfg = migrate({
    _schemaVersion: 10,
    items: [summary({ slots: [{ type: 'temp', thermalZone: 1 }] })],
    settings: {},
  });
  assert.deepEqual(cfg.items[0].widgetConfig.slots, [{ type: 'temp', thermalZone: 1 }]);
});

test('loadConfig upgrades an unversioned file on disk and keeps data intact', () => {
  fs.writeFileSync(TMP, JSON.stringify({ items: [{ id: 'x', type: 'app' }], settings: { greeting: 'hi' } }));
  const loaded = loadConfig();
  assert.equal(loaded._schemaVersion, SCHEMA_VERSION);
  const onDisk = JSON.parse(fs.readFileSync(TMP, 'utf8'));
  assert.equal(onDisk._schemaVersion, SCHEMA_VERSION, 'upgrade should be persisted to disk');
  assert.deepEqual(onDisk.items, [{ id: 'x', type: 'app' }]);
  assert.equal(onDisk.settings.greeting, 'hi');
});

test('saveConfig always writes the current schema version', () => {
  saveConfig({ items: [], settings: {} });
  const onDisk = JSON.parse(fs.readFileSync(TMP, 'utf8'));
  assert.equal(onDisk._schemaVersion, SCHEMA_VERSION);
});

test('saveConfig bumps _rev on every write', () => {
  const cfg = { items: [], settings: {} };
  saveConfig(cfg);
  assert.equal(cfg._rev, 1);
  saveConfig(cfg);
  assert.equal(cfg._rev, 2);
  assert.equal(loadConfig()._rev, 2);
});

test('saveConfig treats a missing or junk _rev as zero', () => {
  for (const bad of [undefined, null, 'abc', {}]) {
    const cfg = { items: [], settings: {}, _rev: bad };
    saveConfig(cfg);
    assert.equal(cfg._rev, 1);
  }
});

const UNSIZED = () => [
  { id: 'w1', type: 'widget', widgetType: 'system-summary' },
  { id: 'w2', type: 'widget', widgetType: 'clock', widgetSize: null },
  { id: 'w3', type: 'widget', widgetType: 'not-installed' },
  { id: 'w4', type: 'widget', widgetType: 'backup', widgetSize: 'small' },
  { id: 'a1', type: 'app' },
];
const SIZED = [
  { id: 'w1', type: 'widget', widgetType: 'system-summary', widgetSize: 'medium' },
  { id: 'w2', type: 'widget', widgetType: 'clock', widgetSize: 'small' },
  { id: 'w3', type: 'widget', widgetType: 'not-installed', widgetSize: 'medium' },
  { id: 'w4', type: 'widget', widgetType: 'backup', widgetSize: 'small' },
  { id: 'a1', type: 'app' },
];

test('loadConfig gives every widget with no size the default size and writes it back', () => {
  fs.writeFileSync(TMP, JSON.stringify({ _schemaVersion: SCHEMA_VERSION, items: UNSIZED(), settings: {} }));
  assert.deepEqual(loadConfigForUpdate().items, SIZED);
  assert.deepEqual(JSON.parse(fs.readFileSync(TMP, 'utf8')).items, SIZED);
});

test('saveConfig gives every widget with no size the default size', () => {
  saveConfig({ items: UNSIZED(), settings: {} });
  assert.deepEqual(JSON.parse(fs.readFileSync(TMP, 'utf8')).items, SIZED);
});

test('missingPathDirs reports a config path whose directory is absent', () => {
  const found = missingPathDirs({ CONFIG_PATH: '/nowhere/apps.json' }, () => false);
  assert.deepEqual(found, [{ name: 'CONFIG_PATH', dir: '/nowhere' }]);
});

test('missingPathDirs reports an absent icons directory', () => {
  const found = missingPathDirs({ ICONS_PATH: '/nowhere/icons' }, () => false);
  assert.deepEqual(found, [{ name: 'ICONS_PATH', dir: '/nowhere/icons' }]);
});

test('missingPathDirs says nothing when the paths exist', () => {
  assert.deepEqual(
    missingPathDirs({ CONFIG_PATH: '/data/apps.json', ICONS_PATH: '/icons' }, () => true),
    [],
  );
});

test('missingPathDirs says nothing when neither variable is set', () => {
  assert.deepEqual(
    missingPathDirs({}, () => false),
    [],
  );
});
