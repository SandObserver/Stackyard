import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { fire, installDom } from './fake-dom.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(root, 'css/dashboard.css'), 'utf8');

register('./js-root-hooks.mjs', import.meta.url);
const dom = installDom();
/** @type {((now: number) => void)[]} */
const frames = [];
let clock = 0;
globalThis.requestAnimationFrame = fn => frames.push(fn);
/** Runs frames 16 ms apart. @param {number} ms */
const run = ms => {
  for (const end = clock + ms; clock < end; ) {
    clock += 16;
    for (const fn of frames.splice(0)) fn(clock);
  }
};
const { glassPress } = await import('../js/ui.js');
const { setScripted, onFrame } = await import('../js/frame-motion.js');

function tile() {
  const trigger = dom.document.createElement('button');
  const target = dom.document.createElement('div');
  trigger.appendChild(target);
  dom.document.body.appendChild(trigger);
  glassPress(trigger, target);
  const prop = name => target.style.getPropertyValue(name);
  return { trigger, target, prop };
}

test('with CSS glass, the press is left to the CSS transition', () => {
  setScripted(false);
  const { trigger, prop } = tile();
  fire(trigger, 'pointerenter', { pointerType: 'mouse' });
  fire(trigger, 'pointerdown', { button: 0 });
  run(300);
  assert.equal(prop('--press-transform'), '');
  assert.equal(prop('--press-filter'), '');
});

test('with GPU glass, the press is stepped before the glass paints the same frame', () => {
  setScripted(true);
  const { trigger, target, prop } = tile();
  /** @type {string[]} */
  const seen = [];
  const off = onFrame(() => seen.push(target.style.getPropertyValue('--press-transform')));
  fire(trigger, 'pointerdown', { button: 0 });
  run(16);
  assert.match(seen[0] ?? '', /^scale\(0\.9\d*\)$/, 'the glass frame read the tile before it moved');
  run(150);
  off();
  assert.equal(prop('--press-transform'), 'scale(0.92)');
  assert.equal(prop('--press-filter'), 'brightness(0.88)');
  fire(window, 'pointerup', { bubbles: false });
  run(250);
  assert.equal(prop('--press-transform'), '', 'a released tile keeps a transform');
  assert.equal(prop('--press-filter'), '', 'a released tile keeps a filter, which cuts its backdrop blur');
});

test('a mouse hover lifts the tile, a touch does not', () => {
  setScripted(true);
  const { trigger, prop } = tile();
  fire(trigger, 'pointerenter', { pointerType: 'touch' });
  run(250);
  assert.equal(prop('--press-transform'), '');
  fire(trigger, 'pointerleave');
  fire(trigger, 'pointerenter', { pointerType: 'mouse' });
  run(250);
  assert.equal(prop('--press-transform'), 'scale(1.03)');
});

test('a release halfway turns back from where the tile is', () => {
  setScripted(true);
  const { trigger, prop } = tile();
  const scale = () => Number(/scale\(([\d.]+)\)/.exec(prop('--press-transform'))?.[1] ?? 1);
  fire(trigger, 'pointerdown', { button: 0 });
  run(48);
  const mid = scale();
  assert.ok(mid < 1 && mid > 0.92, `not halfway: ${mid}`);
  fire(window, 'pointerup', { bubbles: false });
  run(16);
  assert.ok(Math.abs(scale() - mid) < 0.03, `jumped from ${mid} to ${scale()}`);
});

test('a release outside the tile, or a lost window, lets the press go', () => {
  setScripted(true);
  const { trigger, prop } = tile();
  fire(trigger, 'pointerdown', { button: 0 });
  run(150);
  fire(trigger, 'pointerleave');
  fire(window, 'blur', { bubbles: false });
  run(250);
  assert.equal(prop('--press-transform'), '');
});

test('only the main button and Space press the tile', () => {
  setScripted(true);
  const { trigger, prop } = tile();
  fire(trigger, 'pointerdown', { button: 2 });
  run(150);
  assert.equal(prop('--press-transform'), '');
  fire(trigger, 'keydown', { key: ' ' });
  run(150);
  assert.equal(prop('--press-transform'), 'scale(0.92)');
  fire(trigger, 'keyup', { key: ' ' });
  run(250);
  assert.equal(prop('--press-transform'), '');
});

test('the CSS reads the stepped press only while the glass is live, and a page drag still wins', () => {
  assert.match(
    css,
    /html\[data-glass-live\] \.icon \.dyn-folder-box \{ transform:var\(--press-transform, none\); filter:var\(--press-filter, none\); transition:none \}/,
  );
  assert.match(css, /@property --press-transform \{ syntax:'\*'; inherits:false \}/);
  assert.match(css, /@property --press-filter \{ syntax:'\*'; inherits:false \}/);
  assert.match(
    css,
    /:is\(#pages, \.dyn-strip\)\.dragging :is\([^)]*\.dyn-folder-box\) \{ transform:none; filter:none \}/,
  );
});

test('desktop folder tiles use it', () => {
  const ui = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8');
  const mk = ui.slice(ui.indexOf('export function mkFolder('), ui.indexOf('function mkFolder(') + 2000);
  assert.match(mk, /glassPress\(a, box\);/);
});
