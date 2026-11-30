import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const src = fs.readFileSync(new URL('../js/widget-theme.js', import.meta.url), 'utf8');

/* iOS Safari enlarges frame text on a sideways phone, so every widget clips. */
test('a widget frame turns off text enlarging, even when the parent cannot be read', () => {
  const style = {};
  const window = {
    get frameElement() {
      throw new Error('cross-origin');
    },
  };
  vm.runInNewContext(src, {
    window,
    document: { documentElement: { style, setAttribute() {}, removeAttribute() {} } },
  });
  assert.equal(style.webkitTextSizeAdjust, '100%');
});

/** @param {boolean} coarse */
function frameStyle(coarse) {
  const set = {};
  const style = { setProperty: (k, v) => (set[k] = v) };
  vm.runInNewContext(src, {
    window: { matchMedia: q => ({ matches: q === '(pointer: coarse)' && coarse }) },
    document: { documentElement: { style, setAttribute() {}, removeAttribute() {} } },
  });
  return set;
}

test('a touch on a widget selects no text, shows no callout or tap flash, and never zooms', () => {
  assert.deepEqual(frameStyle(true), {
    '-webkit-user-select': 'none',
    'user-select': 'none',
    '-webkit-touch-callout': 'none',
    'touch-action': 'manipulation',
    '-webkit-tap-highlight-color': 'transparent',
  });
});

test('a mouse can still select widget text', () => {
  assert.deepEqual(frameStyle(false), {});
});
