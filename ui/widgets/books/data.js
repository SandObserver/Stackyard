const CAP = 16;
const enc = encodeURIComponent;
const clamp01 = n => Math.min(1, Math.max(0, n));
const cap = arr => (Array.isArray(arr) ? arr : []).slice(0, CAP);

const NAMES = { audiobookshelf: 'Audiobookshelf', komga: 'Komga', kavita: 'Kavita' };

function checked(ctx, r) {
  const name = NAMES[ctx.config.provider] || NAMES.audiobookshelf;
  if (r.status === 401 || r.status === 403) ctx.fail(`${name} auth failed (check API key)`, { kind: ctx.KIND.AUTH });
  if (r.status >= 400) ctx.fail(`${name} HTTP ${r.status}`);
  return r;
}
async function jget(ctx, base, path, headers) {
  return checked(
    ctx,
    await ctx.fetchJSON(base + path, {
      headers: Object.assign({ Accept: 'application/json' }, headers || {}),
      timeout: 8000,
    }),
  );
}
async function jpost(ctx, base, path, headers, body) {
  return checked(
    ctx,
    await ctx.fetchJSON(base + path, {
      method: 'POST',
      timeout: 8000,
      headers: Object.assign({ Accept: 'application/json', 'Content-Type': 'application/json' }, headers || {}),
      body: body != null ? JSON.stringify(body) : undefined,
    }),
  );
}
/* The reader's own word for a shelf, when the service has one. */
function listName(r) {
  const d = r && r.data;
  return (d && typeof d.name === 'string' && d.name) || '';
}
function shelvesOf(ctx) {
  const rows = Array.isArray(ctx.config.shelves) ? ctx.config.shelves : null;
  const list = rows && rows.length ? rows : [{ source: ctx.config.source, listId: ctx.config.listId }];
  return list.map(r => ({
    source: (r && r.source) || 'recently',
    listId: r && r.listId,
    label: r && typeof r.label === 'string' ? r.label.trim() : '',
  }));
}

async function absLibrary(ctx, base, hdr) {
  const r = await jget(ctx, base, '/api/libraries', hdr);
  const libs = (r.data && r.data.libraries) || [];
  const book = libs.find(l => l.mediaType === 'book') || libs[0];
  if (!book) ctx.fail('No Audiobookshelf library found');
  return book.id;
}
function absBook(li) {
  const md = (li.media && li.media.metadata) || {};
  const id = li.id || li.libraryItemId;
  const ump = li.userMediaProgress || li.mediaProgress || null;
  return {
    title: md.title || '',
    author: md.authorName || (Array.isArray(md.authors) ? md.authors.map(a => a.name).join(', ') : ''),
    progress: ump && ump.progress != null ? clamp01(+ump.progress) : null,
    finished: !!(ump && ump.isFinished),
    color: null,
    kind: 'book',
    path: id ? `/item/${enc(id)}` : '',
  };
}
async function absItems(ctx, base, hdr, lib, shelf) {
  if (shelf.source === 'list' && shelf.listId) {
    const [kind, id] = String(shelf.listId).split(':');
    if (kind === 'playlist') {
      const r = await jget(ctx, base, `/api/playlists/${enc(id)}`, hdr);
      return { name: listName(r), items: ((r.data && r.data.items) || []).map(it => it.libraryItem || it) };
    }
    const r = await jget(ctx, base, `/api/collections/${enc(id)}`, hdr);
    return { name: listName(r), items: (r.data && r.data.books) || [] };
  }
  if (shelf.source === 'unread') {
    const f = Buffer.from('not-finished').toString('base64');
    const r = await jget(
      ctx,
      base,
      `/api/libraries/${enc(lib)}/items?filter=progress.${f}&sort=addedAt&desc=1&limit=${CAP}`,
      hdr,
    );
    return { name: '', items: (r.data && r.data.results) || [] };
  }
  const r = await jget(ctx, base, `/api/libraries/${enc(lib)}/items?sort=addedAt&desc=1&limit=${CAP}`, hdr);
  return { name: '', items: (r.data && r.data.results) || [] };
}
async function abs(ctx) {
  const base = ctx.normalizeBase(ctx.config.absUrl);
  const key = ctx.config.absKey;
  if (!base || !key) ctx.fail('Audiobookshelf URL and API key required', { kind: ctx.KIND.INVALID });
  const hdr = { Authorization: 'Bearer ' + key };
  const lib = await absLibrary(ctx, base, hdr);
  const shelves = [];
  for (const shelf of shelvesOf(ctx)) {
    const { name, items } = await absItems(ctx, base, hdr, lib, shelf);
    shelves.push({
      source: shelf.source,
      name: shelf.label || name,
      books: cap(items)
        .map(absBook)
        .filter(b => b.title),
    });
  }
  return { provider: 'audiobookshelf', shelves };
}
async function absLists(ctx) {
  const base = ctx.normalizeBase(ctx.config.absUrl);
  const key = ctx.config.absKey;
  if (!base || !key) ctx.fail('Audiobookshelf URL and API key required', { kind: ctx.KIND.INVALID });
  const hdr = { Authorization: 'Bearer ' + key };
  const lib = await absLibrary(ctx, base, hdr);
  const out = [];
  const c = await jget(ctx, base, `/api/libraries/${enc(lib)}/collections`, hdr);
  for (const col of (c.data && c.data.results) || c.data || [])
    if (col && col.id) out.push({ value: 'collection:' + col.id, label: col.name || 'Collection' });
  const p = await jget(ctx, base, `/api/libraries/${enc(lib)}/playlists`, hdr);
  for (const pl of (p.data && p.data.results) || p.data || [])
    if (pl && pl.id) out.push({ value: 'playlist:' + pl.id, label: pl.name || 'Playlist' });
  return { options: out };
}

