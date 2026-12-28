import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import { catalogRoutes, fakeFetch, installDom, pageBody, settle } from './fake-dom.mjs';

register('./js-root-hooks.mjs', import.meta.url);

const read = p => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

async function openAdmin() {
  const dom = installDom({ markup: pageBody('admin/index.html'), fetch: fakeFetch(catalogRoutes()) });
  globalThis.visualViewport = undefined;
  const i18n = await import('../js/i18n.js');
  await i18n.initI18n('en');
  return { dom, t: i18n.t };
}

test('the app editor marks its required fields for assistive technology only', async () => {
  const { dom, t } = await openAdmin();
  try {
    const { state } = await import('../js/admin-state.js');
    const { openEditor } = await import('../js/admin-editor.js');
    state.items = [];
    openEditor(null);
    const body = dom.document.getElementById('ev-body');
    for (const [rowId, inputId, label] of [
      ['ie-name', 'f-lbl', t('app.name')],
      ['ie-url', 'f-href', t('app.url')],
    ]) {
      const row = dom.document.getElementById(rowId);
      assert.equal(row.querySelector('.rl').textContent, label, `${rowId} shows more than its label`);
      assert.equal(dom.document.getElementById(inputId).getAttribute('aria-required'), 'true');
      assert.equal(row.querySelector('.pe').getAttribute('aria-label'), t('common.editNamed', { name: label }));
    }
    assert.equal(body.querySelectorAll('.req, .req-legend').length, 0, 'a required star or legend is drawn');
  } finally {
    await settle(100);
    dom.restore();
  }
});

test('required fields keep aria-required, and no form draws a required star', () => {
  for (const f of ['js/widget-config-form.js', 'js/admin-app-form.js', 'js/admin-widget-form.js']) {
    assert.doesNotMatch(read(f), /class="req"|REQ_MARK|syncRequiredLegend/, f);
  }
  const form = read('js/widget-config-form.js');
  assert.match(form, /autocomplete="off"\$\{_ariaRequired\(!field\.optional\)\}/);
  assert.match(form, /autocomplete="new-password"\$\{_ariaRequired\(!field\.optional && !isSet\)\}/);
  assert.match(read('js/admin-widget-form.js'), /id="f-url"[^>]*aria-required="true"/);
  assert.match(read('js/admin-app-form.js'), /id="f-fname"[^>]*aria-required="true"/);
});

test('a field hint is read with the field, and a second description is kept', async () => {
  const { dom } = await openAdmin();
  try {
    const { renderWidgetConfigForm } = await import('../js/widget-config-form.js');
    const box = dom.document.createElement('div');
    dom.document.body.appendChild(box);
    renderWidgetConfigForm(box, [
      { key: 'host', label: 'Host', type: 'text', hint: 'The address of the server.' },
      { key: 'tls', label: 'Use TLS', type: 'toggle', hint: 'Needs a certificate.' },
    ]);
    const tips = box.querySelectorAll('.grp-tip');
    assert.equal(tips.length, 2);
    const [hostTip, tlsTip] = tips;
    assert.ok(hostTip.id && tlsTip.id);
    const input = box.querySelector('.row-inp');
    assert.deepEqual(input.getAttribute('aria-describedby').split(' '), [hostTip.id]);
    assert.deepEqual(box.querySelector('.pe').getAttribute('aria-describedby').split(' '), [hostTip.id]);
    assert.equal(box.querySelector('input[type="checkbox"]').getAttribute('aria-describedby'), tlsTip.id);

    const { setTogDisabled, showFieldError } = await import('../js/admin-shared.js');
    const sw = box.querySelector('input[type="checkbox"]');
    setTogDisabled(sw, true, 'dock-tip');
    assert.deepEqual(sw.getAttribute('aria-describedby').split(' '), [tlsTip.id, 'dock-tip']);
    setTogDisabled(sw, false, 'dock-tip');
    assert.equal(sw.getAttribute('aria-describedby'), tlsTip.id, 're-enabling dropped the hint');

    showFieldError(box.querySelector('.row'), 'Enter a value for Host.', { focus: false });
    const ids = input.getAttribute('aria-describedby').split(' ');
    assert.equal(ids[0], hostTip.id, 'the error replaced the hint');
    assert.equal(ids.length, 2);
  } finally {
    await settle(100);
    dom.restore();
  }
});

