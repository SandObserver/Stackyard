/* A prompt, the sign-in screen and the recovery screen stay inside the part of
   the page the iOS keyboard leaves visible. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { register } from 'node:module';

register('./js-root-hooks.mjs', import.meta.url);

const listeners = new Map();
const vv = {
  offsetTop: 0,
  height: 800,
  addEventListener: (type, fn) => listeners.set(type, fn),
  removeEventListener: type => listeners.delete(type),
};
let coarse = true;
let frames = [];
globalThis.window = /** @type {any} */ (globalThis);
globalThis.innerHeight = 800;
globalThis.visualViewport = /** @type {any} */ (vv);
globalThis.matchMedia = /** @type {any} */ (() => ({ matches: coarse }));
globalThis.requestAnimationFrame = /** @type {any} */ (fn => frames.push(fn) && frames.length);
globalThis.cancelAnimationFrame = () => {};
const flush = () => {
  const run = frames;
  frames = [];
  for (const fn of run) fn();
};

const { trackKeyboard } = await import('../js/keyboard-inset.js');

const box = () => {
  const props = new Map();
  return { props, style: { setProperty: (k, v) => props.set(k, v), removeProperty: k => props.delete(k) } };
};

test('both edges follow the visible area as the keyboard opens and the page slides', () => {
  const el = box();
  const stop = trackKeyboard(/** @type {any} */ (el));
  assert.deepEqual(
    [...el.props],
    [
      ['--kb-top', '0px'],
      ['--kb-bottom', '0px'],
    ],
  );
  vv.height = 450;
  vv.offsetTop = 120;
  listeners.get('resize')();
  listeners.get('scroll')();
  flush();
  assert.equal(el.props.get('--kb-top'), '120px');
  assert.equal(el.props.get('--kb-bottom'), '230px');
  stop();
  assert.equal(el.props.size, 0, 'closing leaves an edge behind');
  assert.equal(listeners.size, 0, 'closing leaves a listener behind');
  vv.height = 800;
  vv.offsetTop = 0;
});

test('a mouse and keyboard computer is left alone', () => {
  coarse = false;
  const el = box();
  trackKeyboard(/** @type {any} */ (el))();
  assert.equal(el.props.size, 0);
  assert.equal(listeners.size, 0);
  coarse = true;
});

test('every overlay with a text field takes both edges', () => {
  const css = fs.readFileSync(new URL('../css/admin.css', import.meta.url), 'utf8');
  const recovery = fs.readFileSync(new URL('../css/config-recovery.css', import.meta.url), 'utf8');
  assert.match(css, /\.dlg-box\{[^}]*top:var\(--kb-top,0px\);bottom:var\(--kb-bottom,0px\)/);
  assert.match(
    css,
    /\.login-screen\{position:fixed;inset:0;[^}]*padding-block:calc\(var\(--kb-top,0px\) \+ [^;]*\) calc\(var\(--kb-bottom,0px\) \+ /,
  );
  assert.match(
    recovery,
    /inset: 0;[\s\S]*padding: calc\(var\(--kb-top, 0px\) \+ [\s\S]*calc\(var\(--kb-bottom, 0px\) \+ /,
  );
  for (const file of ['modal.js', 'admin-auth.js', 'config-recovery.js']) {
    const src = fs.readFileSync(new URL(`../js/${file}`, import.meta.url), 'utf8');
    assert.match(src, /trackKeyboard\(/, `${file} does not track the keyboard`);
  }
});
