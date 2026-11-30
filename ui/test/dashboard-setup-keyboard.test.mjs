/* The first-run password prompt on a touch screen with the keyboard open. */

import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';
import { catalogRoutes, fakeFetch, installDom } from './fake-dom.mjs';

register('./js-root-hooks.mjs', import.meta.url);

const listeners = {};
const viewport = {
  offsetTop: 0,
  height: 800,
  addEventListener: (type, fn) => {
    (listeners[type] ??= []).push(fn);
  },
};
const move = (offsetTop, height) => {
  Object.assign(viewport, { offsetTop, height });
  for (const fn of listeners.resize ?? []) fn();
};

const dom = installDom({ fetch: fakeFetch(catalogRoutes()), location: 'http://nas.local/', coarse: true });
globalThis.visualViewport = viewport;
const { initI18n } = await import('../js/i18n.js');
await initI18n('en');
const { createDashboardState } = await import('../js/dashboard-state.js');
const { showSetupPrompt } = await import('../js/dashboard-setup.js');

const dash = createDashboardState();
dash.items = [{ id: 'a', type: 'app' }];
showSetupPrompt(dash);
const ov = dom.document.querySelector('dialog.setup-prompt');

test('the prompt fills only the area above the keyboard', () => {
  assert.equal(ov.style.top, '0px');
  assert.equal(ov.style.height, '800px');
  move(12, 431);
  assert.equal(ov.style.top, '12px');
  assert.equal(ov.style.height, '431px');
  move(0, 800);
  assert.equal(ov.style.height, '800px');
});
