import assert from 'node:assert/strict';
import { test } from 'node:test';

const Real = Intl.NumberFormat;
let made = 0;
Intl.NumberFormat = function (...args) {
  made++;
  return new Real(...args);
};
Intl.NumberFormat.prototype = Real.prototype;
Object.defineProperty(globalThis, 'navigator', { value: { language: 'en-US' }, configurable: true });
const { formatNumber, setNumberLanguage } = await import('../js/format-number.js');

test('a number with options reuses its formatter, and new options or a new language make another', () => {
  setNumberLanguage('fa');
  made = 0;
  const first = formatNumber(1234.5, { maximumFractionDigits: 1 });
  const before = made;
  for (let i = 0; i < 20; i++) assert.equal(formatNumber(1234.5, { maximumFractionDigits: 1 }), first);
  assert.equal(made, before, 'each call built a formatter');
  formatNumber(1234.5, { maximumFractionDigits: 0 });
  assert.ok(made > before);
  const persian = formatNumber(12, { maximumFractionDigits: 0 });
  setNumberLanguage('en');
  assert.notEqual(formatNumber(12, { maximumFractionDigits: 0 }), persian, 'a language change kept the old digits');
  assert.equal(formatNumber(12, { maximumFractionDigits: 0 }), '12');
});
