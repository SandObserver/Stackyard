const SEED_POINTS = 120;
const SEED_STEP_SEC = 10;

module.exports = async function (ctx) {
  if (ctx.endpoint === 'speed') return speed(ctx);
  if (ctx.endpoint === 'sensors') return sensorOptions(ctx);
  if (ctx.endpoint === 'systems') return beszelSystemOptions(ctx);
  if (ctx.endpoint === 'nodes') return proxmoxNodeOptions(ctx);
  if (ctx.endpoint === 'interfaces') return interfaceOptions(ctx);
  if (ctx.endpoint === 'throughput') return throughput(ctx);
  return systemSummary(ctx);
};

async function systemSummary(ctx) {
  const out = await ctx.dispatchProvider(
    {
      system: systemSummaryLocal,
      glances: systemSummaryGlances,
      beszel: systemSummaryBeszel,
      unraid: systemSummaryUnraid,
      proxmox: systemSummaryProxmox,
      truenas: systemSummaryTrueNas,
    },
    { field: 'statProvider', default: 'system' },
  );
  return { ...out, link: summaryLink(ctx) };
}

function summaryLink(ctx) {
  const c = ctx.config;
  if (c.statProvider === 'glances') return ctx.serviceLink(c.href, c.glancesUrl);
  if (c.statProvider === 'unraid') return ctx.serviceLink(c.href, c.unraidUrl);
  if (c.statProvider === 'proxmox') return ctx.serviceLink(c.href, proxmoxAddress(c.proxmoxUrl));
  if (c.statProvider === 'truenas') return ctx.serviceLink(c.href, truenasAddress(c.truenasUrl));
  if (c.statProvider !== 'beszel') return c.href || '';
  if (!c.beszelSystem) return ctx.serviceLink(c.href, c.beszelUrl);
  return ctx.serviceLink(c.href, c.beszelUrl, `/system/${encodeURIComponent(c.beszelSystem)}`);
}

function sensorOptions(ctx) {
  return ctx.dispatchProvider(
    {
      system: localSensorOptions,
      glances: glancesSensorOptions,
      beszel: beszelSensorOptions,
      unraid: unraidSensorOptions,
    },
    { field: 'statProvider', default: 'system' },
  );
}

const LEGACY_ZONE = /^thermal_zone(\d+)$/;

/* Must match tempKey in index.html. */
function tempKey(slot) {
  if (slot.localSensor) return slot.localSensor;
  return Number.isInteger(slot.thermalZone) ? slot.thermalZone : 0;
}

function localSensorOptions({ metrics, row }) {
  /** @type {{ value: string, label: string, labelKey?: string, labelVars?: Record<string, string> }[]} */
  const options = [{ value: 'cpu', label: 'CPU (automatic)', labelKey: 'slots.sensor.opt.cpu' }];
  const legacy = LEGACY_ZONE.exec(String(row?.localSensor ?? ''));
  if (legacy) {
    options.push({
      value: row.localSensor,
      label: `Thermal Zone ${legacy[1]} (can change after a restart)`,
      labelKey: 'slots.sensor.opt.zone',
      labelVars: { n: legacy[1] },
    });
  }
  for (const s of metrics.tempSensors()) options.push({ value: s.id, label: s.label });
  return { options };
}

/* Mount paths come from the widget's disk slots, then the global
   stats.diskMount setting, then '/'. */
async function systemSummaryLocal({ config, settings, metrics, params }) {
  const slots = config.slots || [];

  const mounts = new Set();
  for (const s of slots) {
    if (s.type !== 'disk') continue;
    if (s.primary) mounts.add(s.primary);
    if (s.secondary) mounts.add(s.secondary);
  }
  if (!mounts.size) mounts.add(settings?.stats?.diskMount || '/');

  const { cpu, iowait: iowaitPct } = await metrics.cpuSample();
  const disks = [...mounts].map(m => ({ mount: m, ...metrics.diskStats(m) }));
  const ram = metrics.ramPercent();

  const iowait = slots.some(s => s.type === 'iowait') ? iowaitPct : null;
  const procs = metrics.procCount();
  const uptime = metrics.uptimeSeconds();

  const keys = slots.filter(s => s.type === 'temp').map(tempKey);
  const temps = keys.length ? metrics.sensorTemps(keys) : {};

  return {
    cpu,
    ram,
    temps,
    disks,
    iowait,
    procs,
    uptime,
    history: params?.get('seed') === '1' ? seedHistory(metrics, keys) : undefined,
  };
}

/* Charts start empty and gain one point per tick, so a fresh demo shows a flat
   widget for minutes. Only the demo host supplies a past. */
function seedHistory(metrics, keys) {
  if (typeof metrics.series !== 'function') return undefined;
  /* The series ends at the reading this same response reports live, and the
     widget appends that reading to the seed. Stop one step short, or the chart
     draws the same value twice at its right edge. */
  const past = kind => metrics.series(kind, SEED_POINTS + 1, SEED_STEP_SEC).slice(0, -1);
  const temps = {};
  for (const k of keys) temps[k] = past('temp');
  return {
    cpu: past('cpu'),
    ram: past('ram'),
    iowait: past('iowait'),
    procs: past('procs'),
    temps,
  };
}

function demoSpeed({ wave, round }) {
  return {
    download: round(wave(900, 380, 520), 1),
    upload: round(wave(1100, 32, 48), 1),
    ping: round(wave(700, 6, 18), 1),
    failed: false,
    ts: new Date().toISOString(),
  };
}

