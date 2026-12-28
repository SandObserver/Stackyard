import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import {
  authEnableBlocked,
  BLOCK,
  carriesTypedValues,
  clearsStoredPassword,
  clearsStoredSecret,
  collectFieldValues,
  createDirtyTracker,
  failureIsMissingApiPath,
  folderChildren,
  groupBounds,
  isBareHostUrl,
  isDockBlocked,
  isPlainField,
  isPlainTextKey,
  moveApp,
  moveChoices,
  moveTargets,
  needsCurrentPassword,
  needsSetupCode,
  nextActiveIndex,
  recoversSession,
  rejectionLines,
  reorderItems,
  resolveAdminSection,
  sameIconName,
  settingsSaveBlocker,
  settleDock,
  shouldWritePassword,
  shownChildren,
  singleChoice,
  toastHoldMs,
  toastMs,
  toggleDocked,
  topLevelRows,
  urlHasLogin,
  widgetConfigMode,
} from '../js/admin-logic.js';
import { DOCK_MAX } from '../js/limits.js';

register('./js-root-hooks.mjs', import.meta.url);
const { visibleFieldFlags } = await import('../js/widget-types.js');

test('createDirtyTracker is clean until the value moves, and clean again after reset', () => {
  let v = 'a';
  const tr = createDirtyTracker(() => v);
  assert.equal(tr.dirty(), false);
  v = 'b';
  assert.equal(tr.dirty(), true);
  v = 'a';
  assert.equal(tr.dirty(), false, 'changing back is not a change');
  v = 'c';
  tr.reset();
  assert.equal(tr.dirty(), false);
});

test('createDirtyTracker reset to a given value stays dirty while the live value differs', () => {
  let v = 'sent';
  const tr = createDirtyTracker(() => v);
  v = 'landed later';
  tr.reset('sent');
  assert.equal(tr.dirty(), true);
  v = 'sent';
  assert.equal(tr.dirty(), false);
});

/* The real strength check, so these assert the rule the save actually applies. */
import { passwordMeter } from '../js/password-policy.js';

test('reorderItems swaps top-level rows and reports whether it moved', () => {
  const items = [
    { id: 'a', type: 'app' },
    { id: 'b', type: 'app' },
    { id: 'c', type: 'app' },
  ];
  assert.equal(reorderItems(items, items[1], -1), true);
  assert.deepEqual(
    items.map(i => i.id),
    ['b', 'a', 'c'],
  );
  assert.equal(reorderItems(items, items[0], -1), false); // already at the top
  assert.deepEqual(
    items.map(i => i.id),
    ['b', 'a', 'c'],
  );
});

test('reorderItems skips items nested inside folders when ordering the top level', () => {
  const folder = { id: 'f', type: 'folder', children: ['x'] };
  const items = [folder, { id: 'x', type: 'app' }, { id: 'b', type: 'app' }];
  assert.equal(reorderItems(items, folder, 1), true); // folder moves past nested x to b's slot
  assert.deepEqual(
    items.map(i => i.id),
    ['b', 'x', 'f'],
  );
});

test('topLevelRows splits the list into the dock and the home screen', () => {
  const items = [
    { id: 'd1', type: 'app', dock: true },
    { id: 'a', type: 'app' },
    { id: 'f', type: 'folder', children: ['c', 'd2'] },
    { id: 'c', type: 'app' },
    { id: 'd2', type: 'app', dock: true },
    { id: 'w', type: 'widget', dock: true },
  ];
  assert.deepEqual(
    topLevelRows(items, true).map(i => i.id),
    ['d1', 'd2'],
  );
  assert.deepEqual(
    topLevelRows(items, false).map(i => i.id),
    ['a', 'f', 'w'],
  );
});

test('shownChildren leaves out a docked app and a missing id', () => {
  const items = [
    { id: 'f', type: 'folder', children: ['c', 'd', 'gone', 'e'] },
    { id: 'c', type: 'app' },
    { id: 'd', type: 'app', dock: true },
    { id: 'e', type: 'app' },
  ];
  assert.deepEqual(
    shownChildren(items, items[0]).map(i => i.id),
    ['c', 'e'],
  );
});

const BAD_CHILDREN = ['a', {}, 5];

test('a stored folder whose children is not a list has no children', () => {
  for (const children of BAD_CHILDREN) {
    const items = [
      { id: 'f', type: 'folder', label: 'F', children },
      { id: 'a', type: 'app' },
      { id: 'd', type: 'app', dock: true },
    ];
    assert.deepEqual(folderChildren(items[0]), []);
    assert.deepEqual(shownChildren(items, items[0]), []);
    assert.deepEqual(
      topLevelRows(items, false).map(i => i.id),
      ['f', 'a'],
    );
    assert.doesNotThrow(() => settleDock(items));
    assert.equal(reorderItems(items, items[1], 1, { folderId: 'f', childIdx: 0 }), false);
  }
});

