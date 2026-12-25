const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const { normalizeBase } = require('../src/widget-data');
const { KIND, WidgetError } = require('../src/api-error');

const dataFn = require(path.join(__dirname, '..', '..', 'ui', 'widgets', 'nowplaying', 'data.js'));
const { remember } = require('../src/bounded-cache');
const { serviceBase, serviceLink } = require('../../ui/js/service-link.js');

/* Minimal stand-in for the ctx widget-data.js builds. */
function ctxFor(config, payload) {
  return {
    config,
    normalizeBase,
    remember,
    serviceBase,
    serviceLink,
    fetchJSON: async () => ({ status: 200, data: payload }),
    KIND,
    fail(msg, opts) {
      throw new WidgetError(msg, opts);
    },
  };
}

test('plex names the player from the device title', async () => {
  const r = await dataFn(
    ctxFor(
      { provider: 'plex', plexUrl: 'https://plex.example.com', plexToken: 't' },
      {
        MediaContainer: {
          Metadata: [
            {
              type: 'movie',
              title: 'Arrival',
              duration: 6000,
              viewOffset: 3000,
              Player: { state: 'playing', title: 'Living Room TV', product: 'Plex for TV' },
            },
          ],
        },
      },
    ),
  );
  assert.equal(r.sessions.length, 1);
  assert.equal(r.sessions[0].player, 'Living Room TV');
  assert.equal(r.sessions[0].progress, 0.5);
});

test('plex falls back to the product when the device is unnamed', async () => {
  const r = await dataFn(
    ctxFor(
      { provider: 'plex', plexUrl: 'https://plex.example.com', plexToken: 't' },
      { MediaContainer: { Metadata: [{ type: 'movie', title: 'Arrival', Player: { product: 'Plex Web' } }] } },
    ),
  );
  assert.equal(r.sessions[0].player, 'Plex Web');
});

test('plex tolerates a session with no Player at all', async () => {
  const r = await dataFn(
    ctxFor(
      { provider: 'plex', plexUrl: 'https://plex.example.com', plexToken: 't' },
      { MediaContainer: { Metadata: [{ type: 'movie', title: 'Arrival' }] } },
    ),
  );
  assert.equal(r.sessions[0].player, '');
});

test('jellyfin prefers DeviceName over Client', async () => {
  const r = await dataFn(
    ctxFor({ provider: 'jellyfin', jellyfinUrl: 'https://jf.example.com', jellyfinKey: 'k' }, [
      {
        DeviceName: 'Bedroom Tablet',
        Client: 'Jellyfin Web',
        NowPlayingItem: { Type: 'Movie', Name: 'Dune', RunTimeTicks: 100 },
        PlayState: { PositionTicks: 25, IsPaused: true },
      },
    ]),
  );
  assert.equal(r.sessions[0].player, 'Bedroom Tablet');
  assert.equal(r.sessions[0].state, 'paused');
  assert.equal(r.sessions[0].progress, 0.25);
});

test('jellyfin falls back to Client when DeviceName is missing', async () => {
  const r = await dataFn(
    ctxFor({ provider: 'jellyfin', jellyfinUrl: 'https://jf.example.com', jellyfinKey: 'k' }, [
      { Client: 'Jellyfin Web', NowPlayingItem: { Type: 'Movie', Name: 'Dune' }, PlayState: {} },
    ]),
  );
  assert.equal(r.sessions[0].player, 'Jellyfin Web');
});

test('a jellyfin episode sends its series, season and episode apart', async () => {
  const r = await dataFn(
    ctxFor({ provider: 'jellyfin', jellyfinUrl: 'https://jf.example.com', jellyfinKey: 'k' }, [
      {
        NowPlayingItem: {
          Type: 'Episode',
          Name: 'Pilot',
          SeriesName: 'Severance',
          ParentIndexNumber: 1,
          IndexNumber: 2,
        },
        PlayState: {},
      },
      { NowPlayingItem: { Type: 'Episode', Name: 'Extra', SeriesName: 'Severance' }, PlayState: {} },
    ]),
  );
  const [a, b] = r.sessions;
  assert.deepEqual([a.subtitle, a.season, a.episode], ['Severance', 1, 2]);
  assert.deepEqual([b.subtitle, b.season, b.episode], ['Severance', null, null]);
});

test('navidrome names the player from playerName', async () => {
  const r = await dataFn(
    ctxFor(
      { provider: 'navidrome', navidromeUrl: 'https://nd.example.com', navidromeUser: 'u', navidromePassword: 'p' },
      {
        'subsonic-response': {
          status: 'ok',
          nowPlaying: {
            entry: [
              {
                title: 'Time',
                artist: 'Hans Zimmer',
                playerName: 'Kitchen Speaker',
                duration: 100,
                positionMs: 50000,
                state: 'playing',
              },
            ],
          },
        },
      },
    ),
  );
  assert.equal(r.sessions[0].player, 'Kitchen Speaker');
  assert.equal(r.sessions[0].progress, 0.5);
});