/* The provider lives in the nested network slot, so this branches directly
   rather than through ctx.dispatchProvider, which reads a top-level field. */
async function speed(ctx) {
  const { config, fetchJSON, normalizeBase } = ctx;
  const net = config.network;
  if (!net?.enabled) ctx.fail('network slot not configured', { kind: ctx.KIND.INVALID });
  if (ctx.demo) return demoSpeed(ctx.demo);
  if (!net.url) ctx.fail('network slot not configured', { kind: ctx.KIND.INVALID });
  const base = normalizeBase(net.url);

  if ((net.provider || 'myspeed') === 'speedtest-tracker') {
    const token = (net.stToken || '').trim();
    if (token) return speedtestTrackerV1(ctx, base, token);
    const r = await fetchJSON(base + '/api/speedtest/latest', { timeout: 8000 });
    const row = r.data?.data;
    if (!row?.id) ctx.fail('No result from Speedtest Tracker');
    return {
      download: row.download,
      upload: row.upload,
      ping: row.ping,
      failed: row.failed || false,
      ts: row.created_at,
    };
  }
  const headers = {};
  if (net.myspeedPass) headers['x-password'] = net.myspeedPass;
  const r = await fetchJSON(base + '/api/speedtests?limit=1', { headers, timeout: 8000 });
  if (r.status === 401) ctx.fail('MySpeed returned 401, check password', { kind: ctx.KIND.AUTH });
  const row = Array.isArray(r.data) ? r.data[0] : r.data;
  if (!row) ctx.fail('No result from MySpeed');
  /* A failed MySpeed test stores -1 for every value. */
  const failed = Boolean(row.error) || [row.download, row.upload, row.ping].some(v => typeof v === 'number' && v < 0);
  if (failed) return { download: null, upload: null, ping: null, failed: true, ts: row.created };
  return { download: row.download, upload: row.upload, ping: row.ping, failed: false, ts: row.created };
}

/* The v1 result reports bytes per second in `download`, where the untokened
   route reports megabits. Read `download_bits`, or the widget states an eighth
   of the real speed. */
async function speedtestTrackerV1(ctx, base, token) {
  const r = await ctx.fetchJSON(base + '/api/v1/results/latest', {
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
    timeout: 8000,
  });
  if (r.status === 401 || r.status === 403) {
    ctx.fail('Speedtest Tracker rejected the API token', { kind: ctx.KIND.AUTH });
  }
  if (r.status >= 400) ctx.fail('Speedtest Tracker HTTP ' + r.status);
  const row = r.data?.data;
  if (!row?.id) ctx.fail('No result from Speedtest Tracker');
  const mbit = bits => (bits == null ? null : bits / 1e6);
  return {
    download: mbit(row.download_bits),
    upload: mbit(row.upload_bits),
    ping: row.ping,
    failed: row.status === 'failed',
    ts: row.created_at,
  };
}

/* Glances serves one API version and offers no way to ask which. One probe per
   host settles it, shared by every call in the poll and remembered until a
   plugin answers 404. */
const API_VERSIONS = [5, 4, 3];
const _apiVersion = new Map();

function glancesAuth(config) {
  if (!config.glancesUser && !config.glancesPass) return {};
  const pair = `${config.glancesUser || ''}:${config.glancesPass || ''}`;
  return { Authorization: 'Basic ' + Buffer.from(pair).toString('base64') };
}

function glancesVersion(ctx, base, headers) {
  const known = _apiVersion.get(base);
  if (known) return known;
  const probe = (async () => {
    let last = 0;
    for (const v of API_VERSIONS) {
      const r = await ctx.fetchJSON(`${base}/api/${v}/uptime`, { headers, timeout: 8000 });
      if (r.status === 401) ctx.fail('Glances returned 401, check the username and password', { kind: ctx.KIND.AUTH });
      if (r.status < 400) return v;
      last = r.status;
    }
    ctx.fail('Glances HTTP ' + last);
  })();
  /* A failed probe must not be the cached answer for every later poll. */
  return ctx.remember(
    _apiVersion,
    base,
    probe.catch(e => {
      _apiVersion.delete(base);
      throw e;
    }),
  );
}

async function glancesFetch(ctx, plugin) {
  const { config, fetchJSON, normalizeBase } = ctx;
  if (!config.glancesUrl) ctx.fail('Enter the Glances URL first.', { kind: ctx.KIND.INVALID });
  const base = normalizeBase(config.glancesUrl);
  const headers = glancesAuth(config);
  const probe = glancesVersion(ctx, base, headers);
  const version = await probe;
  const r = await fetchJSON(`${base}/api/${version}/${plugin}`, { headers, timeout: 8000 });
  if (r.status === 404 && _apiVersion.get(base) === probe) _apiVersion.delete(base);
  if (r.status === 401) ctx.fail('Glances returned 401, check the username and password', { kind: ctx.KIND.AUTH });
  if (r.status >= 400) ctx.fail('Glances HTTP ' + r.status);
  return { data: r.data, version };
}

const glancesGet = async (ctx, plugin) => (await glancesFetch(ctx, plugin)).data;

/* Version 5 wraps list plugins in an object under `data`. */
function glancesList(reply) {
  if (Array.isArray(reply)) return reply;
  return Array.isArray(reply?.data) ? reply.data : [];
}

