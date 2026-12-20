import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./js-root-hooks.mjs', import.meta.url);

const {
  canJoinFolder,
  canDropInGroup,
  dropTargetKind,
  edgeScrollSpeed,
  applyDrop,
  folderRowZone,
  listGroup,
  pastLiftSlop,
} = await import('../js/admin-drag-logic.js');

/* a, b, w top level; f is a folder holding c. */
const model = () => [
  { id: 'a', type: 'app' },
  { id: 'b', type: 'app' },
  { id: 'f', type: 'folder', children: ['c'] },
  { id: 'c', type: 'app' },
  { id: 'w', type: 'widget' },
];
const order = items => items.map(i => i.id);
const folder = (items, id) => items.find(i => i.id === id).children;

test('only apps may join a folder', () => {
  assert.equal(canJoinFolder('app'), true);
  assert.equal(canJoinFolder('widget'), false);
  assert.equal(canJoinFolder('folder'), false);
});

test('an app dropped on a folder row goes into the folder', () => {
  assert.equal(dropTargetKind({ srcType: 'app', targetIsFolder: true }), 'into-folder');
});

test('an app dropped on a row inside a folder goes into that folder', () => {
  assert.equal(dropTargetKind({ srcType: 'app', indent: true }), 'into-folder');
});

test('a widget or folder never enters a folder, it reorders', () => {
  assert.equal(dropTargetKind({ srcType: 'widget', targetIsFolder: true }), 'reorder');
  assert.equal(dropTargetKind({ srcType: 'widget', indent: true }), 'reorder');
  assert.equal(dropTargetKind({ srcType: 'folder', targetIsFolder: true }), 'reorder');
});

test('an app dropped on a top-level non-folder row reorders', () => {
  assert.equal(dropTargetKind({ srcType: 'app', targetIsFolder: false, indent: false }), 'reorder');
});

test('reorder moves a top-level item below the target', () => {
  const items = model();
  assert.equal(
    applyDrop(items, {
      srcId: 'a',
      srcFolderId: null,
      targetId: 'b',
      targetFolderId: null,
      targetIsFolder: false,
      indent: false,
      childIdx: null,
      dropAbove: false,
    }),
    true,
  );
  assert.deepEqual(order(items), ['b', 'a', 'f', 'c', 'w']);
});

test('reorder respects dropAbove', () => {
  const items = model();
  applyDrop(items, {
    srcId: 'w',
    srcFolderId: null,
    targetId: 'a',
    targetFolderId: null,
    targetIsFolder: false,
    indent: false,
    childIdx: null,
    dropAbove: true,
  });
  assert.deepEqual(order(items), ['w', 'a', 'b', 'f', 'c']);
});

test('an app dropped on a folder row joins that folder', () => {
  const items = model();
  applyDrop(items, {
    srcId: 'a',
    srcFolderId: null,
    targetId: 'f',
    targetFolderId: null,
    targetIsFolder: true,
    indent: false,
    childIdx: null,
    dropAbove: false,
  });
  assert.deepEqual(folder(items, 'f'), ['c', 'a']);
});

test('an app dropped on a child row inserts at that index', () => {
  const items = model();
  applyDrop(items, {
    srcId: 'a',
    srcFolderId: null,
    targetId: 'c',
    targetFolderId: 'f',
    targetIsFolder: false,
    indent: true,
    childIdx: 0,
    dropAbove: false,
  });
  assert.deepEqual(folder(items, 'f'), ['a', 'c']);
});

test('a child dragged onto a top-level row leaves its folder', () => {
  const items = model();
  applyDrop(items, {
    srcId: 'c',
    srcFolderId: 'f',
    targetId: 'b',
    targetFolderId: null,
    targetIsFolder: false,
    indent: false,
    childIdx: null,
    dropAbove: false,
  });
  assert.deepEqual(folder(items, 'f'), []);
  assert.deepEqual(order(items), ['a', 'b', 'c', 'f', 'w']);
});

test('a child dropped into a folder that is gone stays listed once', () => {
  const items = model();
  applyDrop(items, {
    srcId: 'c',
    srcFolderId: 'f',
    targetId: 'x',
    targetFolderId: 'gone',
    targetIsFolder: false,
    indent: true,
    childIdx: 0,
    dropAbove: false,
  });
  assert.deepEqual(folder(items, 'f'), []);
  assert.deepEqual(order(items), ['a', 'b', 'f', 'c', 'w']);
});

