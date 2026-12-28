// @ts-check
/* Keep this module free of the DOM and of imports. */

/** @param {{ q: string, type: string }} filter @returns {boolean} */
export function filterActive(filter) {
  return !!(filter.q || filter.type !== 'all');
}

/** @param {any} item @param {{ q: string, type: string }} filter @returns {boolean} */
export function itemMatchesFilter(item, filter) {
  if (filter.type !== 'all' && item.type !== filter.type) return false;
  if (!filter.q) return true;
  const hay = ((item.label || '') + ' ' + (item.href || '') + ' ' + (item.widgetType || '')).toLowerCase();
  return hay.includes(filter.q.toLowerCase());
}

const FILTER_TYPES = ['all', 'app', 'widget', 'folder'];

/** The parts of a Settings address, such as `#general/docker`,
    `#dashboard/edit/plex` or `#dashboard?type=widget&q=clock`.
    @param {string|null|undefined} hash
    @returns {{ section: string, path: string[], query: Record<string, string> }} */
export function parseAdminHash(hash) {
  let s = String(hash ?? '');
  if (s.startsWith('#')) s = s.slice(1);
  const at = s.indexOf('?');
  const head = at < 0 ? s : s.slice(0, at);
  /** @type {Record<string, string>} */
  const query = Object.create(null);
  if (at >= 0) for (const [k, v] of new URLSearchParams(s.slice(at + 1))) if (v) query[k] = v;
  const [section = '', ...path] = head.split('/').map(part => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  return { section, path: path.filter(Boolean), query };
}

/** @param {string} section @param {string[]} [path] @param {Record<string, string>} [query] @returns {string} */
export function adminHash(section, path = [], query = {}) {
  const head = [section, ...path].map(encodeURIComponent).join('/');
  const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v)).toString();
  return `#${head}${q ? `?${q}` : ''}`;
}

/** @param {{ q: string, type: string }} filter @returns {Record<string, string>} */
export function filterQuery(filter) {
  /** @type {Record<string, string>} */
  const out = {};
  if (filter.type !== 'all' && FILTER_TYPES.includes(filter.type)) out.type = filter.type;
  if (filter.q) out.q = filter.q;
  return out;
}

/** An unknown type reads as all items.
    @param {Record<string, string>} query @returns {{ q: string, type: string }} */
export function filterFromQuery(query) {
  const type = query?.type;
  return {
    q: typeof query?.q === 'string' ? query.q.trim() : '',
    type: typeof type === 'string' && FILTER_TYPES.includes(type) ? type : 'all',
  };
}

/* Typed values carry over only to a re-render of the same form in the same
   editor session. Otherwise a form fills in from another widget. */
export function carriesTypedValues(cached, wtype, session) {
  if (!cached || !cached.form) return false;
  return cached.type === wtype && cached.session === session;
}

export function seedCarried(config, carryKeys) {
  const out = Object.create(null);
  for (const k of carryKeys || []) if (config && config[k] !== undefined) out[k] = config[k];
  return out;
}

export function applyOptionSet(carried, option, carryKeys) {
  const out = Object.assign(Object.create(null), carried);
  if (!option || !option.set) return out;
  for (const k of carryKeys || []) if (option.set[k] !== undefined) out[k] = option.set[k];
  return out;
}

export function sizesForView(allSizes, reg, config) {
  if (!reg || !reg.views || !reg.viewField) return allSizes;
  const view = (config && config[reg.viewField]) || reg.defaultView;
  const sizes = reg.views[view] && reg.views[view].sizes;
  if (!Array.isArray(sizes) || !sizes.length) return allSizes;
  const narrowed = allSizes.filter(s => sizes.includes(s));
  return narrowed.length ? narrowed : allSizes;
}

/* A blank secret means "keep the stored one", not empty. */
const _ALWAYS_FILLED = new Set(['toggle', 'color', 'group', 'object', 'secret']);
export function requiredFieldMissing(field, kv) {
  if (field.optional || field.transient) return false;
  if (_ALWAYS_FILLED.has(field.type)) return false;
  return !kv || kv[1] === '' || kv[1] == null;
}

/* `reads` is one entry per field: { field, visible, kv }. Transient fields are
   kept only for the draft that feeds an options fetch. */
export function collectFieldValues(reads, { includeTransient = false } = {}) {
  const out = Object.create(null);
  for (const r of reads) {
    const f = r.field;
    if (f.showIf && r.visible === false) continue;
    if (f.transient && !includeTransient) continue;
    const kv = r.kv;
    if (kv && kv[1] !== undefined) out[kv[0]] = kv[1];
    if (kv && kv[2]) Object.assign(out, kv[2]);
  }
  return out;
}

