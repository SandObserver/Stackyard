import { test } from 'node:test';
import assert from 'node:assert/strict';
import { widgetFunctions, widgetPage } from './widget-source.mjs';

const page = widgetPage('nowplaying');
const wt = (_key, text, vars = {}) => text.replace(/\{(\w+)\}/g, (_m, k) => vars[k]);
const episodeCode = (season, episode) => `S${season}, E${episode}`;
const { subline, withCode } = widgetFunctions(page, ['subline', 'withCode'], { wt, episodeCode });

test('a paused session says so on the subtitle line', () => {
  assert.equal(subline({ state: 'paused', subtitle: '2014' }), 'Paused, \u20682014\u2069');
  assert.equal(subline({ state: 'paused' }), 'Paused');
});

test('a playing session shows its subtitle alone', () => {
  assert.equal(subline({ state: 'playing', subtitle: 'Hans Zimmer' }), 'Hans Zimmer');
  assert.equal(subline({ state: 'playing' }), '');
  assert.equal(subline(null), '');
});

test('an episode shows its series and the shared episode code', () => {
  assert.equal(withCode({ subtitle: 'Severance', season: 1, episode: 2 }).subtitle, 'Severance, S1, E2');
  assert.equal(withCode({ subtitle: '', season: 1, episode: 2 }).subtitle, 'S1, E2');
  assert.equal(withCode({ subtitle: 'Hans Zimmer', season: null, episode: null }).subtitle, 'Hans Zimmer');
});
