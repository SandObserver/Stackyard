import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('Settings follows the text size of the system, in rem', () => {
  const html = read('admin/index.html');
  assert.match(html, /<meta name="text-scale" content="scale">/);
  assert.match(html, /<html[^>]*class="[^"]*\btype-rem\b/);
});

test('the dashboard keeps its own text size', () => {
  assert.doesNotMatch(read('index.html'), /name="text-scale"/);
});

test('rows wrap instead of cutting text when the text is large', () => {
  const css = read('css/admin.css');
  const at = css.indexOf('@media (max-width:19em){');
  assert.ok(at > -1, 'the large text rules are gone, or no longer follow the text size');
  const block = css.slice(at, css.indexOf('\n}', at));
  assert.match(block, /\.rv,\.row-dd-text\{white-space:normal/);
  assert.match(block, /\.rnm,\.rnm-txt,\.rmt\{white-space:normal/);
  assert.match(block, /\.row-btns\{flex-wrap:wrap/);
  assert.match(block, /\.sec-hdr-actions\{flex-wrap:wrap/);
});
