/* Settings keeps its sub-pages, the item editor and the list filter in the
   address, so a reload, Back or a copied link returns to them. */

import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';
import { adminHash, filterFromQuery, filterQuery, parseAdminHash } from '../js/admin-logic.js';
import { catalogRoutes, fakeFetch, fire, installDom, pageBody, settle } from './fake-dom.mjs';

const plain = r => ({ ...r, query: { ...r.query } });

test('an address splits into its section, its path and its query', () => {
  assert.deepEqual(plain(parseAdminHash('#general/docker')), { section: 'general', path: ['docker'], query: {} });
  const edit = parseAdminHash('#dashboard/edit/my%20app?type=widget&q=clock');
  assert.equal(edit.section, 'dashboard');
  assert.deepEqual(edit.path, ['edit', 'my app']);
  assert.deepEqual({ ...edit.query }, { type: 'widget', q: 'clock' });
  assert.deepEqual(plain(parseAdminHash('')), { section: '', path: [], query: {} });
  assert.equal(parseAdminHash('display').section, 'display');
  assert.deepEqual(parseAdminHash('#general//docker/').path, ['docker'], 'an empty part is a path step');
  assert.deepEqual(parseAdminHash('#dashboard/edit/%E0%A4%A').path, ['edit', '%E0%A4%A'], 'a broken escape throws');
  assert.equal(Object.getPrototypeOf(parseAdminHash('#a?constructor=x').query), null);
});

test('an address is written back the way it is read', () => {
  assert.equal(adminHash('general'), '#general');
  assert.equal(adminHash('general', ['docker']), '#general/docker');
  assert.equal(adminHash('dashboard', ['edit', 'a/b c']), '#dashboard/edit/a%2Fb%20c');
  assert.equal(adminHash('dashboard', [], { type: 'app', q: '' }), '#dashboard?type=app');
  for (const hash of ['#dashboard/edit/a%2Fb%20c?q=x+y', '#general/login-service-details', '#dashboard?type=folder']) {
    const r = parseAdminHash(hash);
    assert.deepEqual(parseAdminHash(adminHash(r.section, r.path, r.query)), r, hash);
  }
});

test('the filter goes into the query only when it narrows the list', () => {
  assert.deepEqual(filterQuery({ q: '', type: 'all' }), {});
  assert.deepEqual(filterQuery({ q: 'plex', type: 'widget' }), { type: 'widget', q: 'plex' });
  assert.deepEqual(filterFromQuery({ type: 'folder', q: ' media ' }), { type: 'folder', q: 'media' });
  assert.deepEqual(filterFromQuery({ type: 'bogus' }), { type: 'all', q: '' }, 'an unknown type filters');
  assert.deepEqual(filterFromQuery({}), { type: 'all', q: '' });
});

/* The page modules on the real Settings markup, opened from a copied link two
   pages below General. */
register('./js-root-hooks.mjs', import.meta.url);
const dom = installDom({
  markup: pageBody('admin/index.html'),
  fetch: fakeFetch(catalogRoutes()),
  location: 'http://nas.local/admin/#general/login-service-details',
});
const { initI18n } = await import('../js/i18n.js');
await initI18n('en');
const { filter, state } = await import('../js/admin-state.js');
const listMod = await import('../js/admin-list.js');
const { dashboardAddress, dashboardRoute, initEditor, openEditor, restoreDashboardRoute, wireListButtons } =
  await import('../js/admin-editor.js');
const { initGeneralViews } = await import('../js/admin-general-views.js');
const { initNav, setSectionHash, setSectionRoute } = await import('../js/admin-nav.js');
initGeneralViews();
listMod.initList({ openModal: () => {}, openFolderPicker: () => {}, save: async () => true });
listMod.wireFilter();
initEditor({ saveOrRevert: async () => true });
wireListButtons();
setSectionHash('dashboard', dashboardAddress);
setSectionRoute('dashboard', dashboardRoute);
initNav();

const byId = id => dom.document.getElementById(id);
const shownView = () =>
  dom.document.querySelectorAll('[data-gen-view]').find(v => !v.classList.contains('d-none'))?.dataset.genView;
const tick = () => settle(5);

test('a copied link to a page two levels down opens it with a Back step for each level', async () => {
  assert.equal(byId('sec-general').hidden, false);
  assert.equal(shownView(), 'login-service-details');
  assert.equal(location.hash, '#general/login-service-details');
  assert.equal(history.length, 3);
  history.back();
  await tick();
  assert.equal(shownView(), 'login-service');
  assert.equal(location.hash, '#general/login-service');
  history.back();
  await tick();
  assert.equal(shownView(), 'main');
  assert.equal(location.hash, '#general');
  assert.equal(byId('sec-general').hidden, false, 'a step back left General');
});

test('opening a page writes its address, and Back returns to General', async () => {
  dom.document.querySelector('[data-gen-open="docker"]').click();
  assert.equal(shownView(), 'docker');
  assert.equal(location.hash, '#general/docker');
  assert.ok(history.state, 'the page has no Back step');
  history.back();
  await tick();
  assert.equal(shownView(), 'main');
  assert.equal(location.hash, '#general');
  assert.equal(history.state, null);
});

