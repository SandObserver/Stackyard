/* What the System Summary draws from a reading. The functions are lifted out of
   the widget's inline module, which cannot be imported. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { register } from 'node:module';
import { pageWithScripts } from './widget-source.mjs';

register('./js-root-hooks.mjs', import.meta.url);
Object.defineProperty(globalThis, 'navigator', { value: { language: 'en' }, configurable: true });
const { byteScale, formatBytes, formatByteRate, formatDuration, formatNumber, setNumberLanguage } = await import(
  '../js/format-number.js'
);

const src = pageWithScripts(new URL('../widgets/system-summary/index.html', import.meta.url));

function lift(name, sig, deps = {}) {
  const m = src.match(new RegExp(`function ${name}\\(${sig}\\) \\{[\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} is defined in the widget`);
  return new Function(...Object.keys(deps), `${m[0]}; return ${name};`)(...Object.values(deps));
}
function liftConst(name, deps = {}) {
  const m = src.match(new RegExp(`const ${name} = (.+);\\n`));
  assert.ok(m, `${name} is defined in the widget`);
  return new Function(...Object.keys(deps), `return ${m[1]};`)(...Object.values(deps));
}

const REFRESH_SECONDS = liftConst('REFRESH_SECONDS');
const reading = liftConst('reading');
const refreshSeconds = lift('refreshSeconds', 'wc', { REFRESH_SECONDS });
const valueText = lift('valueText', 'type, v', { formatNumber });
const scaleFor = lift('scaleFor', 'type, vals');
let remote = false;
const tempKey = lift('tempKey', 'slot', { isRemote: () => remote });
const readingFor = lift('readingFor', 'slot, data', { reading, tempKey, isRemote: () => remote });
const share = liftConst('share', { reading });
const sizeParts = lift('sizeParts', 'd', { reading, share, byteScale, formatBytes, formatNumber });
const sizeText = liftConst('sizeText');
const spokenSrc = src.match(/const sizeSpoken = ([\s\S]+?);\n/);
assert.ok(spokenSrc, 'sizeSpoken is defined in the widget');
const sizeSpoken = new Function('wt', `return ${spokenSrc[1]};`)((_k, fallback, vars = {}) =>
  fallback.replace(/\{(\w+)\}/g, (m, k) => (vars[k] == null ? m : String(vars[k]))),
);
const fmtRate = lift('fmtRate', 'bytesPerSec', { formatByteRate });
const ageText = lift('ageText', 'ms', { rtf: new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' }) });

test('the refresh setting takes only the offered choices, 10 s otherwise', () => {
  assert.equal(refreshSeconds({ refresh: '5' }), 5);
  assert.equal(refreshSeconds({ refresh: '60' }), 60);
  assert.equal(refreshSeconds({}), 10);
  for (const bad of ['0', '1', '-5', '3600', 'abc', null, ''])
    assert.equal(refreshSeconds({ refresh: bad }), 10, String(bad));
  assert.equal(refreshSeconds(undefined), 10);
});

test('anything but a finite, non-negative number is no reading', () => {
  for (const bad of [null, undefined, NaN, Infinity, -1, '42', {}, []]) assert.equal(reading(bad), null, String(bad));
  assert.equal(reading(0), 0);
  assert.equal(reading(12.5), 12.5);
});

test('a missing source field, sensor or zone reads as no reading, not as zero', () => {
  assert.equal(readingFor({ type: 'cpu' }, {}), null);
  assert.equal(readingFor({ type: 'temp', localSensor: 'nvme' }, { temps: { 0: 40 } }), null);
  assert.equal(readingFor({ type: 'temp' }, { temps: { 0: 40 } }), 40);
  assert.equal(readingFor({ type: 'temp', thermalZone: 2 }, { temps: { 2: 71 } }), 71);
  assert.equal(readingFor({ type: 'nonsense' }, { cpu: 5 }), null);
});

test('a temperature slot reads the sensor field of its own source only', () => {
  const slot = { type: 'temp', sensor: 'Core 0', localSensor: 'cpu' };
  const temps = { 'Core 0': 41, cpu: 43 };
  remote = false;
  assert.equal(readingFor(slot, { temps }), 43);
  assert.equal(readingFor({ type: 'temp', sensor: 'Core 0' }, { temps: { 0: 40, 'Core 0': 41 } }), 40);
  remote = true;
  assert.equal(readingFor(slot, { temps }), 41);
  assert.equal(readingFor({ type: 'temp', localSensor: 'cpu' }, { temp: 40, temps: { 0: 40, cpu: 43 } }), 40);
  remote = false;
});

test('a remote temperature slot with no sensor reads the default the source picked', () => {
  remote = true;
  const data = { temp: 56, temps: { 'iwlwifi_1 0': 44, 'Package id 0': 56 } };
  assert.equal(readingFor({ type: 'temp' }, data), 56);
  assert.equal(readingFor({ type: 'temp', sensor: 'iwlwifi_1 0' }, data), 44);
  assert.equal(readingFor({ type: 'temp' }, { temps: {} }), null);
  remote = false;
});

test('each type writes its own unit, and a missing value writes a dash', () => {
  assert.equal(valueText('cpu', 23.4), '23%');
  assert.equal(valueText('ram', 140), '100%', 'a share never reads above 100');
  assert.equal(valueText('temp', 51.6), '52°');
  assert.equal(valueText('procs', 318), '318');
  assert.equal(valueText('cpu', null), '—');
});

test('a share uses the percent sign of the reader language', () => {
  setNumberLanguage('fa');
  try {
    assert.equal(valueText('cpu', 100), '۱۰۰٪');
  } finally {
    setNumberLanguage('en');
  }
});

test('shares and temperatures draw against 0 to 100', () => {
  assert.deepEqual(scaleFor('cpu', [1, 2]), { min: 0, max: 100 });
  assert.deepEqual(scaleFor('temp', [90]), { min: 0, max: 100 });
});

test('a process count draws against its own window, and above the mean is full strength', () => {
  const s = scaleFor('procs', [300, null, 310, 320]);
  assert.equal(s.max, 320);
  assert.ok(Math.abs((300 - s.min) / (s.max - s.min) - 0.12) < 1e-9, 'the low sits 12% up, so it still shows');
  assert.equal(s.dim(305), true);
  assert.equal(s.dim(315), false);
});

test('a flat or empty process window still draws', () => {
  assert.deepEqual(scaleFor('procs', [200, 200]), { min: 199, max: 201 });
  assert.deepEqual(scaleFor('procs', [null, null]), {});
});

test('a disk size counts in steps of 1000, in GB, or in TB from 1000 GB', () => {
  assert.equal(sizeText(sizeParts({ usedPct: 50, totalGb: 467 })), '251 / 501 GB');
  assert.equal(sizeText(sizeParts({ usedPct: 78, totalGb: 1863 })), '1.6 / 2 TB');
  assert.equal(sizeText(sizeParts({ usedPct: 50, totalGb: 931 })), '0.5 / 1 TB');
  assert.equal(sizeSpoken(sizeParts({ usedPct: 78, totalGb: 1863 })), '1.6 TB of 2 TB');
});

test('a transfer rate counts in steps of 1000 and keeps its decimal place', () => {
  assert.equal(fmtRate(1_500_000), '1.5 MB/s');
  assert.equal(fmtRate(2_000_000), '2.0 MB/s');
  assert.equal(fmtRate(999_000), '999 kB/s');
  assert.equal(fmtRate(1000), '1 kB/s');
  assert.equal(fmtRate(2.5e9), '2.5 GB/s');
  assert.equal(fmtRate(null), '—');
});

test('a disk with no total or no share has no size, never a zero', () => {
  for (const d of [null, {}, { usedPct: 50 }, { totalGb: 0, usedPct: 50 }, { totalGb: 100, usedPct: 'x' }]) {
    assert.equal(sizeParts(d), null, JSON.stringify(d));
  }
  assert.equal(sizeText(null), '');
});

test('a hovered column says how long ago it was read', () => {
  assert.equal(ageText(400), 'now');
  assert.equal(ageText(40000), '40 sec. ago');
  assert.equal(ageText(3 * 60000), '3 min. ago');
});

test('link speeds take their unit word from the catalogue', () => {
  const fixedSrc = src.match(/const fixed = (.+);\n/);
  assert.ok(fixedSrc, 'fixed is defined in the widget');
  const fixed = new Function('formatNumber', `return ${fixedSrc[1]};`)(formatNumber);
  const strings = JSON.parse(
    fs.readFileSync(new URL('../widgets/system-summary/i18n/de.json', import.meta.url), 'utf8'),
  );
  const wt = (key, fallback, vars = {}) =>
    (strings[key] ?? fallback).replace(/\{(\w+)\}/g, (m, k) => (vars[k] == null ? m : String(vars[k])));
  const fmtMbps = lift('fmtMbps', 'v', { fixed, wt });
  assert.equal(fmtMbps(940), '940 Mbit/s');
  assert.equal(fmtMbps(1250), '1.3 Gbit/s');
  assert.equal(fmtMbps(null), 'Keine Daten');
});

test('uptime is written as its two largest units, in the interface language', async () => {
  const fmtUptime = liftConst('fmtUptime', { formatDuration });
  assert.equal(fmtUptime(3 * 86400 + 4 * 3600 + 7 * 60 + 30), '3 days 4 hr');
  assert.equal(fmtUptime(5 * 3600 + 12 * 60), '5 hr 12 min');
  assert.equal(fmtUptime(59), '0 min');
  assert.equal(fmtUptime(undefined), '0 min');
  const fa = await import('../js/format-number.js?uptime=fa');
  fa.setNumberLanguage('fa');
  const fmtUptimeFa = liftConst('fmtUptime', { formatDuration: fa.formatDuration });
  assert.equal(fmtUptimeFa(3 * 86400 + 4 * 3600), '۳ روز ۴ ساعت');
});

test('a five-digit process count gets the smaller small-size value', () => {
  assert.match(src, /\.size-small \.val\.long \{ font-size: 18px; \}/);
  assert.match(src, /classList\.toggle\('long', slot\.type === 'procs' && v !== null && Math\.round\(v\) >= 10000\)/);
});
