import { folderChildren } from '/js/admin-logic.js?v=81fd47cf';

/* Only apps may live inside a folder. Widgets and folders stay at the top
   level. */

export function canJoinFolder(type) {
  return type === 'app';
}

/* Share of a folder row's height at each edge that places the dragged row next
   to the folder instead of inside it. */
const FOLDER_EDGE = 0.25;

/** Which part of a folder row the pointer is over.
    @param {number} y pointer position
    @param {{ top: number, height: number }} rect the row's box
    @returns {'above' | 'into' | 'below'} */
export function folderRowZone(y, rect) {
  const edge = rect.height * FOLDER_EDGE;
  if (y < rect.top + edge) return 'above';
  if (y > rect.top + rect.height - edge) return 'below';
  return 'into';
}

const LIFT_SLOP = 8;

/** @param {number} dx @param {number} dy @returns {boolean} */
export function pastLiftSlop(dx, dy) {
  return Math.hypot(dx, dy) >= LIFT_SLOP;
}

const EDGE_ZONE = 72;
const EDGE_MIN_PX_PER_MS = 0.15;
const EDGE_MAX_PX_PER_MS = 1.2;

/** The scroll speed for a drag held near an edge. Negative scrolls up. Deeper
    into the zone is faster.
    @param {number} y pointer position @param {number} top @param {number} bottom
    @returns {number} px per ms, 0 outside the zones */
export function edgeScrollSpeed(y, top, bottom) {
  const above = top + EDGE_ZONE - y;
  const below = y - (bottom - EDGE_ZONE);
  if (above <= 0 && below <= 0) return 0;
  const up = above >= below;
  const depth = Math.min(1, (up ? above : below) / EDGE_ZONE);
  const speed = EDGE_MIN_PX_PER_MS + (EDGE_MAX_PX_PER_MS - EDGE_MIN_PX_PER_MS) * depth;
  return up ? -speed : speed;
}

/** The list group a top-level row is drawn in.
    @param {any} item @returns {'dock' | 'home'} */
export function listGroup(item) {
  return item?.type === 'app' && item.dock ? 'dock' : 'home';
}

/** Whether the dragged item may land in a group. Only apps join the dock, and
    only while it has room.
    @param {any[]} items @param {any} src @param {'dock' | 'home'} group @param {number} max
    @returns {boolean} */
export function canDropInGroup(items, src, group, max) {
  if (group !== 'dock') return true;
  if (src?.type !== 'app') return false;
  if (src.dock) return true;
  return items.filter(i => listGroup(i) === 'dock').length < max;
}

export function dropTargetKind({ srcType, targetIsFolder = false, indent = false }) {
  if (canJoinFolder(srcType) && (targetIsFolder || indent)) return 'into-folder';
  return 'reorder';
}

/* An app belongs to one folder, or the dashboard draws it twice. */
function leaveFolders(items, id) {
  for (const f of items) if (f.type === 'folder') f.children = folderChildren(f).filter(c => c !== id);
}

/* Applies a drag move in place. `d` describes the dragged row and the target:
     srcId, srcFolderId       the dragged row, and its folder or null
     targetId, targetFolderId the row dropped on, and its folder
     targetIsFolder, indent   the target is a folder, or sits inside one
     childIdx                 the target's index within its folder
     dropAbove                insert before rather than after (reorder only)
     targetGroup, dockMax     the group dropped in, and the dock's size
   The child object stays in `items` throughout. Folders reference it by id.
   With no targetId the item goes to the end of the group. */
export function applyDrop(items, d) {
  const src = items.find(i => i.id === d.srcId);
  if (!src || d.srcId === d.targetId) return false;
  if (d.targetGroup && !canDropInGroup(items, src, d.targetGroup, d.dockMax ?? Infinity)) return false;
  if (d.targetGroup && src.type === 'app') src.dock = d.targetGroup === 'dock';

  if (d.srcFolderId) {
    const sf = items.find(i => i.id === d.srcFolderId);
    if (sf) sf.children = folderChildren(sf).filter(id => id !== src.id);
  } else {
    const si = items.indexOf(src);
    if (si >= 0) items.splice(si, 1);
  }

  const kind = dropTargetKind({ srcType: src.type, targetIsFolder: !!d.targetIsFolder, indent: !!d.indent });

  if (kind === 'into-folder' && d.indent) {
    const tf = items.find(i => i.id === d.targetFolderId);
    if (!tf) {
      if (!items.includes(src)) items.push(src);
      return true;
    }
    leaveFolders(items, src.id);
    if (!items.find(i => i.id === src.id)) items.push(src);
    tf.children.splice(d.childIdx, 0, src.id);
  } else if (kind === 'into-folder') {
    if (!items.find(i => i.id === src.id)) items.push(src);
    const tf = items.find(i => i.id === d.targetId);
    if (tf) {
      leaveFolders(items, src.id);
      tf.children.push(src.id);
    }
  } else {
    leaveFolders(items, src.id);
    if (!items.find(i => i.id === src.id)) items.push(src);
    const si2 = items.indexOf(src);
    if (si2 >= 0) items.splice(si2, 1);
    const anchor = d.indent ? items.find(i => i.id === d.targetFolderId) : items.find(i => i.id === d.targetId);
    let ti = items.indexOf(anchor);
    if (ti < 0) ti = items.length;
    items.splice(Math.max(0, d.dropAbove ? ti : ti + 1), 0, src);
  }
  return true;
}
