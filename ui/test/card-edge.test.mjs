import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./js-root-hooks.mjs', import.meta.url);
const { cardEdge } = await import('../js/widget-types.js');

test('a view can drop the card edge, and wins over the manifest', () => {
  const reg = {
    clock: {
      edge: true,
      views: { digital: { src: 'd.html' }, captain: { src: 'c.html', edge: false } },
      viewField: 'v',
    },
    art: { edge: false },
    plain: {},
  };
  assert.equal(cardEdge({ widgetType: 'clock', widgetConfig: { v: 'captain' } }, reg), false);
  assert.equal(cardEdge({ widgetType: 'clock', widgetConfig: { v: 'digital' } }, reg), true);
  assert.equal(cardEdge({ widgetType: 'art' }, reg), false);
  assert.equal(cardEdge({ widgetType: 'plain' }, reg), true);
  assert.equal(cardEdge({ widgetType: 'gone' }, reg), true);
});

test('the Captain clock paints to the card edge', () => {
  const clock = JSON.parse(readFileSync(new URL('../widgets/clock/widget.json', import.meta.url), 'utf8'));
  assert.equal(cardEdge({ widgetType: 'clock', widgetConfig: { clockStyle: 'captain' } }, { clock }), false);
  assert.equal(cardEdge({ widgetType: 'clock', widgetConfig: { clockStyle: 'analog' } }, { clock }), true);
});

test('an edgeless card hides its edge and keeps it in high contrast', () => {
  const css = readFileSync(new URL('../css/dashboard.css', import.meta.url), 'utf8');
  const rule =
    /@media not \(prefers-contrast: more\) \{\s*:is\(\.widget, \.mob-widget-card\)\[data-edgeless\] \{ border-color:transparent; background-clip:padding-box; \}/;
  assert.match(css, rule);
});
