import { test } from 'node:test';
import assert from 'node:assert/strict';
import { widgetFunctions, widgetPage } from './widget-source.mjs';

const page = widgetPage('nowplaying');
const wt = (_key, text, vars = {}) => text.replace(/\{(\w+)\}/g, (_m, k) => vars[k]);
const { subline } = widgetFunctions(page, ['subline'], { wt });

test('a paused session says so on the subtitle line', () => {
  assert.equal(subline({ state: 'paused', subtitle: '2014 · 2160p' }), 'Paused · \u20682014 · 2160p\u2069');
  assert.equal(subline({ state: 'paused' }), 'Paused');
});

test('a playing session shows its subtitle alone', () => {
  assert.equal(subline({ state: 'playing', subtitle: 'Hans Zimmer' }), 'Hans Zimmer');
  assert.equal(subline({ state: 'playing' }), '');
  assert.equal(subline(null), '');
});