const manifest = name => JSON.parse(read(`widgets/${name}/widget.json`)).fields;

test('a widget form marks only its optional fields', async () => {
  const { dom, t } = await openAdmin();
  try {
    const { renderWidgetConfigForm } = await import('../js/widget-config-form.js');
    const box = dom.document.createElement('div');
    dom.document.body.appendChild(box);
    renderWidgetConfigForm(box, [
      { key: 'host', label: 'Host', type: 'text' },
      { key: 'href', label: 'Link URL', type: 'text', optional: true },
    ]);
    const [host, href] = box.querySelectorAll('.rl');
    assert.equal(host.textContent, 'Host');
    assert.equal(href.textContent, `Link URL (${t('app.optional')})`);
    assert.equal(box.querySelectorAll('.req, .req-legend').length, 0);
  } finally {
    await settle(100);
    dom.restore();
  }
});

test('a stored secret keeps the field hint, and has none when the field has none', async () => {
  const { dom } = await openAdmin();
  try {
    const { renderWidgetConfigForm } = await import('../js/widget-config-form.js');
    const box = dom.document.createElement('div');
    dom.document.body.appendChild(box);
    renderWidgetConfigForm(
      box,
      [
        { key: 'apiKey', label: 'API Key', type: 'secret', hint: 'Find it under Settings, General.' },
        { key: 'token', label: 'Token', type: 'secret' },
      ],
      { apiKeySet: true, tokenSet: true },
    );
    const tips = box.querySelectorAll('.grp-tip');
    assert.equal(tips.length, 1);
    assert.equal(tips[0].textContent, 'Find it under Settings, General.');
  } finally {
    await settle(100);
    dom.restore();
  }
});

test('a picker that loads its options loads them as it opens and reports in its own row', async () => {
  const { dom, t } = await openAdmin();
  try {
    const { renderWidgetConfigForm } = await import('../js/widget-config-form.js');
    const field = manifest('system-summary').find(f => f.key === 'beszelSystem');
    assert.ok(field?.optionsFrom, 'the manifest field no longer loads its options');
    assert.equal(field.hint, undefined, 'the field still explains how to load the list');
    let calls = 0;
    globalThis.fetch = fakeFetch({
      'POST /api/widget-options/w1': () => {
        calls++;
        return { options: [{ value: 'nas', label: 'NAS' }] };
      },
    });
    const box = dom.document.createElement('div');
    dom.document.body.appendChild(box);
    renderWidgetConfigForm(
      box,
      [{ key: 'url', type: 'text', label: 'URL' }, field],
      {},
      {
        widgetId: 'w1',
        widgetType: 'system-summary',
      },
    );
    assert.equal(box.querySelector('.row-btn'), null, 'a separate Fetch button is drawn');
    const row = box.querySelectorAll('.row').find(r => r.querySelector('.row-dd-btn'));
    const picker = row.querySelector('.row-dd-btn');
    const status = row.querySelector('.row-status');
    assert.equal(status.getAttribute('role'), 'status');
    assert.equal(status.textContent, '');
    picker.click();
    assert.equal(status.textContent, t('widgetCfg.fetching'));
    assert.equal(picker.getAttribute('aria-busy'), 'true');
    await settle(50);
    assert.equal(calls, 1);
    assert.equal(status.textContent, '', 'a full list still reports');
    assert.equal(picker.getAttribute('aria-busy'), null);
    assert.equal(picker.getAttribute('aria-expanded'), 'true', 'the list did not open after it loaded');
    assert.ok(
      dom.document.querySelectorAll('li[role="option"]').some(li => li.textContent === 'NAS'),
      'the loaded option is not offered',
    );
    picker.click();
    picker.click();
    await settle(50);
    assert.equal(calls, 1, 'an unchanged form loads the list again');
    const url = box.querySelector('input.row-inp');
    url.value = 'http://other';
    picker.click();
    await settle(50);
    picker.click();
    picker.click();
    await settle(50);
    assert.equal(calls, 2, 'a changed form must load the list again, once');
  } finally {
    await settle(100);
    dom.restore();
  }
});