/* Loose, so "AdGuard Home", "adguard_home" and "adguard-home" are one name. */
export function sameIconName(a, b) {
  const norm = s =>
    String(s ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  const x = norm(a);
  return !!x && x === norm(b);
}

/** @param {string} key @returns {boolean} */
export function isPlainTextKey(key) {
  return /(?:url|href|user(?:name)?|id|profile)$/i.test(String(key || ''));
}

/** A manifest field marked `"plain": true`, or one whose key names an address
    or an identifier.
    @param {{ key?: string, plain?: unknown }} [field] @returns {boolean} */
export function isPlainField(field) {
  return field?.plain === true || isPlainTextKey(field?.key);
}

export function nextActiveIndex(key, active, len) {
  if (len <= 0) return null;
  const clamp = i => Math.max(0, Math.min(i, len - 1));
  switch (key) {
    case 'ArrowDown':
      return clamp(active + 1);
    case 'ArrowUp':
      return clamp(active - 1);
    case 'Home':
      return 0;
    case 'End':
      return len - 1;
    default:
      return null;
  }
}

/* The server never refills a row that arrives non-secret, so unticking always
   loses the stored value. Say so before the save. */
export function clearsStoredSecret(row, checked) {
  return !checked && !!row && row.valueSet === true && row.value === '';
}

/* The server refuses this state: auth with no stored password locks the
   install. */
export function authEnableBlocked({ enabled, passwordSet, newPassword }) {
  return !!enabled && !passwordSet && !(newPassword || '').length;
}

/* Never store a password typed in the same save that switches protection off.
   Writing it rotates the session secret, signs every other device out, and the
   toggle deletes it again a moment later. */
export function shouldWritePassword({ enabled, newPassword }) {
  return !!enabled && !!(newPassword || '').length;
}

/* Signing in is itself two requests that answer with 401. Recovering from those
   puts a sign-in box on top of a sign-in box. */
const NO_REAUTH = new Set(['/api/auth/check', '/api/auth/login', '/api/auth/oidc/start']);

/** @param {string} path @param {number} status @returns {boolean} */
export function recoversSession(path, status) {
  return status === 401 && !NO_REAUTH.has(String(path || '').split('?')[0]);
}

export const BLOCK = Object.freeze({ NEEDS_PASSWORD: 'needsPassword', WEAK_PASSWORD: 'weakPassword' });

/** What refuses this settings save, or null when nothing does. Ask every rule
    here, before the first write, so a refusal leaves the server as it was.
    `strength` is passed in, not computed: this module must not import.

    @param {{ enabled: boolean, passwordSet: boolean, newPassword: string,
              strength?: { ok: boolean, labelKey?: string } }} v
    @returns {{ reason: string, labelKey?: string } | null} */
export function settingsSaveBlocker({ enabled, passwordSet, newPassword, strength }) {
  if (authEnableBlocked({ enabled, passwordSet, newPassword })) return { reason: BLOCK.NEEDS_PASSWORD };
  if (shouldWritePassword({ enabled, newPassword }) && strength && !strength.ok)
    return { reason: BLOCK.WEAK_PASSWORD, labelKey: strength.labelKey };
  return null;
}

/* Switching protection off deletes the stored password, so the save asks
   first. A save that leaves protection off deletes nothing. */
export function clearsStoredPassword({ enabled, wasEnabled, passwordSet }) {
  return !enabled && !!wasEnabled && !!passwordSet;
}

export function needsCurrentPassword({ enabled, wasEnabled, passwordSet, newPassword }) {
  return !!wasEnabled && !!passwordSet && (!enabled || !!(newPassword || '').length);
}

export function needsSetupCode({ enabled, passwordSet, newPassword }) {
  return !!enabled && !passwordSet && !!(newPassword || '').length;
}

/* 'unavailable' must not fall through to the custom editor. The server
   withholds that widget's config, so empty fields read as lost settings. */
export function widgetConfigMode(type, reg) {
  if (reg && reg[type]) return 'registry';
  return type === 'custom' ? 'custom' : 'unavailable';
}

const RENAMED_SECTIONS = /** @type {Record<string, string>} */ ({ appearance: 'display' });

/** Which admin section to show. Exactly one must always show, and the requested
    id comes from localStorage, so it can name a section an older version had.

    @param {string|null|undefined} requested
    @param {string[]} available in document order
    @returns {string|null} null only when there are no sections at all */
export function resolveAdminSection(requested, available) {
  const list = Array.isArray(available) ? available.filter(s => typeof s === 'string' && s) : [];
  if (!list.length) return null;
  const id = currentSectionId(requested);
  return list.includes(id) ? id : list[0];
}

/** @param {string|null|undefined} id */
export function currentSectionId(id) {
  const s = String(id ?? '');
  return Object.hasOwn(RENAMED_SECTIONS, s) ? RENAMED_SECTIONS[s] : s;
}

/* The limit is a parameter. This module must not import. An import here breaks
   every test that loads it without the path hook.
   @param {any[]} items @param {any} editing @param {number} max */
export function isDockBlocked(items, editing, max) {
  if (editing?.dock) return false;
  const docked = (Array.isArray(items) ? items : []).filter(
    i => i?.type === 'app' && i.dock && i.id !== editing?.id,
  ).length;
  return docked >= max;
}

export function groupBounds(field, size) {
  const fixed = field.countBySize && size && field.countBySize[size] != null ? field.countBySize[size] : null;
  if (fixed != null) return { min: fixed, max: fixed };
  const min = field.min != null ? field.min : 0;
  const max =
    field.maxBySize && size && field.maxBySize[size] != null
      ? field.maxBySize[size]
      : field.max != null
        ? field.max
        : 99;
  return { min, max };
}

/** @param {any} folder @returns {string[]} */
export function folderChildren(folder) {
  return Array.isArray(folder?.children) ? folder.children : [];
}

/** The top-level rows of one list group, in order. A docked app is drawn in
    the dock group even when a folder lists it.
    @param {any[]} items @param {boolean} docked @returns {any[]} */
export function topLevelRows(items, docked) {
  const inF = new Set(items.filter(i => i.type === 'folder').flatMap(ff => folderChildren(ff)));
  return items.filter(it => {
    const isDocked = it.type === 'app' && !!it.dock;
    if (isDocked !== docked) return false;
    return docked || it.type === 'folder' || !inF.has(it.id);
  });
}

/** Whether a folder child id is drawn under its folder. A docked app is drawn
    in the dock instead.
    @param {any[]} items @param {string} id @returns {boolean} */
export function isShownChild(items, id) {
  const it = items.find(i => i.id === id);
  return !!it && !(it.type === 'app' && it.dock);
}

/** The folder's children drawn under it, in order.
    @param {any[]} items @param {any} folder @returns {any[]} */
export function shownChildren(items, folder) {
  return folderChildren(folder)
    .filter(id => isShownChild(items, id))
    .map(id => items.find(i => i.id === id));
}

/** Mutates `items` in place. A hidden app leaves the dock, and a docked app
    leaves its folders.
    @param {any[]} items @returns {void} */
export function settleDock(items) {
  const docked = new Set();
  for (const it of items) {
    if (it.type !== 'app' || !it.dock) continue;
    if (it.hidden) it.dock = false;
    else docked.add(it.id);
  }
  for (const f of items) {
    if (f.type === 'folder' && folderChildren(f).some(id => docked.has(id))) {
      f.children = folderChildren(f).filter(id => !docked.has(id));
    }
  }
}

/** @param {any[]} items @param {any} app @returns {{ folder: any, current: boolean }[]} */
export function moveChoices(items, app) {
  const folders = items.filter(i => i.type === 'folder');
  const home = app.dock ? undefined : folders.find(f => folderChildren(f).includes(app.id));
  return [{ folder: null, current: !app.dock && !home }, ...folders.map(f => ({ folder: f, current: f === home }))];
}

/** The live app and folder for a move, or null when either is gone. A failed
    save replaces every item, so an object held since before it is not in the list.
    @param {any[]} items @param {string} appId @param {string|null} folderId
    @returns {{ app: any, folder: any } | null} */
export function moveTargets(items, appId, folderId) {
  const app = items.find(i => i.type === 'app' && i.id === appId);
  const folder = folderId === null ? null : items.find(i => i.type === 'folder' && i.id === folderId);
  return app && folder !== undefined ? { app, folder } : null;
}

/** Mutates `items` in place.
    @param {any[]} items @param {any} app @param {any} folder */
export function moveApp(items, app, folder) {
  for (const f of items) if (f.type === 'folder') f.children = folderChildren(f).filter(id => id !== app.id);
  if (folder) folder.children.push(app.id);
  app.dock = false;
}

/** Mutates `items` in place. @param {any[]} items @param {any} app @param {number} max @returns {boolean} */
export function toggleDocked(items, app, max) {
  if (!app.dock && isDockBlocked(items, app, max)) return false;
  app.dock = !app.dock;
  settleDock(items);
  return true;
}

/* Mutates `items` in place. A top-level row moves only within its group. */
export function reorderItems(items, item, dir, { folderId = null, childIdx = null } = {}) {
  if (folderId != null) {
    const f = items.find(i => i.id === folderId);
    if (!f) return false;
    const ch = folderChildren(f);
    let j = childIdx + dir;
    while (j >= 0 && j < ch.length && !isShownChild(items, ch[j])) j += dir;
    if (j < 0 || j >= ch.length) return false;
    [ch[childIdx], ch[j]] = [ch[j], ch[childIdx]];
    return true;
  }
  const top = topLevelRows(items, item.type === 'app' && !!item.dock);
  const p = top.indexOf(item);
  const nb = top[p + dir];
  if (!nb) return false;
  const a = items.indexOf(item),
    b = items.indexOf(nb);
  [items[a], items[b]] = [items[b], items[a]];
  return true;
}

/* The shape arrives as JSON, so an entry that is not a named widget with at
   least one string reason is dropped. */
export function rejectionLines(rejections, { withName = true } = {}) {
  if (!Array.isArray(rejections)) return [];
  const out = [];
  for (const r of rejections) {
    if (!r || typeof r.name !== 'string' || !r.name || !Array.isArray(r.errors)) continue;
    for (const e of r.errors) {
      if (typeof e !== 'string' || !e.trim()) continue;
      out.push(withName ? `${r.name}: ${e}` : e);
    }
  }
  return out;
}

/* Long errors need longer than short confirmations. 60ms per character is
   about 16 characters a second, under a slow reading speed. */
export function toastMs(message) {
  const len = typeof message === 'string' ? message.length : 0;
  return Math.min(15000, Math.max(3000, len * 60));
}

/** After a notice has been held open and released. It has been read. */
const TOAST_RELEASE_MS = 1500;

/** How long a notice stays up, or null when it waits to be dismissed. An error
    carries the server's own words and a warning a caveat, so neither
    disappears on its own.

    @param {string} kind `'err'`, `'warn'` or `'ok'`
    @param {string} message
    @param {'show'|'release'} phase shown, or the pointer just left it
    @returns {number|null} */
export function toastHoldMs(kind, message, phase) {
  if (kind === 'err' || kind === 'warn') return null;
  return phase === 'release' ? TOAST_RELEASE_MS : toastMs(message);
}

/** True when the address names a host only, with no path to read data from.
    A bare address is accepted with a scheme, without one, and with a port,
    a trailing slash, or a query string.

    @param {string} url
    @returns {boolean} */
export function isBareHostUrl(url) {
  const raw = typeof url === 'string' ? url.trim() : '';
  if (!raw) return false;
  let parsed;
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'http://' + raw);
  } catch {
    return false;
  }
  return parsed.pathname === '/';
}

