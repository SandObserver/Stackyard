/* The date sits under the hands. Source-shape test: the face is drawn in an
   SVG that needs a browser. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageWithScripts } from './widget-source.mjs';

const src = pageWithScripts(new URL('../widgets/clock/analog.html', import.meta.url));

test('the plain date is drawn before any disc', () => {
  assert.ok(src.indexOf('dateOf(null);') < src.indexOf("face.appendChild(discOf('minute'"));
});

test('each disc repeats the date clipped to itself, before the next disc', () => {
  const order = [
    "face.appendChild(discOf('minute',{ fill:DISC.minute.color }));",
    'dateOf(inMinute);',
    "face.appendChild(discOf('hour',{ fill:DISC.hour.color }));",
    'dateOf(inHour);',
    "face.appendChild(discOf('second',{ fill:DISC.second.color }));",
    'dateOf(inSecond);',
    "face.appendChild(tickOf('second'));",
  ].map(s => src.indexOf(s));
  assert.ok(!order.includes(-1), 'a step of the draw order is gone');
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  );
});

test('every copy of the date shows the same text', () => {
  assert.match(src, /for\(const t of _dateTexts\)\{ t\[key\]\.textContent=text;/);
});

/* Safari draws spaced SVG text one glyph at a time. Persian and Arabic letters
   then lose their joins and run in reverse. */
test('the date on the dial has no letter spacing', () => {
  assert.doesNotMatch(src.match(/\.face text \{[^}]*\}/)[0], /letter-spacing/);
});

test('a date wider than the dial moves to two lines after the weekday', () => {
  assert.match(src, /if\(w<=max\) return;\n\s*set\('weekday', d\.weekday, size\);\n\s*set\('date', d\.date, size\);/);
});

test('two lines still wider than the dial drop the weekday and stay at 11px or more', () => {
  assert.match(
    src,
    /const px=Math\.max\(DATE_MIN_PX\*_vb\/_faceSz, size\*max\/widest\);\n\s*set\('weekday', '', px\);/,
  );
});

test('the date gets darker ink under Increase Contrast', () => {
  assert.match(src, /@media \(prefers-contrast: more\) \{ \.face \.date \{ fill: #000; \} \}/);
  assert.match(src, /fill:dial\.date, class:'date' \}/);
});

test('the date ink clears 4.5:1 on every plain dial', () => {
  const lum = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const grey = ([r, g, b]) => 0.2126 * lum(r / 255) + 0.7152 * lum(g / 255) + 0.0722 * lum(b / 255);
  const dials = [...src.matchAll(/fill:'#([0-9a-f]{6})', date:'rgba\(0,0,0,([\d.]+)\)'/gi)];
  assert.equal(dials.length, 3);
  for (const [, hex, alpha] of dials) {
    const dial = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
    const ink = dial.map(v => v * (1 - Number(alpha)));
    assert.ok((grey(dial) + 0.05) / (grey(ink) + 0.05) >= 4.5, `#${hex} with ${alpha}`);
  }
});

/* Safari reorders right-to-left text across tspans. */
test('each line of the date is its own text element', () => {
  assert.doesNotMatch(src, /el\('tspan'/);
  assert.match(src, /_dateTexts\.push\(\{ date:line\(0\), weekday:line\(/);
});

test('the dial date uses the same weight as the digital date', () => {
  const digital = pageWithScripts(new URL('../widgets/clock/digital.html', import.meta.url));
  const weight = css => css.match(/font-weight: (\d+)/)[1];
  assert.equal(weight(src.match(/\.face text \{[^}]*\}/)[0]), weight(digital.match(/\.date-line \{[^}]*\}/)[0]));
});

test('the date starts at 11px or more at design size', () => {
  assert.match(src, /DATE_MIN_PX=11\b/);
  assert.match(src, /const size=Math\.max\(_vb\*DATE_SIZE, DATE_MIN_PX\*_vb\/_faceSz\)/);
});

test('the dial date leaves out the year', () => {
  assert.match(src, /_dateShort = clockDateParts\(_lang, 'short', false, _timezone\);/);
});
