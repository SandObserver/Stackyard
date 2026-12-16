const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ICON_MAX_BYTES, WALLPAPER_MAX_BYTES } = require('../../ui/js/limits.js');

const NGINX_DIR = path.join(__dirname, '../../nginx');
const read = f => fs.readFileSync(path.join(NGINX_DIR, f), 'utf8');

const dashboard = read('dashboard.conf');
const cspDefault = read('csp-default.conf');
const INCLUDE = 'include /etc/nginx/stackyard/csp-default.conf;';

/* The policy text, taken from the include rather than restated here. Restating
   it would mean this file becomes a tenth copy to keep in sync. */
const policy = (cspDefault.match(/add_header Content-Security-Policy "([^"]+)"/) || [])[1];

test('csp-default.conf declares exactly one Content-Security-Policy header', () => {
  assert.ok(policy, 'no Content-Security-Policy header found in csp-default.conf');
  const directives = cspDefault.split('\n').filter(l => l.trim() && !l.trim().startsWith('#'));
  assert.equal(directives.length, 1, 'csp-default.conf must hold the one header and nothing else');
  assert.match(directives[0], /^add_header Content-Security-Policy /);
});

test('the default policy is not repeated anywhere in dashboard.conf', () => {
  assert.ok(!dashboard.includes(policy), 'the default policy is inlined somewhere; include csp-default.conf instead');
});