/* Version 5 reports `{ seconds }`. Older versions report "7 days, 20:30:06" or "1:27:01". */
function glancesUptime(reply) {
  if (typeof reply?.seconds === 'number') return Math.round(reply.seconds);
  const m = /^(?:(\d+)\s+days?,\s*)?(\d+):(\d\d):(\d\d)$/.exec(String(reply || '').trim());
  if (!m) return null;
  return Number(m[1] || 0) * 86400 + Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4]);
}

const CPU_SENSOR = /package|tctl|tdie|cpu|core/i;

function cpuFirst(labels) {
  return [...labels.filter(l => CPU_SENSOR.test(l)), ...labels.filter(l => !CPU_SENSOR.test(l))];
}

function defaultTemp(temps) {
  const label = cpuFirst(Object.keys(temps))[0];
  return label === undefined ? null : temps[label];
}

function glancesTemps(sensors) {
  const out = {};
  for (const s of glancesList(sensors)) {
    if (!s || typeof s.label !== 'string' || typeof s.value !== 'number') continue;
    if (s.unit && s.unit !== 'C') continue;
    out[s.label] = s.value;
  }
  return out;
}

async function glancesSensorOptions(ctx) {
  const temps = glancesTemps(await glancesGet(ctx, 'sensors'));
  return { options: cpuFirst(Object.keys(temps)).map(label => ({ value: label, label })) };
}

async function systemSummaryGlances(ctx) {
  const slots = ctx.config.slots || [];
  const wants = type => slots.some(s => s.type === type);

  const [cpu, mem] = await Promise.all([glancesGet(ctx, 'cpu'), glancesGet(ctx, 'mem')]);
  const fs = wants('disk') ? await glancesGet(ctx, 'fs') : [];
  const sensors = wants('temp') ? await glancesGet(ctx, 'sensors') : [];
  const procs = wants('procs') ? await glancesGet(ctx, 'processcount') : null;
  const uptime = glancesUptime(await glancesGet(ctx, 'uptime'));

  const byMount = {};
  for (const e of glancesList(fs)) {
    if (e && typeof e.mnt_point === 'string') byMount[e.mnt_point] = e;
  }
  const mounts = new Set();
  for (const s of slots) {
    if (s.type !== 'disk') continue;
    if (s.primary) mounts.add(s.primary);
    if (s.secondary) mounts.add(s.secondary);
  }
  const disks = [...mounts].map(mount => {
    const e = byMount[mount];
    const size = Number(e?.size) || 0;
    return {
      mount,
      usedPct: typeof e?.percent === 'number' ? e.percent : 0,
      totalGb: size / 1024 ** 3,
    };
  });

  const temps = glancesTemps(sensors);
  return {
    cpu: typeof cpu?.total === 'number' ? cpu.total : null,
    ram: typeof mem?.percent === 'number' ? mem.percent : null,
    temp: defaultTemp(temps),
    temps,
    disks,
    iowait: typeof cpu?.iowait === 'number' ? cpu.iowait : null,
    procs: typeof procs?.total === 'number' ? procs.total : null,
    uptime,
  };
}

/* Beszel is a PocketBase app: a login returns a token rather than accepting a
   key. The account collection moved between releases, so both are tried and the
   working one is remembered with its token. */
const BESZEL_COLLECTIONS = ['_superusers', 'users'];
const _beszelSession = new Map();

/* Keep the account and password in the key. A URL-only key gives one account's
   token to every config that names the same hub. */
function beszelSessionKey(ctx, base) {
  const { beszelUser = '', beszelPass = '' } = ctx.config;
  return JSON.stringify([base, String(beszelUser), String(beszelPass)]);
}

