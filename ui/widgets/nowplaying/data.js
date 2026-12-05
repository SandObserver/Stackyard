/* Returns { provider, link, sessions: [{ id, title, subtitle, progress, state,
   type, player, link }] }. progress is 0..1, or null when the source has no
   duration. id is '' when the source names no session, and unique within one
   reply. */

const crypto = require('crypto');

const MAX = 5;

const plexMachineIds = new Map();

const linkFor = (ctx, url, path) => ctx.serviceLink(ctx.config.href, url, path);

/* Keep the key. Without it any viewer can recover a Navidrome username from its id by guessing. */
const ID_KEY = crypto.randomBytes(32);
const sessionId = raw =>
  raw == null || raw === ''
    ? ''
    : crypto.createHmac('sha256', ID_KEY).update(String(raw)).digest('base64url').slice(0, 16);

const uniqueIds = sessions => {
  const seen = new Map();
  return sessions.map(s => {
    if (!s.id) return s;
    const n = seen.get(s.id) || 0;
    seen.set(s.id, n + 1);
    return n ? { ...s, id: `${s.id}.${n}` } : s;
  });
};

async function plexMachineId(ctx, base, token) {
  if (plexMachineIds.has(base)) return plexMachineIds.get(base);
  const r = await ctx.fetchJSON(`${base}/identity`, {
    headers: { Accept: 'application/json', 'X-Plex-Token': token },
    timeout: 5000,
  });
  const id = (r.status < 400 && r.data?.MediaContainer?.machineIdentifier) || '';
  if (id) ctx.remember(plexMachineIds, base, id);
  return id;
}

function authErr(r) {
  return r.status === 401 || r.status === 403;
}

async function plex(ctx) {
  const base = ctx.normalizeBase(ctx.config.plexUrl);
  const token = ctx.config.plexToken;
  if (!base || !token) ctx.fail('Plex URL and token required', { kind: ctx.KIND.INVALID });
  /* Plex returns XML unless JSON is requested. */
  const r = await ctx.fetchJSON(`${base}/status/sessions`, {
    headers: { Accept: 'application/json', 'X-Plex-Token': token },
    timeout: 8000,
  });
  if (authErr(r)) ctx.fail('Plex auth failed (check token)', { kind: ctx.KIND.AUTH });
  if (r.status >= 400) ctx.fail('Plex HTTP ' + r.status);
  let list = (r.data && r.data.MediaContainer && r.data.MediaContainer.Metadata) || [];
  if (!Array.isArray(list)) list = [list];
  const reachable = ctx.serviceBase(ctx.config.href, ctx.config.plexUrl);
  const machine = reachable && list.length ? await plexMachineId(ctx, base, token).catch(() => '') : '';
  return list.map(m => {
    const type = (m.type || '').toLowerCase();
    let title = m.title || '',
      subtitle = '';
    if (type === 'episode') subtitle = m.grandparentTitle || '';
    else if (type === 'track') subtitle = m.grandparentTitle || m.parentTitle || '';
    const dur = +m.duration || 0,
      off = +m.viewOffset || 0; // milliseconds
    const progress = dur > 0 ? Math.min(1, Math.max(0, off / dur)) : null;
    const pstate = (m.Player && m.Player.state) || 'playing'; // playing | paused | buffering
    const player = (m.Player && (m.Player.title || m.Player.product)) || '';
    const link =
      machine && m.ratingKey
        ? linkFor(
            ctx,
            ctx.config.plexUrl,
            `/web/index.html#!/server/${machine}/details?key=${encodeURIComponent(`/library/metadata/${m.ratingKey}`)}`,
          )
        : linkFor(ctx, ctx.config.plexUrl);
    return {
      id: sessionId(m.Session?.id || m.sessionKey),
      title,
      subtitle,
      progress,
      state: pstate === 'paused' ? 'paused' : 'playing',
      type,
      player,
      link,
    };
  });
}

async function jellyfinLike(ctx, provider) {
  const base = ctx.normalizeBase(provider === 'emby' ? ctx.config.embyUrl : ctx.config.jellyfinUrl);
  const key = provider === 'emby' ? ctx.config.embyKey : ctx.config.jellyfinKey;
  const name = provider === 'emby' ? 'Emby' : 'Jellyfin';
  if (!base || !key) ctx.fail(name + ' URL and API key required', { kind: ctx.KIND.INVALID });
  /* Header auth. Jellyfin deprecated the api_key query param. */
  const authHeaders = provider === 'emby' ? { 'X-Emby-Token': key } : { Authorization: `MediaBrowser Token="${key}"` };
  const r = await ctx.fetchJSON(`${base}/Sessions`, { headers: authHeaders, timeout: 8000 });
  if (authErr(r)) ctx.fail(name + ' auth failed', { kind: ctx.KIND.AUTH });
  if (r.status >= 400) ctx.fail(name + ' HTTP ' + r.status);
  if (!Array.isArray(r.data)) ctx.fail(name + ' sent a reply without a session list');
  const list = r.data;
  const url = provider === 'emby' ? ctx.config.embyUrl : ctx.config.jellyfinUrl;
  const itemLink = (itemId, serverId) => {
    if (!itemId) return linkFor(ctx, url);
    const q = `id=${encodeURIComponent(itemId)}&serverId=${encodeURIComponent(serverId || '')}`;
    return linkFor(ctx, url, provider === 'emby' ? `/web/index.html#!/item?${q}` : `/web/#/details?${q}`);
  };
  const out = [];
  for (const s of list) {
    const np = s.NowPlayingItem;
    if (!np) continue;
    const ps = s.PlayState || {};
    const t = np.Type || '';
    let title = np.Name || '',
      subtitle = '';
    if (t === 'Episode') {
      subtitle = np.SeriesName || '';
      if (np.ParentIndexNumber != null && np.IndexNumber != null)
        subtitle = (np.SeriesName ? np.SeriesName + ' · ' : '') + `S${np.ParentIndexNumber}E${np.IndexNumber}`;
    } else if (t === 'Audio') {
      subtitle = np.AlbumArtist || np.Album || '';
    }
    const run = +np.RunTimeTicks || 0,
      pos = +ps.PositionTicks || 0;
    out.push({
      id: sessionId(s.Id),
      title,
      subtitle,
      progress: run > 0 ? Math.min(1, pos / run) : null,
      state: ps.IsPaused ? 'paused' : 'playing',
      type: t.toLowerCase(),
      player: s.DeviceName || s.Client || '',
      link: itemLink(np.Id, s.ServerId),
    });
  }
  return out;
}

