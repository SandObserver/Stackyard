// @ts-check
import { folderChildren } from '/js/admin-logic.js?v=81fd47cf';
import { BADGE_DEFAULT, MAX_LABELS } from '/js/badge-logic.js?v=89dda50d';
import { generalKeysIn, SERVER, TOP } from '/js/settings-schema.js?v=a072bf46';

/* Keep this module free of the DOM. The DOM reads stay in doSave. */

export function cleanId(label, fallback = 'item') {
  return (
    String(label || '')
      .replace(/[^a-zA-Z0-9]/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 32)
      .replace(/^_|_$/g, '') || fallback
  );
}

export function randomSuffix() {
  const c = globalThis.crypto;
  if (c && typeof c.getRandomValues === 'function') {
    const buf = new Uint32Array(2);
    c.getRandomValues(buf);
    return buf[0].toString(36) + buf[1].toString(36);
  }
  return Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 8);
}

/** A new item id. Every lookup takes the first match, so a duplicate makes the
   second item unreachable by its own id.

   @param {string} label @param {string} fallback @param {Iterable<string>} [taken]
   @returns {string} */
export function newItemId(label, fallback = 'item', taken = []) {
  const stem = cleanId(label, fallback);
  const used = taken instanceof Set ? taken : new Set(taken);
  for (let attempt = 0; attempt < 50; attempt++) {
    const id = `${stem}_${Date.now().toString(36)}${randomSuffix()}`;
    if (!used.has(id)) return id;
  }
  let n = 2;
  while (used.has(`${stem}_${n}`)) n++;
  return `${stem}_${n}`;
}

/** @param {any[]} items @returns {any[]} */
export function snapshotItems(items) {
  return Array.isArray(items) ? structuredClone(items) : [];
}

/** Saves that undo the local change when it did not reach the server. Without
    this the list shows a dashboard the server does not have. `write` reports
    failure by resolving false; a throw is re-raised after the restore. A failed
    save with another one waiting leaves the list alone: the later write carries
    this change too. It hands its snapshot to that save, which restores it if it
    also fails.

    Every writer calls `landed` with the list the server took. A failed save
    restores that list, not its snapshot, when a write landed after the
    snapshot was taken: the snapshot lacks a change the server has, and the
    next save would delete it.

    @template T
    @param {{ write: (...args: any[]) => Promise<boolean|void>, restore: (snapshot: T) => void }} opts
    @returns {((snapshot: T, ...args: any[]) => Promise<boolean>) & { landed: (sent: T) => void }} */
export function revertingSaves({ write, restore }) {
  let waiting = 0;
  let landings = 0;
  /** @type {T | undefined} */
  let lastLanded;
  /** @type {{ seen: number, snapshot: T } | null} */
  let carried = null;
  const save = async (/** @type {T} */ snapshot, /** @type {any[]} */ ...args) => {
    const seen = landings;
    waiting++;
    let ok = false;
    try {
      ok = (await write(...args)) !== false;
    } finally {
      waiting--;
      const before = carried || { seen, snapshot };
      carried = null;
      if (!ok) {
        if (waiting > 0) carried = before;
        else restore(landings > before.seen ? /** @type {T} */ (lastLanded) : before.snapshot);
      }
    }
    return ok;
  };
  save.landed = (/** @type {T} */ sent) => {
    landings++;
    lastLanded = sent;
  };
  return save;
}

/** What a page holds once its import lands. A list change made while the
    import ran is not in `current`; dropping it lets its queued save send the
    list without it. A page whose list is stale takes the server list, or its
    next save deletes what another tab added, and a change queued on the stale
    list must be refused.

    @param {{ local: any[], saved: any[], current: any[], serverItems: string, newItems: any[] }} lists
    `saved` is the list this page last sent, `current` the list the import
    read, `serverItems` the server list this page last saw, as JSON.
    @returns {{ items: any[], saved: any[], stale: boolean }} */
export function afterImport({ local, saved, current, serverItems, newItems }) {
  if (JSON.stringify(current) !== serverItems) {
    return { items: [...current, ...newItems], saved: [...current, ...newItems], stale: true };
  }
  return { items: [...local, ...newItems], saved: [...saved, ...newItems], stale: false };
}

/** @param {unknown} a @param {unknown} b @returns {boolean} equal data, whatever the key order */
function sameData(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  return (
    ka.length === Object.keys(b).length &&
    ka.every(k => Object.hasOwn(b, k) && sameData(/** @type {any} */ (a)[k], /** @type {any} */ (b)[k]))
  );
}