test('navidrome leaves player empty when the entry omits it', async () => {
  const r = await dataFn(
    ctxFor(
      { provider: 'navidrome', navidromeUrl: 'https://nd.example.com', navidromeUser: 'u', navidromePassword: 'p' },
      { 'subsonic-response': { status: 'ok', nowPlaying: { entry: [{ title: 'Time', artist: 'Hans Zimmer' }] } } },
    ),
  );
  assert.equal(r.sessions[0].player, '');
  assert.equal(r.sessions[0].progress, null);
});

test('progress never leaves 0..1 even when the source overruns', async () => {
  const r = await dataFn(
    ctxFor(
      { provider: 'plex', plexUrl: 'https://plex.example.com', plexToken: 't' },
      { MediaContainer: { Metadata: [{ type: 'movie', title: 'Arrival', duration: 100, viewOffset: 400 }] } },
    ),
  );
  assert.equal(r.sessions[0].progress, 1);
});

test('a plex session links to its item on the server that is playing it', async () => {
  const ctx = ctxFor({ provider: 'plex', plexUrl: 'http://10.0.0.5:32400', plexToken: 't' }, null);
  ctx.fetchJSON = async url =>
    url.endsWith('/identity')
      ? { status: 200, data: { MediaContainer: { machineIdentifier: 'abc123' } } }
      : { status: 200, data: { MediaContainer: { Metadata: [{ type: 'movie', title: 'Arrival', ratingKey: '42' }] } } };
  const r = await dataFn(ctx);
  assert.equal(
    r.sessions[0].link,
    'http://10.0.0.5:32400/web/index.html#!/server/abc123/details?key=%2Flibrary%2Fmetadata%2F42',
  );
  assert.equal(r.link, 'http://10.0.0.5:32400');
});

test('jellyfin, emby and navidrome sessions link to their item pages', async () => {
  const session = [{ ServerId: 's1', DeviceName: 'TV', NowPlayingItem: { Id: 'i9', Name: 'Arrival', Type: 'Movie' } }];
  const jf = await dataFn(
    ctxFor({ provider: 'jellyfin', jellyfinUrl: 'http://10.0.0.5:8096', jellyfinKey: 'k' }, session),
  );
  assert.equal(jf.sessions[0].link, 'http://10.0.0.5:8096/web/#/details?id=i9&serverId=s1');
  const em = await dataFn(ctxFor({ provider: 'emby', embyUrl: 'http://10.0.0.5:8920', embyKey: 'k' }, session));
  assert.equal(em.sessions[0].link, 'http://10.0.0.5:8920/web/index.html#!/item?id=i9&serverId=s1');
  const nd = await dataFn(
    ctxFor(
      { provider: 'navidrome', navidromeUrl: 'http://10.0.0.5:4533', navidromeUser: 'u', navidromePassword: 'p' },
      { 'subsonic-response': { status: 'ok', nowPlaying: { entry: [{ title: 'Song', albumId: 'al7' }] } } },
    ),
  );
  assert.equal(nd.sessions[0].link, 'http://10.0.0.5:4533/app/#/album/al7/show');
});

test('a media server only the server can reach gives no link', async () => {
  const r = await dataFn(
    ctxFor({ provider: 'jellyfin', jellyfinUrl: 'http://jellyfin:8096', jellyfinKey: 'k' }, [
      { NowPlayingItem: { Id: 'i9', Name: 'Arrival', Type: 'Movie' } },
    ]),
  );
  assert.equal(r.sessions[0].link, '');
  assert.equal(r.link, '');
});

test('a Link URL set by the reader becomes the base of the item link', async () => {
  const r = await dataFn(
    ctxFor(
      {
        provider: 'jellyfin',
        jellyfinUrl: 'http://jellyfin:8096',
        jellyfinKey: 'k',
        href: 'https://watch.example.com',
      },
      [{ ServerId: 's1', NowPlayingItem: { Id: 'i9', Name: 'Arrival', Type: 'Movie' } }],
    ),
  );
  assert.equal(r.sessions[0].link, 'https://watch.example.com/web/#/details?id=i9&serverId=s1');
});

