import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { FakeElement, catalogRoutes, fakeFetch, fire, installDom, pageBody } from './fake-dom.mjs';

register('./js-root-hooks.mjs', import.meta.url);

const dom = installDom({
  markup: pageBody('index.html'),
  fetch: fakeFetch(catalogRoutes()),
  location: 'http://nas.local/',
});
const doc = dom.document;
FakeElement.prototype.scrollIntoView = () => {};
const { initI18n } = await import('../js/i18n.js');
await initI18n('en');
const { createDashboardState } = await import('../js/dashboard-state.js');
const { initSpotlight, sharedNames } = await import('../js/spotlight.js');

const app = (id, label) => ({ id, type: 'app', label, href: `https://${id}.example.org/` });
const items = ['Sonarr', 'Sabnzbd', 'Syncthing', 'Scrutiny', 'Speedtest', 'Plex', 'plex'].map((label, i) =>
  app('a' + i, label),
);
const { CB } = createDashboardState();
initSpotlight({ getItems: () => items, isMob: () => false, typeToOpen: () => true, CB });

const input = doc.getElementById('sin');
const res = doc.getElementById('sres');
const type = value => {
  input.value = value;
  fire(input, 'input');
};
const key = k => fire(input, 'keydown', { key: k });
const selected = () => doc.getElementById(input.getAttribute('aria-activedescendant'));

test('a shared name is found in any case', () => {
  assert.deepEqual([...sharedNames(['Plex', 'plex', 'Sonarr'])], ['plex']);
  assert.equal(sharedNames(['Plex', 'Sonarr']).size, 0);
});

test('desktop search caps the list and offers Show More, as the phone does', () => {
  CB.spotOpen('');
  type('s');
  assert.equal(res.querySelectorAll('.sr').length, 4);
  const more = res.querySelector('.sr-more');
  assert.ok(more, 'no Show More for a fifth match');
  assert.equal(more.getAttribute('role'), 'option');
  for (let i = 0; i < 10 && selected() !== more; i++) key('ArrowDown');
  assert.equal(selected(), more, 'the arrow keys never reach Show More');
  key('Enter');
  assert.equal(res.querySelectorAll('.sr').length, 5);
  assert.equal(more.textContent, 'Show Less');
});

test('a result shows its web address only when another result shares its name', () => {
  type('son');
  assert.equal(res.querySelector('.srh'), null, 'a unique name carries its address');
  type('plex');
  const rows = [...res.querySelectorAll('.sr')];
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map(r => r.querySelector('.srh')?.textContent),
    ['a5.example.org', 'a6.example.org'],
  );
  assert.deepEqual(
    rows.map(r => r.getAttribute('aria-label')),
    ['Plex, a5.example.org', 'plex, a6.example.org'],
  );
});