async function beszelLogin(ctx, base) {
  const { config, fetchJSON } = ctx;
  if (!config.beszelUser || !config.beszelPass)
    ctx.fail('Enter the Beszel account and password first.', { kind: ctx.KIND.INVALID });
  const body = JSON.stringify({ identity: config.beszelUser, password: config.beszelPass });
  const key = beszelSessionKey(ctx, base);
  const known = _beszelSession.get(key);
  const tries = known ? [known.collection] : BESZEL_COLLECTIONS;

  for (const collection of tries) {
    const r = await fetchJSON(`${base}/api/collections/${collection}/auth-with-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      timeout: 8000,
    });
    if (r.status < 400 && r.data?.token) {
      const session = { collection, token: r.data.token };
      ctx.remember(_beszelSession, key, session);
      return session;
    }
  }
  _beszelSession.delete(key);
  ctx.fail('Beszel rejected the account and password', { kind: ctx.KIND.AUTH });
}

/* An expired token is not refused: PocketBase applies the collection's read
   rule instead, and an unauthenticated read of systems is an empty list. So an
   empty answer is retried once with a fresh token before it is believed. */
async function beszelGet(ctx, base, path) {
  const { fetchJSON } = ctx;
  let session = _beszelSession.get(beszelSessionKey(ctx, base)) || (await beszelLogin(ctx, base));
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetchJSON(`${base}${path}`, {
      headers: { Authorization: session.token },
      timeout: 8000,
    });
    const refused = r.status === 401 || r.status === 403;
    if (refused || (Array.isArray(r.data?.items) && !r.data.items.length)) {
      if (attempt === 0) {
        _beszelSession.delete(beszelSessionKey(ctx, base));
        session = await beszelLogin(ctx, base);
        continue;
      }
      if (refused) ctx.fail('Beszel refused this account access to its systems', { kind: ctx.KIND.AUTH });
      return r.data;
    }
    if (r.status >= 400) ctx.fail('Beszel HTTP ' + r.status);
    return r.data;
  }
}

function beszelBase(ctx) {
  if (!ctx.config.beszelUrl) ctx.fail('Enter the Beszel URL first.', { kind: ctx.KIND.INVALID });
  return ctx.normalizeBase(ctx.config.beszelUrl);
}

async function beszelSystems(ctx) {
  const base = beszelBase(ctx);
  const data = await beszelGet(ctx, base, '/api/collections/systems/records?perPage=200&fields=id,name,status');
  return Array.isArray(data?.items) ? data.items : [];
}

async function beszelSystemOptions(ctx) {
  const options = (await beszelSystems(ctx)).map(s => ({ value: s.id, label: s.name || s.id }));
  return { options };
}

async function beszelLatestRecord(ctx, base, systemId) {
  const filter = encodeURIComponent(`system='${systemId}' && type='1m'`);
  const data = await beszelGet(
    ctx,
    base,
    `/api/collections/system_stats/records?filter=(${filter})&sort=-created&perPage=1`,
  );
  return data?.items?.[0] || null;
}

/* A 1m record lands each minute while the agent reports. An older latest record
   holds frozen values, and without this check they are shown as live. */
const BESZEL_STALE_MS = 5 * 60 * 1000;

async function beszelFreshRecord(ctx, base, systemId) {
  const record = await beszelLatestRecord(ctx, base, systemId);
  const at = Date.parse(record?.created);
  if (at && Date.now() - at > BESZEL_STALE_MS) {
    ctx.fail('Beszel has no reading from that system in the last five minutes', { kind: ctx.KIND.NETWORK });
  }
  return record;
}

async function beszelLatest(ctx, base, systemId) {
  return (await beszelLatestRecord(ctx, base, systemId))?.stats || null;
}

async function beszelSensorOptions(ctx) {
  const base = beszelBase(ctx);
  const id = ctx.config.beszelSystem;
  if (!id) ctx.fail('Choose a system first.', { kind: ctx.KIND.INVALID });
  const stats = await beszelLatest(ctx, base, id);
  const temps = stats && typeof stats.t === 'object' ? stats.t : {};
  return { options: cpuFirst(Object.keys(temps)).map(label => ({ value: label, label })) };
}

/* The root filesystem is the one Beszel reports directly. Every other one is
   named, and a slot names it the way Beszel does. */
function beszelDisk(stats, name) {
  if (!name || name === '/') {
    return { usedPct: Number(stats?.dp) || 0, totalGb: Number(stats?.d) || 0 };
  }
  const fs = stats?.efs?.[name];
  const total = Number(fs?.d) || 0;
  const used = Number(fs?.du) || 0;
  return { usedPct: total > 0 ? (used / total) * 100 : 0, totalGb: total };
}

async function systemSummaryBeszel(ctx) {
  const base = beszelBase(ctx);
  const id = ctx.config.beszelSystem;
  if (!id) ctx.fail('Choose a system first.', { kind: ctx.KIND.INVALID });

  const systems = await beszelSystems(ctx);
  if (!systems.length) ctx.fail('Beszel is reporting no systems for this account');
  const system = systems.find(s => s.id === id);
  if (!system) ctx.fail('That system is no longer in Beszel. Choose it again.', { kind: ctx.KIND.INVALID });
  if (system.status === 'down' || system.status === 'paused') {
    ctx.fail(`Beszel reports that system as ${system.status}`, { kind: ctx.KIND.NETWORK });
  }

  const [record, latest] = await Promise.all([
    beszelGet(ctx, base, `/api/collections/systems/records/${encodeURIComponent(id)}?fields=info`),
    beszelFreshRecord(ctx, base, id),
  ]);
  const stats = latest?.stats;
  if (!stats) ctx.fail('Beszel has no readings for that system yet');

  const slots = ctx.config.slots || [];
  const mounts = new Set();
  for (const s of slots) {
    if (s.type !== 'disk') continue;
    mounts.add(s.primary || '/');
    if (s.secondary) mounts.add(s.secondary);
  }
  const disks = [...mounts].map(mount => ({ mount, ...beszelDisk(stats, mount) }));

  const temps = {};
  for (const [label, value] of Object.entries(stats.t || {})) {
    if (typeof value === 'number') temps[label] = value;
  }
  const iowait = Array.isArray(stats.cpub) && typeof stats.cpub[2] === 'number' ? stats.cpub[2] : null;

  return {
    cpu: typeof stats.cpu === 'number' ? stats.cpu : null,
    ram: typeof stats.mp === 'number' ? stats.mp : null,
    temp: defaultTemp(temps),
    temps,
    disks,
    iowait,
    procs: null,
    uptime: Number(record?.info?.u) || null,
  };
}

/* Unraid's own web server proxies the API at /graphql, and refuses GET unless
   its sandbox is on, so every request here is a POST carrying the key. */
async function unraidQuery(ctx, query) {
  const { config, fetchJSON, normalizeBase } = ctx;
  if (!config.unraidUrl) ctx.fail('Enter the Unraid URL first.', { kind: ctx.KIND.INVALID });
  if (!config.unraidApiKey) ctx.fail('Enter the Unraid API key first.', { kind: ctx.KIND.INVALID });
  const r = await fetchJSON(normalizeBase(config.unraidUrl) + '/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': config.unraidApiKey },
    body: JSON.stringify({ query }),
    timeout: 8000,
  });
  if (r.status === 401 || r.status === 403) ctx.fail('Unraid rejected the API key', { kind: ctx.KIND.AUTH });
  if (r.status >= 400) ctx.fail('Unraid HTTP ' + r.status);
  /* Both a refused key and a key without the role answer 200 with an errors
     array, so the status code alone never reports an auth problem. */
  const problem = r.data?.errors?.[0];
  if (problem) {
    const code = problem.extensions?.code;
    const denied =
      code === 'FORBIDDEN' ||
      code === 'UNAUTHENTICATED' ||
      /permission|forbidden|unauthor|api key/i.test(problem.message || '');
    if (denied) ctx.fail('Unraid refused this API key or its role', { kind: ctx.KIND.AUTH });
    ctx.fail('Unraid could not answer the query');
  }
  if (!r.data?.data) ctx.fail('Unraid returned no data');
  return r.data.data;
}

const UNRAID_TEMPS = 'temperature { sensors { name current { value unit } } }';

function unraidCelsius(reading) {
  const v = Number(reading?.value);
  if (!Number.isFinite(v)) return null;
  switch (reading.unit) {
    case 'FAHRENHEIT':
      return ((v - 32) * 5) / 9;
    case 'KELVIN':
      return v - 273.15;
    case 'RANKINE':
      return ((v - 491.67) * 5) / 9;
    default:
      return v;
  }
}

function unraidTemps(temperature) {
  const out = {};
  for (const s of temperature?.sensors || []) {
    const c = unraidCelsius(s?.current);
    if (s?.name && c !== null) out[s.name] = c;
  }
  return out;
}

async function unraidSensorOptions(ctx) {
  const data = await unraidQuery(ctx, `{ metrics { ${UNRAID_TEMPS} } }`);
  const temperature = data.metrics?.temperature;
  /* Unraid ships temperature reporting off, and resolves the field to null
     rather than failing, so an empty picker would look like a broken key. */
  if (!temperature) ctx.fail('Turn on temperature reporting in Unraid first.', { kind: ctx.KIND.INVALID });
  const temps = unraidTemps(temperature);
  return { options: cpuFirst(Object.keys(temps)).map(name => ({ value: name, label: name })) };
}

const KB = 1024;
const kbToGb = v => (Number(v) || 0) / KB ** 2;

/* A named slot is a user share. '/' is the array as a whole. */
function unraidDisk(data, name) {
  if (name === '/') {
    const kb = data.array?.capacity?.kilobytes || {};
    const total = Number(kb.total) || 0;
    const used = Number(kb.used) || 0;
    return { usedPct: total > 0 ? (used / total) * 100 : 0, totalGb: kbToGb(total) };
  }
  const share = (data.shares || []).find(s => s?.name === name);
  const used = Number(share?.used) || 0;
  /* size is the share's own limit, and is 0 when none is set, which is the
     usual case. What is left on the pool is then the only total there is. */
  const limit = Number(share?.size) || 0;
  const total = limit > 0 ? limit : used + (Number(share?.free) || 0);
  return { usedPct: total > 0 ? (used / total) * 100 : 0, totalGb: kbToGb(total) };
}

async function systemSummaryUnraid(ctx) {
  const slots = ctx.config.slots || [];
  const wants = type => slots.some(s => s.type === type);
  /* The widget looks an empty slot up as '/'. */
  const mounts = new Set();
  for (const s of slots) {
    if (s.type !== 'disk') continue;
    mounts.add(s.primary || '/');
    if (s.secondary) mounts.add(s.secondary);
  }

  /* Shares and the array sit behind their own permissions, so they are only
     asked for when a slot needs them. */
  const parts = [`metrics { cpu { percentTotal } memory { percentTotal }${wants('temp') ? ' ' + UNRAID_TEMPS : ''} }`];
  parts.push('info { os { uptime } }');
  if ([...mounts].some(m => m !== '/')) parts.push('shares { name size used free }');
  if (mounts.has('/')) parts.push('array { capacity { kilobytes { total used } } }');

  const data = await unraidQuery(ctx, `{ ${parts.join(' ')} }`);
  const temps = unraidTemps(data.metrics?.temperature);

  /* info.os.uptime is the boot time, not an elapsed count. */
  const booted = Date.parse(data.info?.os?.uptime);
  const uptime = Number.isFinite(booted) ? Math.max(0, Math.round((Date.now() - booted) / 1000)) : null;

  return {
    cpu: typeof data.metrics?.cpu?.percentTotal === 'number' ? data.metrics.cpu.percentTotal : null,
    ram: typeof data.metrics?.memory?.percentTotal === 'number' ? data.metrics.memory.percentTotal : null,
    temp: defaultTemp(temps),
    temps,
    disks: [...mounts].map(mount => ({ mount, ...unraidDisk(data, mount) })),
    iowait: null,
    procs: null,
    uptime,
  };
}

/* ── Proxmox ─────────────────────────────────────────────────────────────── */

/* Proxmox listens on HTTPS only, so a bare host gets https:// rather than the
   http:// normalizeBase would add. */
function proxmoxAddress(raw) {
  const s = String(raw || '')
    .trim()
    .replace(/[?#].*$/, '');
  return !s || /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
}

function proxmoxBase(ctx) {
  const address = proxmoxAddress(ctx.config.proxmoxUrl);
  if (!address) ctx.fail('Enter the Proxmox URL first.', { kind: ctx.KIND.INVALID });
  return ctx.normalizeBase(address);
}

async function proxmoxGet(ctx, path) {
  const { config } = ctx;
  const base = proxmoxBase(ctx);
  const tokenId = String(config.proxmoxTokenId || '').trim();
  const secret = String(config.proxmoxSecret || '').trim();
  if (!tokenId || !secret) ctx.fail('Enter the token ID and secret first.', { kind: ctx.KIND.INVALID });
  /* A line break in either would split the header. */
  if (/[\s=]/.test(tokenId) || /[^A-Za-z0-9-]/.test(secret))
    ctx.fail('The token ID must look like user@realm!name.', { kind: ctx.KIND.INVALID });
  const r = await ctx.fetchJSON(`${base}/api2/json${path}`, {
    headers: { Authorization: `PVEAPIToken=${tokenId}=${secret}` },
    skipTls: config.proxmoxSkipTls === true,
  });
  if (r.status === 401) ctx.fail('Proxmox refused the token', { kind: ctx.KIND.AUTH });
  if (r.status === 403)
    ctx.fail('The token needs the PVEAuditor role', { kind: ctx.KIND.AUTH, code: 'auth.permission' });
  if (r.status >= 400) ctx.fail('Proxmox HTTP ' + r.status);
  if (!r.data || typeof r.data !== 'object' || !('data' in r.data)) ctx.fail('That address is not Proxmox');
  return r.data.data;
}

async function proxmoxNodes(ctx) {
  const list = await proxmoxGet(ctx, '/nodes');
  return (Array.isArray(list) ? list : []).filter(n => n && typeof n.node === 'string');
}

async function proxmoxNodeOptions(ctx) {
  const nodes = await proxmoxNodes(ctx);
  return { options: nodes.map(n => ({ value: n.node, label: n.node })) };
}

const GB = 1024 ** 3;
const pct = (used, total) => (Number(total) > 0 ? (Number(used) / Number(total)) * 100 : 0);

/* A blank slot is the node's root filesystem. A named one is a storage ID. */
const isRootFs = name => !name || name === '/';

async function systemSummaryProxmox(ctx) {
  const slots = ctx.config.slots || [];
  const mounts = new Set();
  for (const s of slots) {
    if (s.type !== 'disk') continue;
    mounts.add(isRootFs(s.primary) ? '/' : s.primary);
    if (s.secondary) mounts.add(isRootFs(s.secondary) ? '/' : s.secondary);
  }

  let name = ctx.config.proxmoxNode;
  if (!name) {
    const nodes = await proxmoxNodes(ctx);
    if (nodes.length === 1) name = nodes[0].node;
    else ctx.fail('Choose a node first.', { kind: ctx.KIND.INVALID });
  }

  const node = encodeURIComponent(name);
  const wantsStorage = [...mounts].some(m => m !== '/');
  const [status, storage] = await Promise.all([
    proxmoxGet(ctx, `/nodes/${node}/status`),
    wantsStorage ? proxmoxGet(ctx, `/nodes/${node}/storage`) : null,
  ]).catch(async e => {
    const nodes = await proxmoxNodes(ctx).catch(() => null);
    if (nodes && !nodes.some(n => n.node === name))
      ctx.fail(`Proxmox has no node called ${name}.`, { kind: ctx.KIND.INVALID });
    throw e;
  });
  const stores = Array.isArray(storage) ? storage : [];
  const disk = mount => {
    if (mount === '/') {
      const fs = status?.rootfs || {};
      return { usedPct: pct(fs.used, fs.total), totalGb: (Number(fs.total) || 0) / GB };
    }
    const s = stores.find(x => x?.storage === mount);
    return { usedPct: pct(s?.used, s?.total), totalGb: (Number(s?.total) || 0) / GB };
  };

  return {
    cpu: typeof status?.cpu === 'number' ? status.cpu * 100 : null,
    ram: status?.memory ? pct(status.memory.used, status.memory.total) : null,
    temp: null,
    temps: {},
    disks: [...mounts].map(mount => ({ mount, ...disk(mount) })),
    iowait: typeof status?.wait === 'number' ? status.wait * 100 : null,
    procs: null,
    uptime: typeof status?.uptime === 'number' ? status.uptime : null,
  };
}

/* ── TrueNAS ─────────────────────────────────────────────────────────────── */

/* Never send the key over http. TrueNAS revokes it. */
function truenasAddress(raw) {
  const s = String(raw || '')
    .trim()
    .replace(/[?#].*$/, '');
  return !s || /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
}

function truenasBase(ctx) {
  const address = truenasAddress(ctx.config.truenasUrl);
  if (!address) ctx.fail('Enter the TrueNAS URL first.', { kind: ctx.KIND.INVALID });
  if (/^http:\/\//i.test(address))
    ctx.fail('Use an https:// address. TrueNAS revokes an API key sent over http.', { kind: ctx.KIND.INVALID });
  return ctx.normalizeBase(address);
}

const isDenied = e => e?.rpc?.data?.errname === 'EACCES';

async function truenasSession(ctx, fn) {
  const base = truenasBase(ctx);
  const key = String(ctx.config.truenasKey || '').trim();
  if (!key) ctx.fail('Enter the TrueNAS API key first.', { kind: ctx.KIND.INVALID });
  try {
    return await ctx.jsonRpc(`${base}/api/current`, { skipTls: ctx.config.truenasSkipTls === true }, async session => {
      if ((await session.call('auth.login_with_api_key', [key])) !== true)
        ctx.fail('TrueNAS refused the API key', { kind: ctx.KIND.AUTH });
      return fn(session);
    });
  } catch (e) {
    if (e?.kind === 'upstream' && typeof e.status === 'number') ctx.fail('That address is not TrueNAS 25.04 or later');
    if (isDenied(e))
      ctx.fail('The API key needs the REPORTING_READ, POOL_READ and DATASET_READ roles', {
        kind: ctx.KIND.AUTH,
        code: 'auth.permission',
      });
    throw e;
  }
}

const REALTIME = 'reporting.realtime';

function truenasRealtime(session) {
  const next = session.notification('collection_update', p => p?.collection === REALTIME);
  return session.call('core.subscribe', [REALTIME]).then(() => next.then(p => p?.fields || {}));
}

async function truenasPoolUsage(session, names) {
  if (!names.length) return {};
  const rows = await session.call('pool.dataset.query', [
    [['id', 'in', names]],
    { extra: { retrieve_children: false } },
  ]);
  const out = {};
  for (const d of Array.isArray(rows) ? rows : []) {
    const used = Number(d?.used?.parsed) || 0;
    const total = used + (Number(d?.available?.parsed) || 0);
    if (typeof d?.id === 'string') out[d.id] = { usedPct: pct(used, total), totalGb: total / GB };
  }
  return out;
}

const finite = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

async function systemSummaryTrueNas(ctx) {
  const slots = ctx.config.slots || [];
  const net = ctx.config.network || {};
  const wantsUptime = net.enabled === true && net.mode === 'uptime';
  /* The widget looks an empty slot up as '/'. Here that is the first pool. */
  const mounts = new Set();
  for (const s of slots) {
    if (s.type !== 'disk') continue;
    mounts.add(String(s.primary || '').trim() || '/');
    const second = String(s.secondary || '').trim();
    if (second) mounts.add(second);
  }
  const wantsFirstPool = mounts.has('/');

  return truenasSession(ctx, async session => {
    const [fields, pools, info] = await Promise.all([
      truenasRealtime(session),
      wantsFirstPool ? session.call('pool.query', [[], { select: ['name'] }]) : null,
      wantsUptime ? session.call('system.info').catch(e => (isDenied(e) ? null : Promise.reject(e))) : null,
    ]);
    const first = (Array.isArray(pools) ? pools : []).find(p => typeof p?.name === 'string')?.name || '';
    const poolOf = mount => (mount === '/' ? first : mount);
    const usage = await truenasPoolUsage(session, [...new Set([...mounts].map(poolOf).filter(Boolean))]);
    const disk = mount => usage[poolOf(mount)] || { usedPct: 0, totalGb: 0 };

    const cpu = fields.cpu || {};
    const cores = Object.entries(cpu).filter(([k]) => /^cpu\d+$/.test(k));
    const coreTemps = cores.map(([, c]) => finite(c?.temp)).filter(t => t !== null);
    const temp = finite(cpu.cpu?.temp) ?? (coreTemps.length ? Math.max(...coreTemps) : null);
    const mem = fields.memory || {};
    const total = finite(mem.physical_memory_total);
    const available = finite(mem.physical_memory_available);
    /* Available memory leaves out the ZFS cache, which TrueNAS frees on demand. */
    const cache = finite(mem.arc_size) ?? 0;

    return {
      cpu: finite(cpu.cpu?.usage),
      ram: total && available !== null ? pct(Math.max(0, total - available - cache), total) : null,
      temp,
      temps: temp === null ? {} : { 0: temp },
      disks: [...mounts].map(mount => ({ mount, ...disk(mount) })),
      iowait: null,
      procs: null,
      uptime: finite(info?.uptime_seconds) === null ? null : Math.floor(info.uptime_seconds),
    };
  });
}

/* A counter is not a rate. Sources that report totals are turned into one here,
   against the previous reading for the same interface. The first reading has
   nothing to compare with and reports nothing.

   `at` is when the counters were taken, not when they were read. A source that
   publishes on its own schedule hands back the same totals to every poll in
   between, and dividing those by the time since the last poll reports zero
   traffic. Reading it twice is then the same reading, so the rate last worked
   out stands until the counters actually move. */
const _netPrev = new Map();

function rateFromTotals(ctx, key, at, rx, tx) {
  const prev = _netPrev.get(key);
  if (prev && at <= prev.at) return prev.rate;
  /** @type {{ rx: number, tx: number } | null} */
  let rate = null;
  /* Counters that went backwards mean the interface was reset or replaced.
     Skip the window rather than report a negative rate. */
  if (prev && rx >= prev.rx && tx >= prev.tx) {
    const seconds = (at - prev.at) / 1000;
    if (seconds > 0) {
      rate = { rx: Math.round((rx - prev.rx) / seconds), tx: Math.round((tx - prev.tx) / seconds) };
    }
  }
  ctx.remember(_netPrev, key, { at, rx, tx, rate });
  return rate;
}

function throughput(ctx) {
  return ctx.dispatchProvider(
    {
      glances: glancesThroughput,
      beszel: beszelThroughput,
      unraid: unraidThroughput,
    },
    { field: 'statProvider' },
  );
}

function interfaceOptions(ctx) {
  return ctx.dispatchProvider(
    {
      glances: glancesInterfaces,
      beszel: beszelInterfaces,
      unraid: unraidInterfaces,
    },
    { field: 'statProvider' },
  );
}

const chosenInterface = ctx => ctx.config.network?.interface || '';

/* ── Glances ─────────────────────────────────────────────────────────────── */

async function glancesInterfaces(ctx) {
  const options = glancesList(await glancesGet(ctx, 'network'))
    .filter(e => e?.interface_name)
    .map(e => ({ value: e.interface_name, label: e.alias || e.interface_name }));
  return { options };
}

async function glancesThroughput(ctx) {
  const name = chosenInterface(ctx);
  if (!name) ctx.fail('Choose a network interface first.', { kind: ctx.KIND.INVALID });
  const { data, version } = await glancesFetch(ctx, 'network');
  const e = glancesList(data).find(x => x?.interface_name === name);
  if (!e) ctx.fail(`Glances is not reporting the ${name} interface.`, { kind: ctx.KIND.INVALID });
  /* Version 5 reports the rate in `bytes_*`. Version 4 reports it in `*_rate_per_sec`
     and the bytes since the last update in `bytes_*`. Version 3 reports the bytes in
     the window and its length. */
  if (version === 5) {
    const rate = v => (typeof v === 'number' ? Math.round(v) : 0);
    return { rx: rate(e.bytes_recv), tx: rate(e.bytes_sent) };
  }
  const perSec = (rate, bytes) => {
    if (typeof rate === 'number') return Math.round(rate);
    const window = Number(e.time_since_update);
    return window > 0 ? Math.round((Number(bytes) || 0) / window) : 0;
  };
  return {
    rx: perSec(e.bytes_recv_rate_per_sec, e.rx),
    tx: perSec(e.bytes_sent_rate_per_sec, e.tx),
  };
}

/* ── Beszel ──────────────────────────────────────────────────────────────── */

async function beszelInterfaces(ctx) {
  const base = beszelBase(ctx);
  const id = ctx.config.beszelSystem;
  if (!id) ctx.fail('Choose a system first.', { kind: ctx.KIND.INVALID });
  const stats = await beszelLatest(ctx, base, id);
  const options = Object.keys(stats?.ni || {}).map(name => ({ value: name, label: name }));
  return { options: [{ value: BESZEL_ALL, label: 'All interfaces', labelKey: 'network.interface.all' }, ...options] };
}

const BESZEL_ALL = '*';

async function beszelThroughput(ctx) {
  const base = beszelBase(ctx);
  const id = ctx.config.beszelSystem;
  if (!id) ctx.fail('Choose a system first.', { kind: ctx.KIND.INVALID });
  const name = chosenInterface(ctx);
  if (!name) ctx.fail('Choose a network interface first.', { kind: ctx.KIND.INVALID });
  const record = await beszelFreshRecord(ctx, base, id);
  const stats = record?.stats;
  if (!stats) ctx.fail('Beszel has no readings for that system yet');

  /* Beszel already divides the whole host's traffic by its own interval. */
  if (name === BESZEL_ALL) {
    const b = Array.isArray(stats.b) ? stats.b : [];
    return { rx: Math.round(Number(b[1]) || 0), tx: Math.round(Number(b[0]) || 0) };
  }
  const row = stats.ni?.[name];
  if (!Array.isArray(row)) ctx.fail(`Beszel is not reporting the ${name} interface.`, { kind: ctx.KIND.INVALID });
  /* Per-interface entries carry totals, and a new record only lands once a
     minute, so the record's own timestamp is the window. */
  const at = Date.parse(record?.created) || 0;
  return rateFromTotals(ctx, `beszel|${base}|${id}|${name}`, at, Number(row[3]) || 0, Number(row[2]) || 0);
}

/* ── Unraid ──────────────────────────────────────────────────────────────── */

const UNRAID_NET = 'metrics { network { name bytesReceived bytesSent } }';

async function unraidInterfaces(ctx) {
  const data = await unraidQuery(ctx, `{ ${UNRAID_NET} }`);
  const options = (data.metrics?.network || []).filter(n => n?.name).map(n => ({ value: n.name, label: n.name }));
  return { options };
}

async function unraidThroughput(ctx) {
  const name = chosenInterface(ctx);
  if (!name) ctx.fail('Choose a network interface first.', { kind: ctx.KIND.INVALID });
  const data = await unraidQuery(ctx, `{ ${UNRAID_NET} }`);
  const n = (data.metrics?.network || []).find(x => x?.name === name);
  if (!n) ctx.fail(`Unraid is not reporting the ${name} interface.`, { kind: ctx.KIND.INVALID });
  const base = ctx.normalizeBase(ctx.config.unraidUrl);
  /* Unraid's counters move continuously, so the clock is the only window. */
  return rateFromTotals(
    ctx,
    `unraid|${base}|${name}`,
    Date.now(),
    Number(n.bytesReceived) || 0,
    Number(n.bytesSent) || 0,
  );
}