test('a child moves from one folder to another', () => {
  const items = [
    { id: 'a', type: 'app' },
    { id: 'f', type: 'folder', children: ['c'] },
    { id: 'c', type: 'app' },
    { id: 'g', type: 'folder', children: ['d'] },
    { id: 'd', type: 'app' },
  ];
  applyDrop(items, {
    srcId: 'c',
    srcFolderId: 'f',
    targetId: 'g',
    targetFolderId: null,
    targetIsFolder: true,
    indent: false,
    childIdx: null,
    dropAbove: false,
  });
  assert.deepEqual(folder(items, 'f'), []);
  assert.deepEqual(folder(items, 'g'), ['d', 'c']);
});

test('a widget dropped on a folder row reorders, it does not join', () => {
  const items = model();
  applyDrop(items, {
    srcId: 'w',
    srcFolderId: null,
    targetId: 'f',
    targetFolderId: null,
    targetIsFolder: true,
    indent: false,
    childIdx: null,
    dropAbove: false,
  });
  assert.deepEqual(folder(items, 'f'), ['c']);
  assert.deepEqual(order(items), ['a', 'b', 'f', 'w', 'c']);
});

test('dropping an item on itself changes nothing', () => {
  const items = model();
  assert.equal(
    applyDrop(items, {
      srcId: 'a',
      srcFolderId: null,
      targetId: 'a',
      targetFolderId: null,
      targetIsFolder: false,
      indent: false,
      childIdx: null,
      dropAbove: false,
    }),
    false,
  );
  assert.deepEqual(order(items), ['a', 'b', 'f', 'c', 'w']);
});

const rect = { top: 100, height: 40 };

test('the edges of a folder row place a row next to it', () => {
  assert.equal(folderRowZone(101, rect), 'above');
  assert.equal(folderRowZone(139, rect), 'below');
});

test('the middle of a folder row still drops into the folder', () => {
  for (const y of [111, 120, 129]) assert.equal(folderRowZone(y, rect), 'into');
});

test('a drop on a folder edge reorders instead of joining the folder', () => {
  const items = model();
  applyDrop(items, {
    srcId: 'a',
    srcFolderId: null,
    targetId: 'f',
    targetFolderId: null,
    targetIsFolder: false,
    indent: false,
    childIdx: null,
    dropAbove: true,
  });
  assert.deepEqual(folder(items, 'f'), ['c']);
  assert.deepEqual(order(items), ['b', 'a', 'f', 'c', 'w']);
});

/* d1, d2 docked; a, w and folder f (holding c) on the home screen. */
const dockModel = () => [
  { id: 'd1', type: 'app', dock: true },
  { id: 'a', type: 'app' },
  { id: 'd2', type: 'app', dock: true },
  { id: 'f', type: 'folder', children: ['c'] },
  { id: 'c', type: 'app' },
  { id: 'w', type: 'widget' },
];
const dockOrder = items => items.filter(i => i.dock).map(i => i.id);
const drop = (items, d) =>
  applyDrop(items, { srcFolderId: null, targetFolderId: null, indent: false, childIdx: null, dockMax: 4, ...d });

test('only a docked app is drawn in the dock group', () => {
  assert.equal(listGroup({ type: 'app', dock: true }), 'dock');
  assert.equal(listGroup({ type: 'app' }), 'home');
  assert.equal(listGroup({ type: 'widget', dock: true }), 'home');
  assert.equal(listGroup(undefined), 'home');
});

test('the dock takes apps only, and only while it has room', () => {
  const items = dockModel();
  const a = items[1];
  assert.equal(canDropInGroup(items, a, 'dock', 4), true);
  assert.equal(canDropInGroup(items, a, 'dock', 2), false);
  assert.equal(canDropInGroup(items, items[0], 'dock', 2), true);
  assert.equal(canDropInGroup(items, items[5], 'dock', 4), false);
  assert.equal(canDropInGroup(items, items[3], 'dock', 4), false);
  assert.equal(canDropInGroup(items, items[5], 'home', 0), true);
});

test('dropping an app on a dock row docks it at that place', () => {
  const items = dockModel();
  assert.equal(drop(items, { srcId: 'a', targetId: 'd2', dropAbove: true, targetGroup: 'dock' }), true);
  assert.equal(items.find(i => i.id === 'a').dock, true);
  assert.deepEqual(dockOrder(items), ['d1', 'a', 'd2']);
});

test('dropping a docked app on a home row undocks it', () => {
  const items = dockModel();
  assert.equal(drop(items, { srcId: 'd1', targetId: 'w', dropAbove: false, targetGroup: 'home' }), true);
  assert.equal(items.find(i => i.id === 'd1').dock, false);
  assert.deepEqual(order(items).slice(-1), ['d1']);
  assert.deepEqual(dockOrder(items), ['d2']);
});