test('a picker that cannot load opens to clear a saved choice, and still says why', async () => {
  const { dom, t } = await openAdmin();
  try {
    const { renderWidgetConfigForm } = await import('../js/widget-config-form.js');
    const failed = { status: 502, body: { error: 'x', kind: 'network', code: 'network.refused' } };
    for (const answer of [failed, () => ({ options: [] })]) {
      for (const [field, saved, none] of [
        [
          { key: 'pick', type: 'select', label: 'Pick', optional: true, optionsFrom: 'things' },
          'nas',
          t('widgetCfg.none'),
        ],
        [{ key: 'pick', type: 'picklist', label: 'Pick', count: 2, optionsFrom: 'things' }, ['nas'], null],
      ]) {
        globalThis.fetch = fakeFetch({ 'POST /api/widget-options/w1': answer });
        const box = dom.document.createElement('div');
        dom.document.body.appendChild(box);
        const form = renderWidgetConfigForm(box, [field], { pick: saved }, { widgetId: 'w1', widgetType: 'x' });
        const picker = box.querySelector('.row-dd-btn');
        picker.click();
        await settle(50);
        assert.equal(picker.getAttribute('aria-expanded'), 'true', `${field.type} stays shut`);
        assert.notEqual(box.querySelector('.row-status').textContent, '');
        const list = dom.document.getElementById(picker.getAttribute('aria-controls'));
        const rows = list.querySelectorAll('li[role="option"]');
        assert.equal(rows.length, 2);
        if (none) assert.equal(rows[0].textContent.trim(), none);
        rows[0].click();
        await settle(50);
        const got = form.getValues().pick;
        assert.ok(!(Array.isArray(got) ? got[0] : got), `${field.type} kept the choice`);
        box.remove();
      }
    }
  } finally {
    await settle(700);
    dom.restore();
  }
});

test('a picker whose load fails stays closed and says why', async () => {
  const { dom } = await openAdmin();
  try {
    const { renderWidgetConfigForm } = await import('../js/widget-config-form.js');
    globalThis.fetch = fakeFetch({
      'POST /api/widget-options/w1': { status: 502, body: { error: 'x', kind: 'network', code: 'network.refused' } },
    });
    const box = dom.document.createElement('div');
    dom.document.body.appendChild(box);
    renderWidgetConfigForm(
      box,
      [{ key: 'pick', type: 'select', label: 'Pick', optionsFrom: 'things' }],
      {},
      {
        widgetId: 'w1',
        widgetType: 'x',
      },
    );
    const picker = box.querySelector('.row-dd-btn');
    picker.click();
    await settle(50);
    const status = box.querySelector('.row-status');
    assert.match(status.className, /\b(err|warn)\b/);
    assert.notEqual(status.textContent, '');
    assert.equal(picker.getAttribute('aria-expanded'), 'false');
  } finally {
    await settle(100);
    dom.restore();
  }
});

test('a slow row action announces Working after its status line is in place', async () => {
  const { dom, t } = await openAdmin();
  try {
    const { rowBusy } = await import('../js/admin-shared.js');
    const row = dom.document.createElement('div');
    row.className = 'row';
    const btns = dom.document.createElement('div');
    btns.className = 'row-btns';
    const btn = dom.document.createElement('button');
    btns.appendChild(btn);
    row.appendChild(btns);
    dom.document.body.appendChild(row);
    let open;
    const done = new Promise(r => {
      open = r;
    });
    const run = rowBusy(btn, () => done);
    const pending = run();
    await settle(320);
    const status = row.querySelector('.row-status');
    assert.ok(status, 'no status line after a slow start');
    assert.equal(status.getAttribute('role'), 'status');
    assert.equal(status.textContent, '', 'the region was inserted with its text');
    await settle(150);
    assert.equal(status.textContent, t('common.working'));
    open();
    await pending;
    assert.equal(row.querySelector('.row-status'), null);
  } finally {
    await settle(100);
    dom.restore();
  }
});
