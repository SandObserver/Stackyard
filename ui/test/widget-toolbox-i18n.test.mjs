import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./js-root-hooks.mjs', import.meta.url);

const CORE = {
  widget: {
    justNow: 'à l’instant',
    describeFailure: '{since} : {text}',
    episode: 'S{season}, É{episode}',
    episodes: 'S{season}, É{first}–{last}',
  },
};
const OWN = {
  'ui.items_one': '{count} élément',
  'ui.items_many': '{count} d’éléments',
  'ui.items_other': '{count} éléments',
  'ui.greet': 'Bonjour {name}',
};
let releaseCore;
const coreHeld = new Promise(r => {
  releaseCore = r;
});
globalThis.location = { search: '?lang=fr', pathname: '/widgets/demo/index.html' };
globalThis.fetch = async url => {
  if (url === '/i18n/fr.json') await coreHeld;
  const body = url === '/i18n/fr.json' ? CORE : url === '/widgets/demo/i18n/fr.json' ? OWN : null;
  return { ok: !!body, json: async () => body };
};

const { loadStrings, wt, wtCount, relativeTime, sinceLabel, formatNumber, readerHourCycle, failureName, episodeCode } =
  await import('../js/widget-toolbox.js');

test('loadStrings waits for the shared strings as well as the widget catalog', async () => {
  let done = false;
  const loading = loadStrings().then(() => {
    done = true;
  });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(done, false, 'loadStrings resolved before the shared strings arrived');
  releaseCore();
  await loading;
  assert.equal(sinceLabel(Date.now()), 'à l’instant');
});

test('a failure name adds the time since the last data in the reader language', () => {
  assert.equal(failureName('Hors de portée', 'il y a 5 min'), 'il y a 5 min : Hors de portée');
  assert.equal(failureName('Hors de portée', ''), 'Hors de portée', 'no data yet, so no time');
  assert.equal(failureName('Hors de portée'), 'Hors de portée');
});

test('an episode code reads in the widget language, alone or as a run', () => {
  assert.equal(episodeCode(1, 3), 'S1, É3');
  assert.equal(episodeCode(2, 4, 6), 'S2, É4–6');
  assert.equal(episodeCode(2, 4, 4), 'S2, É4', 'a run of one is one episode');
});

test('a counted message takes the category of the widget language', () => {
  const en = { one: '{count} item', other: '{count} items' };
  assert.equal(wtCount('ui.items', 0, en), '0 élément', 'French puts zero in one');
  assert.equal(wtCount('ui.items', 2, en), '2 éléments');
  assert.equal(wtCount('ui.items', 1_000_000, en), `${formatNumber(1_000_000)} d’éléments`);
});

test('a counted message missing from the catalog falls back to the English forms', () => {
  const en = { one: '{count} thing', other: '{count} things' };
  assert.equal(wtCount('ui.absent', 1, en), '1 thing');
  assert.equal(wtCount('ui.absent', 0, en), '0 things');
});

test('wt fills placeholders in one pass', () => {
  assert.equal(wt('ui.greet', 'Hello {name}', { name: '{name}' }), 'Bonjour {name}');
  assert.equal(wt('ui.absent', 'Hi {name}', { name: 'Ada' }), 'Hi Ada');
  assert.equal(wt('ui.greet', 'Hello {name}'), 'Bonjour {name}');
});

test('a relative time reads in the widget language, past and future', () => {
  const now = Date.now();
  assert.equal(
    relativeTime(now - 2 * 3600e3),
    new Intl.RelativeTimeFormat('fr', { style: 'short' }).format(-2, 'hour'),
  );
  assert.equal(relativeTime(now + 3 * 86400e3), new Intl.RelativeTimeFormat('fr', { style: 'short' }).format(3, 'day'));
  assert.equal(relativeTime(now - 10e3), new Intl.RelativeTimeFormat('fr', { style: 'short' }).format(-1, 'minute'));
  assert.doesNotMatch(relativeTime(now - 3600e3), /ago|\bin\b/);
});

test('a placeholder value is inserted as written, dollar signs included', () => {
  assert.equal(wt('ui.none', 'Switch to {name}', { name: "Savings $$ $& $'" }), "Switch to Savings $$ $& $'");
});

test('the reader hour cycle follows the locale and survives a bad tag', () => {
  assert.equal(readerHourCycle('en-US'), 'h12');
  assert.equal(readerHourCycle('de-DE'), 'h23');
  assert.equal(readerHourCycle('not a tag!'), undefined);
});