function komgaBook(b) {
  const md = b.metadata || {};
  const authors = Array.isArray(md.authors) ? md.authors : [];
  const writer = authors.find(a => /writer|author/i.test(a.role || '')) || authors[0];
  const rp = b.readProgress || null;
  const pages = (b.media && b.media.pagesCount) || 0;
  /** @type {number | null} */
  let progress = null;
  if (rp) progress = rp.completed ? 1 : pages > 0 && rp.page ? clamp01(rp.page / pages) : null;
  return {
    title: md.title || b.name || '',
    author: writer ? writer.name : '',
    progress,
    finished: !!(rp && rp.completed),
    color: null,
    kind: 'book',
    path: b.id ? `/book/${enc(b.id)}` : '',
  };
}
/* The books endpoint carries no list name, so the same listing the settings
   picker uses is read back. Only for a shelf the reader has not named. */
async function komgaListName(ctx, base, hdr, listId) {
  const r = await jget(ctx, base, `/api/v1/readlists?size=100`, hdr).catch(() => null);
  if (!r) return '';
  const hit = ((r.data && r.data.content) || []).find(l => l && String(l.id) === String(listId));
  return (hit && hit.name) || '';
}
async function komga(ctx) {
  const base = ctx.normalizeBase(ctx.config.komgaUrl);
  const key = ctx.config.komgaKey;
  if (!base || !key) ctx.fail('Komga URL and API key required', { kind: ctx.KIND.INVALID });
  const hdr = { 'X-API-Key': key };
  const shelves = [];
  for (const shelf of shelvesOf(ctx)) {
    let path;
    if (shelf.source === 'list' && shelf.listId) path = `/api/v1/readlists/${enc(shelf.listId)}/books?size=${CAP}`;
    else if (shelf.source === 'unread') path = `/api/v1/books/ondeck?size=${CAP}`;
    else path = `/api/v1/books/latest?size=${CAP}`;
    const r = await jget(ctx, base, path, hdr);
    const content = (r.data && r.data.content) || (Array.isArray(r.data) ? r.data : []);
    let name = shelf.label;
    if (!name && shelf.source === 'list' && shelf.listId) name = await komgaListName(ctx, base, hdr, shelf.listId);
    shelves.push({
      source: shelf.source,
      name,
      books: cap(content)
        .map(komgaBook)
        .filter(b => b.title),
    });
  }
  return { provider: 'komga', shelves };
}
async function komgaLists(ctx) {
  const base = ctx.normalizeBase(ctx.config.komgaUrl);
  const key = ctx.config.komgaKey;
  if (!base || !key) ctx.fail('Komga URL and API key required', { kind: ctx.KIND.INVALID });
  const r = await jget(ctx, base, `/api/v1/readlists?size=100`, { 'X-API-Key': key });
  const content = (r.data && r.data.content) || [];
  return { options: content.filter(l => l && l.id).map(l => ({ value: String(l.id), label: l.name || 'Read list' })) };
}

async function kavitaToken(ctx, base, key) {
  const r = await jpost(ctx, base, `/api/Plugin/authenticate?apiKey=${enc(key)}&pluginName=Stackyard`, null, null);
  if (!(r.data && r.data.token)) ctx.fail('Kavita auth failed (check API key)', { kind: ctx.KIND.AUTH });
  return r.data.token;
}
function kavitaSeries(s) {
  const pages = +s.pages || 0,
    read = +s.pagesRead || 0;
  return {
    title: s.name || s.originalName || '',
    author: '',
    progress: pages > 0 ? clamp01(read / pages) : null,
    finished: pages > 0 && read >= pages,
    color: s.primaryColor || null,
    kind: 'series',
    path: s.libraryId != null && s.id != null ? `/library/${enc(s.libraryId)}/series/${enc(s.id)}` : '',
  };
}
function kavitaItemName(it) {
  const series = String(it.seriesName || '').trim();
  const title = String(it.title || '').trim();
  if (!series) return title;
  if (!title || title === series) return series;
  return `${series}, ${title}`;
}

