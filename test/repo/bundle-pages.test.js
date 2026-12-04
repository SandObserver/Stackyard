const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { entryOf, trimPreloads } = require('../../scripts/bundle-pages');

const ROOT = path.join(path.sep, 'srv', 'ui');

test('the entry is the module script, resolved against the page', () => {
  const page = path.join(ROOT, 'widgets', 'weather', 'index.html');
  const html = '<script src="/js/widget-theme.js?v=1"></script>\n<script type="module" src="widget.js?v=2"></script>';
  assert.deepEqual(entryOf(html, page, ROOT), {
    served: '/widgets/weather/widget.js',
    file: path.join(ROOT, 'widgets', 'weather', 'widget.js'),
    tag: '<script type="module" src="widget.js?v=2"></script>',
    stamp: '?v=2',
  });
  assert.equal(entryOf(html, path.join(ROOT, 'index.html'), ROOT).served, '/widget.js');
  assert.equal(
    entryOf('<script type="module" src="/js/admin.js?v=3"></script>', path.join(ROOT, 'admin', 'index.html'), ROOT)
      .served,
    '/js/admin.js',
  );
});

test('a page with only classic scripts has no entry', () => {
  assert.equal(entryOf('<script src="digital.js?v=1"></script>', path.join(ROOT, 'clock.html'), ROOT), null);
});

test('preloads for bundled modules become one preload of the bundle', () => {
  const html =
    '<head>\n  <link rel="stylesheet" href="/css/a.css">\n  <link rel="modulepreload" href="/js/a.js?v=1">\n' +
    '  <link rel="modulepreload" href="/js/b.js?v=2">\n  <link rel="modulepreload" href="/js/other.js?v=3">\n</head>';
  const out = trimPreloads(html, '/js/main.js', new Set(['/js/main.js', '/js/a.js', '/js/b.js']), '?v=9');
  assert.equal(
    out,
    '<head>\n  <link rel="stylesheet" href="/css/a.css">\n  <link rel="modulepreload" href="/js/other.js?v=3">\n' +
      '  <link rel="modulepreload" href="/js/main.js?v=9">\n</head>',
  );
});

test('a page without preloads gets none', () => {
  const html = '<head>\n  <title>x</title>\n</head>';
  assert.equal(trimPreloads(html, '/js/admin.js', new Set(['/js/admin.js']), '?v=1'), html);
});

const dockerfile = fs.readFileSync(path.join(__dirname, '..', '..', 'Dockerfile'), 'utf8');
const stage = name =>
  dockerfile.split(/^FROM /m).find(st => new RegExp(` AS ${name}\n`).test(st.split('\n')[0] + '\n')) ?? '';

test('the image bundles a stamped copy of ui and stamps the bundles again', () => {
  assert.match(stage('stamped'), /^RUN node scripts\/bump-cache-busting\.js --release$/m);
  assert.doesNotMatch(stage('stamped'), /bundle-pages/);
  assert.match(stage('bundler'), /npm ci --prefix scripts\/bundle --ignore-scripts/);
  assert.match(stage('assets'), /^stamped AS assets$/m);
  assert.match(
    stage('assets'),
    /node scripts\/bundle-pages\.js ui && \\\n\s+node scripts\/bump-cache-busting\.js --release\n/,
  );
  assert.match(dockerfile, /^COPY --from=assets \/src\/ui\/ \/usr\/share\/nginx\/html\/$/m);
});

/* Compose watch syncs single source files. Over a bundle they never load. */
test('the dev image serves the unbundled pages', () => {
  assert.match(stage('dev'), /^COPY --from=stamped \/src\/ui\/ \/usr\/share\/nginx\/html\/$/m);
});

test('the bundler refuses a ui folder inside a git checkout', () => {
  const { spawnSync } = require('node:child_process');
  const script = path.join(__dirname, '..', '..', 'scripts', 'bundle-pages.js');
  const run = spawnSync(process.execPath, [script, path.join(__dirname, '..', '..', 'ui')], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /Never a ui\/ inside a git checkout/);
});
