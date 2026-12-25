import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./js-root-hooks.mjs', import.meta.url);
globalThis.document ??= { addEventListener() {} };
const { cardRadii, popMark, restingOffset } = await import('../js/row-swipe.js');
const { titleCentre, titleRoom } = await import('../js/bar-title.js');

test('the button nearest the edge pops in first, and every button before full open', () => {
  const width = 130;
  assert.ok(popMark(width, 0) < popMark(width, 1));
  assert.ok(popMark(width, 1) < width);
  assert.ok(popMark(60, 0) < 60);
});

test('a released row rests open only past half its side', () => {
  assert.equal(restingOffset(70, -70, 130), 130);
  assert.equal(restingOffset(60, -70, 130), 0);
  assert.equal(restingOffset(-40, -70, 130), -70);
  assert.equal(restingOffset(-30, -70, 130), 0);
  assert.equal(restingOffset(-200, 0, 130), 0);
});

test('the card never has squarer corners than the row it covers', () => {
  assert.deepEqual(cardRadii([26, 26, 0, 0], 0, 26), [26, 26, 0, 0]);
  assert.deepEqual(cardRadii([26, 26, 0, 0], 0.5, 26), [26, 26, 13, 13]);
  assert.deepEqual(cardRadii([0, 0, 0, 0], 1, 26), [26, 26, 26, 26]);
});

test('the small title stays centred and moves only to clear the controls', () => {
  assert.equal(titleCentre(200, 60, 340, 100), 200);
  assert.equal(titleCentre(200, 150, 340, 100), 200);
  assert.equal(titleCentre(200, 170, 340, 100), 220);
  assert.equal(titleCentre(200, 60, 340, 400), 200);
  assert.equal(titleCentre(200, 100, 200, 400), 150);
});

test('a button group that starts left of centre still bounds the title on the right', () => {
  const bar = { left: 0, right: 393 };
  const back = { left: 16, right: 60 };
  const actions = { left: 196, right: 377 };
  assert.deepEqual(titleRoom(bar, 196.5, [back, actions]), { lead: 68, trail: 188 });
  assert.deepEqual(titleRoom(bar, 196.5, [back]), { lead: 68, trail: 385 });
});