async function kavitaList(ctx, base, hdr, shelf) {
  if (shelf.source === 'list' && shelf.listId) {
    const r = await jget(ctx, base, `/api/ReadingList/items?readingListId=${enc(shelf.listId)}`, hdr);
    return (Array.isArray(r.data) ? r.data : []).map(it => ({
      name: kavitaItemName(it),
      pages: it.pagesTotal,
      pagesRead: it.pagesRead,
      primaryColor: it.primaryColor,
      id: it.seriesId,
      libraryId: it.libraryId,
    }));
  }
  if (shelf.source === 'unread') {
    const r = await jpost(ctx, base, `/api/Series/on-deck?pageSize=${CAP}`, hdr, {});
    return Array.isArray(r.data) ? r.data : [];
  }
  const r = await jpost(ctx, base, `/api/Series/recently-added-v2?pageSize=${CAP}`, hdr, {
    statements: [],
    combination: 1,
    limitTo: CAP,
    sortOptions: { sortField: 2, isAscending: false },
  });
  return Array.isArray(r.data) ? r.data : [];
}
/* Same as Komga: the items endpoint carries no list title. */
async function kavitaListName(ctx, base, hdr, listId) {
  const r = await jpost(ctx, base, `/api/ReadingList/lists?PageNumber=1&PageSize=100&includePromoted=true`, hdr).catch(
    () => null,
  );
  if (!r) return '';
  const arr = Array.isArray(r.data) ? r.data : (r.data && r.data.content) || [];
  const hit = arr.find(l => l && String(l.id) === String(listId));
  return (hit && (hit.title || hit.name)) || '';
}
async function kavita(ctx) {
  const base = ctx.normalizeBase(ctx.config.kavitaUrl);
  const key = ctx.config.kavitaKey;
  if (!base || !key) ctx.fail('Kavita URL and API key required', { kind: ctx.KIND.INVALID });
  const tok = await kavitaToken(ctx, base, key);
  const hdr = { Authorization: 'Bearer ' + tok };
  const shelves = [];
  for (const shelf of shelvesOf(ctx)) {
    const list = await kavitaList(ctx, base, hdr, shelf);
    let name = shelf.label;
    if (!name && shelf.source === 'list' && shelf.listId) name = await kavitaListName(ctx, base, hdr, shelf.listId);
    shelves.push({
      source: shelf.source,
      name,
      books: cap(list)
        .map(kavitaSeries)
        .filter(b => b.title),
    });
  }
  return { provider: 'kavita', shelves };
}
async function kavitaLists(ctx) {
  const base = ctx.normalizeBase(ctx.config.kavitaUrl);
  const key = ctx.config.kavitaKey;
  if (!base || !key) ctx.fail('Kavita URL and API key required', { kind: ctx.KIND.INVALID });
  const tok = await kavitaToken(ctx, base, key);
  const r = await jpost(ctx, base, `/api/ReadingList/lists?PageNumber=1&PageSize=100&includePromoted=true`, {
    Authorization: 'Bearer ' + tok,
  });
  const arr = Array.isArray(r.data) ? r.data : (r.data && r.data.content) || [];
  return {
    options: arr.filter(l => l && l.id).map(l => ({ value: String(l.id), label: l.title || l.name || 'Reading list' })),
  };
}

module.exports = async ctx => {
  const wantLists = ctx.endpoint === 'lists';
  const out = await ctx.dispatchProvider(
    {
      audiobookshelf: c => (wantLists ? absLists(c) : abs(c)),
      komga: c => (wantLists ? komgaLists(c) : komga(c)),
      kavita: c => (wantLists ? kavitaLists(c) : kavita(c)),
    },
    {
      /* No onError. A thrown failure must reach the poll lifecycle. */
      default: 'audiobookshelf',
    },
  );
  if (wantLists) return out;
  const { absUrl, komgaUrl, kavitaUrl } = ctx.config;
  const url = { audiobookshelf: absUrl, komga: komgaUrl, kavita: kavitaUrl }[out.provider];
  const shelves = out.shelves.map(sh => ({
    ...sh,
    books: sh.books.map(({ path, ...b }) => ({ ...b, link: path ? ctx.serviceLink(ctx.config.href, url, path) : '' })),
  }));
  return { ...out, shelves, link: ctx.serviceLink(ctx.config.href, url) };
};
