import assert from 'node:assert/strict';
import { test } from 'node:test';
import { themed } from './css-source.mjs';

test('themed picks one side of a colour pair, nested or not', () => {
  const css = 'a{color:light-dark(rgba(0,0,0,.5), var(--x, #fff));background:light-dark(#fff,#000)}';
  assert.equal(themed(css, true), 'a{color:rgba(0,0,0,.5);background:#fff}');
  assert.equal(themed(css, false), 'a{color:var(--x, #fff);background:#000}');
  assert.throws(() => themed('a{color:light-dark(#fff)}', true));
});