test('a Link URL that points at a page opens that page for every item', async () => {
  const href = 'http://10.0.0.5:8096/web/index.html';
  const r = await dataFn(
    ctxFor({ provider: 'jellyfin', jellyfinUrl: 'http://jellyfin:8096', jellyfinKey: 'k', href }, [
      { ServerId: 's1', NowPlayingItem: { Id: 'i9', Name: 'Arrival', Type: 'Movie' } },
    ]),
  );
  assert.equal(r.sessions[0].link, href);
});

test('a typed Link URL on a name without a dot still gets Plex item links', async () => {
  const ctx = ctxFor(
    { provider: 'plex', plexUrl: 'http://plex:32400', plexToken: 't', href: 'http://nas:32400' },
    { MediaContainer: { machineIdentifier: 'm1', Metadata: [{ type: 'movie', title: 'Arrival', ratingKey: '7' }] } },
  );
  const r = await dataFn(ctx);
  assert.match(r.sessions[0].link, /^http:\/\/nas:32400\/web\/index\.html#!\/server\/m1\/details\?key=/);
});

for (const provider of ['jellyfin', 'emby']) {
  for (const [name, data] of [
    ['null', null],
    ['an empty body', ''],
    ['a sign-in page', { html: { body: 'Sign in' } }],
  ]) {
    test(`a ${provider} session reply that is ${name} fails instead of showing nothing playing`, async () => {
      const config = { provider, [`${provider}Url`]: 'http://10.0.0.5:8096', [`${provider}Key`]: 'k' };
      await assert.rejects(dataFn(ctxFor(config, data)), { name: 'WidgetError', kind: 'upstream' });
    });
  }
}

const SAME_NAME = {
  plex: [
    { provider: 'plex', plexUrl: 'https://plex.example.com', plexToken: 't' },
    {
      MediaContainer: {
        Metadata: [
          {
            type: 'movie',
            title: 'Arrival',
            sessionKey: '7',
            Session: { id: 'u4kq9z2mx7rc0pwd8yte' },
            Player: { title: 'Chrome' },
          },
          {
            type: 'movie',
            title: 'Dune',
            sessionKey: '8',
            Session: { id: 'b6nj3h5vs1lf8gxa0qoc' },
            Player: { title: 'Chrome' },
          },
        ],
      },
    },
    'u4kq9z2mx7rc0pwd8yte',
  ],
  jellyfin: [
    { provider: 'jellyfin', jellyfinUrl: 'https://jf.example.com', jellyfinKey: 'k' },
    [
      {
        Id: '3f9c2e1ab7d04c58a6e19b2d7f4c0e83',
        DeviceName: 'iPhone',
        NowPlayingItem: { Type: 'Movie', Name: 'Arrival' },
      },
      { Id: 'a81d6f0c4e2b4f97b3c5d9e1027f6a4b', DeviceName: 'iPhone', NowPlayingItem: { Type: 'Movie', Name: 'Dune' } },
    ],
    '3f9c2e1ab7d04c58a6e19b2d7f4c0e83',
  ],
  navidrome: [
    { provider: 'navidrome', navidromeUrl: 'https://nd.example.com', navidromeUser: 'u', navidromePassword: 'p' },
    {
      'subsonic-response': {
        status: 'ok',
        nowPlaying: {
          entry: [
            { title: 'Time', username: 'ann', playerId: 1, playerName: 'Browser' },
            { title: 'Home', username: 'bob', playerId: 2, playerName: 'Browser' },
          ],
        },
      },
    },
    'ann\u0000Browser',
  ],
};

for (const [provider, [config, payload, raw]] of Object.entries(SAME_NAME)) {
  test(`${provider} sessions on players with the same name get different ids`, async () => {
    const a = await dataFn(ctxFor(config, payload));
    const b = await dataFn(ctxFor(config, payload));
    const ids = a.sessions.map(s => s.id);
    assert.equal(ids.length, 2);
    assert.ok(ids.every(Boolean), 'every session has an id');
    assert.notEqual(ids[0], ids[1]);
    assert.deepEqual(
      b.sessions.map(s => s.id),
      ids,
      'the id is the same on the next poll',
    );
    assert.ok(!ids[0].includes(raw), 'the server session id is not passed through');
    assert.notEqual(ids[0], plainHash(raw), 'the id cannot be found by hashing a guess');
  });
}

const plainHash = raw => crypto.createHash('sha256').update(raw).digest('base64url').slice(0, 16);
const NAVIDROME = {
  provider: 'navidrome',
  navidromeUrl: 'https://nd.example.com',
  navidromeUser: 'u',
  navidromePassword: 'p',
};
const nowPlaying = entry => ({ 'subsonic-response': { status: 'ok', nowPlaying: { entry } } });

test('a navidrome session keeps its id when a new track reorders the list', async () => {
  const kitchen = { title: 'Time', username: 'ann', playerName: 'Kitchen' };
  const office = { title: 'Home', username: 'ann', playerName: 'Office' };
  const before = await dataFn(
    ctxFor(
      NAVIDROME,
      nowPlaying([
        { ...kitchen, playerId: 1 },
        { ...office, playerId: 2 },
      ]),
    ),
  );
  const after = await dataFn(
    ctxFor(
      NAVIDROME,
      nowPlaying([
        { ...office, title: 'Away', playerId: 1 },
        { ...kitchen, playerId: 2 },
      ]),
    ),
  );
  const idOf = (r, player) => r.sessions.find(s => s.player === player).id;
  assert.equal(idOf(after, 'Kitchen'), idOf(before, 'Kitchen'));
  assert.equal(idOf(after, 'Office'), idOf(before, 'Office'));
  assert.notEqual(idOf(after, 'Kitchen'), idOf(after, 'Office'));
});

test('sessions the source cannot tell apart still get different ids', async () => {
  const r = await dataFn(
    ctxFor(
      NAVIDROME,
      nowPlaying([
        { title: 'Time', username: 'ann', playerId: 1, playerName: 'Browser' },
        { title: 'Home', username: 'ann', playerId: 2, playerName: 'Browser' },
      ]),
    ),
  );
  const ids = r.sessions.map(s => s.id);
  assert.ok(ids.every(Boolean));
  assert.notEqual(ids[0], ids[1]);
});

test('a session the source does not identify has an empty id', async () => {
  const r = await dataFn(
    ctxFor(
      { provider: 'plex', plexUrl: 'https://plex.example.com', plexToken: 't' },
      { MediaContainer: { Metadata: [{ type: 'movie', title: 'Arrival' }] } },
    ),
  );
  assert.equal(r.sessions[0].id, '');
});

function navidromeCtx(config, payload) {
  const ctx = ctxFor({ provider: 'navidrome', navidromeUrl: 'https://nd.example.com', ...config }, payload);
  ctx.urls = [];
  ctx.fetchJSON = async url => {
    ctx.urls.push(new URL(url));
    return { status: 200, data: payload };
  };
  return ctx;
}

const ND_OK = { 'subsonic-response': { status: 'ok', nowPlaying: {} } };
const ndFailed = code => ({ 'subsonic-response': { status: 'failed', error: { code, message: 'x' } } });

test('navidrome with an API key sends only the key', async () => {
  const ctx = navidromeCtx({ navidromeApiKey: ' nds_abc ', navidromeUser: 'u', navidromePassword: 'p' }, ND_OK);
  await dataFn(ctx);
  const q = ctx.urls[0].searchParams;
  assert.equal(q.get('apiKey'), 'nds_abc');
  for (const p of ['u', 'p', 't', 's']) assert.equal(q.has(p), false, p);
});

test('navidrome without an API key signs in with a salted token', async () => {
  const ctx = navidromeCtx({ navidromeUser: 'u', navidromePassword: 'p' }, ND_OK);
  await dataFn(ctx);
  const q = ctx.urls[0].searchParams;
  assert.equal(q.has('apiKey'), false);
  assert.equal(q.get('u'), 'u');
  const md5 = crypto
    .createHash('md5')
    .update('p' + q.get('s'))
    .digest('hex');
  assert.equal(q.get('t'), md5);
});

test('navidrome needs an API key or both username and password', async () => {
  for (const config of [{}, { navidromeUser: 'u' }, { navidromePassword: 'p' }, { navidromeApiKey: '  ' }])
    await assert.rejects(dataFn(navidromeCtx(config, ND_OK)), { name: 'WidgetError', kind: KIND.INVALID });
});

test('navidrome names a rejected API key', async () => {
  await assert.rejects(dataFn(navidromeCtx({ navidromeApiKey: 'nds_bad' }, ndFailed(44))), {
    name: 'WidgetError',
    kind: KIND.AUTH,
    message: 'Navidrome rejected the API key',
  });
});

test('navidrome before 0.65.0 says it does not accept API keys', async () => {
  await assert.rejects(dataFn(navidromeCtx({ navidromeApiKey: 'nds_abc' }, ndFailed(10))), {
    name: 'WidgetError',
    kind: KIND.AUTH,
    message: /does not accept API keys/,
  });
});

test('navidrome names a rejected password without blaming a key', async () => {
  await assert.rejects(dataFn(navidromeCtx({ navidromeUser: 'u', navidromePassword: 'p' }, ndFailed(40))), {
    name: 'WidgetError',
    kind: KIND.AUTH,
    message: 'Navidrome rejected the request, check username and password',
  });
});
