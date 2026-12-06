import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

const shared = read('js/admin-shared.js');
const helper = shared.slice(
  shared.indexOf('export function pushViews'),
  shared.indexOf('export function clearFieldErrors'),
);

test('the slide takes every sign from the page direction', () => {
  assert.match(helper, /const dir = pageDir\(\);/);
  assert.match(helper, /translateX\(\$\{dir \* 100\}%\)/);
  assert.match(helper, /translateX\(\$\{-dir \* 30\}%\)/);
  assert.match(helper, /\$\{-dir \* 8\}px 0 28px/);
  assert.doesNotMatch(helper, /translateX\(-?\d/, 'a literal offset breaks right-to-left pages');
});

test('the slide animates only transform and opacity', () => {
  const parts = [...helper.matchAll(/\[(upper|lower|dim), '(\w+)'/g)];
  assert.equal(parts.length, 6);
  for (const [, , prop] of parts) assert.ok(['transform', 'opacity'].includes(prop), `${prop} animates`);
});

test('the slide dims with an overlay, never with opacity on a screen', () => {
  assert.match(helper, /\[dim, 'opacity', '0', '1'\]/);
  assert.doesNotMatch(helper, /\[(upper|lower), 'opacity'/);
});

test('a turned slide restarts from where it is, never reversed in time', () => {
  assert.doesNotMatch(helper, /\.reverse\(\)/);
  assert.match(helper, /getComputedStyle\(node\)\[prop\]/);
});

test('the leaving screen takes no taps while it slides', () => {
  assert.match(helper, /from\.inert = true;/);
  assert.match(helper, /v\.inert = false;/);
});

test('reduced motion falls back to the fade', () => {
  assert.match(helper, /prefers-reduced-motion: reduce/);
  assert.match(helper, /fadeIn\(to\)/);
});

test('both second-screen owners skip the slide after a swipe back', () => {
  for (const file of ['js/admin-general-views.js', 'js/admin-editor.js']) {
    const src = read(file);
    assert.match(src, /pushViews\(/, `${file} does not slide`);
    assert.match(src, /hasUAVisualTransition === true/, `${file} animates again after Safari's swipe back`);
  }
});

test('the dim has a value in both themes', () => {
  const css = read('css/admin.css');
  const light = css.indexOf('html[data-theme="light"]');
  assert.match(css.slice(0, light), /--push-dim:rgba\(0,0,0,\.45\);/);
  assert.match(css.slice(light), /--push-dim:rgba\(0,0,0,\.12\);/);
});
