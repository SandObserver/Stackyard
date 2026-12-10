#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CHUNK_FRAMES = 60;
const MAX_HEADER_RULES = 100;
const ICON_CDN = 'https://cdn.jsdelivr.net';
const MISSING = [503, JSON.stringify({ error: 'Not available in the live demo.', kind: 'blocked' })];
const OUTBOUND_ROUTES = ['POST /api/widget-options/:id'];

const { demoHeaders, listFiles, routePattern } = require('./source');

const hash = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);

/** @param {Array<Record<string, [number, string]>>} frames */
function classify(frames) {
  const fixed = {};
  const varying = [];
  for (const key of Object.keys(frames[0] || {})) {
    const first = JSON.stringify(frames[0][key]);
    if (frames.every(f => JSON.stringify(f[key]) === first)) fixed[key] = frames[0][key];
    else varying.push(key);
  }
  return { fixed, varying };
}

/** @param {Array<Record<string, [number, string]>>} frames @param {string} key */
function splitSeries(frames, key, size = CHUNK_FRAMES) {
  const out = [];
  for (let c = 0; c < frames.length; c += size) {
    const json = JSON.stringify(frames.slice(c, c + size).map(f => f[key]));
    out.push({ name: `${hash(key)}.${hash(json)}.json`, json });
  }
  return out;
}

/** The replay takes the first match. Keep the most specific routes first.
    @param {{ fixed: Record<string, [number, string]>, writes: Array<{ method: string, route: string, answer: [number, string] }> }} r */
function fallbackRoutes({ fixed, writes }) {
  const routes = [];
  const byPath = new Map();
  for (const [key, answer] of Object.entries(fixed)) {
    const [method, full] = key.split(' ');
    const [pathname, query] = full.split('?');
    if (method !== 'GET' || query === undefined) continue;
    if (!byPath.has(pathname)) byPath.set(pathname, []);
    byPath.get(pathname).push(answer);
  }
  /* Only failures fall back. A result for one query is wrong for another. */
  for (const [pathname, answers] of byPath) {
    if (answers.every(a => a[0] >= 400)) routes.push([{ method: 'GET', path: routePattern(pathname) }, answers[0]]);
  }
  const ping = writes.find(w => w.method === 'POST' && w.route === '/api/ping');
  const blocked = ping && JSON.parse(ping.answer[1]);
  for (const w of writes) {
    if (OUTBOUND_ROUTES.includes(`${w.method} ${w.route}`)) {
      if (blocked?.code !== 'blocked.demo') throw new Error(`no recorded demo-mode refusal to answer ${w.route} with`);
      const body = JSON.stringify({ error: blocked.error, kind: blocked.kind, code: blocked.code });
      routes.push([{ method: w.method, path: routePattern(w.route) }, [502, body]]);
    } else {
      routes.push([{ method: w.method, path: routePattern(w.route) }, w.answer]);
    }
  }
  return routes;
}

const RULE_HEADERS = [
  'content-security-policy',
  'x-frame-options',
  'cache-control',
  'x-content-type-options',
  'referrer-policy',
  'permissions-policy',
  'cross-origin-opener-policy',
];
const TITLE = {
  'content-security-policy': 'Content-Security-Policy',
  'x-frame-options': 'X-Frame-Options',
  'cache-control': 'Cache-Control',
  'x-content-type-options': 'X-Content-Type-Options',
  'referrer-policy': 'Referrer-Policy',
  'permissions-policy': 'Permissions-Policy',
  'cross-origin-opener-policy': 'Cross-Origin-Opener-Policy',
};

const pick = h => Object.fromEntries(RULE_HEADERS.filter(n => h[n] !== undefined).map(n => [n, h[n]]));
const same = (a, b) => JSON.stringify(pick(a)) === JSON.stringify(pick(b));

/* Detach each changed header first. Cloudflare joins a header that two matching
   rules set, and a joined Content-Security-Policy blocks the page. */
function diffLines(base, h) {
  const lines = [];
  for (const n of RULE_HEADERS) {
    if (base[n] === h[n]) continue;
    if (base[n] !== undefined) lines.push(`! ${TITLE[n]}`);
    if (h[n] !== undefined) lines.push(`${TITLE[n]}: ${h[n]}`);
  }
  return lines;
}

/** @param {Record<string, Record<string, string>>} files headers per file path
    @param {Record<string, Record<string, string>>} routes headers per route that is not a file */
