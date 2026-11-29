const path = require('node:path');
const { startApp } = require('../test-support/app');
const api = startApp({ label: 'restore-secrets', env: { WIDGETS_PATH: path.join(__dirname, '../../ui/widgets') } });

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { saveConfig, loadConfig, migrate } = require('../src/config');
const { withRev } = require('../test-support/config-rev');

function fullConfig() {
  return {
    items: [
      { id: 'gh', type: 'widget', label: 'GitHub', widgetType: 'github', widgetConfig: { githubToken: 'TOK' } },
      {
        id: 'nas',
        type: 'app',
        label: 'NAS',
        href: 'https://nas.invalid',
        monitoring: {
          activity: {
            enabled: true,
            url: 'https://nas.invalid/api',
            headers: [{ key: 'X-Api-Key', value: 'KEY', secret: true }],
          },
        },
      },
      { id: 'web', type: 'app', label: 'Web', href: 'https://web.invalid' },
    ],
    settings: {
      background: { type: 'unsplash', apiKey: 'UNS' },
      server: { proxmox: { url: 'https://pve.invalid:8006', tokenId: 'root@pam!t', secret: 'PVE' } },
    },
  };
}

const exportFile = async () => (await fetch(`${api.base}/api/config/export`)).json();

/** @param {any} backup */
async function restore(backup) {
  const res = await fetch(`${api.base}/api/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: api.base },
    body: JSON.stringify(
      withRev({ _schemaVersion: backup._schemaVersion, items: backup.items, settings: backup.settings }),
    ),
  });
  assert.equal(res.status, 200);
  return res.json();
}

const freshInstall = () => saveConfig(migrate({ items: [], settings: {} }));
const names = reply => (reply.missing || []).map(m => m.label).sort();

let file;
beforeEach(async () => {
  saveConfig(migrate(fullConfig()));
  file = await exportFile();
});

test('an export marks each stored credential without its value', () => {
  const text = JSON.stringify(file);
  for (const secret of ['TOK', 'KEY', 'UNS', 'PVE']) assert.equal(text.includes(`"${secret}"`), false, secret);
  assert.equal(file.items.find(i => i.id === 'gh').widgetConfig.githubTokenSet, true);
  assert.equal(file.items.find(i => i.id === 'nas').monitoring.activity.headers[0].valueSet, true);
  assert.equal(file.settings.background.apiKeySet, true);
  assert.equal(file.settings.server.proxmox.secretSet, true);
});

test('a restore onto a fresh install names every item left without its credential', async () => {
  freshInstall();
  const reply = await restore(file);
  assert.deepEqual(names(reply), ['GitHub', 'NAS', 'Proxmox', 'Unsplash']);
  assert.equal(reply.withheld, undefined);
  const stored = loadConfig();
  assert.equal(Object.hasOwn(stored.settings.background, 'apiKeySet'), false);
  assert.equal(Object.hasOwn(stored.items.find(i => i.id === 'gh').widgetConfig, 'githubTokenSet'), false);
});

test('a restore onto the install that made the export keeps its credentials and names nothing', async () => {
  const reply = await restore(file);
  assert.equal(reply.missing, undefined);
  assert.equal(reply.withheld, undefined);
  const stored = loadConfig();
  assert.equal(stored.items.find(i => i.id === 'gh').widgetConfig.githubToken, 'TOK');
  assert.equal(stored.items.find(i => i.id === 'nas').monitoring.activity.headers[0].value, 'KEY');
  assert.equal(stored.settings.background.apiKey, 'UNS');
  assert.equal(stored.settings.server.proxmox.secret, 'PVE');
});

test('an export from before the Unsplash marker restores as before', async () => {
  delete file.settings.background.apiKeySet;
  freshInstall();
  const reply = await restore(file);
  assert.deepEqual(names(reply), ['GitHub', 'NAS', 'Proxmox']);
  assert.equal(loadConfig().settings.background.type, 'unsplash');
});

test('a file with no credential markers restores and names nothing', async () => {
  const bare = structuredClone(file);
  delete bare.settings.background.apiKeySet;
  delete bare.settings.server.proxmox.secretSet;
  delete bare.items.find(i => i.id === 'gh').widgetConfig.githubTokenSet;
  delete bare.items.find(i => i.id === 'nas').monitoring.activity.headers[0].valueSet;
  freshInstall();
  const reply = await restore(bare);
  assert.equal(reply.missing, undefined);
  const ids = loadConfig().items.map(i => i.id);
  for (const id of ['gh', 'nas', 'web']) assert.ok(ids.includes(id), id);
});
