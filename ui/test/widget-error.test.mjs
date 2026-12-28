import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire, register } from 'node:module';
import { installDom } from './fake-dom.mjs';
import { pageWithScripts } from './widget-source.mjs';

register('./js-root-hooks.mjs', import.meta.url);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { errorKind, errorCopyFor } = await import('../js/widget-error.js');
const { KINDS } = createRequire(import.meta.url)('../../api/src/api-error.js');

test('the kind the API sent wins', () => {
  for (const kind of KINDS) {
    assert.equal(errorKind({ kind, status: 500 }), kind, `${kind} should be taken as sent`);
  }
});

test('a kind the API never sends is not trusted', () => {
  assert.equal(errorKind({ kind: 'banana', status: 401 }), 'auth');
  assert.equal(errorKind({ kind: 'constructor' }), 'network');
});

test('a widget that fetches for itself falls back to the status', () => {
  assert.equal(errorKind({ status: 401 }), 'auth');
  assert.equal(errorKind({ status: 403 }), 'auth');
  assert.equal(errorKind({ status: 503 }), 'invalid');
  assert.equal(errorKind({ status: 504 }), 'timeout');
  assert.equal(errorKind({ status: 502 }), 'network');
  assert.equal(errorKind({ status: 418 }), 'upstream');
});

test('a rejected fetch reports as unreachable', () => {
  assert.equal(errorKind(new TypeError('Failed to fetch')), 'network');
});

test('nothing at all is an internal failure, not a network one', () => {
  assert.equal(errorKind(null), 'internal');
  assert.equal(errorKind(undefined), 'internal');
});

test('every kind has its own catalog key and English', () => {
  const keys = new Set();
  for (const kind of KINDS) {
    const { key, text } = errorCopyFor({ kind });
    assert.match(key, /^err[A-Z]/, `${kind} has no key`);
    assert.ok(text.length > 0, `${kind} has no English`);
    keys.add(key);
  }
  assert.equal(keys.size, KINDS.length, 'two kinds share a key');
});

test('an unknown kind still gets usable copy', () => {
  const { key, text } = errorCopyFor({ kind: 'banana' });
  assert.match(key, /^err[A-Z]/);
  assert.ok(text.length > 0);
});

test('a known code picks its own line over its kind', () => {
  assert.equal(errorCopyFor({ kind: 'network', code: 'network.self-signed' }).key, 'errCert');
  assert.equal(errorCopyFor({ kind: 'blocked', code: 'blocked.rate-limit' }).key, 'errRateLimit');
  assert.equal(errorCopyFor({ kind: 'auth', code: 'auth.permission' }).key, 'errPermission');
  assert.equal(errorCopyFor({ kind: 'network', code: 'network.refused' }).key, 'errNetwork');
});

test('no widget renders a response error message', () => {
  const offenders = [];
  const dir = path.join(root, 'widgets');
  for (const w of fs.readdirSync(dir)) {
    const d = path.join(dir, w);
    if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d).filter(name => name.endsWith('.html'))) {
      const src = pageWithScripts(path.join(d, f));
      if (/(?:textContent|setHtml|metricRow)[^\n]*\berror\.message\b/.test(src)) offenders.push(`${w}/${f}`);
      if (/\berror\.message\b/.test(src)) offenders.push(`${w}/${f}`);
    }
  }
  assert.deepEqual([...new Set(offenders)], [], 'these draw the upstream sentence instead of the kind');
});

