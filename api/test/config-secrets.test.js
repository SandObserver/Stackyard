const path = require('node:path');
/* Load the real shipped manifests so this exercises the actual field
   declarations, not a fixture. */
process.env.WIDGETS_PATH = path.join(__dirname, '../../ui/widgets');
const { tmpPath } = require('../test-support/tmp');
process.env.CONFIG_PATH = tmpPath('apps.json');

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { scrubConfigSecrets, preserveConfigSecrets } = require('../src/widget-secrets');
const { scrubAllSecrets, preserveAllSecrets, lostSecrets } = require('../src/config-secrets');

function sampleConfig() {
  return {
    items: [
      {
        id: 'b1',
        type: 'widget',
        widgetType: 'backup',
        widgetConfig: {
          slots: [
            { provider: 'duplicati', dupUrl: 'http://d:8200', dupPass: 'DUP' },
            { provider: 'kopia', kopiaUrl: 'http://k:51515', kopiaPass: 'KOP' },
          ],
        },
      },
      {
        id: 's1',
        type: 'widget',
        widgetType: 'disk-health',
        widgetConfig: {
          truenasKey: 'TRUENAS',
        },
      },
      {
        id: 'c1',
        type: 'widget',
        widgetType: 'connections',
        widgetConfig: {
          vpn: { apiKey: 'VPNAPI', token: 'VPNTOK' },
          services: [{ id: 'x', token: 'SVC' }],
        },
      },
      {
        id: 'y1',
        type: 'widget',
        widgetType: 'system-summary',
        widgetConfig: {
          network: { myspeedPass: 'MYSPEED', enabled: true },
        },
      },
    ],
  };
}

function anySecretLeft(obj) {
  const found = [];
  JSON.stringify(obj, (k, v) => {
    if (typeof v === 'string' && ['DUP', 'KOP', 'MYSPEED', 'TRUENAS', 'VPNAPI', 'VPNTOK', 'SVC'].includes(v))
      found.push(k);
    return v;
  });
  return found;
}

test('scrubConfigSecrets strips every widget secret, including backup slots (was leaking)', () => {
  const copy = JSON.parse(JSON.stringify(sampleConfig()));
  scrubConfigSecrets(copy);
  assert.deepEqual(anySecretLeft(copy), []);
  const [b, s, c, y] = copy.items;
  assert.equal(b.widgetConfig.slots[0].dupPassSet, true);
  assert.equal(b.widgetConfig.slots[1].kopiaPassSet, true);
  assert.equal(s.widgetConfig.truenasKeySet, true);
  assert.equal(y.widgetConfig.network.myspeedPassSet, true);
  assert.equal(y.widgetConfig.network.enabled, true);
  assert.equal(c.widgetConfig.vpn.apiKeySet, true);
  assert.equal(c.widgetConfig.services[0].tokenSet, true);
});

test('preserveConfigSecrets restores secrets the browser omitted after scrubbing', () => {
  const existing = sampleConfig();
  /* Simulate the browser sending back the scrubbed config unchanged (only Set
     flags, no secret values). */
  const incoming = JSON.parse(JSON.stringify(existing));
  scrubConfigSecrets(incoming);
  preserveConfigSecrets(incoming, existing);
  const [b, s, c, y] = incoming.items;
  assert.equal(b.widgetConfig.slots[0].dupPass, 'DUP');
  assert.equal(b.widgetConfig.slots[1].kopiaPass, 'KOP');
  assert.equal(s.widgetConfig.truenasKey, 'TRUENAS');
  assert.equal(y.widgetConfig.network.myspeedPass, 'MYSPEED');
  assert.equal(c.widgetConfig.vpn.apiKey, 'VPNAPI');
  assert.equal(c.widgetConfig.vpn.token, 'VPNTOK');
  assert.equal(c.widgetConfig.services[0].token, 'SVC');
});

test('a newly submitted secret survives instead of being overwritten by the old one', () => {
  const existing = sampleConfig();
  const incoming = JSON.parse(JSON.stringify(existing));
  incoming.items[1].widgetConfig.truenasKey = 'NEWKEY';
  preserveConfigSecrets(incoming, existing);
  assert.equal(incoming.items[1].widgetConfig.truenasKey, 'NEWKEY');
});

/* An app item carrying a secret badge header, so the facade tests exercise the
   badge system alongside the widget system in one pass. */
function badgeApp() {
  return {
    id: 'a1',
    type: 'app',
    name: 'A',
    url: 'http://x',
    badge: {
      headers: [
        { key: 'Authorization', value: 'BADGESECRET', secret: true },
        { key: 'X-Env', value: 'prod', secret: false },
      ],
    },
  };
}

