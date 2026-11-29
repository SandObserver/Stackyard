const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { tmpDir } = require('../test-support/tmp');

function storedLevel(label, cfg) {
  const dir = tmpDir(`log-level-${label}`);
  fs.writeFileSync(path.join(dir, 'apps.json'), JSON.stringify(cfg));
  process.env.CONFIG_PATH = path.join(dir, 'apps.json');
  delete require.cache[require.resolve('../src/config')];
  return require('../src/config').storedLogLevel();
}

test('a saved error level from before version 11 starts as warn', () => {
  assert.equal(storedLevel('old', { _schemaVersion: 10, items: [], settings: { logLevel: 'error' } }), 'warn');
  assert.equal(storedLevel('unversioned', { items: [], settings: { logLevel: 'error' } }), 'warn');
});

test('a saved error level from version 11 starts as error', () => {
  assert.equal(storedLevel('current', { _schemaVersion: 11, items: [], settings: { logLevel: 'error' } }), 'error');
});