/** What restoring `incoming` over `current` does to the item list. Compare
    against the server's export, not the editor's items: the editor keeps row
    shapes and secrets the export does not.
    @param {any[]} current @param {any[]} incoming
    @returns {{ added: number, updated: number, deleted: number }} */
export function importCounts(current, incoming) {
  const cur = new Map(current.map(i => [i?.id, i]));
  const inc = new Map(incoming.map(i => [i?.id, i]));
  let added = 0,
    updated = 0,
    deleted = 0;
  for (const [id, it] of inc) {
    if (!cur.has(id)) added++;
    else if (!sameData(cur.get(id), it)) updated++;
  }
  for (const id of cur.keys()) if (!inc.has(id)) deleted++;
  return { added, updated, deleted };
}

/** The settings a backup restores. The server owns `auth` and drops it from
    every write.
    @param {unknown} settings @returns {Record<string, unknown> | null} */
function restorableSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return null;
  const { auth: _auth, ...rest } = /** @type {Record<string, unknown>} */ (settings);
  return rest;
}

/** @param {any} file a backup @param {any} live the config as the server holds it
    @returns {boolean} whether restoring the file changes the settings */
export function restoresSettings(file, live) {
  const next = restorableSettings(file?.settings);
  if (!next) return false;
  const background = /** @type {any} */ (next.background);
  if (background && typeof background === 'object' && 'apiKeySet' in background) {
    const { apiKeySet: _marker, ...rest } = background;
    next.background = rest;
  }
  const now = restorableSettings(live?.settings) || {};
  /* The server keeps the stored host list when a write leaves it out. */
  const server = /** @type {any} */ (next.server);
  const kept = /** @type {any} */ (now.server)?.allowedHosts;
  if (server?.allowedHosts === undefined && kept !== undefined) next.server = { ...server, allowedHosts: kept };
  return !sameData(next, now);
}

/* Early versions could drop any item on a folder. The server refuses those. */
function withoutBadFolderChildren(items) {
  if (!Array.isArray(items)) return items;
  const apps = new Set(items.filter(i => i?.type === 'app').map(i => i.id));
  return items.map(i => (i?.type === 'folder' ? { ...i, children: folderChildren(i).filter(id => apps.has(id)) } : i));
}

/** The config write that restores a backup over `live`. It carries the file's
    schema version so the server migrates what an older release wrote.
    @param {any} file @param {any} live
    @param {boolean} [keepBackground] the file names an uploaded wallpaper this install does not hold
    @returns {any} */
export function restoreBody(file, live, keepBackground = false) {
  const settings = restorableSettings(file?.settings);
  if (settings && keepBackground) {
    if (live?.settings?.background) settings.background = live.settings.background;
    else delete settings.background;
  }
  return {
    _rev: live?._rev,
    _schemaVersion: file?._schemaVersion,
    _schemaMinor: file?._schemaMinor,
    items: withoutBadFolderChildren(file?.items),
    settings: settings || live?.settings,
  };
}

export const GENERAL_SERVER_FIELDS = generalKeysIn(SERVER);
export const GENERAL_TOP_FIELDS = generalKeysIn(TOP);

/** The General values as the server holds them, one entry per field.
    @param {any} settings @returns {Record<string, unknown>} */
export function generalServerFields(settings) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const k of GENERAL_SERVER_FIELDS) out[k] = settings?.server?.[k];
  for (const k of GENERAL_TOP_FIELDS) out[k] = settings?.[k];
  return out;
}

/** Copies only `changed` from the form into `settings`.
    @param {any} settings @param {string[]} changed @param {Record<string, unknown>} form */
export function applyGeneralFields(settings, changed, form) {
  const server = { ...settings.server };
  for (const k of changed) {
    if (GENERAL_TOP_FIELDS.includes(k)) settings[k] = form[k];
    else server[k] = form[k];
  }
  settings.server = server;
}

/** Which fields a section may write. The form and the server can hold a value
    in different shapes, so each side is compared only with its own earlier copy.

    @param {{ formBase: Record<string, unknown>, form: Record<string, unknown>,
              serverBase: Record<string, unknown>, server: Record<string, unknown> }} args
    @returns {{ changed: string[], conflicts: string[] }} */
export function planFieldSave({ formBase, form, serverBase, server }) {
  const changed = Object.keys(form).filter(k => !sameData(form[k], formBase[k]));
  return { changed, conflicts: changed.filter(k => !sameData(server[k], serverBase[k])) };
}