test('every location that sets a CSP either includes the default or is a known exception', () => {
  const EXCEPTIONS = ['^~ /admin', '^~ /widgets/'];

  const inline = [...dashboard.matchAll(/add_header Content-Security-Policy "/g)];
  assert.equal(
    inline.length,
    EXCEPTIONS.length,
    `expected ${EXCEPTIONS.length} inline CSP headers, found ${inline.length}`,
  );

  for (const name of EXCEPTIONS) {
    const at = dashboard.indexOf(`location ${name} {`);
    assert.ok(at !== -1, `location ${name} not found`);
    const block = dashboard.slice(at, dashboard.indexOf('\n    }', at));
    assert.match(block, /add_header Content-Security-Policy/, `${name} should set its own policy`);
    assert.ok(!block.includes(INCLUDE), `${name} should not also include the default`);
  }
});

test('the two exception policies stay distinct from the default', () => {
  const others = [...dashboard.matchAll(/add_header Content-Security-Policy "([^"]+)"/g)].map(m => m[1]);
  for (const p of others) assert.notEqual(p, policy, 'an exception drifted into the default policy');
  assert.equal(new Set(others).size, others.length, 'the two exception policies are identical to each other');
});

test('the include is used, and every use points at the same path', () => {
  const uses = (dashboard.match(/include \/etc\/nginx\/stackyard\/csp-default\.conf;/g) || []).length;
  assert.ok(uses >= 8, `expected the include at 8 or more sites, found ${uses}`);
});

test('the Dockerfile ships every nginx config file', () => {
  const dockerfile = fs.readFileSync(path.join(__dirname, '../../Dockerfile'), 'utf8');
  for (const f of fs.readdirSync(NGINX_DIR).filter(name => name.endsWith('.conf'))) {
    assert.match(
      dockerfile,
      new RegExp(`^COPY .*\\bnginx/${f.replace('.', '\\.')} `, 'm'),
      `nginx/${f} is not copied into the image, so the include would fail at runtime`,
    );
  }
});

/* Alpine's nginx.conf loads every http.d/*.conf at the http level. An include
   file there sends its headers on every response. */
test('only dashboard.conf goes into http.d', () => {
  const dockerfile = fs.readFileSync(path.join(__dirname, '../../Dockerfile'), 'utf8');
  const intoHttpD = dockerfile.split('\n').filter(l => /^COPY .*\/etc\/nginx\/http\.d\//.test(l));
  assert.deepEqual(intoHttpD, ['COPY nginx/dashboard.conf /etc/nginx/http.d/dashboard.conf']);
  for (const m of dashboard.matchAll(/include (\/etc\/nginx\/\S+);/g)) {
    assert.ok(!m[1].startsWith('/etc/nginx/http.d/'), `${m[1]} sits in the http.d glob`);
  }
});

/* ── the icon lookup ──────────────────────────────────────────────────────── */

/* Icons resolve in two steps: the user's mounted volume, then the copy bundled
   in the image. Doing that with error_page 404 works, but a failed open is
   logged as an error, and an install that has uploaded no icons is the normal
   case rather than a fault. try_files tests for the file instead.

   The home-screen paths had no second step at all, so a fresh install answered
   404 and got no icon on the home screen. */
test('every icon path tries the mounted volume, then the bundled copy', () => {
  const block = name => {
    const at = dashboard.indexOf(`location ${name} {`);
    assert.ok(at !== -1, `location ${name} not found`);
    return dashboard.slice(at, dashboard.indexOf('\n    }', at));
  };

  assert.match(block('/icons/'), /^\s*include \/run\/stackyard\/icons-alias\.conf;$/m);
  assert.match(block('/icons/'), /try_files \$uri @icon_miss;/);
  assert.match(block('@icon_miss'), /root \/usr\/share\/nginx\/html;/);

  const apple = '~ "^/apple-touch-icon(-[0-9]{2,4}x[0-9]{2,4})?(-precomposed)?\\.png$"';
  assert.match(block(apple), /^\s*include \/run\/stackyard\/icons-root\.conf;$/m);
  assert.match(block(apple), /try_files \/favicon\.png @apple_icon_miss;/);
  const pattern = new RegExp(apple.slice(3, -1));
  for (const url of [
    '/apple-touch-icon.png',
    '/apple-touch-icon-precomposed.png',
    '/apple-touch-icon-240x240.png',
    '/apple-touch-icon-180x180-precomposed.png',
  ]) {
    assert.match(url, pattern, url);
  }
  for (const url of ['/apple-touch-icon.png.bak', '/apple-touch-icon-../x.png', '/x/apple-touch-icon.png']) {
    assert.doesNotMatch(url, pattern, url);
  }
  assert.match(block('@apple_icon_miss'), /root \/usr\/share\/nginx\/html;/);
  assert.match(block('@apple_icon_miss'), /try_files \/icons\/favicon\.png =404;/);
});

/* The icons folder comes from ICONS_PATH at start. A fixed root would serve
   the wrong folder, and root / would serve the whole filesystem to any
   location that reaches it. */
test('the icons folder is reached only through the generated includes', () => {
  assert.doesNotMatch(dashboard, /^\s*root \/;$/m);
  assert.doesNotMatch(dashboard, /^\s*alias /m);
  const at = dashboard.indexOf('location /icons/ {');
  const uses = [...dashboard.matchAll(/include \/run\/stackyard\/icons-alias\.conf;/g)];
  assert.equal(uses.length, 1, 'the alias belongs to /icons/ alone');
  assert.ok(uses[0].index > at && uses[0].index < dashboard.indexOf('\n    }', at));
});

test('no icon path resolves its fallback through a logged 404', () => {
  assert.ok(!/error_page 404 = @icon/.test(dashboard), 'a failed open logs an error on every request');
});

/* Without a location the request reaches the filesystem and is logged as an
   error, which is otherwise the only error level line a healthy install
   produces. */
test('/favicon.ico tries the mounted volume before the bundled file', () => {
  const block = name => {
    const at = dashboard.indexOf(`location ${name} {`);
    assert.ok(at !== -1, `location ${name} not found`);
    return dashboard.slice(at, dashboard.indexOf('\n    }', at));
  };
  assert.match(block('= /favicon.ico'), /^\s*include \/run\/stackyard\/icons-root\.conf;$/m);
  assert.match(block('= /favicon.ico'), /try_files \/favicon\.ico \/favicon\.png @favicon_miss;/);
  assert.match(block('@favicon_miss'), /root \/usr\/share\/nginx\/html;/);
  assert.match(block('@favicon_miss'), /try_files \/icons\/favicon\.ico \/favicon\.ico =404;/);
});

test('the favicon.ico the location serves is shipped', () => {
  const ico = path.join(__dirname, '../../ui/favicon.ico');
  assert.ok(fs.existsSync(ico), 'ui/favicon.ico is missing, so the location answers 404');
  /* ICO header: reserved 0, type 1, then the image count. */
  const head = fs.readFileSync(ico).subarray(0, 6);
  assert.equal(head.readUInt16LE(0), 0, 'not an ICO file');
  assert.equal(head.readUInt16LE(2), 1, 'not an ICO file');
  assert.ok(head.readUInt16LE(4) >= 1, 'the ICO carries no image');
});

/* ── frame-ancestors (P14-2) ──────────────────────────────────────────────── */

function policyFor(location) {
  const at = dashboard.indexOf(`location ${location} {`);
  assert.ok(at !== -1, `location ${location} not found`);
  const block = dashboard.slice(at, dashboard.indexOf('\n    }', at));
  const m = block.match(/add_header Content-Security-Policy "([^"]+)"/);
  assert.ok(m, `${location} has no inline Content-Security-Policy`);
  return m[1];
}

test('widget pages restrict who may frame them', () => {
  assert.match(policyFor('^~ /widgets/'), /frame-ancestors 'self'/);
});

test('widgets still clear X-Frame-Options, so frame-ancestors is the only guard', () => {
  const at = dashboard.indexOf('location ^~ /widgets/ {');
  const block = dashboard.slice(at, dashboard.indexOf('\n    }', at));
  assert.match(
    block,
    /add_header X-Frame-Options "" always;/,
    'if this stops being cleared, the dashboard cannot embed widgets',
  );
});

test('admin refuses framing entirely, matching its X-Frame-Options DENY', () => {
  assert.match(policyFor('^~ /admin'), /frame-ancestors 'none'/);
  const at = dashboard.indexOf('location ^~ /admin {');
  const block = dashboard.slice(at, dashboard.indexOf('\n    }', at));
  assert.match(block, /X-Frame-Options "DENY"/, 'the two headers must not disagree');
});

test('the default policy restricts framing to same origin', () => {
  assert.match(policy, /frame-ancestors 'self'/);
});

test('the dashboard may frame a custom widget on any web origin', () => {
  const frameSrc = policy.match(/frame-src ([^;]+);/)?.[1].split(' ');
  assert.deepEqual(frameSrc, ["'self'", 'https:', 'http:']);
});

test('every policy in the config states a frame-ancestors', () => {
  const all = [...dashboard.matchAll(/add_header Content-Security-Policy "([^"]+)"/g)].map(m => m[1]);
  all.push(policy);
  for (const p of all) {
    assert.match(p, /frame-ancestors /, `a policy without frame-ancestors: ${p.slice(0, 60)}...`);
  }
});

/* ── the hosts a page may reach ───────────────────────────────────────────── */

/* Google Fonts was allowed by three policies for a widget that no longer
   exists, so every page could pull a stylesheet and a font from a host nothing
   asked for. The app uses system fonts and ships its own assets. */
test('no policy lets a page connect to an outside host', () => {
  const all = [...dashboard.matchAll(/add_header Content-Security-Policy "([^"]+)"/g)].map(m => m[1]);
  all.push(policy);
  for (const p of all) {
    const connect = p
      .split(';')
      .map(d => d.trim())
      .find(d => d.startsWith('connect-src '));
    if (connect) assert.equal(connect, "connect-src 'self'");
  }
});

test('no policy allows an outside font or stylesheet host', () => {
  const all = [...dashboard.matchAll(/add_header Content-Security-Policy "([^"]+)"/g)].map(m => m[1]);
  all.push(policy);
  for (const p of all) {
    const directives = Object.fromEntries(
      p
        .split(';')
        .map(d => d.trim())
        .filter(Boolean)
        .map(d => {
          const [name, ...values] = d.split(/\s+/);
          return [name, values];
        }),
    );
    for (const name of ['font-src', 'style-src']) {
      const values = directives[name] || [];
      const hosts = values.filter(v => v.startsWith('http') || v.includes('.'));
      assert.deepEqual(hosts, [], `${name} allows an outside host: ${hosts.join(' ')}`);
    }
  }
});

/* ── P16-5 and P16-6: version disclosure and compression ──────────────────── */

test('the nginx version is not advertised', () => {
  assert.match(
    dashboard,
    /^\s*server_tokens off;$/m,
    'without this, every response carries Server: nginx/x.y.z and error pages print the version',
  );
});

/* add_header appends. A Content-Type set that way stacks on the one nginx
   derived from mime.types, and the response carries two. */
test('no location sets Content-Type through add_header', () => {
  assert.ok(!/add_header\s+Content-Type\b/.test(dashboard));
});

test('the manifest is served as a manifest', () => {
  const at = dashboard.indexOf('location = /manifest.json {');
  const block = dashboard.slice(at, dashboard.indexOf('\n    }', at));
  assert.match(block, /^\s*default_type application\/manifest\+json;$/m);
  assert.match(block, /^\s*types \{ \}$/m, 'the inherited map would otherwise win');
});

/* The API was not compressed at all: gzip_types listed text, CSS, JavaScript and
   SVG, and nothing JSON. */
test('JSON responses are compressed', () => {
  assert.match(dashboard, /^\s*application\/json$/m);
  assert.match(dashboard, /^\s*application\/manifest\+json$/m, 'the PWA manifest is JSON too');
});

/* Which MIME type nginx reports for .js depends on the build's mime.types, and
   the move to the RFC 9239 name is still open upstream. Listing one of them would
   silently stop compressing the frontend on a build that reports the other. */
test('both JavaScript MIME types are listed', () => {
  assert.match(dashboard, /^\s*text\/javascript$/m);
  assert.match(dashboard, /^\s*application\/javascript$/m);
});

/* nginx compresses text/html whenever gzip is on, and warns about a duplicate if
   it is also listed. */
test('text/html is not listed in gzip_types', () => {
  const block = dashboard.slice(
    dashboard.indexOf('gzip_types'),
    dashboard.indexOf(';', dashboard.indexOf('gzip_types')),
  );
  assert.ok(!/\btext\/html\b/.test(block), 'nginx warns about this as a duplicate');
});

/* Correctness rather than tidying: without Vary, a shared cache in front can
   serve a gzipped body to a client that did not ask for one. */
test('compressed responses vary on Accept-Encoding', () => {
  assert.match(dashboard, /^\s*gzip_vary on;$/m);
});

test('responses to proxied requests are compressed too', () => {
  assert.match(dashboard, /^\s*gzip_proxied \w+;$/m);
});

test('every type listed for compression is a plausible MIME type', () => {
  const at = dashboard.indexOf('gzip_types');
  const block = dashboard.slice(at + 'gzip_types'.length, dashboard.indexOf(';', at));
  const types = block.split(/\s+/).filter(Boolean);
  assert.ok(types.length >= 8, `expected the full list, found ${types.length}`);
  for (const t of types) {
    assert.match(t, /^[a-z]+\/[a-z0-9.+-]+$/, `${t} does not look like a MIME type`);
  }
  assert.equal(new Set(types).size, types.length, 'a type is listed twice');
});

/* ── P16-2: nginx was the strictest limit, invisibly ─────────────────────────
   client_max_body_size was unset, so nginx used its 1 MB default while the API
   allowed 2 MB for an icon upload. An icon between the two was refused by nginx
   with a generic 413 page, although the upload form offers 2 MB. The component
   that knows what the limit means was never the one enforcing it.

   The ordering is the property worth pinning: nginx must stay above every limit
   the API enforces, or it silently becomes the real one again. */

const { BODY_LIMIT } = require('../src/router');

/* nginx accepts 3m, 512k and so on. */
function nginxSize(text, directive) {
  const m = new RegExp('^\\s*' + directive + '\\s+(\\d+)([kmg]?)\\s*;', 'im').exec(text);
  if (!m) return null;
  const mult = { '': 1, k: 1024, m: 1024 * 1024, g: 1024 * 1024 * 1024 }[m[2].toLowerCase()];
  return Number(m[1]) * mult;
}

test('nginx sets a body size limit at all', () => {
  const limit = nginxSize(dashboard, 'client_max_body_size');
  assert.ok(limit, 'unset means nginx quietly applies its own 1 MB default');
});

/** @param {string} file @param {string} name @param {number} maxBytes the limit from ui/js/limits.js */
function streamCap(file, name, maxBytes) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', file), 'utf8');
  const factor = new RegExp(`${name}_STREAM_MAX_BYTES = Math\\.round\\(${name}_MAX_BYTES \\* ([\\d.]+)\\);`).exec(src);
  assert.ok(factor, `${name} limits not found in routes/${file}`);
  return Math.round(maxBytes * Number(factor[1]));
}

test('nginx allows at least as much as the API does', () => {
  const nginxLimit = nginxSize(dashboard, 'client_max_body_size');
  const iconCap = streamCap('icons.js', 'ICON', ICON_MAX_BYTES);

  assert.ok(nginxLimit >= BODY_LIMIT, `nginx allows ${nginxLimit} but the API accepts bodies up to ${BODY_LIMIT}`);
  assert.ok(nginxLimit >= iconCap, `nginx allows ${nginxLimit} but the icon upload reads up to ${iconCap}`);
});

/* The same trap, one address along: a wallpaper is a photo, so the upload route
   allows far more than the site-wide limit. nginx has to allow as much on that
   address, or the request never reaches the code that knows the rule
   and the browser is handed an HTML error page it cannot read. */

test('nginx allows a wallpaper upload body as large as the API reads', () => {
  const block = /location\s*=\s*\/api\/wallpaper\/upload\s*\{([\s\S]*?)\n {4}\}/.exec(dashboard);
  assert.ok(block, 'the wallpaper upload has no location of its own');
  const routeLimit = nginxSize(block[1], 'client_max_body_size');
  const apiCap = streamCap('wallpaper.js', 'UPLOAD', WALLPAPER_MAX_BYTES);
  assert.equal(routeLimit, apiCap, `nginx allows ${routeLimit} but the API reads up to ${apiCap}`);
});

/* nginx answers an oversized body itself. The admin reads only the API's JSON
   error shape. */
test('every /api/ location answers an oversized body with the API error shape', () => {
  const locations = [...dashboard.matchAll(/location (?:(?:=|\^~) )?(\/api\/\S*) \{/g)];
  assert.equal(locations.length, 6);
  for (const m of locations) {
    const block = dashboard.slice(m.index, dashboard.indexOf('\n    }', m.index));
    assert.match(block, /^\s*error_page 413 @api_too_large;$/m, m[1]);
  }

  const block = locationBlock('@api_too_large');
  assert.match(block, /^\s*types \{ \}$/m);
  assert.match(block, /^\s*default_type application\/json;$/m);
  assert.ok(block.includes('include /etc/nginx/stackyard/security-headers.conf;'));
  assert.ok(block.includes('include /etc/nginx/stackyard/csp-api.conf;'));
  assert.ok(!block.includes(INCLUDE), 'the page policy is for pages');
  assert.match(block, /add_header Cache-Control "no-store" always;/);
  const ret = /^\s*return 413 '([^']+)';$/m.exec(block);
  assert.ok(ret, 'no JSON body for the 413');
  const body = JSON.parse(ret[1]);
  assert.equal(typeof body.error, 'string');
  assert.equal(body.kind, 'invalid');
  assert.equal(body.code, 'invalid.too-large');
});