test('the admin code reads folder children only through folderChildren', () => {
  const dir = new URL('../js/', import.meta.url);
  const offenders = [];
  for (const f of fs.readdirSync(dir)) {
    if (!/^admin.*\.js$/.test(f)) continue;
    const src = fs.readFileSync(new URL(f, dir), 'utf8');
    for (const m of src.matchAll(/[\w?.]*children\s*\|\|\s*\[\]|Array\.isArray\([\w?.]*\.children\)/g)) {
      if (f === 'admin-logic.js' && m[0] === 'Array.isArray(folder?.children)') continue;
      offenders.push(`${f}: ${m[0]}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test('a folder arrow steps over a docked child the list does not draw', () => {
  const items = [
    { id: 'f', type: 'folder', children: ['c', 'd', 'e'] },
    { id: 'c', type: 'app' },
    { id: 'd', type: 'app', dock: true },
    { id: 'e', type: 'app' },
  ];
  assert.equal(reorderItems(items, items[1], 1, { folderId: 'f', childIdx: 0 }), true);
  assert.deepEqual(items[0].children, ['e', 'd', 'c']);
  items[0].children = ['c', 'd'];
  assert.equal(reorderItems(items, items[1], 1, { folderId: 'f', childIdx: 0 }), false);
  assert.deepEqual(items[0].children, ['c', 'd']);
});

test('settleDock takes docked apps out of folders and hidden apps out of the dock', () => {
  const items = [
    { id: 'f', type: 'folder', children: ['c', 'd'] },
    { id: 'g', type: 'folder', children: ['d'] },
    { id: 'c', type: 'app' },
    { id: 'd', type: 'app', dock: true },
    { id: 'settings', type: 'app', system: 'settings', hidden: true, dock: true },
  ];
  settleDock(items);
  assert.deepEqual(items[0].children, ['c']);
  assert.deepEqual(items[1].children, []);
  assert.equal(items[3].dock, true);
  assert.equal(items[4].dock, false);
  assert.equal(items[4].hidden, true);
});

test('reorderItems moves a row only within its group', () => {
  const items = [
    { id: 'd1', type: 'app', dock: true },
    { id: 'a', type: 'app' },
    { id: 'd2', type: 'app', dock: true },
    { id: 'b', type: 'app' },
  ];
  assert.equal(reorderItems(items, items[0], 1), true);
  assert.deepEqual(
    items.map(i => i.id),
    ['d2', 'a', 'd1', 'b'],
  );
  assert.equal(reorderItems(items, items[2], 1), false);
  assert.equal(reorderItems(items, items[1], -1), false);
  assert.equal(reorderItems(items, items[1], 1), true);
  assert.deepEqual(
    items.map(i => i.id),
    ['d2', 'b', 'd1', 'a'],
  );
});

test('reorderItems reorders a child within its folder', () => {
  const items = [
    { id: 'f', type: 'folder', children: ['x', 'y', 'z'] },
    ...['x', 'y', 'z'].map(id => ({ id, type: 'app' })),
  ];
  assert.equal(reorderItems(items, null, 1, { folderId: 'f', childIdx: 0 }), true);
  assert.deepEqual(items[0].children, ['y', 'x', 'z']);
  assert.equal(reorderItems(items, null, -1, { folderId: 'f', childIdx: 0 }), false); // out of bounds
  assert.equal(reorderItems(items, null, 1, { folderId: 'missing', childIdx: 0 }), false);
});

test('isDockBlocked blocks a new app once the dock is full', () => {
  const items = [1, 2, 3, 4].map(n => ({ id: `a${n}`, type: 'app', dock: true }));
  assert.equal(isDockBlocked(items, { id: 'new', type: 'app' }, DOCK_MAX), true);
  assert.equal(isDockBlocked(items.slice(0, 3), { id: 'new', type: 'app' }, DOCK_MAX), false);
});

test('moveChoices lists the Home Screen first and marks where the app is', () => {
  const app = { id: 'a', type: 'app' };
  const f = { id: 'f', type: 'folder', children: ['a'] };
  const g = { id: 'g', type: 'folder', children: [] };
  const items = [app, f, g];
  assert.deepEqual(
    moveChoices(items, app).map(c => [c.folder?.id ?? null, c.current]),
    [
      [null, false],
      ['f', true],
      ['g', false],
    ],
  );
  f.children = [];
  assert.equal(moveChoices(items, app)[0].current, true);
  app.dock = true;
  assert.ok(moveChoices(items, app).every(c => !c.current));
});

test('moveApp leaves the Dock and every other folder', () => {
  const app = { id: 'a', type: 'app', dock: true };
  const f = { id: 'f', type: 'folder', children: ['a', 'b'] };
  const g = { id: 'g', type: 'folder', children: ['c'] };
  moveApp([app, f, g], app, g);
  assert.equal(app.dock, false);
  assert.deepEqual(f.children, ['b']);
  assert.deepEqual(g.children, ['c', 'a']);
  moveApp([app, f, g], app, null);
  assert.deepEqual(g.children, ['c']);
});

test('moveTargets finds the live app and folder, and refuses one that is gone', () => {
  const live = [
    { id: 'a', type: 'app' },
    { id: 'f', type: 'folder', children: [] },
  ];
  const got = moveTargets(live, 'a', 'f');
  assert.equal(got.app, live[0]);
  assert.equal(got.folder, live[1]);
  assert.deepEqual(moveTargets(live, 'a', null), { app: live[0], folder: null });
  assert.equal(moveTargets(live, 'gone', 'f'), null);
  assert.equal(moveTargets(live, 'a', 'gone'), null);
});

test('toggleDocked refuses a full Dock and takes a docked app out of its folder', () => {
  const full = [1, 2, 3, 4].map(n => ({ id: `a${n}`, type: 'app', dock: true }));
  const extra = { id: 'x', type: 'app' };
  assert.equal(toggleDocked([...full, extra], extra, DOCK_MAX), false);
  assert.equal(extra.dock, undefined);
  const f = { id: 'f', type: 'folder', children: ['x'] };
  assert.equal(toggleDocked([extra, f], extra, DOCK_MAX), true);
  assert.equal(extra.dock, true);
  assert.deepEqual(f.children, []);
  assert.equal(toggleDocked([extra, f], extra, DOCK_MAX), true);
  assert.equal(extra.dock, false);
});

test('isDockBlocked never blocks an app already in the dock', () => {
  const items = [1, 2, 3, 4].map(n => ({ id: `a${n}`, type: 'app', dock: true }));
  assert.equal(isDockBlocked(items, items[0], DOCK_MAX), false);
});

test('isDockBlocked excludes the edited app from the count', () => {
  // four docked, one of them is the app being edited and is being un-docked
  const items = [1, 2, 3, 4].map(n => ({ id: `a${n}`, type: 'app', dock: true }));
  assert.equal(isDockBlocked(items, { id: 'a1', type: 'app', dock: false }, DOCK_MAX), false);
});

test('isDockBlocked only counts docked apps, not widgets or folders', () => {
  const items = [
    ...[1, 2, 3].map(n => ({ id: `a${n}`, type: 'app', dock: true })),
    { id: 'w1', type: 'widget', dock: true },
    { id: 'f1', type: 'folder', dock: true },
    { id: 'a9', type: 'app', dock: false },
  ];
  assert.equal(isDockBlocked(items, { id: 'new', type: 'app' }, DOCK_MAX), false);
});

test('isDockBlocked tolerates junk input', () => {
  assert.equal(isDockBlocked(null, null, DOCK_MAX), false);
  assert.equal(isDockBlocked([null, undefined, {}], { id: 'new' }, DOCK_MAX), false);
});

test('nextActiveIndex moves the active option and clamps at both ends', () => {
  assert.equal(nextActiveIndex('ArrowDown', 0, 3), 1);
  assert.equal(nextActiveIndex('ArrowUp', 2, 3), 1);
  assert.equal(nextActiveIndex('ArrowDown', 2, 3), 2, 'clamps, does not wrap');
  assert.equal(nextActiveIndex('ArrowUp', 0, 3), 0, 'clamps, does not wrap');
  assert.equal(nextActiveIndex('Home', 2, 3), 0);
  assert.equal(nextActiveIndex('End', 0, 3), 2);
});

test('nextActiveIndex ignores keys that do not move the active option', () => {
  for (const k of ['Enter', ' ', 'Escape', 'Tab', 'a']) {
    assert.equal(nextActiveIndex(k, 1, 3), null, k);
  }
});

test('nextActiveIndex handles an empty list', () => {
  assert.equal(nextActiveIndex('ArrowDown', -1, 0), null);
  assert.equal(nextActiveIndex('Home', -1, 0), null);
});

test('nextActiveIndex recovers from an out-of-range active index', () => {
  assert.equal(nextActiveIndex('ArrowDown', 99, 3), 2);
  assert.equal(nextActiveIndex('ArrowUp', -5, 3), 0);
});

test('groupBounds defaults to an open-ended list', () => {
  assert.deepEqual(groupBounds({}, 'medium'), { min: 0, max: 99 });
  assert.deepEqual(groupBounds({ min: 1, max: 5 }, 'medium'), { min: 1, max: 5 });
});

test('groupBounds applies maxBySize and falls back to max for unlisted sizes', () => {
  const f = { min: 1, max: 5, maxBySize: { small: 2 } };
  assert.deepEqual(groupBounds(f, 'small'), { min: 1, max: 2 });
  assert.deepEqual(groupBounds(f, 'medium'), { min: 1, max: 5 });
});

test('groupBounds pins both bounds from countBySize and outranks min/max', () => {
  const f = { min: 1, max: 9, maxBySize: { medium: 7 }, countBySize: { small: 1, medium: 3 } };
  assert.deepEqual(groupBounds(f, 'small'), { min: 1, max: 1 });
  assert.deepEqual(groupBounds(f, 'medium'), { min: 3, max: 3 });
});

test('groupBounds ignores countBySize for a size it does not name', () => {
  assert.deepEqual(groupBounds({ min: 1, max: 4, countBySize: { small: 1 } }, 'large'), { min: 1, max: 4 });
});

test('visibleFieldFlags hides a field whose controlling field is hidden', () => {
  /* network toggle off: mode is hidden, so provider and url (keyed on mode)
     must also be hidden even though mode still holds its default. */
  const fields = [
    { key: 'enabled' },
    { key: 'mode', showIf: { field: 'enabled', equals: true } },
    { key: 'provider', showIf: { field: 'mode', equals: 'speed' } },
    { key: 'url', showIf: { field: 'mode', equals: 'speed' } },
  ];
  const vals = { enabled: false, mode: 'speed', provider: 'myspeed', url: 'x' };
  assert.deepEqual(
    visibleFieldFlags(fields, k => vals[k]),
    [true, false, false, false],
  );
});

test('visibleFieldFlags shows the chain once the toggle is on', () => {
  const fields = [
    { key: 'enabled' },
    { key: 'mode', showIf: { field: 'enabled', equals: true } },
    { key: 'provider', showIf: { field: 'mode', equals: 'speed' } },
  ];
  const vals = { enabled: true, mode: 'speed', provider: 'myspeed' };
  assert.deepEqual(
    visibleFieldFlags(fields, k => vals[k]),
    [true, true, true],
  );
});

test('visibleFieldFlags does not leak a field across a hidden branch default', () => {
  /* provider holds a default but is itself hidden, so the field keyed on it
     must stay hidden too. */
  const fields = [
    { key: 'source' },
    { key: 'provider', default: 'scrutiny', showIf: { field: 'source', equals: 'disks' } },
    { key: 'scrutinyUrl', showIf: { field: 'provider', equals: 'scrutiny' } },
  ];
  const vals = { source: 'system', provider: 'scrutiny', scrutinyUrl: '' };
  assert.deepEqual(
    visibleFieldFlags(fields, k => vals[k]),
    [true, false, false],
  );
});

/* Two tiles of one widget type open the same form. Values must be carried per
   tile, not per type, or the second tile's form is filled from the first. */
test('typed values are carried within one editing session, never into the next', () => {
  const form = { getValues: () => ({}) };
  const opened = { form, type: 'system-summary', session: 4 };

  assert.equal(carriesTypedValues(opened, 'system-summary', 4), true, 'a re-render of the same open form');
  assert.equal(carriesTypedValues(opened, 'system-summary', 5), false, 'another widget of the same type');
  assert.equal(carriesTypedValues(opened, 'dns', 4), false, 'a different widget type');
  assert.equal(carriesTypedValues({ form: null, type: 'system-summary', session: 4 }, 'system-summary', 4), false);
  assert.equal(carriesTypedValues(null, 'system-summary', 4), false);
});

test('only the visible copy of a repeated key is saved', () => {
  /* The system summary declares its slot list once per source. Both are built,
     one is on screen, and the saved config must carry that one alone. */
  const fields = [
    { key: 'statProvider' },
    { key: 'slots', type: 'group', showIf: { field: 'statProvider', equals: 'system' } },
    { key: 'slots', type: 'group', showIf: { field: 'statProvider', equals: 'glances' } },
  ];
  const vals = { statProvider: 'glances' };
  const flags = visibleFieldFlags(fields, k => vals[k]);
  assert.deepEqual(flags, [true, false, true]);

  const saved = collectFieldValues([
    { field: fields[0], visible: true, kv: ['statProvider', 'glances'] },
    { field: fields[1], visible: false, kv: ['slots', [{ type: 'cpu', thermalZone: 0 }]] },
    { field: fields[2], visible: true, kv: ['slots', [{ type: 'temp', sensor: 'Core 0' }]] },
  ]);
  assert.deepEqual(saved.slots, [{ type: 'temp', sensor: 'Core 0' }]);
});

test('visibleFieldFlags evaluates a condition on a field outside the sibling set directly', () => {
  /* dep is not among the siblings (e.g. a parent-level key): fall back to the
     raw condition rather than treating it as hidden. */
  const fields = [{ key: 'a', showIf: { field: 'outside', equals: 'yes' } }];
  assert.deepEqual(
    visibleFieldFlags(fields, () => 'yes'),
    [true],
  );
  assert.deepEqual(
    visibleFieldFlags(fields, () => 'no'),
    [false],
  );
});

test('visibleFieldFlags shows unconditional fields and tolerates a cycle', () => {
  assert.deepEqual(
    visibleFieldFlags([{ key: 'x' }, { key: 'y' }], () => undefined),
    [true, true],
  );
  const cyc = [
    { key: 'a', showIf: { field: 'b', equals: 1 } },
    { key: 'b', showIf: { field: 'a', equals: 1 } },
  ];
  assert.doesNotThrow(() => visibleFieldFlags(cyc, () => 1));
});

/* ── clearsStoredSecret (P11-1) ───────────────────────────────────────────── */

/* Unticking Secret clears valueSet on the row. The server refuses to refill a
   non-secret row, so unticking means "clear it" on both sides, never
   "reveal it". */

test('unticking Secret on a stored credential clears it', () => {
  assert.equal(clearsStoredSecret({ value: '', valueSet: true, secret: true }, false), true);
});

test('ticking Secret on never clears anything', () => {
  assert.equal(clearsStoredSecret({ value: '', valueSet: true, secret: false }, true), false);
});

test('unticking a row the user has typed into leaves the typed value alone', () => {
  assert.equal(clearsStoredSecret({ value: 'typed', valueSet: false, secret: true }, false), false);
});

test('unticking an empty row with nothing stored is a no-op', () => {
  assert.equal(clearsStoredSecret({ value: '', valueSet: false, secret: true }, false), false);
});

test('clearsStoredSecret tolerates a missing row', () => {
  assert.equal(clearsStoredSecret(null, false), false);
  assert.equal(clearsStoredSecret(undefined, false), false);
});

/* ── authEnableBlocked (P2-2) ─────────────────────────────────────────────── */

/* Mirrors the server's refusal so the user is told before the save runs. Auth
   switched on with no password locks the install: every login is refused and
   everything else is gated. */

test('enabling auth with no password and none typed is blocked', () => {
  assert.equal(authEnableBlocked({ enabled: true, passwordSet: false, newPassword: '' }), true);
});

test('enabling auth is allowed when a password is already set', () => {
  assert.equal(authEnableBlocked({ enabled: true, passwordSet: true, newPassword: '' }), false);
});

test('enabling auth is allowed when a password is being set in the same save', () => {
  assert.equal(authEnableBlocked({ enabled: true, passwordSet: false, newPassword: 'correct-horse' }), false);
});

test('disabling auth is never blocked', () => {
  assert.equal(authEnableBlocked({ enabled: false, passwordSet: false, newPassword: '' }), false);
});

test('authEnableBlocked tolerates a missing password field', () => {
  assert.equal(authEnableBlocked({ enabled: true, passwordSet: false }), true);
});

/* ── widgetConfigMode (P6-1) ──────────────────────────────────────────────── */

/* A registry widget whose manifest is not loaded must not fall through to the
   custom iframe editor. The server withholds its stored config in that state,
   so empty fields would look like lost settings. */

test('a widget with a loaded manifest gets the registry form', () => {
  assert.equal(widgetConfigMode('books', { books: {} }), 'registry');
});

test('a custom iframe widget gets the custom form', () => {
  assert.equal(widgetConfigMode('custom', { books: {} }), 'custom');
});

test('a widget whose manifest is missing is unavailable, not custom', () => {
  assert.equal(widgetConfigMode('books', {}), 'unavailable');
  assert.equal(widgetConfigMode('no-such-widget', { books: {} }), 'unavailable');
});

test('widgetConfigMode tolerates a missing registry', () => {
  assert.equal(widgetConfigMode('books', null), 'unavailable');
  assert.equal(widgetConfigMode('custom', null), 'custom');
});

/* ── a stale stored section blanks the admin page ────────────────────────────
   show() hides every section that is not the requested one, so a request naming
   a section that no longer exists hides all of them. The stored name comes from
   localStorage and survives an upgrade, so a fallback must cover a stale value
   and not only a missing one. */

const SECTIONS = ['general', 'display', 'dashboard', 'about'];

test('a known section is used as asked', () => {
  for (const s of SECTIONS) assert.equal(resolveAdminSection(s, SECTIONS), s);
});

test('a section that no longer exists falls back rather than showing nothing', () => {
  assert.equal(resolveAdminSection('widgets', SECTIONS), 'general');
  assert.equal(resolveAdminSection('sec-pw', SECTIONS), 'general', 'a partial id is not a section either');
});

test('a missing stored value falls back', () => {
  for (const v of [null, undefined, '']) assert.equal(resolveAdminSection(v, SECTIONS), 'general');
});

test('junk falls back rather than throwing', () => {
  for (const v of [0, {}, [], true, 'general ']) {
    assert.doesNotThrow(() => resolveAdminSection(v, SECTIONS));
    assert.equal(resolveAdminSection(v, SECTIONS), 'general', `for ${JSON.stringify(v)}`);
  }
});

/* The fallback is the first section present, not a hard-coded name, so renaming
   or reordering the sections cannot reintroduce this. */
test('the fallback follows the sections that exist', () => {
  assert.equal(resolveAdminSection('nope', ['display', 'general']), 'display');
  assert.equal(resolveAdminSection('appearance', SECTIONS), 'display', 'an old #appearance link opens Display');
  assert.equal(resolveAdminSection('nope', ['solo']), 'solo');
});

test('the result is always one of the sections given', () => {
  for (const requested of ['general', 'gone', '', null, 'about']) {
    const got = resolveAdminSection(requested, SECTIONS);
    assert.ok(SECTIONS.includes(got), `${JSON.stringify(requested)} resolved to ${got}`);
  }
});

/* Only when the page genuinely has no sections, where show() has nothing to do
   and returns without touching anything. */
test('no sections at all resolves to null', () => {
  assert.equal(resolveAdminSection('general', []), null);
  assert.equal(resolveAdminSection('general', null), null);
  assert.equal(resolveAdminSection('general', [null, '']), null, 'empty entries do not count');
});

/* ── refused widgets ──────────────────────────────────────────────────────── */

/* A widget whose manifest is refused does not appear in the type list, which
   alone is indistinguishable from never having installed it. The picker and the
   config editor share these lines so they cannot word a refusal differently. */

const REFUSALS = [
  { name: 'weather', errors: ['viewField "veiw" is not a declared field'] },
  { name: 'books', errors: ['widget.json is not valid JSON', 'name must match the folder name'] },
];

test('every reason becomes a line, named for the picker', () => {
  assert.deepEqual(rejectionLines(REFUSALS), [
    'weather: viewField "veiw" is not a declared field',
    'books: widget.json is not valid JSON',
    'books: name must match the folder name',
  ]);
});

/* The editor is already showing one widget, so repeating its name reads as a
   stutter. */
test('the name is left off when the caller is showing one widget', () => {
  assert.deepEqual(rejectionLines([REFUSALS[0]], { withName: false }), ['viewField "veiw" is not a declared field']);
});

/* The list is JSON off the API. A malformed entry must not render as
   "undefined: undefined" in front of someone already debugging a manifest. */
test('an entry that is not a named widget with reasons is dropped', () => {
  assert.deepEqual(
    rejectionLines([
      null,
      { errors: ['no name'] },
      { name: '', errors: ['empty name'] },
      { name: 'x' },
      { name: 'y', errors: 'not an array' },
      { name: 'z', errors: [] },
      { name: 'ok', errors: ['', '   ', 42, 'a real reason'] },
    ]),
    ['ok: a real reason'],
  );
});

test('a missing or non-array list is no lines rather than a throw', () => {
  for (const v of [undefined, null, {}, 'nope', 0]) {
    assert.deepEqual(rejectionLines(v), [], `${JSON.stringify(v)} should give no lines`);
  }
});

/* ── needsCurrentPassword ─────────────────────────────────────────────────── */

test('the current password is asked for a change or a switch off while protection is on', () => {
  const on = { wasEnabled: true, passwordSet: true };
  assert.equal(needsCurrentPassword({ ...on, enabled: true, newPassword: 'a-new-one' }), true);
  assert.equal(needsCurrentPassword({ ...on, enabled: false, newPassword: '' }), true);
  assert.equal(needsCurrentPassword({ ...on, enabled: true, newPassword: '' }), false);
});

test('the current password is not asked while protection is off', () => {
  assert.equal(needsCurrentPassword({ wasEnabled: false, passwordSet: true, enabled: false, newPassword: '' }), false);
  assert.equal(needsCurrentPassword({ wasEnabled: false, passwordSet: false, enabled: true, newPassword: 'x' }), false);
  assert.equal(needsCurrentPassword({ wasEnabled: true, passwordSet: false, enabled: false, newPassword: '' }), false);
});

test('the setup code is asked for only when a first password is being set', () => {
  assert.equal(needsSetupCode({ passwordSet: false, enabled: true, newPassword: 'quiet otter lantern 42' }), true);
  assert.equal(needsSetupCode({ passwordSet: true, enabled: true, newPassword: 'quiet otter lantern 42' }), false);
  assert.equal(needsSetupCode({ passwordSet: false, enabled: false, newPassword: 'quiet otter lantern 42' }), false);
  assert.equal(needsSetupCode({ passwordSet: false, enabled: true, newPassword: '' }), false);
});

/* ── shouldWritePassword ──────────────────────────────────────────────────── */

/* Typing a password and switching protection off in the same save is a
   contradiction. Do not store it first: set-password rotates the session
   secret, so it signs every other device out and the same save then deletes the
   password again. */

test('a password typed while switching protection off is not written', () => {
  assert.equal(shouldWritePassword({ enabled: false, newPassword: 'correct-horse' }), false);
});

test('a password typed while switching protection on is written', () => {
  assert.equal(shouldWritePassword({ enabled: true, newPassword: 'correct-horse' }), true);
});

test('nothing is written when no password was typed', () => {
  assert.equal(shouldWritePassword({ enabled: true, newPassword: '' }), false);
  assert.equal(shouldWritePassword({ enabled: true, newPassword: undefined }), false);
  assert.equal(shouldWritePassword({ enabled: false, newPassword: '' }), false);
});

/* ── settingsSaveBlocker ──────────────────────────────────────────────────────
   Both rules are checked before the first write. Checking after the config has
   been sent saves the title, language, log level and Docker fields and then
   reports only the password problem. */

/* Written the way saveServer calls it, passing the strength result alongside
   the password. */
const blockerFor = v => {
  const { ok, refusalKey } = passwordMeter(v.newPassword || '');
  return settingsSaveBlocker({ ...v, strength: { ok, labelKey: refusalKey } });
};

test('nothing blocks a save that changes no security setting', () => {
  assert.equal(blockerFor({ enabled: false, passwordSet: false, newPassword: '' }), null);
});

test('enabling auth with no password to back it is blocked', () => {
  const b = blockerFor({ enabled: true, passwordSet: false, newPassword: '' });
  assert.equal(b.reason, BLOCK.NEEDS_PASSWORD);
});

test('a weak new password is blocked, and carries the label to say why', () => {
  const b = blockerFor({ enabled: true, passwordSet: false, newPassword: 'abc' });
  assert.equal(b.reason, BLOCK.WEAK_PASSWORD);
  assert.ok(b.labelKey, 'the message names the strength that was reached');
});

test('a strong new password does not block', () => {
  assert.equal(blockerFor({ enabled: true, passwordSet: false, newPassword: 'correct-horse-9!' }), null);
});

test('the missing-password rule is checked before the strength rule', () => {
  /* Both could fire on the same save. The first is the one worth reporting: it
     says the switch cannot go on at all, rather than that the box is too weak. */
  const b = blockerFor({ enabled: true, passwordSet: false, newPassword: '' });
  assert.equal(b.reason, BLOCK.NEEDS_PASSWORD);
});

test('a weak password typed while switching protection off never blocks', () => {
  /* It is not stored, so its strength is not a reason to refuse the save. */
  assert.equal(blockerFor({ enabled: false, passwordSet: true, newPassword: 'abc' }), null);
});

test('an already-stored password is not re-examined when nothing new is typed', () => {
  assert.equal(blockerFor({ enabled: true, passwordSet: true, newPassword: '' }), null);
});

/* ── clearsStoredPassword ─────────────────────────────────────────────────── */

test('switching protection off with a password stored has to be confirmed', () => {
  assert.equal(clearsStoredPassword({ enabled: false, wasEnabled: true, passwordSet: true }), true);
});

test('switching protection off with no password stored has nothing to lose', () => {
  assert.equal(clearsStoredPassword({ enabled: false, wasEnabled: true, passwordSet: false }), false);
});

test('leaving protection on never clears a password', () => {
  assert.equal(clearsStoredPassword({ enabled: true, wasEnabled: true, passwordSet: true }), false);
});

test('a save that leaves protection off asks nothing, even with a stale password stored', () => {
  assert.equal(clearsStoredPassword({ enabled: false, wasEnabled: false, passwordSet: true }), false);
});

/* ── recoversSession ──────────────────────────────────────────────────────── */

test('a 401 on an ordinary write is a session to recover', () => {
  assert.equal(recoversSession('/api/config', 401), true);
  assert.equal(recoversSession('/api/auth/toggle', 401), true);
});

test('the two sign-in requests are answers, not sessions to recover', () => {
  assert.equal(recoversSession('/api/auth/check', 401), false);
  assert.equal(recoversSession('/api/auth/login', 401), false);
});

test('a query string does not hide the path', () => {
  assert.equal(recoversSession('/api/auth/check?x=1', 401), false);
});

test('only a 401 means the session, not any other failure', () => {
  /* An upstream service answering 401 arrives as a 502 carrying that status in
     its detail, so a failing badge never raises a sign-in box. */
  for (const s of [200, 400, 403, 500, 502]) assert.equal(recoversSession('/api/config', s), false, String(s));
});

test('recoversSession tolerates a missing path', () => {
  assert.equal(recoversSession(undefined, 401), true);
  assert.equal(recoversSession(null, 200), false);
});

test('an error or a warning waits to be dismissed, in both phases', () => {
  assert.equal(toastHoldMs('err', 'Wallpaper failed: image too large (max 16 MB)', 'show'), null);
  assert.equal(toastHoldMs('err', 'x', 'release'), null);
  assert.equal(toastHoldMs('warn', 'Imported with a caveat', 'show'), null);
  assert.equal(toastHoldMs('warn', 'x', 'release'), null);
});

test('a confirmation still hides itself, and sooner once it has been read', () => {
  assert.equal(toastHoldMs('ok', 'Saved', 'show'), 3000);
  assert.equal(toastHoldMs('ok', 'x'.repeat(1000), 'show'), 15000);
  assert.equal(toastHoldMs('ok', 'x'.repeat(1000), 'release'), 1500);
});

test('toastMs holds a long message longer than a short one', () => {
  assert.equal(toastMs('Saved'), 3000);
  assert.equal(toastMs(''), 3000);
  assert.equal(toastMs('x'.repeat(100)), 6000);
  assert.equal(toastMs('x'.repeat(1000)), 15000);
  assert.equal(toastMs(undefined), 3000);
});

test('a host-only address is bare, with or without a scheme, port or query', () => {
  for (const u of [
    '10.0.0.5:8096',
    'http://10.0.0.5:8096',
    'https://sonarr.example.com',
    'http://qbit:8080/',
    '  10.0.0.5  ',
    'http://10.0.0.5:8096/?x=1',
  ]) {
    assert.equal(isBareHostUrl(u), true, u);
  }
});

test('an address carrying a path is not bare', () => {
  for (const u of [
    '10.0.0.5:8096/api/v2',
    'http://qbit:8080/api/v2/transfer/info',
    'https://sonarr.example.com/api/v3/health',
  ]) {
    assert.equal(isBareHostUrl(u), false, u);
  }
});

test('isBareHostUrl rejects what it cannot parse', () => {
  for (const u of ['', '   ', 'http://', undefined, null, 42]) assert.equal(isBareHostUrl(u), false, String(u));
});

test('a failed fetch of a bare address reports the missing API path', () => {
  const notFound = { code: 'upstream.status', vars: { status: 404 } };
  const redirected = { code: 'upstream.redirect', vars: { status: 302 } };
  for (const advice of [notFound, redirected]) {
    assert.equal(failureIsMissingApiPath('https://seerr.example.com', advice), true, advice.code);
    assert.equal(failureIsMissingApiPath('https://seerr.example.com/api/v1/request/count', advice), false);
  }
});

/* The hint is a guess from the address. A cause the service reported outranks
   it, or the user is sent to fix a path that was never the problem. */
test('a known cause is reported instead of the path hint', () => {
  const bare = 'https://seerr.example.com';
  for (const advice of [
    { code: 'blocked.private-address' },
    { code: 'blocked' },
    { code: 'network' },
    { code: 'timeout' },
    { code: 'network.tls-untrusted' },
    { code: 'invalid.retype' },
    { code: 'invalid' },
    { code: 'upstream.status', vars: { status: 401 } },
    { code: 'upstream.status', vars: { status: 500 } },
  ]) {
    assert.equal(failureIsMissingApiPath(bare, advice), false, JSON.stringify(advice));
  }
});

test('an expired session is reported as itself, whatever the address', () => {
  assert.equal(failureIsMissingApiPath('https://seerr.example.com', { sessionExpired: true }), false);
});

test('an unknown cause does not get the path hint', () => {
  assert.equal(failureIsMissingApiPath('https://seerr.example.com', { code: 'upstream.rate-limited' }), false);
  assert.equal(failureIsMissingApiPath('https://seerr.example.com', {}), false);
  assert.equal(failureIsMissingApiPath('https://seerr.example.com', null), false);
});

/* A service is written with spaces, hyphens, underscores or nothing between
   its parts, and the picker has to recognise its own result either way. */
test('sameIconName ignores case and every separator', () => {
  for (const typed of ['AdGuard Home', 'adguard_home', 'ADGUARD-HOME', 'adguardhome', ' adguard home ']) {
    assert.equal(sameIconName(typed, 'adguard-home'), true, typed);
  }
  assert.equal(sameIconName('Café', 'cafe'), true, 'accents are folded');
});

test('sameIconName does not match a different service', () => {
  assert.equal(sameIconName('plex', 'plexamp'), false);
  assert.equal(sameIconName('seerr', 'overseerr'), false);
});

/* Two empty names are not the same name, or an empty field would match the
   first result. */
test('sameIconName treats nothing as nothing', () => {
  assert.equal(sameIconName('', ''), false);
  assert.equal(sameIconName(null, undefined), false);
  assert.equal(sameIconName('---', '***'), false);
});

test('an empty string is a choice when an option carries it', () => {
  const opts = [
    { value: '', label: 'Default' },
    { value: 'no-referrer', label: 'no-referrer' },
  ];
  assert.deepEqual(singleChoice('', opts), ['']);
  assert.deepEqual(singleChoice('no-referrer', opts), ['no-referrer']);
});

test('an empty string or nothing is no choice otherwise', () => {
  const opts = [{ value: 'a' }, { group: 'Heading', value: '' }];
  assert.deepEqual(singleChoice('', opts), []);
  assert.deepEqual(singleChoice(null, opts), []);
  assert.deepEqual(singleChoice(undefined, opts), []);
  assert.deepEqual(singleChoice(3, [{ value: 3 }]), ['3']);
});

test('urlHasLogin spots a username or password before the host', () => {
  for (const u of ['http://admin:pw@adguard.lan/control/stats', 'https://key@opnsense.lan/api', 'user:pw@host/api']) {
    assert.equal(urlHasLogin(u), true, u);
  }
  for (const u of ['http://adguard.lan/control/stats', 'http://host/api?u=a@b', '', 'http://', undefined]) {
    assert.equal(urlHasLogin(u), false, String(u));
  }
});

test('widget fields naming an address, a user or an id take no capitals', () => {
  for (const key of [
    'url',
    'dnsUrl',
    'githubHref',
    'username',
    'backrestUser',
    'siteId',
    'pbsTokenId',
    'dnsNextdnsProfile',
  ]) {
    assert.equal(isPlainTextKey(key), true, key);
  }
  for (const key of ['name', 'label', 'customName', 'cityQuery', 'clockTimezone', 'storage', '', undefined]) {
    assert.equal(isPlainTextKey(key), false, String(key));
  }
});

test('a widget field marked plain takes no capitals whatever its key', () => {
  assert.equal(isPlainField({ key: 'primary', plain: true }), true);
  assert.equal(isPlainField({ key: 'primary' }), false);
  assert.equal(isPlainField({ key: 'primary', plain: 'yes' }), false);
  assert.equal(isPlainField({ key: 'url' }), true);
  assert.equal(isPlainField({ key: 'url', plain: false }), true);
  assert.equal(isPlainField(undefined), false);
});

/* The widget compares these names exactly. A capitalised one shows 0%. */
test('every System Summary disk name field is marked plain', () => {
  const manifest = JSON.parse(
    fs.readFileSync(new URL('../widgets/system-summary/widget.json', import.meta.url), 'utf8'),
  );
  const found = [];
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.key === 'primary' || node.key === 'secondary') found.push(node);
    Object.values(node).forEach(walk);
  };
  walk(manifest);
  assert.ok(found.length >= 12, `found only ${found.length} disk name fields`);
  for (const f of found) assert.equal(isPlainField(f), true, `${f.label} still capitalises`);
});
