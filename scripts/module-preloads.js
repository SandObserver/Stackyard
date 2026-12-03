#!/usr/bin/env node
/* Writes the modulepreload links in ui/index.html without stamps. Run bump-cache-busting.js after it. */

const fs = require('node:fs');
const path = require('node:path');
const ts = require('@typescript/typescript6');

const UI_DIR = path.join(__dirname, '..', 'ui');
const PAGE = path.join(UI_DIR, 'index.html');
const ENTRY_RE = /<script type="module" src="(\/js\/[\w.-]+\.js)(?:\?v=\w+)?"><\/script>/;
const LINK_RE = /^ *<link rel="modulepreload" href="[^"]*">\n/gm;

/** @param {string} file */
function importsOf(file) {
  const src = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const out = [];
  for (const st of src.statements) {
    const spec = (ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) && st.moduleSpecifier;
    if (spec && ts.isStringLiteral(spec)) out.push(spec.text);
  }
  return out;
}

/** @param {string} entry as served, e.g. /js/dashboard.js @param {string} root the served root */
function staticGraph(entry, root) {
  const seen = new Set([entry]);
  const queue = [entry];
  for (let i = 0; i < queue.length; i++) {
    for (const spec of importsOf(path.join(root, queue[i]))) {
      const served = new URL(spec, `http://x${queue[i]}`).pathname;
      if (!seen.has(served)) {
        seen.add(served);
        queue.push(served);
      }
    }
  }
  return queue.slice(1);
}

/** @param {string} html @param {string} root */
function withPreloads(html, root) {
  const entry = ENTRY_RE.exec(html);
  if (!entry) throw new Error('module-preloads: no module script in the page');
  const links = staticGraph(entry[1], root)
    .map(m => `  <link rel="modulepreload" href="${m}">\n`)
    .join('');
  return html.replace(LINK_RE, '').replace('</head>', `${links}</head>`);
}

const unstamped = (/** @type {string} */ html) => html.replace(/\?v=\w+/g, '');

function main(args) {
  const html = fs.readFileSync(PAGE, 'utf8');
  const next = withPreloads(html, UI_DIR);
  if (args.includes('--check')) {
    if (unstamped(next) !== unstamped(html)) {
      console.error('module-preloads --check failed: the preload links in ui/index.html do not match the imports.');
      console.error('Run `node scripts/module-preloads.js`, then `node scripts/bump-cache-busting.js`.');
      process.exit(1);
    }
    console.log('module-preloads: the preload links match the imports');
    return;
  }
  if (unstamped(next) !== unstamped(html)) fs.writeFileSync(PAGE, next, 'utf8');
  console.log(`module-preloads: ${(next.match(LINK_RE) || []).length} module(s)`);
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { staticGraph, withPreloads };
