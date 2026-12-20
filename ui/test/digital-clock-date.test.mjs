import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageWithScripts, widgetFunctions } from './widget-source.mjs';

const page = pageWithScripts(new URL('../widgets/clock/digital.html', import.meta.url));
const { fitDate } = widgetFunctions(page, ['fitDate'], { DATE_PX: 13.77, DATE_MIN_PX: 11 });

function line(perPx, clientWidth = 100) {
  const el = {
    textContent: '',
    style: { fontSize: '' },
    clientWidth,
    get scrollWidth() {
      return el.textContent.length * perPx * (parseFloat(el.style.fontSize) || 13.77);
    },
  };
  return el;
}
const date = { full: 'Wednesday, 30 September', date: '30 September' };

test('a date that fits keeps the design size', () => {
  const el = line(0.3);
  fitDate(el, date);
  assert.equal(el.textContent, date.full);
  assert.equal(el.style.fontSize, '');
});

test('a long date shrinks before it loses the weekday', () => {
  const el = line(0.35);
  fitDate(el, date);
  assert.equal(el.textContent, date.full);
  assert.ok(parseFloat(el.style.fontSize) >= 11);
});

test('a date too long at 11px drops the weekday', () => {
  const el = line(0.5);
  fitDate(el, date);
  assert.equal(el.textContent, date.date);
  assert.equal(el.style.fontSize, '');
});

test('the date is never set smaller than 11px', () => {
  const el = line(2);
  fitDate(el, date);
  assert.equal(el.style.fontSize, '11px');
});
