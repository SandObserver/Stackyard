import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import { catalogRoutes, fakeFetch, fire, installDom, pageBody, settle } from './fake-dom.mjs';

register('./js-root-hooks.mjs', import.meta.url);

const weather = () =>
  JSON.parse(fs.readFileSync(new URL('../widgets/weather/widget.json', import.meta.url), 'utf8')).fields;

const PLACES = [
  {
    value: 'Ottawa, Ontario, Canada',
    label: 'Ottawa, Ontario, Canada',
    set: { lat: 45.4, lon: -75.7, countryCode: 'CA' },
  },
  {
    value: 'Ottawa, Illinois, United States',
    label: 'Ottawa, Illinois, United States',
    set: { lat: 41.3, lon: -88.8, countryCode: 'US' },
  },
  { value: 'Ottawa', label: 'Ottawa', set: { lat: 1, lon: 2, countryCode: 'XX' } },
];

const WAIT = 420;

async function setup({
  config = { city: 'Ottawa, Ontario, Canada', lat: 45.4, lon: -75.7, countryCode: 'CA' },
  reply,
} = {}) {
  const dom = installDom({ markup: pageBody('admin/index.html'), fetch: fakeFetch(catalogRoutes()) });
  globalThis.visualViewport = undefined;
  const i18n = await import('../js/i18n.js');
  await i18n.initI18n('en');
  const sent = [];
  globalThis.fetch = fakeFetch({
    'POST /api/widget-options/w1': (_p, opts) => {
      sent.push(JSON.parse(opts.body).widgetConfig);
      return reply ? reply(sent.length) : { options: PLACES };
    },
  });
  const { renderWidgetConfigForm } = await import('../js/widget-config-form.js');
  const box = dom.document.createElement('div');
  dom.document.body.appendChild(box);
  const changes = [];
  const form = renderWidgetConfigForm(box, weather(), config, {
    widgetId: 'w1',
    widgetType: 'weather',
    onChange: k => changes.push(k),
  });
  const row = box.querySelector('.srch-row');
  const parts = {
    row,
    btn: row.querySelector('.row-dd-btn'),
    inp: row.querySelector('.srch-inp'),
    cancel: row.querySelector('.srch-cancel'),
    clear: row.querySelector('.srch-clear'),
    list: box.querySelector('.srch-list'),
    status: box.querySelector('.srch-status'),
  };
  const type = async text => {
    parts.inp.value = text;
    fire(parts.inp, 'input');
    await settle(WAIT);
    await settle(150);
  };
  const key = name => fire(parts.inp, 'keydown', { key: name });
  const options = () => parts.list.querySelectorAll('[role="option"]');
  return { dom, t: i18n.t, box, form, sent, changes, type, key, options, ...parts };
}