/** `base` with `keys` moved to the values in `server`.
    @param {Record<string, unknown>} base @param {Iterable<string>} keys
    @param {Record<string, unknown>} server */
export function advancedBase(base, keys, server) {
  const next = { ...base };
  for (const k of keys) next[k] = server[k];
  return next;
}

/** @typedef {'always'|'desktop'|'phone'|'never'} LabelsMode */

/** @param {any} showLabels the saved setting @returns {LabelsMode} */
export function labelsMode(showLabels) {
  const desktop = showLabels?.desktop !== false;
  const phone = showLabels?.ios === true;
  if (desktop) return phone ? 'always' : 'desktop';
  return phone ? 'phone' : 'never';
}

/** @param {string} mode @returns {{ desktop: boolean, ios: boolean }} */
export function labelsFromMode(mode) {
  return { desktop: mode === 'always' || mode === 'desktop', ios: mode === 'always' || mode === 'phone' };
}

/** Run writes one at a time, in the order asked. A write asked for while
    another runs waits for it instead of being dropped.

    @returns {{ run: <R>(write: () => Promise<R>) => Promise<R> }} */
export function serialWrites() {
  /** @type {Promise<unknown>} */
  let tail = Promise.resolve();
  return {
    run(write) {
      const p = tail.then(write);
      tail = p.catch(() => {});
      return p;
    },
  };
}

/** Every admin write that posts /api/config or bumps its revision runs here,
    and reads the config inside its turn. Two writes that overlap read the same
    revision, and the server refuses the second as stale. */
export const configWrites = serialWrites();

/** Put `item` where the item with `id` currently is, or append it. Match by id,
    never by position: a position goes stale as soon as items move, and writing
    past the end grows the array with holes that JSON turns into nulls.

    @param {any[]} items @param {string|null} id @param {any} item
    @returns {{ items: any[], replaced: boolean }} */
export function upsertItem(items, id, item) {
  const list = Array.isArray(items) ? items : [];
  const at = id == null ? -1 : list.findIndex(i => i && i.id === id);
  if (at !== -1) list[at] = item;
  else list.push(item);
  return { items: list, replaced: at !== -1 };
}

/** Put an edited item into the list. A folder takes its apps out of every other
    folder. `before` is the list as it was before any of that, for the undo.

    @param {any[]} items @param {string|null} id @param {any} item
    @returns {{ before: any[], replaced: boolean }} */
export function applyEdit(items, id, item) {
  const before = snapshotItems(items);
  if (item?.type === 'folder') claimFolderChildren(items, item.id, item.children);
  return { before, replaced: upsertItem(items, id, item).replaced };
}

/** @param {any[]} items @param {string} id @returns {boolean} whether the item was removed */
export function removeItem(items, id) {
  const at = items.findIndex(i => i && i.id === id);
  if (at === -1) return false;
  for (const f of items) if (f?.type === 'folder') f.children = folderChildren(f).filter(c => c !== id);
  items.splice(at, 1);
  return true;
}

/** Remove `childIds` from every folder except `folderId`. An app belongs to one
    folder, or the dashboard renders it twice.

    @param {any[]} items @param {string|null|undefined} folderId
    @param {Iterable<string>} childIds @returns {any[]} */
export function claimFolderChildren(items, folderId, childIds) {
  const list = Array.isArray(items) ? items : [];
  const claimed = new Set(childIds || []);
  if (!claimed.size) return list;
  for (const it of list) {
    if (!it || it.type !== 'folder' || it.id === folderId) continue;
    it.children = folderChildren(it).filter(id => !claimed.has(id));
  }
  return list;
}

/** A widget whose type has no manifest. Its form cannot edit the settings, so
    only the name and the size change.
    @param {any} orig @param {string} label @param {string} size @returns {any} */
export function keptWidget(orig, label, size) {
  return { ...orig, label, widgetSize: size };
}

/** One stored Live Activity label. Array order is priority order.

    @param {string} path @param {any} [style]
    @returns {{ path: string, name?: string, unit?: string, color?: string, min?: number }} */
function buildActivityLabel(path, style) {
  const min = Math.floor(Number(style?.min));
  return {
    path,
    name: style?.name?.trim() || undefined,
    unit: style?.unit?.trim() || undefined,
    color: style?.color && style.color !== BADGE_DEFAULT ? style.color : undefined,
    min: Number.isFinite(min) && min > 1 ? min : undefined,
  };
}

