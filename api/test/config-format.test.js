const path = require('node:path');
const fs = require('node:fs');

const { tmpDir } = require('../test-support/tmp');
const DIR = tmpDir('config-format');
const CFG = path.join(DIR, 'apps.json');
process.env.CONFIG_PATH = CFG;

const { test } = require('node:test');
const assert = require('node:assert/strict');

function fresh() {
  delete require.cache[require.resolve('../src/config')];
  return require('../src/config');
}

function reset() {
  for (const f of fs.readdirSync(DIR)) fs.rmSync(path.join(DIR, f), { recursive: true });
}

const file = extra => JSON.stringify({ items: [{ id: 'a', type: 'app', name: 'A' }], settings: {}, _rev: 3, ...extra });

test('a major conversion keeps the old file as a copy named after its version', () => {
  reset();
  const cfg = fresh();
  const old = file({ _schemaVersion: cfg.SCHEMA_VERSION - 1 });
  fs.writeFileSync(CFG, old);
  const loaded = cfg.loadConfig();
  assert.equal(loaded._schemaVersion, cfg.SCHEMA_VERSION);
  assert.equal(loaded._schemaMinor, cfg.SCHEMA_MINOR);
  const copy = path.join(DIR, `apps.json.bak-schema-${cfg.SCHEMA_VERSION - 1}`);
  assert.equal(fs.readFileSync(copy, 'utf8'), old);
  assert.equal(fs.statSync(copy).mode & 0o777, 0o600);
  assert.equal(JSON.parse(fs.readFileSync(CFG, 'utf8'))._schemaVersion, cfg.SCHEMA_VERSION);
});

test('a file with no version is copied as version 1', () => {
  reset();
  const cfg = fresh();
  const old = file({});
  fs.writeFileSync(CFG, old);
  cfg.loadConfig();
  assert.equal(fs.readFileSync(path.join(DIR, 'apps.json.bak-schema-1'), 'utf8'), old);
});

test('a second upgrade keeps its own copy and moves the earlier one aside', () => {
  reset();
  const cfg = fresh();
  const name = `apps.json.bak-schema-${cfg.SCHEMA_VERSION - 1}`;
  fs.writeFileSync(path.join(DIR, name), 'first upgrade');
  const second = file({ _schemaVersion: cfg.SCHEMA_VERSION - 1, _rev: 9 });
  fs.writeFileSync(CFG, second);
  cfg.loadConfig();
  assert.equal(fs.readFileSync(path.join(DIR, name), 'utf8'), second);
  const earlier = fs.readdirSync(DIR).filter(n => n.startsWith(`${name}.`));
  assert.equal(earlier.length, 1);
  assert.equal(fs.readFileSync(path.join(DIR, earlier[0]), 'utf8'), 'first upgrade');
  assert.equal(fs.statSync(path.join(DIR, earlier[0])).mode & 0o777, 0o600);
});

test('a copy that already holds the file is not copied again', () => {
  reset();
  const cfg = fresh();
  const name = `apps.json.bak-schema-${cfg.SCHEMA_VERSION - 1}`;
  const old = file({ _schemaVersion: cfg.SCHEMA_VERSION - 1 });
  fs.writeFileSync(path.join(DIR, name), old);
  fs.writeFileSync(CFG, old);
  cfg.loadConfig();
  assert.deepEqual(
    fs.readdirSync(DIR).filter(n => n.startsWith(name)),
    [name],
  );
});

test('a copy cut short by a crash is replaced by a whole one and kept aside', () => {
  reset();
  const cfg = fresh();
  const name = `apps.json.bak-schema-${cfg.SCHEMA_VERSION - 1}`;
  fs.writeFileSync(path.join(DIR, name), '');
  const old = file({ _schemaVersion: cfg.SCHEMA_VERSION - 1 });
  fs.writeFileSync(CFG, old);
  cfg.loadConfig();
  assert.equal(fs.readFileSync(path.join(DIR, name), 'utf8'), old);
  assert.equal(fs.readdirSync(DIR).filter(n => n.startsWith(`${name}.`)).length, 1);
});

test('a file at this version is not copied and a read does not rewrite it', () => {
  reset();
  const cfg = fresh();
  const current = file({ _schemaVersion: cfg.SCHEMA_VERSION });
  fs.writeFileSync(CFG, current);
  cfg.loadConfig();
  cfg.saveConfig(cfg.loadConfigForUpdate());
  assert.deepEqual(
    fs.readdirSync(DIR).filter(n => n.includes('bak-schema')),
    [],
  );
});

test('a file without a minor number is read as minor 0 and not rewritten', () => {
  reset();
  const cfg = fresh();
  const current = file({ _schemaVersion: cfg.SCHEMA_VERSION });
  fs.writeFileSync(CFG, current);
  cfg.loadConfig();
  assert.equal(fs.readFileSync(CFG, 'utf8'), current);
});

test('a newer minor of this version loads, is not rewritten on read, and a save sets this minor', () => {
  reset();
  const cfg = fresh();
  const newer = file({ _schemaVersion: cfg.SCHEMA_VERSION, _schemaMinor: cfg.SCHEMA_MINOR + 1 });
  fs.writeFileSync(CFG, newer);
  const loaded = cfg.loadConfig();
  assert.equal(cfg.configDamage(), null);
  assert.equal(loaded.items[0].name, 'A');
  assert.equal(fs.readFileSync(CFG, 'utf8'), newer);
  cfg.saveConfig(cfg.loadConfigForUpdate());
  assert.equal(JSON.parse(fs.readFileSync(CFG, 'utf8'))._schemaMinor, cfg.SCHEMA_MINOR);
});

test('a newer major names the copy this version can go back to', () => {
  reset();
  const cfg = fresh();
  const newer = file({ _schemaVersion: cfg.SCHEMA_VERSION + 1 });
  fs.writeFileSync(CFG, newer);
  cfg.loadConfig();
  assert.deepEqual(cfg.configDamage(), { reason: 'newer', file: 'apps.json' });

  const own = `apps.json.bak-schema-${cfg.SCHEMA_VERSION}`;
  fs.writeFileSync(path.join(DIR, own), file({ _schemaVersion: cfg.SCHEMA_VERSION }));
  const again = fresh();
  again.loadConfig();
  assert.deepEqual(again.configDamage(), { reason: 'newer', file: 'apps.json', backup: own });
  assert.equal(fs.readFileSync(CFG, 'utf8'), newer);
});

test('a copy left readable by others is tightened on the first read', () => {
  reset();
  const cfg = fresh();
  const copy = path.join(DIR, 'apps.json.bak-schema-9');
  fs.writeFileSync(copy, '{}', { mode: 0o644 });
  fs.chmodSync(copy, 0o644);
  fs.writeFileSync(CFG, file({ _schemaVersion: cfg.SCHEMA_VERSION }));
  cfg.loadConfig();
  assert.equal(fs.statSync(copy).mode & 0o777, 0o600);
});
