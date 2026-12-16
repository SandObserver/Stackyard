const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { on, json, tagMatches, checkOrigin, getIp, readBodyCapped } = require('../router');
const { IS_DEMO, DEMO_READONLY_MSG } = require('../demo');
const { ICONS_PATH } = require('../config');
const { fetchUnchecked } = require('../proxy');
const log = require('../log');
const { remember } = require('../bounded-cache');
const { fail, KIND } = require('../api-error');
const { writeFileAtomic, removeStaleUploads, ICONS_WRITE_FAILURES } = require('../atomic-write');
const { sanitizeSvg } = require('../svg-sanitize');
const { sniffIconType } = require('../icon-sniff');

const ICON_EXT_RE = /\.(svg|png|ico)$/i;
const STEM_MAX_CHARS = 100;
/* NAME_MAX is 255 bytes. A suffix and the extension must still fit. */
const STEM_MAX_BYTES = 200;
const STALE_UPLOAD_MS = 3_600_000;

/** @param {number} code */
function unsafeNameChar(code) {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x061c ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

/** @param {string} lastPart @returns {string} */
function iconStem(lastPart) {
  const chars = [...lastPart.replace(ICON_EXT_RE, '')].filter(
    ch => !unsafeNameChar(/** @type {number} */ (ch.codePointAt(0))) && !'<>:"|?*'.includes(ch),
  );
  let stem = chars
    .join('')
    .replace(/^\.+/, '') /* no leading dots: not hidden, not '..' */
    .trim();
  stem = [...stem].slice(0, STEM_MAX_CHARS).join('');
  while (Buffer.byteLength(stem) > STEM_MAX_BYTES) stem = [...stem].slice(0, -1).join('');
  return stem.trim();
}

/* A safe, unused filename for an upload. Never reuse the submitted name: it
   overwrites an icon other apps still reference. Strip backslashes as well as
   slashes, because path.basename does not treat one as a separator on Linux.

   @param {string} dir @param {string} raw @param {string} ext from the content, with its dot
   @returns {string} */
function safeIconName(dir, raw, ext) {
  const stem = iconStem(String(raw).split(/[\\/]/).pop() || '') || 'icon';
  let candidate = `${stem}${ext}`;
  /* Bounded. An unbounded loop here is a way to spend the server's time. */
  for (let n = 2; n <= 999 && fs.existsSync(path.join(dir, candidate)); n++) {
    candidate = `${stem}-${n}${ext}`;
  }
  if (fs.existsSync(path.join(dir, candidate))) candidate = `${stem}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  return candidate;
}

/** The extension the bytes support, and the bytes to store. Null when the
    content is not a PNG, an ICO, or an SVG named as one.

    @param {string} filename @param {Buffer} data @returns {{ ext: string, data: Buffer } | null} */
function iconContent(filename, data) {
  const sniffed = sniffIconType(data);
  if (sniffed) return { ext: `.${sniffed}`, data };
  if (!/\.svg$/i.test(filename)) return null;
  const svg = sanitizeSvg(data.toString('utf8'));
  if (!/<(?:[\w-]+:)?svg[\s/>]/i.test(svg)) return null;
  return { ext: '.svg', data: Buffer.from(svg, 'utf8') };
}

const { ICON_MAX_BYTES } = require('../../../ui/js/limits.js');
const ICON_STREAM_MAX_BYTES = Math.round(ICON_MAX_BYTES * 1.25);
const { rateLimit } = require('../auth');
const { multipartBoundary, parseMultipartFile } = require('../parse-multipart');

const { searchIcons, lookupIcon, formatHint, fileUrl, rawFileUrl, SOURCE_IDS } = require('../icon-catalogs');

const ICON_CACHE_TTL = 24 * 60 * 60 * 1000;

on('GET', '/api/icons/search', async (req, res) => {
  const q = (new URL(req.url, 'http://x').searchParams.get('q') || '').trim();
  if (!q) return json(res, 200, { results: [] });
  if (IS_DEMO) {
    return json(res, 403, {
      error: 'Outbound requests are disabled in demo mode',
      kind: KIND.BLOCKED,
      code: 'blocked.demo',
    });
  }
  try {
    json(res, 200, { results: await searchIcons(q) });
  } catch (e) {
    fail(res, e, { status: 502 });
  }
});

on('GET', '/api/icons/variants', async (req, res) => {
  const ref = (new URL(req.url, 'http://x').searchParams.get('ref') || '').trim();
  if (!ref) return json(res, 200, { variants: [] });
  try {
    const hit = await lookupIcon(ref);
    json(res, 200, { variants: hit ? hit.variants : [] });
  } catch (e) {
    fail(res, e, { status: 502 });
  }
});

/* Refuse any name that does not match. The name goes into a CDN path. */
const CDN_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const CDN_ICON_MAX_BYTES = 512 * 1024;
const CDN_CACHE_MAX = 300;

/** @typedef {{at:number, status:number, body?:Buffer, type?:string}} CdnIconEntry */

/** @type {Map<string, CdnIconEntry>} */
const _cdnIcons = new Map();

/** @param {string} key @param {CdnIconEntry} entry */
function cdnCachePut(key, entry) {
  remember(_cdnIcons, key, entry, CDN_CACHE_MAX);
}

/* Returns null when the host failed. Do not cache that: the icon would stay
   missing for a day. */
async function fetchIconFile(source, name, ext) {
  const key = `${source}:${ext}:${name}`;
  const cached = _cdnIcons.get(key);
  if (cached && Date.now() - cached.at < ICON_CACHE_TTL) return cached;
  let r = await fetchUnchecked(fileUrl(source, name, ext), { binary: true });
  const mirror = r.status !== 200 ? rawFileUrl(source, name, ext) : '';
  if (mirror) r = await fetchUnchecked(mirror, { binary: true });
  if (r.status !== 200 && r.status !== 404) return null;
  const body = Buffer.isBuffer(r.data) ? r.data : Buffer.alloc(0);
  /** @type {CdnIconEntry} */
  let entry;
  if (r.status === 404 || !body.length || body.length > CDN_ICON_MAX_BYTES) entry = { at: Date.now(), status: 404 };
  else if (ext === 'svg')
    /* Must be sanitised. The file is served from this origin. */
    entry = {
      at: Date.now(),
      status: 200,
      body: Buffer.from(sanitizeSvg(body.toString('utf8'))),
      type: 'image/svg+xml',
    };
  else if (sniffIconType(body) === 'png') entry = { at: Date.now(), status: 200, body, type: 'image/png' };
  else entry = { at: Date.now(), status: 404 };
  cdnCachePut(key, entry);
  return entry;
}

on('GET', '/api/icons/cdn', async (req, res) => {
  const p = new URL(req.url, 'http://x').searchParams;
  const name = p.get('name') || '';
  const asked = (p.get('ext') || '').toLowerCase();
  const source = p.get('source') || 'di';
  if (!CDN_NAME_RE.test(name) || (asked && asked !== 'svg' && asked !== 'png') || !SOURCE_IDS.includes(source))
    return json(res, 400, { error: 'Unknown icon', kind: KIND.INVALID });

  const hint = asked || formatHint(source === 'di' ? name : `${source}:${name}`) || 'svg';
  const order = asked ? [asked] : hint === 'png' ? ['png', 'svg'] : ['svg', 'png'];
  const exts = order.filter(ext => fileUrl(source, name, ext));
  if (!exts.length) return json(res, 404, { error: 'Icon not found', kind: KIND.INVALID });

  for (const ext of exts) {
    const hit = _cdnIcons.get(`${source}:${ext}:${name}`);
    if (hit && Date.now() - hit.at < ICON_CACHE_TTL && hit.status === 200) return sendIcon(req, res, hit);
  }

  /** @type {CdnIconEntry | null} */
  let missed = null;
  for (const ext of exts) {
    /** @type {CdnIconEntry | null} */
    let entry = null;
    try {
      entry = await fetchIconFile(source, name, ext);
    } catch {}
    if (entry?.status === 200) return sendIcon(req, res, entry);
    if (entry) missed = entry;
  }
  /* Nothing was found, and at least one host never gave a definite answer. */
  if (!missed) return json(res, 502, { error: 'Icon could not be fetched', kind: KIND.UPSTREAM });
  sendIcon(req, res, missed);
});

/** @param {import('http').IncomingMessage} req @param {import('http').ServerResponse} res @param {CdnIconEntry} entry */
function sendIcon(req, res, entry) {
  if (entry.status !== 200 || !entry.body) return json(res, 404, { error: 'Icon not found', kind: KIND.INVALID });
  const etag = `"${crypto.createHash('sha256').update(entry.body).digest('base64url')}"`;
  const headers = { 'Cache-Control': 'private, max-age=86400', ETag: etag, 'X-Content-Type-Options': 'nosniff' };
  if (tagMatches(req.headers['if-none-match'], etag)) {
    res.writeHead(304, headers);
    return res.end();
  }
  res.writeHead(200, { ...headers, 'Content-Type': entry.type, 'Content-Length': entry.body.length });
  res.end(entry.body);
}

on('GET', '/api/icons/local', (_, res) => {
  try {
    fs.mkdirSync(ICONS_PATH, { recursive: true });
    json(res, 200, { files: fs.readdirSync(ICONS_PATH).filter(f => /\.(svg|png|ico)$/i.test(f)), demo: IS_DEMO });
  } catch (e) {
    fail(res, e, { status: 500 });
  }
});

on('POST', '/api/icons/upload', async (req, res) => {
  if (IS_DEMO) return json(res, 403, { error: DEMO_READONLY_MSG, kind: KIND.BLOCKED, code: 'blocked.read-only' });
  if (!checkOrigin(req, res)) return;
  try {
    const ip = getIp(req);
    const limited = rateLimit(ip, 'upload', 20, 3_600_000);
    if (limited) return json(res, 429, { error: limited, kind: KIND.BLOCKED, code: 'blocked.rate-limit' });
    const multipart = multipartBoundary(req.headers['content-type']);
    if ('error' in multipart) return json(res, 400, { error: multipart.error, kind: KIND.INVALID });
    const buf = await readBodyCapped(req, ICON_STREAM_MAX_BYTES);
    const { filename, data, fileParts } = parseMultipartFile(buf, multipart.boundary);
    if (!filename || !data?.length) return json(res, 400, { error: 'no file found in upload', kind: KIND.INVALID });
    if (fileParts > 1) return json(res, 400, { error: 'only one file per upload', kind: KIND.INVALID });
    if (!ICON_EXT_RE.test(filename))
      return json(res, 400, {
        error: 'only .svg, .png, .ico files allowed',
        kind: KIND.INVALID,
        code: 'invalid.file-type',
      });
    if (data.length > ICON_MAX_BYTES)
      return json(res, 400, { error: 'file too large (max 2 MB)', kind: KIND.INVALID, code: 'invalid.too-large' });
    const content = iconContent(filename, data);
    if (!content)
      return json(res, 400, {
        error: /\.svg$/i.test(filename) ? 'file is not a valid SVG image' : 'file is not a valid PNG or ICO image',
        kind: KIND.INVALID,
        code: 'invalid.file-type',
      });
    removeStaleUploads(ICONS_PATH, STALE_UPLOAD_MS);
    let saved = '';
    for (let attempt = 1; ; attempt++) {
      saved = safeIconName(ICONS_PATH, filename, content.ext);
      try {
        writeFileAtomic(path.join(ICONS_PATH, saved), content.data, {
          noReplace: true,
          failures: ICONS_WRITE_FAILURES,
        });
        break;
      } catch (e) {
        if (e.code !== 'EEXIST' || attempt >= 3) throw e;
      }
    }
    log.audit('icon uploaded', { filename: saved });
    json(res, 200, { ok: true, filename: saved });
  } catch (e) {
    if (e.oversize)
      return json(res, 400, { error: 'file too large (max 2 MB)', kind: KIND.INVALID, code: 'invalid.too-large' });
    fail(res, e, { status: 500 });
  }
});

module.exports = { safeIconName, ICON_MAX_BYTES };