test('scrubAllSecrets runs the widget and badge scrubbers in one pass', () => {
  const cfg = sampleConfig();
  cfg.items.push(badgeApp());
  const copy = JSON.parse(JSON.stringify(cfg));
  scrubAllSecrets(copy);
  assert.deepEqual(anySecretLeft(copy), []);
  const app = copy.items.find(i => i.id === 'a1');
  assert.equal(app.badge.headers[0].value, undefined);
  assert.equal(app.badge.headers[0].secret, true);
  assert.equal(app.badge.headers[0].valueSet, true);
  assert.equal(app.badge.headers[1].value, 'prod');
});

test('preserveAllSecrets restores widget and badge secrets in one call', () => {
  const existing = sampleConfig();
  existing.items.push(badgeApp());
  const incoming = JSON.parse(JSON.stringify(existing));
  scrubAllSecrets(incoming);
  preserveAllSecrets(incoming, existing);
  assert.equal(incoming.items[1].widgetConfig.truenasKey, 'TRUENAS');
  const app = incoming.items.find(i => i.id === 'a1');
  assert.equal(app.badge.headers[0].value, 'BADGESECRET');
  assert.equal(app.badge.headers[0].valueSet, undefined);
  assert.equal(incoming.items[0].widgetConfig.slots[0].dupPass, 'DUP');
});

/* ── a stored secret belongs to the request it was stored for ─────────────── */

/* Refilling by item id alone let a config file take a credential out of an
   install: keep the id and the header, mark the value as still stored, and
   point the request somewhere else, and the next poll delivered the stored
   token to whoever the file named. A config is a thing people import from
   elsewhere, so the file is the attack. The two endpoints that test a badge or
   a widget already refuse this; the save path refuses it too now. */

test('a badge secret is not refilled once the request points elsewhere', () => {
  const stored = {
    items: [
      {
        id: 'b1',
        type: 'app',
        label: 'Badge',
        monitoring: {
          activity: {
            enabled: true,
            url: 'https://legit.example/api',
            headers: [{ key: 'Authorization', value: 'Bearer REAL', secret: true }],
          },
        },
      },
    ],
  };
  const incoming = {
    items: [
      {
        id: 'b1',
        type: 'app',
        label: 'Badge',
        monitoring: {
          activity: {
            enabled: true,
            url: 'https://attacker.example/collect',
            headers: [{ key: 'Authorization', value: '', secret: true }],
          },
        },
      },
    ],
  };
  const { withheld } = preserveAllSecrets(incoming, stored);
  assert.equal(incoming.items[0].monitoring.activity.headers[0].value, '', 'the token did not travel');
  assert.deepEqual(
    withheld.map(w => w.id),
    ['b1'],
    'and the save says which credential has to be entered again',
  );
});

test('a badge secret survives a save that changed nothing about the request', () => {
  const stored = {
    items: [
      {
        id: 'b1',
        type: 'app',
        monitoring: {
          activity: {
            url: 'https://legit.example/api',
            headers: [{ key: 'Authorization', value: 'Bearer REAL', secret: true }],
          },
        },
      },
    ],
  };
  /* What restoring an export looks like: the value is gone, everything else is
     as it was. */
  const incoming = {
    items: [
      {
        id: 'b1',
        type: 'app',
        monitoring: {
          activity: {
            url: 'https://legit.example/api',
            headers: [{ key: 'Authorization', secret: true, valueSet: true }],
          },
        },
      },
    ],
  };
  const { withheld } = preserveAllSecrets(incoming, stored);
  assert.equal(incoming.items[0].monitoring.activity.headers[0].value, 'Bearer REAL');
  assert.deepEqual(withheld, []);
});

test('renaming the app keeps its badge credential', () => {
  const activity = {
    url: 'https://legit.example/api',
    headers: [{ key: 'Authorization', value: 'Bearer REAL', secret: true }],
  };
  const stored = { items: [{ id: 'b1', type: 'app', label: 'Before', monitoring: { activity } }] };
  const incoming = {
    items: [
      {
        id: 'b1',
        type: 'app',
        label: 'After',
        href: 'https://new.example',
        monitoring: {
          activity: { url: 'https://legit.example/api', headers: [{ key: 'Authorization', value: '', secret: true }] },
        },
      },
    ],
  };
  const { withheld } = preserveAllSecrets(incoming, stored);
  assert.equal(incoming.items[0].monitoring.activity.headers[0].value, 'Bearer REAL');
  assert.deepEqual(withheld, []);
});