const ITEMS = [
  ...['plex', 'sonarr', 'radarr', 'lidarr', 'bazarr'].map(id => ({
    id,
    type: 'app',
    label: id,
    href: `http://${id}.local`,
  })),
  { id: 'clock', type: 'widget', label: 'Clock', widgetType: 'analog' },
];

async function openDashboard(hash) {
  dom.document.querySelector('.nl[data-sec="dashboard"]').click();
  history.replaceState(null, '', hash);
  state.items = structuredClone(ITEMS);
  listMod.render();
  restoreDashboardRoute();
  await tick();
}

test('a dashboard address opens its filter and its item editor, and Back closes the editor', async () => {
  await openDashboard('#dashboard/edit/plex?type=app');
  assert.equal(filter.type, 'app');
  assert.equal(byId('dash-edit-view').classList.contains('d-none'), false, 'the editor did not open');
  assert.equal(state.eid, 'plex');
  assert.equal(location.hash, '#dashboard/edit/plex?type=app');
  assert.equal(history.state?.['sy-editor'], true);
  history.back();
  await settle(50);
  assert.equal(byId('dash-edit-view').classList.contains('d-none'), true, 'Back left the editor open');
  assert.equal(location.hash, '#dashboard?type=app');
  assert.equal(history.state, null);
});

test('a filter change updates the address without a Back step', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const steps = history.length;
  fire(dom.document.querySelector('#al-filter .chip[data-flt="widget"]'), 'click');
  assert.equal(location.hash, '#dashboard?type=widget');
  const search = byId('al-search');
  search.value = 'clo';
  fire(search, 'input');
  t.mock.timers.tick(120);
  assert.equal(location.hash, '#dashboard?type=widget&q=clo');
  fire(dom.document.querySelector('#al-filter .chip[data-flt="all"]'), 'click');
  search.value = '';
  fire(search, 'input');
  t.mock.timers.tick(120);
  assert.equal(location.hash, '#dashboard');
  assert.equal(history.length, steps);
});

test('an unknown item opens the list, and the address drops the editor', async () => {
  await openDashboard('#dashboard/edit/gone');
  assert.equal(byId('dash-edit-view').classList.contains('d-none'), true);
  assert.equal(location.hash, '#dashboard');
  assert.equal(history.state, null);
});

test('a new-item address opens the empty editor', async () => {
  await openDashboard('#dashboard/new');
  assert.equal(byId('dash-edit-view').classList.contains('d-none'), false);
  assert.equal(state.eid, null);
  assert.equal(location.hash, '#dashboard/new');
  byId('ev-back').click();
  await settle(50);
  assert.equal(location.hash, '#dashboard');
});

const editorShown = () => !byId('dash-edit-view').classList.contains('d-none');
const pick = sec => dom.document.querySelector(`.nl[data-sec="${sec}"]`).click();

/* What a browser does for a pasted address: a new entry, popstate, hashchange. */
async function paste(hash) {
  const base = 'http://nas.local/admin/';
  const oldURL = base + location.hash;
  history.pushState(null, '', hash);
  dom.window.dispatchEvent({ type: 'popstate', state: null });
  dom.window.dispatchEvent({ type: 'hashchange', oldURL, newURL: base + hash });
  await tick();
}

test('Back in another section stays there while an editor is open on Dashboard', async () => {
  await openDashboard('#dashboard/edit/plex');
  assert.equal(editorShown(), true);
  pick('general');
  assert.equal(location.hash, '#general', 'the address still names the editor');
  dom.document.querySelector('[data-gen-open="docker"]').click();
  assert.equal(location.hash, '#general/docker');
  history.back();
  await tick();
  assert.equal(byId('sec-general').hidden, false, 'Back jumped to Dashboard');
  assert.equal(shownView(), 'main');
  assert.equal(location.hash, '#general');
  pick('dashboard');
  assert.equal(editorShown(), true, 'the open editor was lost');
  assert.equal(location.hash, '#dashboard/edit/plex');
  byId('ev-back').click();
  await settle(50);
  assert.equal(editorShown(), false);
  assert.equal(location.hash, '#dashboard');
});

test('the address follows the editor from one item to the next', async () => {
  await openDashboard('#dashboard/edit/plex');
  const steps = history.length;
  openEditor('sonarr', { still: true });
  assert.equal(location.hash, '#dashboard/edit/sonarr');
  assert.equal(history.length, steps, 'the second item added a Back step');
  byId('ev-back').click();
  await settle(50);
  assert.equal(location.hash, '#dashboard');
});

test('an address pasted into an open Settings page opens what it names', async () => {
  pick('general');
  await paste('#general/docker');
  assert.equal(shownView(), 'docker');
  assert.equal(location.hash, '#general/docker');
  history.back();
  await tick();
  assert.equal(shownView(), 'main');
  pick('about');
  await paste('#dashboard/edit/radarr');
  assert.equal(byId('sec-dashboard').hidden, false);
  assert.equal(editorShown(), true, 'the editor did not open');
  assert.equal(state.eid, 'radarr');
  byId('ev-back').click();
  await settle(50);
  assert.equal(editorShown(), false);
  assert.equal(location.hash, '#dashboard');
});