test('nginx waits for a wallpaper download at least as long as the API does', () => {
  const block = /location\s*=\s*\/api\/wallpaper\/fetch\s*\{([\s\S]*?)\n {4}\}/.exec(dashboard);
  assert.ok(block, 'the wallpaper link fetch has no location of its own');
  const readTimeout = /proxy_read_timeout\s+(\d+)s;/.exec(block[1]);
  assert.ok(readTimeout, 'no proxy_read_timeout on the fetch location');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'wallpaper.js'), 'utf8');
  const m = /FETCH_TIMEOUT_MS = ([\d_]+)/.exec(src);
  assert.ok(m, 'FETCH_TIMEOUT_MS not found in routes/wallpaper.js');
  const apiMs = Number(m[1].replace(/_/g, ''));
  assert.ok(
    Number(readTimeout[1]) * 1000 >= apiMs,
    `nginx gives up after ${readTimeout[1]}s while the API waits ${apiMs}ms`,
  );
});

test('the wallpaper upload is proxied like the rest of the API', () => {
  const block = /location\s*=\s*\/api\/wallpaper\/upload\s*\{([\s\S]*?)\n {4}\}/.exec(dashboard);
  assert.match(block[1], /proxy_pass\s+http:\/\/127\.0\.0\.1:3000;/);
  assert.match(block[1], /proxy_set_header\s+X-Real-IP\s+\$remote_addr;/);
  assert.match(block[1], /proxy_set_header\s+X-Forwarded-For\s+\$proxy_add_x_forwarded_for;/);
});