async function navidrome(ctx) {
  const base = ctx.normalizeBase(ctx.config.navidromeUrl);
  const key = (ctx.config.navidromeApiKey || '').trim(),
    user = ctx.config.navidromeUser,
    pass = ctx.config.navidromePassword;
  if (!base) ctx.fail('Navidrome URL required', { kind: ctx.KIND.INVALID });
  if (!key && (!user || !pass))
    ctx.fail('Enter a Navidrome API key, or a username and password', { kind: ctx.KIND.INVALID });
  let auth;
  if (key) {
    /* Do not add u, p, t or s next to apiKey. Navidrome rejects the request. */
    auth = `apiKey=${encodeURIComponent(key)}`;
  } else {
    /* md5(password + salt) is the Subsonic API's authentication token. Anything
       stronger fails to authenticate, and the only alternative the protocol
       offers is the password in clear text. Not a password hash at rest. CodeQL
       flags it as js/insufficient-password-hash and the alert is dismissed. */
    const salt = crypto.randomBytes(6).toString('hex');
    const token = crypto
      .createHash('md5')
      .update(pass + salt)
      .digest('hex');
    auth = `u=${encodeURIComponent(user)}&t=${token}&s=${salt}`;
  }
  const url = `${base}/rest/getNowPlaying?${auth}&v=1.16.1&c=stackyard&f=json`;
  const r = await ctx.fetchJSON(url, { timeout: 8000 });
  if (r.status >= 400) ctx.fail('Navidrome HTTP ' + r.status);
  const sr = r.data && r.data['subsonic-response'];
  if (sr && sr.status === 'failed') {
    const code = sr.error && sr.error.code;
    if (key && code === 44) ctx.fail('Navidrome rejected the API key', { kind: ctx.KIND.AUTH });
    if (key && code === 10)
      ctx.fail('This Navidrome version does not accept API keys. Update to 0.65.0, or use a username and password.', {
        kind: ctx.KIND.AUTH,
      });
    ctx.fail(
      key
        ? 'Navidrome rejected the request, check the API key'
        : 'Navidrome rejected the request, check username and password',
      { kind: ctx.KIND.AUTH },
    );
  }
  let entries = (sr && sr.nowPlaying && sr.nowPlaying.entry) || [];
  if (!Array.isArray(entries)) entries = [entries];
  return entries.map(e => {
    const dur = +e.duration || 0; // Subsonic duration is seconds
    const pos = e.positionMs != null ? +e.positionMs : null; // OpenSubsonic playbackReport (Navidrome >= 0.62), ms
    const progress = pos != null && dur > 0 ? Math.min(1, Math.max(0, pos / (dur * 1000))) : null;
    const state = e.state === 'paused' ? 'paused' : 'playing'; // starting/playing -> playing
    return {
      /* Not playerId. Navidrome numbers entries by list position, which changes on every new track. */
      id: e.username || e.playerName ? sessionId(`${e.username || ''}\u0000${e.playerName || ''}`) : '',
      title: e.title || '',
      subtitle: e.artist || e.album || '',
      progress,
      state,
      type: 'track',
      player: e.playerName || '',
      link: e.albumId
        ? linkFor(ctx, ctx.config.navidromeUrl, `/app/#/album/${encodeURIComponent(e.albumId)}/show`)
        : linkFor(ctx, ctx.config.navidromeUrl),
    };
  });
}

module.exports = async function (ctx) {
  const provider = ctx.config.provider || '';
  let sessions;
  if (provider === 'plex') sessions = await plex(ctx);
  else if (provider === 'jellyfin' || provider === 'emby') sessions = await jellyfinLike(ctx, provider);
  else if (provider === 'navidrome') sessions = await navidrome(ctx);
  else ctx.fail('No media server configured', { kind: ctx.KIND.INVALID });
  const base = { plex: 'plexUrl', jellyfin: 'jellyfinUrl', emby: 'embyUrl', navidrome: 'navidromeUrl' }[provider];
  return {
    provider,
    sessions: uniqueIds(sessions.filter(s => s.title).slice(0, MAX)),
    link: linkFor(ctx, ctx.config[base]),
  };
};