test('every polling widget declares an empty state or draws its own', () => {
  const dir = path.join(root, 'widgets');
  const missing = [];
  for (const w of fs.readdirSync(dir)) {
    const d = path.join(dir, w);
    if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d).filter(name => name.endsWith('.html'))) {
      const src = pageWithScripts(path.join(d, f));
      if (!/\bpoll\(\{/.test(src)) continue;
      const handled = /isEmpty\s*:/.test(src) || /errorState\(/.test(src) || /errorLine\(/.test(src);
      if (!handled) missing.push(`${w}/${f}`);
    }
  }
  assert.deepEqual(missing, [], 'these poll but never say what empty looks like');
});

test('a disk bay that reports an error is drawn as neither healthy nor empty', () => {
  const src = pageWithScripts(path.join(root, 'widgets/disk-health/index.html'));
  assert.match(src, /const unread = d => !!\(d && d\.error\)/, 'no unread test');
  assert.match(src, /if \(unread\(d\)\) \{\s*\n\s*bay\.classList\.add\('unread'\)/, 'update() does not branch on it');
  assert.match(src, /\.bay\.unread \{/, 'the unread bay has no styling of its own');
  assert.match(src, /\.led\.unread \{/, 'the status light does not mark it');
  assert.ok(
    /openBay\(i\) \{\s*\n\s*const d = bayData\[i\]; if \(!d \|\| unread\(d\)\) return;/.test(src),
    'an unreported bay still opens a device page',
  );
});

test('the caption hides itself and never takes pointer events', () => {
  const src = fs.readFileSync(path.join(root, 'js/widget-error.js'), 'utf8');
  const block = src.slice(src.indexOf('.wt-cap {'), src.indexOf('.wt-cap svg'));
  assert.match(block, /pointer-events:\s*none/, 'the caption can be hovered');
  assert.match(block, /\.wt-cap\[hidden\]\s*\{\s*display:\s*none/, 'hidden does not hide the caption');
});

test('a widget that toggles hidden on a styled element says so in its own CSS', () => {
  const src = pageWithScripts(path.join(root, 'widgets/nowplaying/index.html'));
  assert.match(src, /\[hidden\]\s*\{\s*display:\s*none/, 'the clamped title cannot be hidden');
});

test('a widget naming its root with the line hides the caption from readers', () => {
  for (const f of ['nowplaying/index.html', 'github/contributions.html']) {
    const src = pageWithScripts(path.join(root, 'widgets', f));
    assert.match(
      src,
      /aria-label['"]?,\s*line\)|\bname\((?:line|failureName\(line, since\))\)/,
      `${f} does not name its root`,
    );
    assert.match(src, /setAttribute\(\s*['"]aria-hidden['"]\s*,\s*['"]true['"]\s*\)/, `${f} reads the line twice`);
    assert.match(src, /removeAttribute\(\s*['"]aria-hidden['"]\s*\)/, `${f} never restores the caption`);
  }
});

test('system summary reports its failure to the summary paragraph', () => {
  const src = pageWithScripts(path.join(root, 'widgets/system-summary/index.html'));
  assert.match(
    src,
    /sr-sum[\s\S]{0,200}sum\.textContent = failureName\(line, since\)/,
    'the failure never reaches the summary',
  );
});

test('every widget surfaces a failure on the same terms', () => {
  const dir = path.join(root, 'widgets');
  const odd = [];
  for (const w of fs.readdirSync(dir)) {
    const d = path.join(dir, w);
    if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d).filter(name => name.endsWith('.html'))) {
      const src = pageWithScripts(path.join(d, f));
      for (const gate of src.match(/if\s*\(\s*!?everOk[^)]*\)/g) || []) {
        const norm = gate.replace(/\s+/g, '');
        if (norm !== 'if(!everOk||stale)' && norm !== 'if(everOk&&!stale)') odd.push(`${w}/${f}: ${gate}`);
      }
    }
  }
  assert.deepEqual(odd, [], 'these wait longer than the rest before saying anything');
});

test('the caption never goes inert with the failure it reports', () => {
  const src = fs.readFileSync(path.join(root, 'js/widget-error.js'), 'utf8');
  const block = src.slice(src.indexOf('const contentOf'), src.indexOf('const t ='));
  assert.match(block, /\[\.\.\.root\.children\]\.filter\(el => el !== cap\)/, 'the root fades its own caption');
});

test('a caption too long for its card wraps instead of being cut', () => {
  const src = fs.readFileSync(path.join(root, 'js/widget-error.js'), 'utf8');
  const block = src.slice(src.indexOf('.wt-cap b {'), src.indexOf('.wt-cap-auto {'));
  assert.doesNotMatch(block, /white-space:\s*nowrap/, 'the line is still held to one row');
  assert.match(block, /-webkit-line-clamp:\s*2/, 'the line is not clamped');
});

test('the failure caption meets 4.5:1 on every card', () => {
  const src = fs.readFileSync(path.join(root, 'js/widget-error.js'), 'utf8');
  const ink = sel => {
    const rule = src.slice(src.indexOf(sel + '{'), src.indexOf('}', src.indexOf(sel + '{')));
    const m = rule.match(/color:\s*var\(--wt-cap-color,\s*([^)]+\)?)\)/);
    assert.ok(src.includes(sel + '{') && m, `no default ink for ${sel}`);
    return m[1].trim();
  };
  const rgba = v => {
    if (v.startsWith('#')) return [...[1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16)), 1];
    const [r, g, b, a = 1] = v.match(/[\d.]+/g).map(Number);
    return [r, g, b, a];
  };
  const lum = c =>
    c
      .map(v => v / 255)
      .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (fg, bg) => {
    const [r, g, b, a] = rgba(fg);
    const top = [r, g, b].map((v, i) => v * a + bg[i] * (1 - a));
    const [x, y] = [lum(top), lum(bg)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const cards = {
    dark: [[0x1c, 0x1c, 0x1e], ink('.wt-cap ')],
    graphite: [[0x2c, 0x2c, 0x2e], ink('.wt-cap ')],
    light: [[0xff, 0xff, 0xff], ink('html[data-theme="light"] .wt-cap ')],
  };
  for (const [card, [bg, fg]] of Object.entries(cards)) {
    const r = ratio(fg, bg);
    assert.ok(r >= 4.5, `${card} card: ${r.toFixed(2)}:1`);
  }
});

test('every failure glyph is an icon from the shared set', async () => {
  const { ICONS } = await import('../js/icon-set.js');
  const src = fs.readFileSync(path.join(root, 'js/widget-error.js'), 'utf8');
  const glyphs = [...src.matchAll(/^\s+\w+: \['(\w+)', 'err/gm)].map(m => m[1]);
  assert.ok(glyphs.length >= 6);
  for (const g of glyphs) assert.ok(ICONS['err-' + g], g);
});

test('a certificate, rate limit or permission failure gets its own line', async () => {
  const { errorState } = await import('../js/widget-error.js');
  const dom = installDom({ markup: '<div id="root"><p>data</p><div id="cap"></div></div>' });
  const host = dom.document.getElementById('root');
  const state = errorState({ root: host, caption: dom.document.getElementById('cap') });
  assert.equal(state.fail({ kind: 'network', code: 'network.self-signed' }), 'Certificate problem');
  assert.equal(state.fail({ kind: 'upstream', code: 'upstream.rate-limit' }), 'Too many requests');
  assert.equal(state.fail({ kind: 'auth', code: 'auth.permission' }), 'Missing permission');
  assert.equal(state.fail({ kind: 'auth', code: 'auth.upstream' }), 'Key rejected');
  assert.equal(state.fail({ kind: 'network', code: 'network.refused' }), 'Out of reach');
});

test('a failure on a stale widget keeps the age of the data on a line of its own', async () => {
  const { errorState } = await import('../js/widget-error.js');
  const dom = installDom({ markup: '<div id="root"><p>data</p><div id="cap"></div></div>' });
  const cap = dom.document.getElementById('cap');
  const state = errorState({ root: dom.document.getElementById('root'), caption: cap });
  for (const kind of KINDS) {
    const line = state.fail({ kind }, { since: '5 min. ago' });
    assert.equal(cap.querySelector('b').textContent, line, kind);
    assert.equal(cap.querySelector('i').textContent, '5 min. ago', kind);
    assert.doesNotMatch(cap.textContent, /·/, kind);
  }
  state.fail({ kind: 'network' }, { since: '' });
  assert.equal(cap.textContent, 'Out of reach', 'no data yet, so no age');
  const css = fs.readFileSync(path.join(root, 'js/widget-error.js'), 'utf8');
  assert.match(css, /\.wt-cap-txt \{[^}]*flex-direction: column/);
});