/* Headroom, not a blank cheque: a body is buffered before it is forwarded, and
   this runs on hardware with 512 MB or less. */
test('the limits stay within reach of each other', () => {
  const nginxLimit = nginxSize(dashboard, 'client_max_body_size');
  assert.ok(
    nginxLimit <= BODY_LIMIT * 4,
    `nginx allows ${nginxLimit}, far above the API's ${BODY_LIMIT}; buffering that costs memory`,
  );
});

/* The measurement the API limit is derived from. If a config item grows enough
   for this to fail, the limit needs revisiting rather than the test relaxing. */
test('the API limit leaves real configurations far inside it', () => {
  const app = {
    id: 'radarr_m9x2p4',
    type: 'app',
    label: 'Radarr',
    href: 'https://radarr.example.lan:7878',
    iconUrl: 'radarr',
    color: 'dark',
    dock: false,
    monitoring: {
      healthcheck: { enabled: true, container: 'radarr', pingUrl: 'https://radarr.example.lan:7878' },
      activity: {
        enabled: true,
        url: 'https://radarr.example.lan:7878/api/v3/queue',
        interval: 30,
        headers: [{ key: 'X-Api-Key', value: '0'.repeat(32), secret: true }],
        params: [],
      },
    },
    badge: { enabled: true, url: 'https://radarr.example.lan:7878/api/v3/queue', interval: 30 },
    container: 'radarr',
  };
  const big = JSON.stringify({
    items: Array.from({ length: 300 }, (_, i) => ({ ...app, id: `app${i}` })),
    settings: { background: {}, server: {} },
    _rev: 12,
  });

  assert.ok(
    big.length < BODY_LIMIT / 4,
    `a 300-app config is ${big.length} bytes against a ${BODY_LIMIT} limit; the headroom has gone`,
  );
});

