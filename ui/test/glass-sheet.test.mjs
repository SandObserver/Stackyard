import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

register('./js-root-hooks.mjs', import.meta.url);

class Style {
  constructor() {
    this.props = new Map();
  }
  setProperty(k, v) {
    this.props.set(k, v);
  }
  removeProperty(k) {
    this.props.delete(k);
  }
}

class El {
  constructor(rect = { left: 0, top: 0, width: 0, height: 0 }) {
    this.style = new Style();
    this.children = [];
    this.isConnected = true;
    this.rect = rect;
    const set = new Set();
    this.classList = {
      add: c => set.add(c),
      remove: c => set.delete(c),
      contains: c => set.has(c),
    };
  }
  getBoundingClientRect() {
    return this.rect;
  }
  closest() {
    return null;
  }
}

let reduce = false;
let frames = [];
let now = 0;
globalThis.HTMLElement = El;
globalThis.Element = El;
globalThis.document = { body: new El(), documentElement: { dataset: {} }, addEventListener() {} };
globalThis.getComputedStyle = () => ({ borderTopLeftRadius: '34px' });
globalThis.matchMedia = () => ({
  get matches() {
    return reduce;
  },
  addEventListener() {},
});
globalThis.requestAnimationFrame = fn => frames.push(fn);

const { presentSheet } = await import('../js/glass-sheet.js');

const run = ms => {
  for (let i = 0; i < ms / 16; i++) {
    const due = frames;
    frames = [];
    now += 16;
    for (const f of due) f(now);
  }
};

const sheetBox = () => {
  const box = new El({ left: 10, top: 300, width: 373, height: 340 });
  box.children = [new El(), new El(), new El()];
  return box;
};
const button = () => new El({ left: 200, top: 100, width: 120, height: 44 });

test('a sheet starts as a small round shape at the control that opened it', () => {
  reduce = false;
  const box = sheetBox();
  presentSheet(box, button());
  assert.ok(box.classList.contains('sheet-grow'));
  const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/.exec(box.style.transform);
  assert.ok(m, box.style.transform);
  assert.ok(Math.abs(10 + Number(m[1]) + 22 - 260) < 1, 'starts centred on the button');
  assert.ok(Math.abs(Number(m[3]) - 44 / 373) < 0.01, 'starts at the seed size');
  assert.match(box.style.clipPath, /round/);
  assert.equal(box.children[0].style.opacity, '0');
  run(1000);
});

test('the grow settles into the plain dialog with no inline motion left', () => {
  reduce = false;
  const box = sheetBox();
  presentSheet(box, button());
  run(1000);
  assert.equal(box.style.transform, '');
  assert.equal(box.style.clipPath, '');
  for (const c of box.children) {
    assert.equal(c.style.opacity, '');
    assert.equal(c.style.filter, '');
  }
});

test('content added after the sheet opens is part of the shape it grows into', () => {
  reduce = false;
  const box = sheetBox();
  box.rect = { left: 10, top: 700, width: 373, height: 90 };
  box.offsetWidth = 373;
  box.offsetHeight = 90;
  presentSheet(box, button());
  box.rect = { left: 10, top: 300, width: 373, height: 490 };
  box.offsetHeight = 490;
  run(320);
  const [, , y] = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(box.style.transform);
  assert.ok(Math.abs(Number(y)) < 60, `the sheet grows ${y}px away from where it rests`);
  run(1000);
});

test('close shrinks the sheet back into the control and ends once', () => {
  reduce = false;
  const box = sheetBox();
  const s = presentSheet(box, button());
  run(1000);
  let ends = 0;
  assert.equal(
    s.close(() => ends++),
    true,
  );
  assert.ok(box.classList.contains('sheet-closing'));
  run(64);
  assert.equal(ends, 0, 'ended before the shrink ran');
  assert.match(box.style.transform, /scale\(0\.[0-9]/);
  run(400);
  assert.equal(ends, 1);
});

const scaleOf = box => Number(/scale\(([\d.e-]+)\)/.exec(box.style.transform)?.[1]);

test('a close during the grow shrinks from where the grow had reached', () => {
  reduce = false;
  const box = sheetBox();
  const s = presentSheet(box, button());
  run(48);
  const before = scaleOf(box);
  assert.ok(before < 0.9, 'still growing');
  let ends = 0;
  s.close(() => ends++);
  run(16);
  assert.ok(scaleOf(box) < before, `jumped from ${before} to ${scaleOf(box)}`);
  run(400);
  assert.equal(ends, 1);
});

test('the close moves fastest at its start', () => {
  reduce = false;
  const box = sheetBox();
  const s = presentSheet(box, button());
  run(1000);
  s.close(() => {});
  run(32);
  const early = 1 - scaleOf(box);
  run(48);
  const later = 1 - scaleOf(box) - early;
  assert.ok(early > later, `first 32 ms shrank ${early}, next 48 ms ${later}`);
  run(400);
});

test('Reduce Motion leaves the dialog its plain fade', () => {
  reduce = true;
  const box = sheetBox();
  const s = presentSheet(box, button());
  assert.equal(box.classList.contains('sheet-grow'), false);
  assert.equal(box.style.transform, undefined);
  assert.equal(
    s.close(() => {}),
    false,
  );
  reduce = false;
});

test('with no visible opener the dialog keeps its plain pop-in', () => {
  reduce = false;
  const box = sheetBox();
  const s = presentSheet(box, new El());
  assert.equal(box.classList.contains('sheet-grow'), false);
  assert.equal(
    s.close(() => {}),
    false,
  );
});

test('the sheet is a phone layout and fades its glass without opacity', () => {
  const css = readFileSync(new URL('../css/admin.css', import.meta.url), 'utf8');
  const rules = css.match(/[^}]*\.dlg-box\.sheet[^{]*\{[^}]*\}/g) || [];
  assert.ok(rules.length);
  for (const r of rules) assert.match(r.trim(), /^html\.is-mobile /);
  const closing = rules.find(r => r.includes('.sheet-closing'));
  assert.ok(closing);
  assert.doesNotMatch(closing.split('{')[1], /(^|;)opacity:/, 'Safari drops backdrop blur below opacity 1');
  assert.match(closing, /backdrop-filter:blur\(calc/);
});