/** True when the address carries a username or password before the host.

    @param {string} url
    @returns {boolean} */
export function urlHasLogin(url) {
  const raw = typeof url === 'string' ? url.trim() : '';
  if (!raw) return false;
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'http://' + raw);
    return !!(parsed.username || parsed.password);
  } catch {
    return false;
  }
}

/** Whether a failed badge fetch should report the missing API path instead of
    the failure itself.

    Shown only where a missing path explains the failure: a bare address that
    answered 404 or redirected, usually to a login page. Anything else is
    reported as itself.

    @param {string} url
    @param {{ sessionExpired?: boolean, code?: string, vars?: Record<string, unknown> }} advice
    @returns {boolean} */
export function failureIsMissingApiPath(url, advice) {
  if (!advice || advice.sessionExpired) return false;
  if (!isBareHostUrl(url)) return false;
  if (advice.code === 'upstream.status') return advice.vars?.status === 404;
  return advice.code === 'upstream.redirect';
}

/** Compares what `read` returns now with what it returned at the last reset.

    @param {() => string} read
    @returns {{ dirty: () => boolean, reset: (value?: string) => void }} */
export function createDirtyTracker(read) {
  let base = read();
  return {
    dirty: () => read() !== base,
    reset: (value = read()) => {
      base = value;
    },
  };
}

/** What a single-choice picker shows as chosen. An empty string is a choice
    only when an option carries it.
    @param {unknown} value @param {{ value?: unknown, group?: unknown }[]} options
    @returns {string[]} */
export function singleChoice(value, options) {
  if (value == null) return [];
  const v = String(value);
  return v !== '' || options.some(o => o.group == null && String(o.value) === '') ? [v] : [];
}

/** @param {unknown} url @returns {string} the last path segment, decoded when it can be */
export function wallpaperFileName(url) {
  const last = String(url).split('/').pop() || '';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}
