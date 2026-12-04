#!/usr/bin/env node
/* Joins the module graph of each page's module script into that script's own
   file, in place. Run it only on the image's copy of ui/, after
   bump-cache-busting.js --release. Run on the repository's ui/, it overwrites
   the source modules. */

const fs = require('node:fs');
const path = require('node:path');

const ENTRY_RE = /<script type="module" src="([^"?]+)(\?v=\w+)?"><\/script>/;
const PRELOAD_RE = /^ *<link rel="modulepreload" href="([^"?]+)(?:\?v=\w+)?">\n/gm;

/** @param {string} dir @param {string[]} [out] @returns {string[]} */
function htmlFiles(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) htmlFiles(full, out);
    else if (name.endsWith('.html')) out.push(full);
  }
  return out;
}

/** The page's module script as served and as a file, or null.
    @param {string} html @param {string} page @param {string} root */
function entryOf(html, page, root) {
  const m = ENTRY_RE.exec(html);
  if (!m) return null;
  const served = new URL(m[1], `http://x/${path.relative(root, page).split(path.sep).join('/')}`).pathname;
  return { served, file: path.join(root, served), tag: m[0], stamp: m[2] || '' };
}

/** Drops the preload links for modules the bundle now holds, and keeps one for
    the bundle itself where the page had any.
    @param {string} html @param {string} entry served path @param {Set<string>} held served paths
    @param {string} stamp */
function trimPreloads(html, entry, held, stamp) {
  let dropped = 0;
  const out = html.replace(PRELOAD_RE, (line, href) => {
    if (!held.has(href)) return line;
    dropped++;
    return '';
  });
  if (!dropped) return out;
  const link = `  <link rel="modulepreload" href="${entry}${stamp}">\n`;
  return out.replace('</head>', `${link}</head>`);
}

/** @param {string} root the stamped tree */
async function bundleAll(root) {
  const esbuild = require(require.resolve('esbuild', { paths: [path.join(__dirname, 'bundle')] }));
  const strip = (/** @type {string} */ p) => p.replace(/\?.*$/, '');
  const resolver = {
    name: 'served-paths',
    setup(/** @type {any} */ b) {
      b.onResolve({ filter: /^\// }, (/** @type {any} */ a) =>
        a.kind === 'entry-point' ? undefined : { path: path.join(root, strip(a.path)) },
      );
      b.onResolve({ filter: /^\.\.?\// }, (/** @type {any} */ a) => ({
        path: path.join(a.resolveDir, strip(a.path)),
      }));
    },
  };
  const jobs = [];
  for (const page of htmlFiles(root)) {
    const html = fs.readFileSync(page, 'utf8');
    const entry = entryOf(html, page, root);
    if (!entry) continue;
    const result = await esbuild.build({
      entryPoints: [entry.file],
      bundle: true,
      format: 'esm',
      target: 'esnext',
      charset: 'utf8',
      write: false,
      metafile: true,
      outfile: entry.file,
      allowOverwrite: true,
      plugins: [resolver],
      logLevel: 'error',
    });
    const held = new Set(
      Object.keys(result.metafile.inputs).map(
        f => `/${path.relative(root, path.resolve(f)).split(path.sep).join('/')}`,
      ),
    );
    jobs.push({ page, html, entry, code: result.outputFiles[0].text, held });
  }
  for (const { page, html, entry, code, held } of jobs) {
    fs.writeFileSync(entry.file, code);
    fs.writeFileSync(page, trimPreloads(html, entry.served, held, entry.stamp));
  }
  return jobs.map(j => ({ page: path.relative(root, j.page), modules: j.held.size }));
}

if (require.main === module) {
  const root = process.argv[2] && path.resolve(process.argv[2]);
  if (!root || fs.existsSync(path.join(root, '..', '.git'))) {
    console.error('usage: bundle-pages.js <copy of ui/>. Never a ui/ inside a git checkout.');
    process.exit(2);
  }
  bundleAll(root).then(
    done => {
      for (const d of done) console.log(`bundle-pages: ${d.page} ${d.modules} modules`);
    },
    err => {
      console.error(err);
      process.exit(1);
    },
  );
}

module.exports = { entryOf, trimPreloads, bundleAll };