function headerRules(files, routes = {}) {
  /* The main page's headers are the base, so a path no rule names gets the
     strictest policy, not the widgets' inline-script one. Cloudflare ignores a
     detach in a rule for /, so the root route's headers must be the base. */
  if (!files['/index.html']) throw new Error('the web root has no /index.html');
  const base = pick(routes['/'] ?? files['/index.html']);
  const rules = [['/*', RULE_HEADERS.filter(n => base[n] !== undefined).map(n => `${TITLE[n]}: ${base[n]}`)]];
  const covered = [];

  const walk = dir => {
    const inside = Object.keys(files).filter(p => p.startsWith(dir));
    const first = files[inside[0]];
    if (dir !== '/' && inside.every(p => same(files[p], first))) {
      if (!same(first, base)) {
        rules.push([`${dir}*`, diffLines(base, first)]);
        covered.push([dir, first]);
      }
      return;
    }
    const subdirs = new Set();
    for (const p of inside) {
      const rest = p.slice(dir.length);
      if (rest.includes('/')) subdirs.add(`${dir}${rest.split('/')[0]}/`);
      else if (!same(files[p], base)) rules.push([p, diffLines(base, files[p])]);
    }
    for (const d of [...subdirs].sort()) walk(d);
  };
  walk('/');

  for (const [route, h] of Object.entries(routes)) {
    const group = covered.find(([dir]) => route.startsWith(dir));
    if (group) {
      if (!same(group[1], h)) throw new Error(`${route} needs other headers than ${group[0]}*`);
      continue;
    }
    if (!same(h, base)) rules.push([route, diffLines(base, h)]);
  }
  if (rules.length > MAX_HEADER_RULES)
    throw new Error(`${rules.length} header rules; Cloudflare allows ${MAX_HEADER_RULES}`);
  return rules.map(([p, lines]) => `${p}\n${lines.map(l => `  ${l}`).join('\n')}\n`).join('\n');
}

/* Cloudflare applies the rules of a route and of the file it serves, and
   joins values that differ. A route with other headers than its folder page
   must serve its own copy of that page, or the header is sent twice.
   @param {Record<string, Record<string, string>>} files headers per file path
   @param {Record<string, Record<string, string>>} routes headers per route
   @returns {Record<string, string>} the page each route serves */
function routePages(files, routes) {
  const pages = {};
  for (const [route, h] of Object.entries(routes)) {
    const page = `${route.endsWith('/') ? route : `${route}/`}index.html`;
    pages[route] = files[page] && !same(files[page], h) ? `/demo-routes/${hash(route)}.html` : page;
  }
  return pages;
}

/** @param {Record<string, string>} pages the page each route serves */
function redirectRules(pages) {
  const lines = Object.keys(pages)
    .sort()
    .map(r => `${r} ${pages[r]} 200`);
  return `${lines.join('\n')}\n`;
}

/* The image tells browsers to keep a stamped widget page for a year. The demo
   changes that page, so it needs a stamp of its own, or a browser that saw the
   image keeps the page without the replay script.
   @param {Record<string, [number, string]>} fixed
   @param {(path: string) => string|null} readPage */
function restampWidgets(fixed, readPage) {
  const key = 'GET /api/widgets';
  if (!fixed[key]) throw new Error(`${key} was not recorded`);
  const [status, body] = fixed[key];
  const list = JSON.parse(body);
  let stamped = 0;
  for (const w of list.widgets || []) {
    for (const file of Object.keys(w.entryVersions || {})) {
      const page = readPage(`/widgets/${w.name}/${file}`);
      if (page === null) throw new Error(`/widgets/${w.name}/${file} is listed but not in the web root`);
      const fresh = hash(`demo-replay\n${page}`).slice(0, 8);
      if (fresh === w.entryVersions[file]) throw new Error(`/widgets/${w.name}/${file} kept the image's stamp`);
      w.entryVersions[file] = fresh;
      stamped++;
    }
  }
  if (!stamped) throw new Error(`${key} lists no stamped widget pages; the demo would reuse cached image pages`);
  return { ...fixed, [key]: [status, JSON.stringify(list)] };
}

/** @param {string} html @param {string} src */
function injectScript(html, src) {
  const out = html.replace(/<head(\s[^>]*)?>/i, m => `${m}<script src="${src}"></script>`);
  if (out === html) throw new Error('page has no <head>');
  return out;
}

/** @param {string} html @param {string} origin */
function addPreconnect(html, origin) {
  const out = html.replace(/<\/head>/i, m => `<link rel="preconnect" href="${origin}">${m}`);
  if (out === html) throw new Error('page has no </head>');
  return out;
}