test('reordering inside the dock keeps every app docked', () => {
  const items = dockModel();
  drop(items, { srcId: 'd2', targetId: 'd1', dropAbove: true, targetGroup: 'dock' });
  assert.deepEqual(dockOrder(items), ['d2', 'd1']);
});

test('a full dock refuses a new app and leaves the list as it was', () => {
  const items = dockModel();
  const before = JSON.stringify(items);
  assert.equal(drop(items, { srcId: 'a', targetId: 'd1', dropAbove: true, targetGroup: 'dock', dockMax: 2 }), false);
  assert.equal(JSON.stringify(items), before);
});

test('a widget or folder dropped on the dock is refused', () => {
  for (const srcId of ['w', 'f']) {
    const items = dockModel();
    const before = JSON.stringify(items);
    assert.equal(drop(items, { srcId, targetId: 'd1', dropAbove: true, targetGroup: 'dock' }), false);
    assert.equal(JSON.stringify(items), before);
  }
});

test('the empty dock target docks the app at the end of the dock', () => {
  const items = dockModel();
  assert.equal(drop(items, { srcId: 'a', targetId: null, targetGroup: 'dock' }), true);
  assert.deepEqual(dockOrder(items), ['d1', 'd2', 'a']);
});

test('an app dragged from a folder into the dock leaves the folder', () => {
  const items = dockModel();
  assert.equal(
    drop(items, { srcId: 'c', srcFolderId: 'f', targetId: 'd1', dropAbove: false, targetGroup: 'dock' }),
    true,
  );
  assert.deepEqual(folder(items, 'f'), []);
  assert.deepEqual(dockOrder(items), ['d1', 'c', 'd2']);
});

test('a docked app dropped into a folder undocks and joins it', () => {
  const items = dockModel();
  assert.equal(
    drop(items, { srcId: 'd1', targetId: 'f', targetIsFolder: true, dropAbove: false, targetGroup: 'home' }),
    true,
  );
  assert.equal(items.find(i => i.id === 'd1').dock, false);
  assert.deepEqual(folder(items, 'f'), ['c', 'd1']);
});

test('a docked app still listed in a folder leaves it when dropped into another folder', () => {
  const twoFolders = () => [
    { id: 'x', type: 'app', dock: true },
    { id: 'f1', type: 'folder', children: ['x'] },
    { id: 'f2', type: 'folder', children: ['y'] },
    { id: 'y', type: 'app' },
  ];
  let items = twoFolders();
  assert.equal(drop(items, { srcId: 'x', targetId: 'f2', targetIsFolder: true, targetGroup: 'home' }), true);
  assert.deepEqual(folder(items, 'f1'), []);
  assert.deepEqual(folder(items, 'f2'), ['y', 'x']);
  items = twoFolders();
  assert.equal(
    drop(items, { srcId: 'x', targetId: 'y', targetFolderId: 'f2', indent: true, childIdx: 0, targetGroup: 'home' }),
    true,
  );
  assert.deepEqual(folder(items, 'f1'), []);
  assert.deepEqual(folder(items, 'f2'), ['x', 'y']);
});

test('a touch lifts the row only after it travels 8px', () => {
  assert.equal(pastLiftSlop(0, 0), false);
  assert.equal(pastLiftSlop(5, 5), false);
  assert.equal(pastLiftSlop(0, 8), true);
  assert.equal(pastLiftSlop(-6, -6), true);
});

test('edge scrolling ramps with depth and stops outside the zones', () => {
  assert.equal(edgeScrollSpeed(400, 0, 800), 0);
  assert.equal(edgeScrollSpeed(0, 0, 800), -1.2);
  assert.equal(edgeScrollSpeed(800, 0, 800), 1.2);
  assert.ok(Math.abs(edgeScrollSpeed(70, 0, 800)) < Math.abs(edgeScrollSpeed(10, 0, 800)));
  assert.ok(edgeScrollSpeed(760, 0, 800) > 0);
  assert.equal(edgeScrollSpeed(900, 0, 800), 1.2, 'a finger past the edge stays at full speed');
});

test('a drop into a folder whose stored children is not a list does not throw', () => {
  for (const children of ['c', {}, 5]) {
    const items = model();
    items[2].children = children;
    assert.equal(
      applyDrop(items, { srcId: 'a', srcFolderId: null, targetId: 'f', targetIsFolder: true, indent: false }),
      true,
    );
    assert.deepEqual(folder(items, 'f'), ['a']);
  }
});