/* The Host nginx forwards decides whether a write is accepted.

   checkOrigin compares the browser's Origin against the Host header. nginx's
   $host strips the port; a browser's Origin keeps it. Forwarding $host
   therefore compared "server:8700" against "server" and refused every write on
   any install reached directly on a mapped port, which is the usual way this is
   run. A reverse proxy on 443 hid it, having no port to strip.

   Found by the end-to-end suite on its first working run. */

test('the proxied Host keeps its port, or every write is refused', () => {
  const conf = dashboard;
  const hostLines = conf.split('\n').filter(l => /proxy_set_header\s+Host\s/.test(l));
  assert.ok(hostLines.length >= 2, 'the proxied Host header is gone');
  for (const line of hostLines) {
    assert.match(line, /\$http_host/, 'use $http_host: $host drops the port and breaks the origin check');
    assert.doesNotMatch(line, /\$host\b(?!_)/, '$host strips the port');
  }
});

/* Where request logs go.

   Alpine's packaged nginx.conf sends the access log and the error log to files
   under /var/log/nginx. Nothing in the container reads them, and nothing trims
   them: no logrotate binary is installed and no cron runs. So request failures
   an operator needs (413, upstream refused, permission problems) were invisible
   in `docker logs`, while the files grew unbounded in the writable layer.

   Both directives are valid in the server context, so this stays in a file the
   repo owns rather than shipping our own nginx.conf. That also bounds it:
   master and startup errors still follow the main context. */

test('request errors reach the container log', () => {
  const serverLevel = dashboard.slice(0, dashboard.indexOf('location'));
  assert.match(
    serverLevel,
    /^\s*error_log stderr\b/m,
    'without this, request failures are written to a file nobody reads',
  );
});

test('the access log is off rather than written to an unrotated file', () => {
  const serverLevel = dashboard.slice(0, dashboard.indexOf('location'));
  assert.match(serverLevel, /^\s*access_log off;$/m);
});

/* The health check runs every few seconds forever, so it was given its own
   access_log off long before the server-level one existed. */
test('the health check is still excluded', () => {
  const health = dashboard.slice(dashboard.indexOf('location = /health'));
  assert.match(health.slice(0, health.indexOf('}')), /access_log off;/);
});

/* A hashed URL may be cached for a year. A page that names those URLs must not
   be, or a browser keeps requesting the previous release's assets. */