/** @param {string} out */
function copyLicences(out, root = path.join(__dirname, '../..')) {
  for (const name of ['LICENSE', 'NOTICE']) fs.copyFileSync(path.join(root, name), path.join(out, `${name}.txt`));
}

function build(webroot, recording, out) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(webroot, out, { recursive: true });
  copyLicences(out);
  const files = listFiles(out);

  const { fixed: still, varying } = classify(recording.frames);
  const readPage = p => (fs.existsSync(path.join(out, p)) ? fs.readFileSync(path.join(out, p), 'utf8') : null);
  const fixed = restampWidgets({ ...recording.once, ...still }, readPage);
  const bad = Object.entries(fixed).filter(([, [status]]) => status === 429);
  if (bad.length) throw new Error(`rate limited while recording: ${bad.map(([k]) => k).join(', ')}`);

  const dir = path.join(out, 'demo-replay');
  fs.mkdirSync(dir);
  const series = {};
  for (const key of varying) {
    series[key.slice('GET '.length)] = splitSeries(recording.frames, key).map(({ name, json }) => {
      fs.writeFileSync(path.join(dir, name), json);
      return name;
    });
  }
  const index = JSON.stringify({
    start: recording.start,
    step: recording.step,
    count: recording.frames.length,
    chunk: CHUNK_FRAMES,
    fixed,
    series,
    routes: fallbackRoutes({ fixed, writes: recording.writes }),
    missing: MISSING,
  });
  const indexName = `index.${hash(index)}.json`;
  fs.writeFileSync(path.join(dir, indexName), index);
  const script = fs
    .readFileSync(path.join(__dirname, 'replay.js'), 'utf8')
    .replace('__REPLAY_INDEX__', `/demo-replay/${indexName}`);
  const scriptName = `replay.${hash(script)}.js`;
  fs.writeFileSync(path.join(dir, scriptName), script);

  for (const f of files.filter(p => p.endsWith('.html'))) {
    const file = path.join(out, f);
    fs.writeFileSync(file, injectScript(fs.readFileSync(file, 'utf8'), `/demo-replay/${scriptName}`));
  }
  for (const f of ['/index.html', '/admin/index.html']) {
    const file = path.join(out, f);
    fs.writeFileSync(file, addPreconnect(fs.readFileSync(file, 'utf8'), ICON_CDN));
  }

  const replayHeaders = demoHeaders(recording.headers.files['/index.html']);
  replayHeaders['cache-control'] = 'public, max-age=31536000, immutable';
  const replayFiles = Object.fromEntries(listFiles(dir, '/demo-replay').map(p => [p, replayHeaders]));

  const strip = map => Object.fromEntries(Object.entries(map).map(([p, h]) => [p, demoHeaders(h)]));
  const recorded = strip(recording.headers.files);
  const routes = strip(recording.headers.routes);
  const pages = routePages(recorded, routes);
  const routeFiles = {};
  for (const [route, page] of Object.entries(pages)) {
    if (!page.startsWith('/demo-routes/')) continue;
    const source = `${route.endsWith('/') ? route : `${route}/`}index.html`;
    fs.mkdirSync(path.join(out, 'demo-routes'), { recursive: true });
    fs.copyFileSync(path.join(out, source), path.join(out, page));
    routeFiles[page] = routes[route];
  }
  fs.writeFileSync(path.join(out, '_headers'), headerRules({ ...recorded, ...replayFiles, ...routeFiles }, routes));
  fs.writeFileSync(path.join(out, '_redirects'), redirectRules(pages));
  return { pages: files.filter(p => p.endsWith('.html')).length, fixed: Object.keys(fixed).length, varying };
}

module.exports = {
  classify,
  splitSeries,
  fallbackRoutes,
  headerRules,
  routePages,
  redirectRules,
  injectScript,
  addPreconnect,
  restampWidgets,
  copyLicences,
  build,
};

if (require.main === module) {
  const [webroot, recordingFile, out] = process.argv.slice(2);
  if (!out) {
    console.error('usage: node scripts/demo/build.js <webroot> <recording.json> <out>');
    process.exit(2);
  }
  const result = build(webroot, JSON.parse(fs.readFileSync(recordingFile, 'utf8')), out);
  console.log(`${result.pages} pages, ${result.fixed} fixed answers, replaying ${result.varying.join(', ')}`);
}
