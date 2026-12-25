import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';
import { catalogRoutes, fakeFetch, installDom, pageBody } from './fake-dom.mjs';

register('./js-root-hooks.mjs', import.meta.url);

const dom = installDom({ markup: pageBody('admin/index.html'), fetch: fakeFetch(catalogRoutes()) });
const { initI18n, t } = await import('../js/i18n.js');
await initI18n('en');
const { state } = await import('../js/admin-state.js');
const { buildWidgetForm } = await import('../js/admin-widget-form.js');

function form(item) {
  state._widgetReg = Object.assign(Object.create(null), {
    clock: { name: 'clock', label: 'Clock', description: 'Shows the time.', sizes: ['small'], fields: [] },
  });
  state._widgetRejected = [];
  state._evIsEdit = item != null;
  state._evSession += 1;
  const body = dom.document.createElement('div');
  dom.document.body.appendChild(body);
  buildWidgetForm(body, item);
  return body;
}

test('a new widget shows the type description, read with the type picker', () => {
  const body = form(null);
  const tip = body.querySelector('#wtype-desc');
  assert.equal(tip?.textContent, t('widgetCfg.typeCustomDesc'));
  assert.equal(body.querySelector('#wtype-row button')?.getAttribute('aria-describedby'), tip.id);
});

test('an existing widget does not show the type description', () => {
  for (const widgetType of ['clock', 'custom']) {
    const body = form({ id: 'w', type: 'widget', widgetType, label: 'W', widgetSize: 'small' });
    assert.equal(body.querySelector('#wtype-desc'), null, widgetType);
  }
});