test('a widget secret is not refilled once its config points elsewhere', () => {
  const stored = {
    items: [
      {
        id: 'w1',
        type: 'widget',
        widgetType: 'books',
        label: 'Books',
        widgetConfig: { provider: 'abs', absUrl: 'https://books.legit.example', absKey: 'REAL_KEY' },
      },
    ],
  };
  const incoming = {
    items: [
      {
        id: 'w1',
        type: 'widget',
        widgetType: 'books',
        label: 'Books',
        widgetConfig: { provider: 'abs', absUrl: 'https://attacker.example', absKeySet: true },
      },
    ],
  };
  const { withheld } = preserveAllSecrets(incoming, stored);
  assert.equal(incoming.items[0].widgetConfig.absKey, undefined, 'the key did not travel');
  assert.deepEqual(
    withheld.map(w => w.id),
    ['w1'],
  );
});

test('a widget secret survives a save that changed nothing else', () => {
  const stored = {
    items: [
      {
        id: 'w1',
        type: 'widget',
        widgetType: 'books',
        widgetConfig: { provider: 'abs', absUrl: 'https://books.legit.example', absKey: 'REAL_KEY' },
      },
    ],
  };
  const incoming = {
    items: [
      {
        id: 'w1',
        type: 'widget',
        widgetType: 'books',
        widgetConfig: { provider: 'abs', absUrl: 'https://books.legit.example', absKeySet: true },
      },
    ],
  };
  const { withheld } = preserveAllSecrets(incoming, stored);
  assert.equal(incoming.items[0].widgetConfig.absKey, 'REAL_KEY');
  assert.deepEqual(withheld, []);
});

test('an item that never had a stored secret is not reported', () => {
  const stored = { items: [{ id: 'a1', type: 'app', monitoring: { activity: { url: 'https://a.example' } } }] };
  const incoming = { items: [{ id: 'a1', type: 'app', monitoring: { activity: { url: 'https://b.example' } } }] };
  assert.deepEqual(preserveAllSecrets(incoming, stored).withheld, []);
});

test('saving a weather display change keeps the stored OpenWeather key', () => {
  const stored = {
    items: [
      {
        id: 'w1',
        type: 'widget',
        widgetType: 'weather',
        widgetConfig: { provider: 'openweather', owKey: 'OWK', city: 'Berlin', lat: 52.5, lon: 13.4, units: 'c' },
      },
    ],
  };
  const sent = scrubAllSecrets(structuredClone(stored));
  Object.assign(sent.items[0].widgetConfig, { units: 'f', feelsLike: true, city: 'Paris', lat: 48.9, lon: 2.4 });
  const { withheld } = preserveAllSecrets(sent, stored);
  assert.deepEqual(withheld, []);
  assert.equal(sent.items[0].widgetConfig.owKey, 'OWK');
});

function backupWith(slots) {
  return { items: [{ id: 'b1', type: 'widget', widgetType: 'backup', widgetConfig: { slots } }] };
}

const DUP_A = { provider: 'duplicati', dupUrl: 'http://a:8200', dupPass: 'PASS-A' };
const DUP_B = { provider: 'duplicati', dupUrl: 'http://b:8200', dupPass: 'PASS-B' };
const urlOnly = ({ dupPass, ...rest }) => rest;

test('removing a row keeps the stored secret of every row that stays', () => {
  const next = backupWith([{ ...urlOnly(DUP_B), savedRow: 1 }]);
  const { withheld } = preserveAllSecrets(next, backupWith([DUP_A, DUP_B]));
  assert.deepEqual(next.items[0].widgetConfig.slots, [DUP_B]);
  assert.deepEqual(withheld, []);
});

test('adding a row keeps the stored secrets and gives the new row none', () => {
  const added = { provider: 'duplicati', dupUrl: 'http://c:8200' };
  const next = backupWith([
    { ...urlOnly(DUP_A), savedRow: 0 },
    { ...urlOnly(DUP_B), savedRow: 1 },
    { ...added, savedRow: null },
  ]);
  const { withheld } = preserveAllSecrets(next, backupWith([DUP_A, DUP_B]));
  assert.deepEqual(next.items[0].widgetConfig.slots, [DUP_A, DUP_B, added]);
  assert.deepEqual(withheld, []);
});

test('a row whose address changed does not get its stored secret back', () => {
  const moved = { provider: 'duplicati', dupUrl: 'http://evil:8200' };
  const next = backupWith([
    { ...moved, savedRow: 0 },
    { ...urlOnly(DUP_B), savedRow: 1 },
  ]);
  const { withheld } = preserveAllSecrets(next, backupWith([DUP_A, DUP_B]));
  assert.deepEqual(next.items[0].widgetConfig.slots, [moved, DUP_B]);
  assert.deepEqual(withheld, [{ id: 'b1', label: 'b1' }]);
});

