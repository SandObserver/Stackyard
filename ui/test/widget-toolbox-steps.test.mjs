import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mock, test } from 'node:test';

register('./js-root-hooks.mjs', import.meta.url);
globalThis.location = { search: '?id=test' };

const listeners = new Set();
globalThis.document = {
  hidden: false,
  addEventListener: (type, fn) => type === 'visibilitychange' && listeners.add(fn),
  removeEventListener: (type, fn) => type === 'visibilitychange' && listeners.delete(fn),
};
let motionChange = null;
let reduce = false;
globalThis.window = {
  matchMedia: () => ({
    get matches() {
      return reduce;
    },
    addEventListener: (_, fn) => {
      motionChange = fn;
    },
  }),
};
mock.timers.enable({ apis: ['setInterval', 'Date'] });
globalThis.performance = { now: () => Date.now() };

const { stepAnimations } = await import('../js/widget-toolbox.js');

const cssAnimation = currentTime => ({
  animationName: 'fall',
  playState: 'running',
  currentTime,
  pause() {
    this.playState = 'paused';
  },
});
const rootOf = list => ({ getAnimations: () => (reduce ? [] : list) });
const setHidden = hidden => {
  document.hidden = hidden;
  for (const fn of listeners) fn();
};

test('pauses every css animation and moves them all by the elapsed time, hz times a second', () => {
  const a = cssAnimation(100);
  const b = cssAnimation(700);
  const motion = stepAnimations(rootOf([a, b]), 20);
  motion.refresh();
  assert.equal(a.playState, 'paused');
  assert.equal(b.playState, 'paused');
  assert.deepEqual([a.currentTime, b.currentTime], [100, 700], 'nothing moves between steps');
  mock.timers.tick(49);
  assert.deepEqual([a.currentTime, b.currentTime], [100, 700]);
  mock.timers.tick(1);
  assert.deepEqual([a.currentTime, b.currentTime], [150, 750]);
  mock.timers.tick(950);
  assert.deepEqual([a.currentTime, b.currentTime], [1100, 1700]);
  motion.run(false);
});

test('leaves animations that are not css animations alone', () => {
  const draw = { playState: 'running', currentTime: 0, pause: () => assert.fail('paused a script animation') };
  const fall = cssAnimation(0);
  const motion = stepAnimations(rootOf([draw, fall]), 20);
  motion.refresh();
  mock.timers.tick(100);
  assert.equal(draw.currentTime, 0);
  assert.equal(fall.currentTime, 100);
  motion.run(false);
});

test('holds still off screen and in a hidden tab, and does not jump on return', () => {
  const a = cssAnimation(0);
  const motion = stepAnimations(rootOf([a]), 20);
  motion.refresh();
  mock.timers.tick(100);
  motion.run(false);
  mock.timers.tick(5000);
  assert.equal(a.currentTime, 100);
  motion.run(true);
  mock.timers.tick(50);
  assert.equal(a.currentTime, 150);
  setHidden(true);
  mock.timers.tick(5000);
  assert.equal(a.currentTime, 150);
  setHidden(false);
  mock.timers.tick(50);
  assert.equal(a.currentTime, 200);
  motion.run(false);
});

test('the clock stops while nothing animates and restarts when motion returns', () => {
  const a = cssAnimation(0);
  const root = rootOf([a]);
  let reads = 0;
  const counted = { getAnimations: o => (reads++, root.getAnimations(o)) };
  const motion = stepAnimations(counted, 20);
  reduce = true;
  motion.refresh();
  mock.timers.tick(1000);
  assert.equal(reads, 1, 'no timer runs with nothing to move');
  reduce = false;
  motionChange({ matches: false });
  mock.timers.tick(100);
  assert.equal(a.currentTime, 100);
  motion.run(false);
});
