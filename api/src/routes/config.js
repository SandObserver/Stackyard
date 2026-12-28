const { on, json, tagMatches, readBody, checkOrigin } = require('../router');
const { IS_DEMO, DEMO_READONLY_MSG } = require('../demo');
const {
  loadConfig,
  loadConfigForUpdate,
  saveConfig,
  loadHeldConfigs,
  ensureSystemItems,
  migrate,
  SCHEMA_VERSION,
} = require('../config');
const log = require('../log');
const { fail, KIND } = require('../api-error');
/* Shared with the browser rather than copied. The Dockerfile places this file
   where the same relative path resolves inside the image. */
const { firstUnsafeLink } = require('../../../ui/js/link-url.js');
const { CONFIG_MAX_BYTES, DOCK_MAX, ITEMS_MAX, clampName } = require('../../../ui/js/limits.js');
const { scrubAllSecrets, preserveAllSecrets, lostSecrets } = require('../config-secrets');
const { rewriteChanged, duplicateRowRefusal, stableEqual } = require('../secret-scope');
const { getRegistry } = require('../widget-registry');
const { firstMalformedRow } = require('../badge-headers');
const backoff = require('../poll-backoff');
const { stripDisabledCredentials } = require('../auth');
const crypto = require('node:crypto');
const { pruneWallpapers } = require('./wallpaper');
const { normalizeHostList } = require('../../../ui/js/host-names.js');
const { normalizeSettings } = require('../../../ui/js/settings-schema.js');
const { scrubProxmox, preserveProxmox } = require('../proxmox');
const {
  badItemFields,
  takesReservedId,
  firstBadFolderChild,
  badSettings,
  healthcheckWithoutTarget,
} = require('../config-validate');

/* Group rows count too: the secret refill compares each one. */
function configSize(cfg) {
  let size = 0;
  for (const item of cfg.items || []) {
    size += 1;
    for (const value of Object.values(item?.widgetConfig || {})) if (Array.isArray(value)) size += value.length;
  }
  return size;
}

/* Refuse deeper input. Once written, it breaks every read of the config. */
const MAX_DEPTH = 32;
const valueAt = (o, path) => path.split('.').reduce((v, k) => v?.[k], o);
function tooDeep(v, depth = 0) {
  if (!v || typeof v !== 'object') return false;
  if (depth >= MAX_DEPTH) return true;
  for (const k in v) if (tooDeep(v[k], depth + 1)) return true;
  return false;
}

const PUBLIC_AUTH_FIELDS = new Set(['enabled', 'setupPrompted', 'initialPasswordApplied']);

function scrubSecrets(cfg) {
  const safe = structuredClone(cfg);
  scrubAllSecrets(safe);
  if (safe.settings?.background?.apiKey) delete safe.settings.background.apiKey;
  scrubProxmox(safe.settings?.server);
  const auth = safe.settings?.auth;
  /* Keep this a list of what may leave. A new auth field is a secret until it is here. */
  if (auth) for (const k of Object.keys(auth)) if (!PUBLIC_AUTH_FIELDS.has(k)) delete auth[k];
  return safe;
}

/* The client and the stale check must read a stored revision the same way. A
   mismatch refuses every save. */
/** @param {any} cfg @returns {number} */
const revOf = cfg => (Number.isSafeInteger(cfg?._rev) ? cfg._rev : 0);

const clientConfig = (cfg = loadConfig()) => {
  const out = ensureSystemItems(scrubSecrets(cfg));
  out._rev = revOf(out);
  return out;
};

/** @param {any} cfg @returns {string} '' when the config carries no usable revision */
const revTag = cfg => (Number.isSafeInteger(cfg?._rev) ? `"${cfg._rev}"` : '');

on('GET', '/api/config', (req, res) => {
  const cfg = loadConfig();
  const etag = revTag(cfg);
  if (etag && tagMatches(req.headers['if-none-match'], etag)) {
    res.writeHead(304, { ETag: etag });
    return res.end();
  }
  json(res, 200, clientConfig(cfg), etag ? { ETag: etag } : {});
});

on('GET', '/api/settings/log-level', (_, res) => {
  json(res, 200, { env: log.envLevel() });
});

/** Keep. Pages hold the photo per pick for a day and would show it after the key changes.
    @param {any} settings @param {string|undefined} was the stored key */
function newPickOnKeyChange(settings, was) {
  if ((settings.background?.apiKey || '') !== (was || ''))
    settings.wallpaperPick = crypto.randomBytes(8).toString('hex');
}