test('hashed asset paths are immutable and their entry points are not', () => {
  const block = name => {
    const at = dashboard.indexOf(`location ${name} {`);
    assert.ok(at !== -1, `location ${name} not found`);
    return dashboard.slice(at, dashboard.indexOf('\n    }', at));
  };
  for (const name of ['/js/', '/css/']) {
    assert.match(block(name), /add_header Cache-Control "public, max-age=31536000, immutable"/, name);
  }
  /* Stamped by hand or not at all, so a year-long lifetime would strand them. */
  for (const name of ['/i18n/', '= /', '^~ /admin']) {
    assert.match(block(name), /add_header Cache-Control "no-cache/, name);
  }
});

test('the image stamps assets and widget manifests itself', () => {
  const dockerfile = fs.readFileSync(path.join(__dirname, '../../Dockerfile'), 'utf8');
  assert.match(
    dockerfile,
    /RUN node scripts\/bump-cache-busting\.js --release( &&|\n)/,
    'without --release no widget page is stamped',
  );
  assert.match(
    dockerfile,
    /COPY nginx\/ \.\/nginx\/\nCOPY scripts\/bump-cache-busting\.js/,
    'widget stamps cover the nginx headers',
  );
  /* scripts/ is excluded from the build context except by name. */
  const ignore = fs.readFileSync(path.join(__dirname, '../../.dockerignore'), 'utf8');
  assert.match(ignore, /^!scripts\/bump-cache-busting\.js$/m, 'the script must reach the build context');
  assert.match(dockerfile, /COPY --from=assets \/src\/ui\/ \/usr\/share\/nginx\/html\//);
  assert.ok(
    !/^COPY ui\/ \/usr\/share\/nginx\/html/m.test(dockerfile),
    'the web root must come from the stamped stage, not straight from the build context',
  );
});

test('the image runs one nginx worker, not one per host core', () => {
  const dockerfile = fs.readFileSync(path.join(__dirname, '../../Dockerfile'), 'utf8');
  assert.match(dockerfile, /sed -i 's\/\^worker_processes auto;\$\/worker_processes 1;\/' \/etc\/nginx\/nginx\.conf/);
  assert.match(dockerfile, /grep -qx 'worker_processes 1;' \/etc\/nginx\/nginx\.conf/);
});

/* ── the API policy ───────────────────────────────────────────────────────── */

/* /api/ sets its own headers, so the server-level policy does not reach it. The
   icon proxy serves third-party SVG on this origin. */
test('every /api/ location sends the locked-down API policy', () => {
  const apiPolicy = (read('csp-api.conf').match(/add_header Content-Security-Policy "([^"]+)"/) || [])[1];
  assert.ok(apiPolicy, 'csp-api.conf has no policy');
  for (const directive of ["default-src 'none'", "frame-ancestors 'none'", 'sandbox']) {
    assert.ok(apiPolicy.includes(directive), `the API policy lacks ${directive}`);
  }

  const locations = [...dashboard.matchAll(/location (?:(?:=|\^~) )?(\/api\/\S*) \{/g)];
  assert.equal(locations.length, 6, 'an /api/ location was added or removed; check it sends the API policy');
  for (const m of locations) {
    const block = dashboard.slice(m.index, dashboard.indexOf('\n    }', m.index));
    assert.ok(block.includes('include /etc/nginx/stackyard/csp-api.conf;'), `${m[1]} sends no API policy`);
    assert.ok(!block.includes(INCLUDE), `${m[1]} also sends the page policy`);
  }
});

/* ── Widget and catalog caching (08-1, 08-3) ─────────────────────────────── */

function locationBlock(name) {
  const at = dashboard.indexOf(`location ${name} {`);
  assert.ok(at !== -1, `location ${name} not found`);
  return dashboard.slice(at, dashboard.indexOf('\n    }', at));
}

const widgetCacheMap = (() => {
  const m = /map "\$arg_v:\$uri" \$widget_cache_control \{([\s\S]*?)\n\}/.exec(dashboard);
  assert.ok(m, 'the widget cache map is missing');
  const rules = [...m[1].matchAll(/^\s*"~([^"]+)"\s+"([^"]+)";/gm)].map(r => [new RegExp(r[1]), r[2]]);
  const fallback = (/^\s*default\s+"([^"]+)";/m.exec(m[1]) || [])[1];
  assert.ok(fallback, 'the widget cache map has no default');
  return (v, uri) => {
    const key = `${v}:${uri}`;
    for (const [re, value] of rules) if (re.test(key)) return value;
    return fallback;
  };
})();

test('a widget page under its content stamp is cached for good', () => {
  assert.match(widgetCacheMap('0f4ba0b8', '/widgets/clock/analog.html'), /\bimmutable\b/);
  assert.match(locationBlock('^~ /widgets/'), /add_header Cache-Control \$widget_cache_control;/);
});

test('an unstamped widget file revalidates instead of being cached for good', () => {
  for (const [v, uri] of [
    ['', '/widgets/clock/analog.html'],
    ['1', '/widgets/dashboard-switch/art/home.png'],
    ['0f4ba0b8', '/widgets/clock/i18n/fa.json'],
    ['0f4ba0b8', '/widgets/clock/widget.json'],
    ['zzzzzzzz', '/widgets/clock/analog.html'],
  ]) {
    assert.equal(widgetCacheMap(v, uri), 'no-cache', `${uri}?v=${v}`);
  }
});

test('the stamp the map accepts is the stamp the build writes', () => {
  const bump = fs.readFileSync(path.join(__dirname, '../../scripts/bump-cache-busting.js'), 'utf8');
  const manifests = bump.slice(bump.indexOf('function stampWidgetManifests'));
  assert.match(manifests, /versions\[file\] = hash\.digest\('hex'\)\.slice\(0, 8\)/);
});

test('translation catalogs are stored and revalidated, not refetched in full', () => {
  const block = locationBlock('/i18n/');
  assert.match(block, /add_header Cache-Control "no-cache";/);
  assert.doesNotMatch(block, /no-store/);
});

/* nginx reads a whole body before the API sees the request. A large in-memory
   buffer lets unauthenticated slow uploads exhaust the container's memory. */
test('the API location buffers a settings save in memory, but not a full-size body', () => {
  const block = /location\s+\/api\/\s*\{([\s\S]*?)\n {4}\}/.exec(dashboard);
  assert.ok(block, 'no /api/ location');
  const buffer = nginxSize(block[1], 'client_body_buffer_size');
  assert.ok(buffer >= 128 * 1024, `nginx buffers only ${buffer} in memory; a large config is written to a temp file`);
  assert.ok(buffer <= 512 * 1024, `nginx holds up to ${buffer} per request in memory`);
  assert.ok(buffer < BODY_LIMIT);
});

test('the dashboard page revalidates without no-store, so Back and Forward can restore it', () => {
  const block = dashboard.match(/location = \/ \{[^}]*\}/)[0];
  assert.match(block, /add_header Cache-Control "no-cache" always;/);
  assert.doesNotMatch(block, /no-store|Pragma|Expires/);
});

test('catalogue icons keep the lifetime the API names, and every other reply is not stored', () => {
  const block = dashboard.match(/location = \/api\/icons\/cdn \{[^}]*\}/)[0];
  assert.match(block, /add_header Cache-Control \$icon_cache_control always;/);
  const map = dashboard.match(/map \$upstream_http_cache_control \$icon_cache_control \{[^}]*\}/)[0];
  assert.match(map, /""\s+"no-store";/);
  assert.match(map, /default\s+"";/);
});

