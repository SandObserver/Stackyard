// @ts-check
/* SECURITY INVARIANT: these URLs may only ever be assigned to an <img src>. A
   user-uploaded SVG loaded that way cannot execute script. Inlined into the DOM
   it can. */
const LOCAL_ICONS = new Set();
/* The demo blocks outbound requests, so its icon proxy only ever fails. */
let _proxy = true;

/** @returns {Promise<number>} the HTTP status, or 0 when the API did not answer */
export async function loadLocalIcons() {
  try {
    const r = await fetch('/api/icons/local', { cache: 'no-store' });
    if (r.ok) {
      const d = await r.json();
      /* Mutate the existing Set. Reassigning it leaves every other module
         holding a stale reference. */
      LOCAL_ICONS.clear();
      (d.files || []).forEach(f => LOCAL_ICONS.add(f));
      _proxy = d.demo !== true;
    }
    return r.status;
  } catch {
    return 0;
  }
}

/* Percent-encode the filename only, never the '/icons/' prefix, or the
   separator is escaped too. */
const iconPath = filename => `/icons/${encodeURIComponent(filename)}`;

export function resolveIcon(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  raw = raw.trim();
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    const filename = raw.split('/').pop().split('?')[0];
    return LOCAL_ICONS.has(filename) ? iconPath(filename) : raw;
  }
  const filename = raw.split('/').pop();
  return LOCAL_ICONS.has(filename) ? iconPath(filename) : '';
}

/* The catalogues a name can come from, in the order the picker ranks them. A
   bare name is dashboard-icons: every icon saved before the other three
   existed is written that way. */
const SOURCES = ['di', 'selfhst', 'simple', 'lobe'];

const CDN_BASE = {
  di: 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons',
  selfhst: 'https://cdn.jsdelivr.net/gh/selfhst/icons',
  simple: 'https://cdn.jsdelivr.net/gh/simple-icons/simple-icons/icons',
  lobe: 'https://cdn.jsdelivr.net/gh/lobehub/lobe-icons/packages/static-svg/icons',
};

/** Split a stored reference into its catalogue and slug. */
export function splitIconRef(raw) {
  const s = String(raw || '').trim();
  const i = s.indexOf(':');
  if (i > 0) {
    const source = s.slice(0, i);
    if (SOURCES.includes(source)) return { source, slug: s.slice(i + 1) };
  }
  return { source: 'di', slug: s };
}

/* CDN names only. The catalogue is lowercase, hyphenated and case-sensitive; a
   local filesystem may hold two names differing by case. */
export function cdnIconName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Keep the catalogue prefix, normalise only the slug after it. */
export function cdnIconRef(raw) {
  const { source, slug } = splitIconRef(raw);
  const name = cdnIconName(slug);
  if (!name) return '';
  return source === 'di' ? name : `${source}:${name}`;
}

function cdnFileUrl(source, slug, ext) {
  if (source === 'simple' || source === 'lobe') return ext === 'svg' ? `${CDN_BASE[source]}/${slug}.svg` : '';
  return `${CDN_BASE[source]}/${ext}/${slug}.${ext}`;
}

function proxiedCdnUrl(url) {
  for (const source of SOURCES) {
    const base = `${CDN_BASE[source]}/`;
    if (!url.startsWith(base)) continue;
    const rest = url.slice(base.length);
    const svgOnly = source === 'simple' || source === 'lobe';
    const m = svgOnly ? /^([^/?#]+)\.(svg)$/.exec(rest) : /^(svg|png)\/([^/?#]+)\.\1$/.exec(rest);
    if (!m) return '';
    const [slug, ext] = svgOnly ? [m[1], m[2]] : [m[2], m[1]];
    return `/api/icons/cdn?name=${encodeURIComponent(slug)}&ext=${ext}&source=${source}`;
  }
  return '';
}

/** The catalogue name and slug of a stored icon, when the stored text is a
    catalogue address or a prefixed reference rather than a name.
    @param {unknown} raw @returns {{ name: string, source: string }|null} */
export function iconRefLabel(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return null;
  if (s.startsWith('https://')) {
    for (const source of SOURCES) {
      const base = `${CDN_BASE[source]}/`;
      if (!s.startsWith(base)) continue;
      const rest = s.slice(base.length);
      const svgOnly = source === 'simple' || source === 'lobe';
      const m = svgOnly ? /^([^/?#]+)\.svg$/.exec(rest) : /^(?:svg|png|webp)\/([^/?#]+)\.(?:svg|png|webp)$/.exec(rest);
      return m ? { name: m[1], source } : null;
    }
    return null;
  }
  if (s.includes('/') || !s.includes(':')) return null;
  const { source, slug } = splitIconRef(s);
  return slug && s.startsWith(`${source}:`) ? { name: slug, source } : null;
}

/** Load catalogue files through the server. A direct load tells the CDN which
    services this dashboard shows.
    @param {string} url @returns {string} */
export function throughServer(url) {
  return (_proxy && proxiedCdnUrl(url)) || url;
}

export function iconChain(rawIcon) {
  if (typeof rawIcon !== 'string' || !rawIcon) return [];
  const localUrl = resolveIcon(rawIcon);
  if (rawIcon.startsWith('http://') || rawIcon.startsWith('https://')) {
    const chain = localUrl && localUrl !== rawIcon ? [localUrl] : [];
    chain.push(throughServer(rawIcon));
    return chain;
  }
  const name = rawIcon
    .replace(/\.(svg|png)$/i, '')
    .split('/')
    .pop()
    .split('?')[0];
  const dot = rawIcon.lastIndexOf('.');
  const explicitExt = dot > 0 ? rawIcon.slice(dot + 1).toLowerCase() : '';
  const chain = localUrl ? [localUrl] : [];
  const { source, slug } = splitIconRef(name);
  const cdn = encodeURIComponent(cdnIconName(slug));
  if (_proxy) {
    chain.push(`/api/icons/cdn?name=${cdn}${explicitExt ? `&ext=${explicitExt}` : ''}&source=${source}`);
    return chain;
  }
  for (const ext of ['svg', 'png']) {
    if (explicitExt && explicitExt !== ext) continue;
    const direct = cdnFileUrl(source, cdn, ext);
    if (direct) chain.push(direct);
  }
  return chain;
}