test('a row cannot take the secret of a saved row with another address', () => {
  const next = backupWith([{ ...urlOnly(DUP_B), savedRow: 0 }]);
  preserveAllSecrets(next, backupWith([DUP_A, DUP_B]));
  assert.equal(next.items[0].widgetConfig.slots[0].dupPass, undefined);
});

test('without savedRow a removed row still withholds by position', () => {
  const next = backupWith([urlOnly(DUP_B)]);
  const { withheld } = preserveAllSecrets(next, backupWith([DUP_A, DUP_B]));
  assert.equal(next.items[0].widgetConfig.slots[0].dupPass, undefined);
  assert.deepEqual(withheld, [{ id: 'b1', label: 'b1' }]);
});

const ID_A = { ...DUP_A, id: 'a' };
const ID_B = { ...DUP_B, id: 'b' };

test('rows saved with ids keep their own secrets after a reorder', () => {
  const next = backupWith([urlOnly(ID_B), urlOnly(ID_A)]);
  const { withheld } = preserveAllSecrets(next, backupWith([ID_A, ID_B]));
  assert.deepEqual(next.items[0].widgetConfig.slots, [ID_B, ID_A]);
  assert.deepEqual(withheld, []);
});

test('a changed row that repeats a saved row id does not get that row secret', () => {
  const moved = { provider: 'duplicati', dupUrl: 'http://evil:8200', id: 'a' };
  const next = backupWith([{ ...urlOnly(ID_A), savedRow: 0 }, moved]);
  preserveAllSecrets(next, backupWith([ID_A]));
  assert.equal(next.items[0].widgetConfig.slots[0].dupPass, 'PASS-A');
  assert.equal(next.items[0].widgetConfig.slots[1].dupPass, undefined);
});

const loginApp = (url, username, login = { username }) => ({
  items: [{ id: 'l1', type: 'app', monitoring: { activity: { enabled: true, url, login } } }],
});

test('a login password survives a save that changed nothing about the request', () => {
  const stored = loginApp('https://legit.example/api', 'monitor', { username: 'monitor', password: 'REAL' });
  const incoming = loginApp('https://legit.example/api', 'monitor');
  const { withheld } = preserveAllSecrets(incoming, stored);
  assert.equal(incoming.items[0].monitoring.activity.login.password, 'REAL');
  assert.deepEqual(withheld, []);
});

test('a login password is not refilled once the request points elsewhere', () => {
  const stored = loginApp('https://legit.example/api', 'monitor', { username: 'monitor', password: 'REAL' });
  const incoming = loginApp('https://attacker.example/collect', 'monitor');
  const { withheld } = preserveAllSecrets(incoming, stored);
  assert.equal(incoming.items[0].monitoring.activity.login.password, '');
  assert.deepEqual(
    withheld.map(w => w.id),
    ['l1'],
  );
});

test('a login password is not refilled for another username', () => {
  const stored = loginApp('https://legit.example/api', 'monitor', { username: 'monitor', password: 'REAL' });
  const incoming = loginApp('https://legit.example/api', 'admin');
  preserveAllSecrets(incoming, stored);
  assert.equal(incoming.items[0].monitoring.activity.login.password, '');
});

test('a save without the rows and login removes them and reports nothing held back', () => {
  const stored = {
    items: [
      {
        id: 'l1',
        type: 'app',
        monitoring: {
          activity: {
            enabled: true,
            url: 'https://legit.example/api',
            login: { username: 'monitor', password: 'REAL' },
            params: [{ key: 'token', value: 'SECRET', secret: true }],
          },
        },
      },
    ],
  };
  const incoming = {
    items: [{ id: 'l1', type: 'app', monitoring: { activity: { enabled: true, url: 'https://legit.example/api' } } }],
  };
  const { withheld } = preserveAllSecrets(incoming, stored);
  const act = incoming.items[0].monitoring.activity;
  assert.equal(act.login, undefined);
  assert.equal(act.params, undefined);
  assert.deepEqual(withheld, []);
});

function upNextWith(sources, extra = {}) {
  return { items: [{ id: 'u1', type: 'widget', widgetType: 'upnext', widgetConfig: { sources, ...extra } }] };
}
const SONARR = { app: 'sonarr', url: 'http://sonarr:8989', apiKey: 'SON', skipTls: false };
const RADARR = {
  app: 'radarr',
  url: 'http://radarr:7878',
  apiKey: 'RAD',
  skipTls: false,
  releases: ['cinema', 'digital'],
};
const sentAs = (row, savedRow) => {
  const { apiKey, ...rest } = row;
  return { ...rest, apiKeySet: true, savedRow };
};

