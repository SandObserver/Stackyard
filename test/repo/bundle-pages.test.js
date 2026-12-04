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

test('the image runs the bundler after the stamps, on its own copy of ui', () => {
  const dockerfile = fs.readFileSync(path.join(__dirname, '..', '..', 'Dockerfile'), 'utf8');
  const stage = dockerfile.slice(0, dockerfile.indexOf(' AS base'));
  assert.match(stage, /node scripts\/bump-cache-busting\.js --release && \\\n\s+node scripts\/bundle-pages\.js ui\n/);
  assert.match(stage, /npm ci --prefix scripts\/bundle --ignore-scripts/);
});

test('the bundler refuses a ui folder inside a git checkout', () => {
  const { spawnSync } = require('node:child_process');
  const script = path.join(__dirname, '..', '..', 'scripts', 'bundle-pages.js');
  const run = spawnSync(process.execPath, [script, path.join(__dirname, '..', '..', 'ui')], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /Never a ui\/ inside a git checkout/);
});
