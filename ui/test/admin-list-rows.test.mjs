/* Dashboard list rows: one height for every row, state shown by the row
   itself, and an empty list that offers the add action. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import { catalogRoutes, fakeFetch, installDom, pageBody } from './fake-dom.mjs';

const css = fs.readFileSync(new URL('../css/admin.css', import.meta.url), 'utf8');

register('./js-root-hooks.mjs', import.meta.url);
const dom = installDom({ markup: pageBody('admin/index.html'), fetch: fakeFetch(catalogRoutes()) });
const { initI18n, t } = await import('../js/i18n.js');
await initI18n('en');
const { state } = await import('../js/admin-state.js');
const listMod = await import('../js/admin-list.js');
const opened = [];
listMod.initList({ openModal: id => opened.push(id), openFolderPicker: () => {}, save: async () => true });

const list = () => dom.document.getElementById('al');
const row = id =>
  list()
    .querySelectorAll('.drow')
    .find(r => r.dataset.itemId === id);

test('a row carries no feature pills, only a hidden mark for a hidden item', () => {
  state.items = [
    { id: 'plex', type: 'app', label: 'Plex', href: 'http://plex', monitoring: { healthcheck: { enabled: true } } },
    { id: 'clock', type: 'widget', label: 'Clock', widgetType: 'analog' },
    { id: 'media', type: 'folder', label: 'Media', apps: [] },
    { id: 'old', type: 'app', label: 'Old', href: 'http://old', hidden: true, badge: { enabled: true } },
    { id: 'settings', type: 'app', system: 'settings', label: 'Settings' },
  ];
  listMod.render();
  assert.equal(list().querySelectorAll('.pill').length, 0, 'a pill names what the row already shows');
  for (const id of ['plex', 'clock', 'media', 'settings']) {
    assert.equal(row(id).classList.contains('is-hidden'), false, id);
    assert.equal(row(id).querySelector('.rhid'), null, id);
  }
  const hidden = row('old');
  assert.equal(hidden.classList.contains('is-hidden'), true);
  const mark = hidden.querySelector('.rpills .rhid');
  assert.equal(mark.getAttribute('role'), 'img');
  assert.equal(mark.getAttribute('aria-label'), t('pill.hidden'));
  assert.match(mark.innerHTML, /#sy-solid-eye-slash/);
});

test('the hidden mark dims the row with a measured grey, and every phone row is one line', () => {
  assert.match(css, /\.row\.drow\.is-hidden \.rnm\{color:var\(--dm\)\}/);
  assert.match(css, /\.rhid\{display:flex;color:var\(--dm\)\}/);
  assert.match(css, /html\.is-mobile \.row\.drow\{[^}]*grid-template-areas:"handle icon info pills actions";/);
  assert.doesNotMatch(css, /\.p-(wg|fl|hl|bg|sy|hd)\{/);
});

test('the drag handle is the grip from the icon set, at the size of the text it replaced', () => {
  const handle = row('plex').querySelector('.rord');
  assert.match(handle.innerHTML, /#sy-solid-grip/);
  assert.equal(handle.textContent.trim(), '', 'a font glyph is still drawn');
  assert.match(css, /\.rord \.sy-icon\{width:1\.125em;height:1\.125em\}/);
});

test('an empty list says what the user gets and offers the add action', () => {
  state.items = [];
  listMod.render();
  const empty = list().querySelector('.empty');
  assert.equal(empty.querySelector('.empty-msg').textContent, t('list.empty'));
  const add = empty.querySelector('button');
  assert.equal(add.textContent, t('list.emptyAdd'));
  add.click();
  assert.deepEqual(opened, [null]);
});