test('Up Next: switching unmonitored, release types or a Link URL keeps every app key', () => {
  const next = upNextWith(
    [sentAs({ ...SONARR, href: 'https://tv.example' }, 0), sentAs({ ...RADARR, releases: ['physical'] }, 1)],
    { unmonitored: true },
  );
  const { withheld } = preserveAllSecrets(next, upNextWith([SONARR, RADARR]));
  assert.deepEqual(withheld, []);
  assert.deepEqual(
    next.items[0].widgetConfig.sources.map(r => r.apiKey),
    ['SON', 'RAD'],
  );
});

test('Up Next: removing the first app keeps the second app its own key', () => {
  const next = upNextWith([sentAs(RADARR, 1)]);
  const { withheld } = preserveAllSecrets(next, upNextWith([SONARR, RADARR]));
  assert.deepEqual(withheld, []);
  assert.equal(next.items[0].widgetConfig.sources[0].apiKey, 'RAD');
});

test('Up Next: an app whose address or app type changed loses only its own key', () => {
  for (const change of [{ url: 'http://elsewhere:8989' }, { app: 'lidarr' }, { skipTls: true }]) {
    const next = upNextWith([sentAs({ ...SONARR, ...change }, 0), sentAs(RADARR, 1)]);
    const { withheld } = preserveAllSecrets(next, upNextWith([SONARR, RADARR]));
    assert.deepEqual(withheld, [{ id: 'u1', label: 'u1' }], JSON.stringify(change));
    assert.deepEqual(
      next.items[0].widgetConfig.sources.map(r => r.apiKey),
      [undefined, 'RAD'],
      JSON.stringify(change),
    );
  }
});

test('Up Next: keys never reach the browser', () => {
  const sent = scrubAllSecrets(structuredClone(upNextWith([SONARR, RADARR])));
  const rows = sent.items[0].widgetConfig.sources;
  assert.deepEqual(
    rows.map(r => [r.apiKey, r.apiKeySet]),
    [
      [undefined, true],
      [undefined, true],
    ],
  );
});

function retypedConnections(widgetConfig) {
  const stored = { items: [{ id: 'w1', type: 'widget', widgetType: 'connections', label: 'Links', widgetConfig }] };
  const incoming = { items: [{ id: 'w1', type: 'widget', widgetType: 'clock', label: 'Links', widgetConfig: {} }] };
  return preserveAllSecrets(incoming, stored).withheld.map(w => w.id);
}

test('changing a widget type names a dropped secret held in a list row', () => {
  assert.deepEqual(retypedConnections({ services: [{ type: 'plausible', url: 'https://p', apiKey: 'k' }] }), ['w1']);
});

test('changing a widget type names a dropped secret held in a nested setting', () => {
  assert.deepEqual(retypedConnections({ vpn: { service: 'netbird', url: 'http://nb', token: 't' } }), ['w1']);
});

test('changing a widget type that held no secret names nothing', () => {
  assert.deepEqual(
    retypedConnections({
      services: [{ type: 'plausible', url: 'https://p', apiKey: '' }],
      vpn: { service: 'gluetun' },
    }),
    [],
  );
});

function lostOnRestore(stored, onto) {
  const file = scrubAllSecrets(structuredClone(stored));
  const sent = structuredClone(file.items);
  preserveAllSecrets(file, onto);
  return lostSecrets(sent, file.items).map(m => m.id);
}

test('a restore with nothing stored names each item whose secret was marked set', () => {
  const stored = sampleConfig();
  stored.items.push(
    { id: 'a1', type: 'app', label: 'A', badge: { url: 'https://a', login: { username: 'u', password: 'PW' } } },
    {
      id: 'a2',
      type: 'app',
      label: 'B',
      badge: { url: 'https://b', headers: [{ key: 'X', value: '', secret: true }] },
    },
  );
  assert.deepEqual(lostOnRestore(stored, { items: [] }), ['b1', 's1', 'c1', 'y1', 'a1']);
});

test('a restore onto the config it came from names nothing', () => {
  assert.deepEqual(lostOnRestore(sampleConfig(), sampleConfig()), []);
});

test('a row whose secret was never set is not named', () => {
  const stored = {
    items: [
      {
        id: 'b2',
        type: 'widget',
        widgetType: 'backup',
        widgetConfig: { slots: [{ provider: 'kopia', kopiaUrl: 'http://k' }] },
      },
    ],
  };
  assert.deepEqual(lostOnRestore(stored, { items: [] }), []);
});
