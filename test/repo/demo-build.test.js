const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');

const {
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
} = require('../../scripts/demo/build');
const { demoHeaders, writeRoutes, routePattern } = require('../../scripts/demo/source');

const ok = body => [200, JSON.stringify(body)];

test('an answer that never changed is fixed, one that changed is replayed', () => {
  const frames = [
    { 'GET /api/config': ok({ a: 1 }), 'GET /api/widget-data/w': ok({ cpu: 10 }) },
    { 'GET /api/config': ok({ a: 1 }), 'GET /api/widget-data/w': ok({ cpu: 12 }) },
  ];
  const { fixed, varying } = classify(frames);
  assert.deepEqual(Object.keys(fixed), ['GET /api/config']);
  assert.deepEqual(varying, ['GET /api/widget-data/w']);
});

test('a series is cut into chunks named by their content', () => {
  const frames = Array.from({ length: 5 }, (_, i) => ({ k: ok({ i }) }));
  const chunks = splitSeries(frames, 'k', 2);
  assert.deepEqual(
    chunks.map(c => JSON.parse(c.json).length),
    [2, 2, 1],
  );
  const changed = splitSeries([{ k: ok({ i: 9 }) }, ...frames.slice(1)], 'k', 2);
  assert.notEqual(changed[0].name, chunks[0].name, 'new content must get a new name, or browsers keep the old chunk');
  assert.equal(changed[1].name, chunks[1].name);
});

const ping = {
  method: 'POST',
  route: '/api/ping',
  answer: ok({
    ok: false,
    error: 'Outbound requests are disabled in demo mode',
    kind: 'blocked',
    code: 'blocked.demo',
  }),
};

test('a query the recording never saw falls back only when every recorded query failed', () => {
  const routes = fallbackRoutes({
    fixed: {
      'GET /api/icons/search?q=plex': [502, '{"error":"x"}'],
      'GET /api/icons/variants?ref=a': ok({ variants: ['a'] }),
      'GET /api/icons/variants?ref=b': [404, '{}'],
    },
    writes: [ping],
  });
  const gets = routes.filter(([r]) => r.method === 'GET').map(([r]) => r.path);
  assert.deepEqual(gets, [routePattern('/api/icons/search')]);
});

test('an options lookup answers with the outbound refusal the image gives', () => {
  const routes = fallbackRoutes({
    fixed: {},
    writes: [ping, { method: 'POST', route: '/api/widget-options/:id', answer: [400, '{}'] }],
  });
  const [, [status, body]] = routes.find(([r]) => r.path === routePattern('/api/widget-options/:id'));
  assert.equal(status, 502);
  assert.equal(JSON.parse(body).error, 'Outbound requests are disabled in demo mode');
  assert.throws(() =>
    fallbackRoutes({ fixed: {}, writes: [{ method: 'POST', route: '/api/widget-options/:id', answer: [400, '{}'] }] }),
  );
  const invalidPing = { ...ping, answer: [400, JSON.stringify({ ok: false, error: 'url required', kind: 'invalid' })] };
  assert.throws(
    () =>
      fallbackRoutes({
        fixed: {},
        writes: [invalidPing, { method: 'POST', route: '/api/widget-options/:id', answer: [400, '{}'] }],
      }),
    /demo-mode refusal/,
    'an input error recorded for ping must not stand in for the demo refusal',
  );
});

const BASE = {
  'content-security-policy': 'default',
  'x-frame-options': 'SAMEORIGIN',
  'x-content-type-options': 'nosniff',
};
const WIDGET = { 'content-security-policy': 'widget', 'x-content-type-options': 'nosniff' };