on('GET', '/api/settings/unsplash-key', (_, res) => {
  json(res, 200, { configured: !!loadConfig().settings?.background?.apiKey });
});

on('POST', '/api/settings/unsplash-key', async (req, res) => {
  if (IS_DEMO) return json(res, 403, { error: DEMO_READONLY_MSG, kind: KIND.BLOCKED, code: 'blocked.read-only' });
  if (!checkOrigin(req, res)) return;
  try {
    const { apiKey = '' } = JSON.parse(await readBody(req));
    const cfg = loadConfigForUpdate();
    cfg.settings = cfg.settings || {};
    cfg.settings.background = cfg.settings.background || {};
    const was = cfg.settings.background.apiKey;
    if (apiKey.trim()) cfg.settings.background.apiKey = apiKey.trim();
    else delete cfg.settings.background.apiKey;
    newPickOnKeyChange(cfg.settings, was);
    saveConfig(cfg);
    json(res, 200, { ok: true, pick: cfg.settings.wallpaperPick });
  } catch (e) {
    fail(res, e, { status: 400 });
  }
});

on('POST', '/api/config', async (req, res) => {
  if (IS_DEMO) return json(res, 403, { error: DEMO_READONLY_MSG, kind: KIND.BLOCKED, code: 'blocked.read-only' });
  if (!checkOrigin(req, res)) return;
  try {
    const data = JSON.parse(await readBody(req));
    if (tooDeep(data))
      return json(res, 400, {
        error: `config nests deeper than ${MAX_DEPTH} levels`,
        kind: KIND.INVALID,
        code: 'invalid.not-a-config',
      });
    if (!Array.isArray(data?.items))
      return json(res, 400, { error: 'items must be an array', kind: KIND.INVALID, code: 'invalid.not-a-config' });
    if (Number(data._schemaVersion) > SCHEMA_VERSION)
      return json(res, 400, {
        error: 'this config was made by a newer release',
        kind: KIND.INVALID,
        code: 'invalid.newer-config',
      });
    if (data._rev == null)
      return json(res, 428, {
        error: 'send the _rev from GET /api/config; a save replaces the whole config',
        kind: KIND.INVALID,
        code: 'invalid.missing-rev',
      });
    /* An array or a primitive here drops the stored password on write. */
    if (data.settings != null && (typeof data.settings !== 'object' || Array.isArray(data.settings)))
      return json(res, 400, { error: 'settings must be an object', kind: KIND.INVALID, code: 'invalid.not-a-config' });
    const size = configSize(data);
    /* Keep the growth check. Refusing a stored size blocks every save, deletes included. */
    if (size > ITEMS_MAX && size > configSize(loadConfig()))
      return json(res, 400, {
        error: `at most ${ITEMS_MAX} items are allowed`,
        kind: KIND.INVALID,
        code: 'invalid.too-many-items',
        detail: { max: ITEMS_MAX },
      });
    const bad = data.items.find(i => !i || typeof i.id !== 'string' || !i.id || typeof i.type !== 'string' || !i.type);
    if (bad)
      return json(res, 400, {
        error: 'every item needs a non-empty id and type',
        kind: KIND.INVALID,
        code: 'invalid.missing-id',
      });
    const storedConfig = loadConfig();
    const storedById = new Map((storedConfig.items || []).map(i => [i.id, i]));
    for (const item of data.items) {
      const stored = storedById.get(item.id);
      /* Keep the comparison. Refusing a value already stored blocks every save
         on an install with no way to fix it. */
      const field = badItemFields(item).find(f => !(stored && stableEqual(valueAt(stored, f), valueAt(item, f))));
      if (field) {
        return json(res, 400, {
          error: `${item.id}: ${field} holds a value of the wrong type`,
          kind: KIND.INVALID,
          code: 'invalid.bad-item',
          detail: { id: item.id, field },
        });
      }
      if (
        healthcheckWithoutTarget(item) &&
        !(stored && stableEqual(valueAt(stored, 'monitoring.healthcheck'), valueAt(item, 'monitoring.healthcheck')))
      ) {
        return json(res, 400, {
          error: `${item.id}: monitoring.healthcheck is enabled without a container, pingUrl or proxmoxGuest`,
          kind: KIND.INVALID,
          code: 'invalid.healthcheck-target',
          detail: { id: item.id },
        });
      }
      if (takesReservedId(item) && !(stored && takesReservedId(stored))) {
        return json(res, 400, {
          error: 'the id settings is reserved for the Settings tile',
          kind: KIND.INVALID,
          code: 'invalid.reserved-id',
          detail: { id: item.id },
        });
      }
    }
    const badSetting = badSettings(data.settings).find(
      f => !stableEqual(valueAt(storedConfig.settings, f), valueAt(data.settings, f)),
    );
    if (badSetting) {
      return json(res, 400, {
        error: `settings.${badSetting} holds a value of the wrong type`,
        kind: KIND.INVALID,
        code: 'invalid.bad-setting',
        detail: { id: badSetting },
      });
    }
    /* Lookups take the first match, so a second item sharing an id is
       unreachable. Refuse rather than rename: renaming changes what folder
       children point at. */
    const seen = new Set();
    for (const item of data.items) {
      if (seen.has(item.id)) {
        return json(res, 400, {
          error: `duplicate item id: ${item.id}`,
          kind: KIND.INVALID,
          code: 'invalid.duplicate-id',
          detail: { id: item.id },
        });
      }
      seen.add(item.id);
    }
    /* A folder draws its children by id. One that resolves to nothing renders an
       empty folder with no way to tell why, and a hand-edited or partly-merged
       export is how it happens. */
    for (const item of data.items) {
      if (item.children == null) continue;
      if (!Array.isArray(item.children) || item.children.some(id => typeof id !== 'string')) {
        return json(res, 400, {
          error: `${item.id}: children must be a list of item ids`,
          kind: KIND.INVALID,
          code: 'invalid.bad-children',
          detail: { id: item.id },
        });
      }
      const dangling = item.children.filter(id => !seen.has(id));
      if (dangling.length) {
        return json(res, 400, {
          error: `${item.id}: children point at items that are not here: ${dangling.join(', ')}`,
          kind: KIND.INVALID,
          code: 'invalid.missing-children',
          detail: { id: item.id },
        });
      }
    }
    const byId = new Map(data.items.map(i => [i.id, i]));
    for (const item of data.items) {
      if (item.children == null) continue;
      const child = firstBadFolderChild(item, byId);
      if (child !== null && !storedById.get(item.id)?.children?.includes?.(child)) {
        return json(res, 400, {
          error: `${item.id}: ${child} cannot be inside a folder`,
          kind: KIND.INVALID,
          code: 'invalid.bad-children',
          detail: { id: item.id },
        });
      }
    }
    for (const item of data.items) {
      const badRow = firstMalformedRow(item);
      if (badRow) {
        return json(res, 400, {
          error: `${item.id}: ${badRow.field}[${badRow.index}] is not a { key, value, secret } entry`,
          kind: KIND.INVALID,
          code: 'invalid.bad-item',
          detail: { id: item.id },
        });
      }
    }
    for (const item of data.items) if (typeof item.label === 'string') item.label = clampName(item.label);
    if (data.items.filter(i => i.type === 'app' && i.dock).length > DOCK_MAX)
      return json(res, 400, {
        error: `at most ${DOCK_MAX} apps can be shown in the dock`,
        kind: KIND.INVALID,
        code: 'invalid.dock-full',
        detail: { max: DOCK_MAX },
      });
    const dropped = normalizeSettings(data.settings);
    const existing = loadConfigForUpdate();
    if (Number(data._rev) !== revOf(existing))
      return json(res, 409, {
        error: 'This config was changed somewhere else. Reload the page and try again.',
        kind: KIND.INVALID,
        code: 'invalid.stale',
      });
    data.settings = data.settings || {};
    const redirected = rewriteChanged(data.settings?.server, existing.settings?.server);
    const sentBackground = data.settings?.background;
    const unsplashMarked = sentBackground?.apiKeySet === true;
    if (sentBackground && typeof sentBackground === 'object') delete sentBackground.apiKeySet;
    if (existing.settings?.background?.apiKey && !data.settings.background?.apiKey && !redirected) {
      data.settings.background = data.settings.background || {};
      data.settings.background.apiKey = existing.settings.background.apiKey;
    }
    /* settings.auth is owned entirely by the /api/auth/* routes. Keep nothing a
       config write supplies. */
    delete data.settings.auth;
    let staleCleared = false;
    if (existing.settings?.auth) {
      data.settings.auth = structuredClone(existing.settings.auth);
      staleCleared = stripDisabledCredentials(data.settings.auth);
    }
    /* An absent list is set by the next page load, so a write that leaves it out
       must not clear it. */
    const server =
      data.settings.server && typeof data.settings.server === 'object' && !Array.isArray(data.settings.server)
        ? data.settings.server
        : {};
    if (server.allowedHosts === undefined) {
      const kept = existing.settings?.server?.allowedHosts;
      if (Array.isArray(kept)) server.allowedHosts = kept;
    } else {
      const list = normalizeHostList(server.allowedHosts);
      if (!list)
        return json(res, 400, {
          error: 'allowedHosts must be a list of host names',
          kind: KIND.INVALID,
          code: 'invalid.bad-setting',
          detail: { id: 'allowedHosts' },
        });
      server.allowedHosts = list;
    }
    const proxmoxMarked = server.proxmox?.secretSet === true;
    const proxmoxDropped = preserveProxmox(server, existing.settings?.server, redirected);
    data.settings.server = server;
    /* Migrate first. A migration that renames a widget type after the refill
       stores secrets the new manifest does not scrub. */
    migrate(data);
    const reg = getRegistry();
    /* A link is rendered into an <a href>. A javascript: or data: URL would
       execute in the dashboard's own origin when the tile is clicked. Check
       after migrate: a renamed widget type is matched to its manifest. */
    const linkFields = type => reg[type]?.manifest?.fields;
    for (const item of data.items) {
      const unsafe = firstUnsafeLink(item, linkFields);
      if (unsafe) {
        return json(res, 400, {
          error: `${item.id}: ${unsafe.field} must not use the ${unsafe.value.split(':')[0].trim().toLowerCase()} scheme`,
          kind: KIND.INVALID,
          code: 'invalid.unsafe-link',
          detail: { id: item.id },
        });
      }
    }
    for (const item of data.items) {
      if (item.type !== 'widget') continue;
      const stored = (existing.items || []).find(i => i.id === item.id && i.type === 'widget');
      const refusal = duplicateRowRefusal(item, stored, reg);
      if (refusal) return json(res, 400, refusal);
    }
    const sentItems = structuredClone(data.items);
    const { withheld, holds } = preserveAllSecrets(data, existing, loadHeldConfigs());
    if (redirected && existing.settings?.background?.apiKey && !data.settings?.background?.apiKey)
      withheld.push({ id: 'background', label: 'Unsplash' });
    if (proxmoxDropped) withheld.push({ id: 'proxmox', label: 'Proxmox' });
    const lost = lostSecrets(sentItems, data.items);
    if (unsplashMarked && !data.settings?.background?.apiKey) lost.push({ id: 'background', label: 'Unsplash' });
    if (proxmoxMarked && !server.proxmox?.secret) lost.push({ id: 'proxmox', label: 'Proxmox' });
    const withheldIds = new Set(withheld.map(w => w.id));
    const missing = lost.filter(m => !withheldIds.has(m.id));
    ensureSystemItems(data);
    /* Keep. An imported backup would bring back a photo picked with a removed key. */
    if (existing.settings?.wallpaperPick) data.settings.wallpaperPick = existing.settings.wallpaperPick;
    newPickOnKeyChange(data.settings, existing.settings?.background?.apiKey);
    saveConfig(data, { hold: holds });
    /* Only now: until the config points at it, the file being replaced is still
       the wallpaper on screen. */
    pruneWallpapers(data.settings?.background?.url);
    /* An edited address must be tried at once, not wait out a backoff the
       previous one earned. */
    backoff.reset();
    log.setLevel(data.settings.logLevel);
    log.audit('config saved', {});
    if (dropped.length) log.warn('unknown settings dropped', { keys: dropped });
    if (staleCleared) log.audit('stale password cleared', {});
    if (withheld.length) log.audit('stored credentials withheld', { items: withheld.map(w => w.id) });
    const { items } = clientConfig();
    json(res, 200, {
      ok: true,
      rev: data._rev,
      items,
      ...(withheld.length ? { withheld } : {}),
      ...(missing.length ? { missing } : {}),
      ...(dropped.length ? { dropped } : {}),
    });
  } catch (e) {
    if (e.oversize)
      return json(res, 413, {
        error: 'config is over the size limit',
        kind: KIND.INVALID,
        code: 'invalid.config-too-large',
        detail: { max: CONFIG_MAX_BYTES / (1024 * 1024) },
      });
    fail(res, e, { status: 400 });
  }
});

on('GET', '/api/config/export', (_, res) => {
  const cfg = loadConfig();
  const safe = ensureSystemItems(scrubSecrets(cfg));
  if (cfg.settings?.background?.apiKey) safe.settings.background.apiKeySet = true;
  delete safe._rev;
  const d = JSON.stringify(safe, null, 2);
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Content-Disposition': 'attachment; filename="stackyard-config.json"',
    'Content-Length': Buffer.byteLength(d),
  });
  res.end(d);
});