/** @param {any} act a stored activity block @returns {boolean} */
export function activityHasAuth(act) {
  return !!(act?.params?.length || act?.headers?.length || act?.login?.username);
}

/* Send nothing with the switch off. The server keeps a stored secret for every
   row or login it receives. */
/** @param {{ authEn?: boolean, actParams?: any[], actHeaders?: any[], actLogin?: { username?: string, password?: string } }} v */
export function activityAuth(v) {
  if (!v.authEn) return { params: undefined, headers: undefined, login: undefined };
  return {
    params: v.actParams?.length ? v.actParams : undefined,
    headers: v.actHeaders?.length ? v.actHeaders : undefined,
    login: v.actLogin?.username
      ? { username: v.actLogin.username, password: v.actLogin.password || undefined }
      : undefined,
  };
}

export const POLL_MIN = 10;
export const POLL_MAX = 3600;

/** @param {unknown} value the typed poll interval
    @returns {number|null} whole seconds from POLL_MIN to POLL_MAX, or null */
export function pollSeconds(value) {
  const typed = typeof value === 'string' ? value.trim() : value;
  if (typed === '' || typed == null) return null;
  const n = Number(typed);
  return Number.isInteger(n) && n >= POLL_MIN && n <= POLL_MAX ? n : null;
}

/** @param {unknown} value @returns {number} */
function keptPoll(value) {
  const n = Number.parseInt(String(value ?? '') || '30', 10);
  return Number.isNaN(n) ? 30 : Math.min(POLL_MAX, Math.max(POLL_MIN, n));
}

/** @param {any} v @param {any} [orig] @param {Iterable<string>} [takenIds] */
export function buildAppItem(v, orig, takenIds = []) {
  /* A key, not a sentence. This module stays free of imports. */
  if (!v.label) return { errorKey: 'toast.nameRequired' };
  if (!v.href) return { errorKey: 'toast.urlRequired' };
  const poll = pollSeconds(v.actInt);
  if (v.actEn && poll == null) return { errorKey: 'toast.pollRange' };
  if (v.hcEn && !v.hcCon && !v.hcPing && !v.hcPve) return { errorKey: 'app.hcTargetRequired' };
  const DEFCOL = '#0289ff';
  /* One badges any count above zero, which is the default, so it is not stored. */
  const custMin = Number.isFinite(v.custMin) && v.custMin > 1 ? Math.floor(v.custMin) : undefined;
  const customObj =
    (v.actColor && v.actColor !== DEFCOL) || v.custUnit || custMin
      ? {
          color: v.actColor && v.actColor !== DEFCOL ? v.actColor : undefined,
          unit: v.custUnit || undefined,
          min: custMin,
        }
      : undefined;
  const staticBadgeObj =
    v.staticEn && v.staticLabel
      ? { enabled: true, label: v.staticLabel.slice(0, 10), color: v.staticColor || 'blue' }
      : undefined;
  const spaths = v.spaths || [];
  const combine = spaths.length >= 2 && !!v.actCombine;
  const labels = spaths.length
    ? spaths.slice(0, MAX_LABELS).map(p => buildActivityLabel(p, v.slabels?.[p]))
    : undefined;
  const first = combine ? buildActivityLabel('', v.slabels?.[spaths[0]]) : null;
  const combinedCustom =
    first && (first.color || first.unit || first.min)
      ? { color: first.color, unit: first.unit, min: first.min }
      : undefined;
  return {
    item: {
      id: orig?.id || newItemId(v.label, 'app', takenIds),
      type: 'app',
      label: v.label,
      href: v.href,
      iconUrl: v.iconUrl,
      color: v.scol || 'auto',
      dock: v.dock || false,
      skipTlsVerify: v.skipTlsVerify || undefined,
      monitoring: {
        healthcheck: {
          enabled: !!v.hcEn,
          container: v.hcCon,
          pingUrl: v.hcPing,
          proxmoxGuest: v.hcPve || undefined,
        },
        activity: {
          enabled: v.actEn && !!v.actUrl,
          url: v.actUrl,
          ...activityAuth(v),
          extract: spaths.length === 1 ? spaths[0] : spaths.length > 1 ? spaths.map(p => ({ path: p })) : undefined,
          labels: combine ? undefined : labels,
          combine: combine || undefined,
          interval: v.actEn ? poll : keptPoll(v.actInt),
          custom: combinedCustom || customObj,
        },
        staticBadge: staticBadgeObj,
      },
    },
  };
}