test('header rules start from the main page and group folders that differ', () => {
  const text = headerRules({
    '/index.html': BASE,
    '/js/a.js': BASE,
    '/js/b.js': BASE,
    '/widgets/w/index.html': WIDGET,
    '/widgets/w/data.js': WIDGET,
  });
  assert.match(text, /^\/\*\n {2}Content-Security-Policy: default\n/);
  const widgets = text.split('\n\n').find(r => r.startsWith('/widgets/*'));
  assert.ok(widgets, text);
  assert.match(widgets, /! Content-Security-Policy\n {2}Content-Security-Policy: widget/);
  assert.match(widgets, /! X-Frame-Options\n/);
  assert.doesNotMatch(widgets, /X-Frame-Options: /);
  assert.doesNotMatch(text, /\/js\//, 'a folder with the base headers needs no rule');
});

/* The demo host sends only what _headers names. A header left off the lists
   is dropped without an error. */
test('every shared security header reaches the demo and its check', () => {
  const fs = require('node:fs');
  const root = path.join(__dirname, '..', '..');
  const shared = fs.readFileSync(path.join(root, 'nginx/security-headers.conf'), 'utf8');
  const tour = fs.readFileSync(path.join(root, 'scripts/demo/tour.js'), 'utf8');
  const headers = Object.fromEntries(
    [...shared.matchAll(/^add_header (\S+) "([^"]*)" always;$/gm)].map(([, n, v]) => [n.toLowerCase(), v]),
  );
  assert.ok(headers['cross-origin-opener-policy'], 'the shared file sets no opener policy');
  const text = headerRules({ '/index.html': headers }).toLowerCase();
  const at = tour.indexOf('const CHECKED_HEADERS');
  const checked = tour.slice(at, tour.indexOf('];', at));
  for (const [n, v] of Object.entries(headers)) {
    assert.ok(text.includes(`  ${n}: ${v}\n`.toLowerCase()), `_headers drops ${n}`);
    assert.ok(checked.includes(`'${n}'`), `the tour does not check ${n}`);
  }
});

test('a folder with mixed headers gets one rule per differing file', () => {
  const text = headerRules({
    '/index.html': BASE,
    '/mix/x.js': BASE,
    '/mix/y.js': { ...BASE, 'cache-control': 'no-store' },
  });
  assert.match(text, /^\/mix\/y\.js\n {2}Cache-Control: no-store$/m);
  assert.doesNotMatch(text, /^\/mix\/\*/m);
});

test('a route that needs other headers than its folder rule stops the build', () => {
  const files = { '/index.html': BASE, '/admin/index.html': WIDGET };
  assert.doesNotThrow(() => headerRules(files, { '/admin/': WIDGET, '/admin': WIDGET }));
  assert.throws(() => headerRules(files, { '/admin/': BASE }), /needs other headers/);
});

test('the base is the main page even when most files are widgets', () => {
  const files = { '/index.html': BASE, '/w/a.js': WIDGET, '/w/b.js': WIDGET, '/w/c.js': WIDGET };
  assert.match(headerRules(files), /^\/\*\n {2}Content-Security-Policy: default\n/);
  assert.throws(() => headerRules({ '/w/a.js': WIDGET }), /no \/index.html/);
});

test('more rules than Cloudflare reads stops the build', () => {
  const files = { '/index.html': BASE };
  for (let i = 0; i < 120; i++) files[`/f${i}.js`] = { ...BASE, 'cache-control': `max-age=${i}` };
  assert.throws(() => headerRules(files), /Cloudflare allows 100/);
});

test('each route the image answered serves its folder page', () => {
  const files = { '/index.html': BASE, '/admin/index.html': WIDGET };
  assert.equal(
    redirectRules(routePages(files, { '/admin/': WIDGET, '/': BASE, '/admin': WIDGET })),
    '/ /index.html 200\n/admin /admin/index.html 200\n/admin/ /admin/index.html 200\n',
  );
});

test('a route with other headers than its folder page serves a copy with a rule of its own', () => {
  const root = { ...BASE, 'cache-control': 'no-cache' };
  const files = { '/index.html': { ...BASE, 'cache-control': 'no-store' } };
  const pages = routePages(files, { '/': root });
  assert.match(pages['/'], /^\/demo-routes\/[0-9a-f]{12}\.html$/);
  assert.equal(redirectRules(pages), `/ ${pages['/']} 200\n`);
  const text = headerRules({ ...files, [pages['/']]: root }, { '/': root });
  assert.match(text, /^\/\*\n(?: {2}.*\n)* {2}Cache-Control: no-cache\n/, 'the root route sets the base');
  assert.match(text, /^\/index\.html\n {2}! Cache-Control\n {2}Cache-Control: no-store$/m);
  assert.doesNotMatch(text, /^\/demo-routes\//m);
  assert.doesNotMatch(text, /^\/\n/m, 'a rule for / cannot replace a base header');
});

test('the replay script loads before anything else in the page', () => {
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><script type="module" src="/js/a.js"></script>';
  const out = injectScript(html, '/demo-replay/replay.1.js');
  assert.ok(out.indexOf('replay.1.js') < out.indexOf('/js/a.js'));
  assert.ok(out.startsWith('<!doctype html><html lang="en"><head><script src="/demo-replay/replay.1.js"></script>'));
  assert.throws(() => injectScript('<p>no head</p>', '/x.js'));
});

test('the icon CDN connection opens from the page head', () => {
  const out = addPreconnect('<html><head><title>x</title></head><body></body></html>', 'https://cdn.jsdelivr.net');
  assert.match(out, /<link rel="preconnect" href="https:\/\/cdn\.jsdelivr\.net"><\/head>/);
  assert.throws(() => addPreconnect('<p>no head</p>', 'https://cdn.jsdelivr.net'));
});

test('every write route of the API is found, with its parameters', () => {
  const routes = writeRoutes(path.join(__dirname, '..', '..', 'api', 'src')).map(r => `${r.method} ${r.route}`);
  assert.ok(routes.includes('POST /api/config'));
  assert.ok(routes.includes('POST /api/widget-options/:id'));
  assert.ok(routes.every(r => /^(POST|PUT|PATCH|DELETE) \/api\//.test(r)));
  assert.match('/api/widget-options/w-stats', new RegExp(routePattern('/api/widget-options/:id')));
  assert.doesNotMatch('/api/widget-options/a/b', new RegExp(routePattern('/api/widget-options/:id')));
});

const widgetList = versions =>
  ok({ widgets: Object.entries(versions).map(([name, entryVersions]) => ({ name, entryVersions })) });

test('every widget page gets a stamp of its own, so cached image pages are not reused', () => {
  const pages = { '/widgets/clock/analog.html': '<head></head>clock', '/widgets/dns/index.html': '<head></head>dns' };
  const before = { clock: { 'analog.html': 'b640345d' }, dns: { 'index.html': 'b5911a46' } };
  const read = p => pages[p] ?? null;
  const fixed = restampWidgets({ 'GET /api/widgets': widgetList(before), 'GET /api/config': ok({}) }, read);
  const after = Object.fromEntries(
    JSON.parse(fixed['GET /api/widgets'][1]).widgets.map(w => [w.name, w.entryVersions]),
  );
  assert.notEqual(after.clock['analog.html'], 'b640345d');
  assert.notEqual(after.dns['index.html'], 'b5911a46');
  assert.match(after.clock['analog.html'], /^[0-9a-f]{8}$/);
  assert.deepEqual(fixed['GET /api/config'], ok({}), 'other answers stay as recorded');
  const again = restampWidgets({ 'GET /api/widgets': widgetList(before) }, read);
  assert.deepEqual(again['GET /api/widgets'], fixed['GET /api/widgets'], 'the same page gets the same stamp');
  pages['/widgets/clock/analog.html'] += ' changed';
  const changed = restampWidgets({ 'GET /api/widgets': widgetList(before) }, read);
  assert.notDeepEqual(changed['GET /api/widgets'], fixed['GET /api/widgets'], 'a changed page gets a new stamp');
});

test('a widget list the build cannot restamp stops the build', () => {
  const read = () => '<head></head>';
  assert.throws(() => restampWidgets({}, read), /was not recorded/);
  assert.throws(() => restampWidgets({ 'GET /api/widgets': widgetList({}) }, read), /no stamped widget pages/);
  assert.throws(
    () => restampWidgets({ 'GET /api/widgets': widgetList({ clock: { 'analog.html': 'b640345d' } }) }, () => null),
    /not in the web root/,
  );
});

/* A selector that matches nothing fails silently: the tour records no editor
   requests and the static demo cannot open an editor. */
test('the tour finds the editor controls the admin page has', () => {
  const fs = require('node:fs');
  const root = path.join(__dirname, '..', '..');
  const tour = fs.readFileSync(path.join(root, 'scripts/demo/tour.js'), 'utf8');
  const page = fs.readFileSync(path.join(root, 'ui/admin/index.html'), 'utf8');
  const list = fs.readFileSync(path.join(root, 'ui/js/admin-list.js'), 'utf8');
  assert.match(tour, /#sec-dashboard button\[data-act="edit"\]/);
  assert.match(list, /ed\.dataset\.act = 'edit';/);
  for (const id of ['ev-save', 'ev-back', 'btn-add']) {
    assert.match(tour, new RegExp(`'#${id}[:']`), `the tour should use #${id}`);
    assert.match(page, new RegExp(`id="${id}"`), `the admin page has no #${id}`);
  }
  assert.doesNotMatch(tour, /:(?:text-is|has-text)\(/, 'visible text changes with the language and the design');
});

test('the demo site carries the licence and the notice as text files', () => {
  const fs = require('node:fs');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-licences-'));
  try {
    copyLicences(out);
    const root = path.join(__dirname, '../..');
    for (const name of ['LICENSE', 'NOTICE']) {
      assert.equal(
        fs.readFileSync(path.join(out, `${name}.txt`), 'utf8'),
        fs.readFileSync(path.join(root, name), 'utf8'),
      );
    }
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

/* The static demo has no API. A report address there posts to a 404 on every
   violation. */
test('the demo sends every image policy without its report address', () => {
  const fs = require('node:fs');
  const root = path.join(__dirname, '..', '..');
  const conf = ['dashboard.conf', 'csp-default.conf']
    .map(f => fs.readFileSync(path.join(root, 'nginx', f), 'utf8'))
    .join('\n');
  const policies = [...conf.matchAll(/add_header (Content-Security-Policy(?:-Report-Only)?) "([^"]+)"/g)];
  assert.ok(policies.length >= 4, 'the scan found no policies');
  for (const [, name, value] of policies) {
    assert.match(value, /report-uri \/api\/csp-report;/, `${name} names no report address in the image`);
    const sent = demoHeaders({ [name.toLowerCase()]: value });
    const policy = sent[name.toLowerCase()];
    assert.doesNotMatch(policy, /report-uri|\/api\//, policy);
    assert.equal(policy, value.replace(' report-uri /api/csp-report;', ''), 'only the report address is taken out');
  }
});

test('the demo header rules carry no report address', () => {
  const page = demoHeaders({
    'content-security-policy': "default-src 'self'; report-uri /api/csp-report;",
  });
  const text = headerRules({ '/index.html': page });
  assert.match(text, /Content-Security-Policy: default-src 'self';\n/);
  assert.doesNotMatch(text, /report|\/api\//i);
  assert.equal(demoHeaders(null), null);
});
