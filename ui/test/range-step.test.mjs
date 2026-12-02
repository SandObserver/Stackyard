import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./js-root-hooks.mjs', import.meta.url);
const { coarseStep } = await import('/js/range-step.js');

const GLASS = { step: 0.01, coarse: 0.1, min: 0, max: 1 };
const BRIGHTNESS = { step: 0.01, coarse: 0.1, min: 0.1, max: 1 };

test('one step up or down moves to the next tenth', () => {
  assert.equal(coarseStep(0.01, 0, GLASS), 0.1);
  assert.equal(coarseStep(0.51, 0.5, GLASS), 0.6);
  assert.equal(coarseStep(0.49, 0.5, GLASS), 0.4);
  assert.equal(coarseStep(0.99, 1, GLASS), 0.9);
});

test('ten steps go from Clear to Tinted and pass the middle mark', () => {
  const seen = [];
  let v = 0;
  for (let i = 0; i < 10; i++) {
    v = coarseStep(Number((v + 0.01).toFixed(2)), v, GLASS);
    seen.push(v);
  }
  assert.deepEqual(seen, [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
});

test('a value between tenths, left by a drag, moves to the next tenth in the step direction', () => {
  assert.equal(coarseStep(0.38, 0.37, GLASS), 0.4);
  assert.equal(coarseStep(0.36, 0.37, GLASS), 0.3);
});

test('the ends hold', () => {
  assert.equal(coarseStep(1, 1, GLASS), 1);
  assert.equal(coarseStep(0, 0, GLASS), 0);
  assert.equal(coarseStep(0.11, 0.1, BRIGHTNESS), 0.2);
  assert.equal(coarseStep(0.1, 0.11, BRIGHTNESS), 0.1);
});

test('Home, End and page keys keep the browser value', () => {
  assert.equal(coarseStep(1, 0.37, GLASS), 1);
  assert.equal(coarseStep(0, 0.62, GLASS), 0);
  assert.equal(coarseStep(0.47, 0.37, GLASS), 0.47);
});

test('without a known start, a value one step off a tenth reads as a step from it', () => {
  assert.equal(coarseStep(0.51, null, GLASS), 0.6);
  assert.equal(coarseStep(0.49, null, GLASS), 0.4);
  assert.equal(coarseStep(0.37, null, GLASS), 0.4);
});
