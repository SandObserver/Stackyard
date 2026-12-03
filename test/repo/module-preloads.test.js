const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { staticGraph, withPreloads } = require('../../scripts/module-preloads');

/** @param {Record<string, string>} files */
function site(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preloads-'));
  fs.mkdirSync(path.join(root, 'js'));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, 'js', name), text);
  return root;
}

const FILES = {
  'main.js':
    "import { a } from '/js/a.js?v=1';\nexport { c } from '/js/c.js?v=2';\nconst lazy = () => import('/js/lazy.js');\n",
  'a.js':
    "import '/js/b.js?v=3';\nimport { c } from './c.js';\n/** @type {import('/js/typed.js').T} */\nexport const a = 1;\n",
  'b.js': 'export {};\n',
  'c.js': "// import '/js/commented.js';\nexport const c = 1;\n",
};

test('the graph holds static imports and re-exports, once each, without the entry', () => {
  assert.deepEqual(staticGraph('/js/main.js', site(FILES)), ['/js/a.js', '/js/c.js', '/js/b.js']);
});

test('dynamic imports, type imports and comments are not preloaded', () => {
  const graph = staticGraph('/js/main.js', site(FILES));
  for (const m of ['/js/lazy.js', '/js/typed.js', '/js/commented.js']) assert.ok(!graph.includes(m), m);
});

test('the links replace the old ones and go before </head>', () => {
  const root = site(FILES);
  const page =
    '<head>\n  <link rel="modulepreload" href="/js/gone.js?v=9">\n</head>\n<body>\n<script type="module" src="/js/main.js?v=1"></script>\n</body>';
  const out = withPreloads(page, root);
  assert.equal(
    out,
    '<head>\n  <link rel="modulepreload" href="/js/a.js">\n  <link rel="modulepreload" href="/js/c.js">\n  <link rel="modulepreload" href="/js/b.js">\n</head>\n<body>\n<script type="module" src="/js/main.js?v=1"></script>\n</body>',
  );
  assert.equal(withPreloads(out, root), out);
});

test('the dashboard page preloads every module it imports statically', () => {
  const ui = path.join(__dirname, '..', '..', 'ui');
  const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
  const strip = (/** @type {string} */ s) => s.replace(/\?v=\w+/g, '');
  assert.equal(strip(withPreloads(html, ui)), strip(html), 'run node scripts/module-preloads.js');
});