/* The API reads both headers as nginx's word. A location that does not set them
   passes a client's own value through. */
test('every API location sets the proxy and https flags itself', () => {
  const blocks = [...dashboard.matchAll(/location\s+[^{]*\{([\s\S]*?)\n {4}\}/g)].map(m => m[0]);
  const api = blocks.filter(b => /proxy_pass\s+http:\/\/127\.0\.0\.1:3000;/.test(b));
  assert.ok(api.length >= 5, `found ${api.length} API locations`);
  for (const block of api) {
    const name = block.split('{')[0].trim();
    assert.match(block, /proxy_set_header\s+X-Stackyard-Proxied\s+\$stackyard_proxied;/, name);
    assert.match(block, /proxy_set_header\s+X-Stackyard-Https\s+\$stackyard_https;/, name);
  }
});

test('a request is flagged as proxied by any forwarding header a proxy adds', () => {
  const map = /map\s+"([^"]+)"\s+\$stackyard_proxied\s*\{([\s\S]*?)\}/.exec(dashboard);
  assert.ok(map, 'the proxied map is gone');
  for (const header of ['x_forwarded_for', 'forwarded', 'x_forwarded_host', 'x_forwarded_proto', 'x_real_ip', 'via']) {
    assert.match(map[1], new RegExp(`\\$http_${header}(?![a-z_])`), header);
  }
  assert.match(map[2], /""\s+"0";/);
  assert.match(map[2], /default\s+"1";/);
});

/* nginx drops every server-level add_header in a location that sets its own. */
function locationBlocks(conf) {
  const blocks = [];
  for (const m of conf.matchAll(/^\s*location\s+([^{]+)\{/gm)) {
    let depth = 1;
    let i = m.index + m[0].length;
    while (depth && i < conf.length) {
      if (conf[i] === '{') depth++;
      else if (conf[i] === '}') depth--;
      i++;
    }
    blocks.push({ name: m[1].trim(), body: conf.slice(m.index + m[0].length, i - 1) });
  }
  return blocks;
}

const PERMISSIONS =
  'camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), payment=(), display-capture=()';

/* no-referrer would send Origin: null on same-origin POSTs, which the API's
   origin check refuses. */
test('the shared security headers file sets nosniff, a referrer policy, an opener policy and a permissions policy', () => {
  const shared = read('security-headers.conf');
  assert.match(shared, /^add_header X-Content-Type-Options "nosniff" always;$/m);
  assert.match(shared, /^add_header Referrer-Policy "same-origin" always;$/m);
  assert.match(shared, /^add_header Cross-Origin-Opener-Policy "same-origin-allow-popups" always;$/m);
  assert.ok(shared.includes(`add_header Permissions-Policy "${PERMISSIONS}" always;`));
});

test('the server level sends the same shared headers as the file', () => {
  const server = dashboard.slice(0, dashboard.search(/^\s*location /m));
  for (const line of read('security-headers.conf')
    .split('\n')
    .filter(l => l.startsWith('add_header'))) {
    assert.ok(server.includes(`    ${line}`), `the server level lacks: ${line}`);
  }
});

test('every page policy refuses plugins and outside form targets, and pins <base>', () => {
  const settings = dashboard.match(/location \^~ \/admin \{[\s\S]*?add_header Content-Security-Policy "([^"]+)"/)[1];
  const widgets = dashboard.match(/location \^~ \/widgets\/ \{[\s\S]*?add_header Content-Security-Policy "([^"]+)"/)[1];
  for (const p of [policy, settings]) {
    for (const d of ["object-src 'none'", "base-uri 'self'", "form-action 'self'"])
      assert.ok(p.includes(d), `${d} missing`);
  }
  for (const d of ["object-src 'none'", "base-uri 'self'", "form-action 'none'"])
    assert.ok(widgets.includes(d), `the widget policy lacks ${d}`);
});

test('API responses cannot be loaded by another site', () => {
  assert.match(read('csp-api.conf'), /^add_header Cross-Origin-Resource-Policy "same-origin" always;$/m);
});

test('every location that sets a header also sets the shared security headers', () => {
  const blocks = locationBlocks(dashboard);
  assert.ok(blocks.length >= 15, `only ${blocks.length} location blocks found`);
  const missing = blocks
    .filter(b => /\badd_header\b|include \/etc\/nginx\/http\.d\/csp-/.test(b.body))
    .filter(b => !b.body.includes('include /etc/nginx/stackyard/security-headers.conf;'))
    .map(b => b.name);
  assert.deepEqual(
    missing,
    [],
    `These locations lose nosniff, Referrer-Policy and Permissions-Policy:\n  ${missing.join('\n  ')}`,
  );
});

/* ── violation reports and Trusted Types ─────────────────────────────────── */

const REPORTING = ' report-uri /api/csp-report;';
const reportOnly = name => {
  const m = locationBlock(name).match(/add_header Content-Security-Policy-Report-Only "([^"]+)" always;/);
  assert.ok(m, `${name} sends no report-only policy`);
  return m[1];
};
const directives = p =>
  p
    .split(';')
    .map(d => d.trim())
    .filter(Boolean);

/* The names the code creates its policies under. A name the header does not
   list is refused once the rule is enforced. */
const policyNames = (() => {
  const ui = path.join(__dirname, '../../ui/js');
  const html = /export const POLICY_NAME = '([^']+)';/.exec(fs.readFileSync(path.join(ui, 'html.js'), 'utf8'));
  const icons = /export const SPRITE_POLICY_NAME = '([^']+)';/.exec(
    fs.readFileSync(path.join(ui, 'icon-set.js'), 'utf8'),
  );
  assert.ok(html && icons, 'a Trusted Types policy name is gone from the code');
  return [html[1], icons[1]];
})();