test('the query field draws no row of its own, and the place row shows the stored value', async () => {
  const s = await setup();
  try {
    assert.equal(s.box.querySelectorAll('.row-btn').length, 0, 'a separate Search button is drawn');
    assert.equal(s.box.querySelectorAll('.ie-row').filter(r => /cityQuery/.test(r.textContent)).length, 0);
    assert.equal(s.row.querySelector('.rl').textContent, 'city.label');
    assert.equal(s.btn.querySelector('.row-dd-text').textContent, 'Ottawa, Ontario, Canada');
    assert.equal(s.btn.querySelector('.dd-chev') != null, true, 'the row lost the picker chevron');
    assert.equal(s.row.classList.contains('searching'), false);
    assert.equal(s.list.hidden, true);
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('the closed row is named by its label and value', async () => {
  const s = await setup();
  try {
    const ids = s.btn.getAttribute('aria-labelledby').split(' ');
    assert.deepEqual(
      ids.map(id => s.dom.document.getElementById(id).textContent),
      ['city.label', 'Ottawa, Ontario, Canada'],
    );
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('opening turns the row into a combobox that controls the result list', async () => {
  const s = await setup();
  try {
    s.btn.click();
    assert.equal(s.row.classList.contains('searching'), true);
    assert.equal(s.dom.document.activeElement, s.inp, 'focus did not move into the search field');
    assert.equal(s.inp.getAttribute('role'), 'combobox');
    assert.equal(s.inp.getAttribute('aria-autocomplete'), 'list');
    assert.equal(s.inp.getAttribute('aria-expanded'), 'false');
    assert.equal(s.inp.getAttribute('aria-controls'), s.list.id);
    assert.equal(s.inp.getAttribute('aria-label'), 'city.label');
    assert.equal(s.inp.getAttribute('aria-required'), 'true');
    assert.equal(s.inp.getAttribute('placeholder'), 'cityQuery.placeholder');
    assert.equal(s.list.getAttribute('role'), 'listbox');
    assert.equal(s.status.getAttribute('role'), 'status');
    assert.equal(s.cancel.textContent, s.t('common.cancel'));
    assert.equal(s.clear.getAttribute('aria-label'), s.t('home.searchClear'));
    assert.equal(s.inp.value, '');
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('typing searches once after a pause, from two characters, with the text in the draft', async () => {
  const s = await setup();
  try {
    s.btn.click();
    await s.type('O');
    assert.equal(s.sent.length, 0, 'one character searched');
    s.inp.value = 'Ot';
    fire(s.inp, 'input');
    s.inp.value = 'Otta';
    fire(s.inp, 'input');
    await settle(200);
    assert.equal(s.sent.length, 0, 'a search ran before the pause');
    await settle(WAIT);
    assert.equal(s.sent.length, 1, 'each keystroke searched');
    assert.equal(s.sent[0].cityQuery, 'Otta');
    assert.equal(s.form.getValues().cityQuery, undefined, 'the search text is saved');
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('results keep the server order, split name from region, and check the current place', async () => {
  const s = await setup();
  try {
    s.btn.click();
    await s.type('Ottawa');
    const opts = s.options();
    assert.equal(opts.length, 3);
    assert.equal(s.list.hidden, false);
    assert.equal(s.inp.getAttribute('aria-expanded'), 'true');
    assert.deepEqual(
      opts.map(li => li.querySelector('.srch-name').textContent),
      ['Ottawa', 'Ottawa', 'Ottawa'],
    );
    assert.equal(opts[0].querySelector('.srch-sub').textContent, 'Ontario, Canada');
    assert.equal(opts[1].querySelector('.srch-sub').textContent, 'Illinois, United States');
    assert.equal(opts[2].querySelector('.srch-sub'), null, 'a label with no region drew an empty line');
    assert.deepEqual(
      opts.map(li => li.getAttribute('aria-label')),
      PLACES.map(p => p.label),
      'a result is not named by its full place',
    );
    assert.deepEqual(
      opts.map(li => li.getAttribute('aria-selected')),
      ['true', 'false', 'false'],
    );
    assert.ok(opts[0].querySelector('.sy-icon'), 'the current place has no checkmark');
    assert.equal(opts[1].querySelector('.sy-icon'), null);
    await settle(150);
    assert.equal(s.status.textContent, s.t('widgetCfg.resultCount', { count: 3 }));
    assert.match(s.status.className, /\bvisually-hidden\b/, 'the count is drawn on screen');
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('picking a result saves it with its carried values and closes back to the row', async () => {
  const s = await setup();
  try {
    s.btn.click();
    await s.type('Ottawa');
    s.options()[1].click();
    assert.equal(s.row.classList.contains('searching'), false);
    assert.equal(s.dom.document.activeElement, s.btn, 'focus did not return to the row');
    assert.equal(s.btn.querySelector('.row-dd-text').textContent, 'Ottawa, Illinois, United States');
    const v = s.form.getValues();
    assert.equal(v.city, 'Ottawa, Illinois, United States');
    assert.deepEqual([v.lat, v.lon, v.countryCode], [41.3, -88.8, 'US']);
    assert.equal(v.cityQuery, undefined);
    assert.deepEqual(s.changes, ['city'], 'the editor was not told about the change');
    assert.equal(s.list.hidden, true);
    assert.equal(s.options().length, 0);
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('Cancel and Escape close the search and keep the place from before', async () => {
  const s = await setup();
  try {
    for (const close of [() => s.cancel.click(), () => s.key('Escape')]) {
      s.btn.click();
      await s.type('Ottawa');
      s.key('ArrowDown');
      s.key('ArrowDown');
      close();
      assert.equal(s.row.classList.contains('searching'), false);
      assert.equal(s.dom.document.activeElement, s.btn);
      assert.equal(s.inp.value, '');
      assert.equal(s.form.getValues().city, 'Ottawa, Ontario, Canada');
      assert.equal(s.form.getValues().lat, 45.4);
      assert.deepEqual(s.changes, []);
    }
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('Escape in the search does not reach the editor', async () => {
  const s = await setup();
  try {
    let reached = false;
    s.box.parentElement.addEventListener('keydown', () => {
      reached = true;
    });
    s.btn.click();
    s.key('Escape');
    assert.equal(reached, false);
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('the arrow keys move the active result and Enter picks it', async () => {
  const s = await setup();
  try {
    s.btn.click();
    await s.type('Ottawa');
    const opts = s.options();
    assert.equal(s.inp.getAttribute('aria-activedescendant'), null);
    s.key('Enter');
    assert.equal(s.row.classList.contains('searching'), true, 'Enter with no active result picked one');
    s.key('ArrowDown');
    assert.equal(s.inp.getAttribute('aria-activedescendant'), opts[0].id);
    assert.equal(opts[0].classList.contains('kb-active'), true);
    s.key('ArrowDown');
    s.key('ArrowDown');
    s.key('ArrowDown');
    assert.equal(s.inp.getAttribute('aria-activedescendant'), opts[2].id, 'the active result ran past the end');
    s.key('ArrowUp');
    assert.equal(s.inp.getAttribute('aria-activedescendant'), opts[1].id);
    assert.equal(opts[2].classList.contains('kb-active'), false);
    s.key('Enter');
    assert.equal(s.form.getValues().countryCode, 'US');
    assert.equal(s.row.classList.contains('searching'), false);
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('no results and too short a query say so in the status region', async () => {
  const s = await setup({ reply: () => ({ options: [] }) });
  try {
    s.btn.click();
    await s.type('Zzzz');
    assert.equal(s.status.textContent, s.t('widgetCfg.noResults'));
    assert.doesNotMatch(s.status.className, /visually-hidden/);
    assert.equal(s.list.hidden, true);
    assert.equal(s.inp.getAttribute('aria-expanded'), 'false');
    await s.type('Z');
    assert.equal(s.status.textContent, '');
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('a search says Searching while it waits, and a stale reply is dropped', async () => {
  let release;
  const s = await setup({
    reply: n =>
      n === 1
        ? new Promise(r => {
            release = () => r({ options: [PLACES[1]] });
          })
        : { options: [PLACES[0]] },
  });
  try {
    s.btn.click();
    s.inp.value = 'Illi';
    fire(s.inp, 'input');
    await settle(WAIT + 150);
    assert.equal(s.status.textContent, s.t('widgetCfg.searching'));
    await s.type('Onta');
    release();
    await settle(50);
    assert.equal(s.options().length, 1);
    assert.equal(s.options()[0].querySelector('.srch-sub').textContent, 'Ontario, Canada');
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('a failed search shows the server advice', async () => {
  const s = await setup({
    reply: () => ({ status: 502, body: { error: 'x', kind: 'invalid', code: 'invalid.retype' } }),
  });
  try {
    s.btn.click();
    await s.type('Berlin');
    assert.match(s.status.className, /\b(err|warn)\b/);
    assert.notEqual(s.status.textContent, '');
    assert.doesNotMatch(s.status.className, /visually-hidden/);
    assert.equal(s.list.hidden, true);
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('Clear empties the search and keeps focus in it', async () => {
  const s = await setup();
  try {
    s.btn.click();
    assert.equal(s.clear.classList.contains('on'), false);
    await s.type('Ottawa');
    assert.equal(s.clear.classList.contains('on'), true);
    s.clear.click();
    assert.equal(s.inp.value, '');
    assert.equal(s.options().length, 0);
    assert.equal(s.clear.classList.contains('on'), false);
    assert.equal(s.dom.document.activeElement, s.inp);
    assert.equal(s.row.classList.contains('searching'), true);
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('a place still unset reads Not set and is reported missing', async () => {
  const s = await setup({ config: {} });
  try {
    assert.equal(s.btn.querySelector('.row-dd-text').textContent, s.t('common.notSet'));
    assert.deepEqual(
      s.form.validate().map(m => m.label),
      ['city.label'],
    );
    assert.equal(s.form.validate()[0].row, s.row);
  } finally {
    await settle(50);
    s.dom.restore();
  }
});

test('splitOptionLabel splits at the first comma only', async () => {
  const { splitOptionLabel } = await import('../js/widget-config-form.js');
  assert.deepEqual(splitOptionLabel('Ottawa, Ontario, Canada'), ['Ottawa', 'Ontario, Canada']);
  assert.deepEqual(splitOptionLabel('Ottawa'), ['Ottawa', '']);
  assert.deepEqual(splitOptionLabel(', x'), [', x', '']);
});

test('focus leaving for another control closes the search, and a move inside it does not', async () => {
  const s = await setup();
  try {
    s.btn.click();
    fire(s.inp, 'focusout', { relatedTarget: s.cancel });
    assert.equal(s.row.classList.contains('searching'), true, 'Tab to Cancel closed the search');
    fire(s.inp, 'focusout', { relatedTarget: null });
    assert.equal(s.row.classList.contains('searching'), true, 'a tap on a result closed the search first');
    const other = s.box.querySelector('input[role="switch"]');
    fire(s.inp, 'focusout', { relatedTarget: other });
    assert.equal(s.row.classList.contains('searching'), false);
    assert.equal(s.form.getValues().city, 'Ottawa, Ontario, Canada');
  } finally {
    await settle(50);
    s.dom.restore();
  }
});