test('every policy names the report endpoint', () => {
  const all = [
    ...`${dashboard}\n${cspDefault}`.matchAll(/add_header (Content-Security-Policy(?:-Report-Only)?) "([^"]+)"/g),
  ];
  assert.ok(all.length >= 6, `found ${all.length} policies`);
  for (const [, name, value] of all) assert.ok(value.endsWith(REPORTING), `${name} ${value.slice(0, 60)}...`);
});

/* A browser that reads report-to ignores report-uri, and sends report-to
   reports only over https. With report-to, a plain-http install gets none. */
test('no policy names a report-to group, so reports also arrive over plain http', () => {
  assert.doesNotMatch(`${dashboard}\n${cspDefault}`, /report-to|Reporting-Endpoints/);
});

test('the dashboard and Settings report markup written outside the named policies', () => {
  for (const name of ['= /', '^~ /admin']) {
    assert.deepEqual(directives(reportOnly(name)), [
      "require-trusted-types-for 'script'",
      `trusted-types ${policyNames.join(' ')}`,
      'report-uri /api/csp-report',
    ]);
  }
});

/* Report-only until the next release. A widget that breaks under it today
   still runs. */
test("widget pages report what the next release blocks, and still enforce today's policy", () => {
  const enforced = directives(policyFor('^~ /widgets/'));
  assert.ok(enforced.includes("script-src 'self' 'unsafe-inline'"), 'the enforced policy changed');
  const want = enforced
    .filter(d => !d.startsWith('frame-ancestors '))
    .map(d => (d.startsWith('script-src ') ? "script-src 'self' 'report-sample'" : d));
  const reported = directives(reportOnly('^~ /widgets/'));
  const trusted = [`require-trusted-types-for 'script'`, `trusted-types ${policyNames.join(' ')} 'allow-duplicates'`];
  assert.deepEqual(
    reported,
    [...want.slice(0, -1), ...trusted, ...want.slice(-1)],
    'the report-only policy is the enforced one without inline script, plus Trusted Types',
  );
  assert.ok(!reported.some(d => d.includes('unsafe-inline') && d.startsWith('script-src')));
});

test('the report endpoint takes a small body and answers like the rest of the API', () => {
  const block = locationBlock('= /api/csp-report');
  const { REPORT_BODY_MAX_BYTES } = require('../src/routes/csp-report');
  assert.equal(nginxSize(block, 'client_max_body_size'), REPORT_BODY_MAX_BYTES);
  assert.ok(nginxSize(block, 'client_body_buffer_size') <= REPORT_BODY_MAX_BYTES);
  assert.match(block, /proxy_pass\s+http:\/\/127\.0\.0\.1:3000;/);
});

/* An icon or a wallpaper is an image. Anything else in the folder must not be
   served under a type a browser would run or render as a page. */
test('the icon folder serves image types only', () => {
  const typesOf = name => {
    const block = locationBlock(name);
    const m = /\n\s*types \{([^}]*)\}/.exec(block);
    assert.ok(m, `${name} keeps the full MIME map`);
    assert.match(block, /^\s*default_type application\/octet-stream;$/m, name);
    return Object.fromEntries(
      m[1]
        .split(';')
        .map(l => l.trim().split(/\s+/))
        .filter(parts => parts[0])
        .flatMap(([type, ...exts]) => exts.map(e => [e, type])),
    );
  };
  const icons = typesOf('/icons/');
  assert.deepEqual(typesOf('@icon_miss'), icons, 'the two lookups serve the same types');
  for (const type of Object.values(icons)) assert.match(type, /^image\//);

  const served = ['svg', 'png', 'ico'];
  const sniff = fs.readFileSync(path.join(__dirname, '../src/image-sniff.js'), 'utf8');
  for (const m of sniff.matchAll(/ext: '\.(\w+)'/g)) served.push(m[1]);
  served.push('webp', 'avif');
  for (const ext of served) assert.ok(icons[ext], `.${ext} is stored under /icons/ but has no type`);
  for (const f of fs.readdirSync(path.join(__dirname, '../../ui/icons'))) {
    assert.ok(icons[path.extname(f).slice(1)], `the bundled ${f} has no type`);
  }
});
