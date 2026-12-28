/* A press, a key or a cancelled touch that arrives while a control still
   animates. The control must end on its real value. */

import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';
import { fire, installDom } from './fake-dom.mjs';

register('./js-root-hooks.mjs', import.meta.url);

const dom = installDom({
  markup:
    '<div><input id="r" type="range" min="0" max="100" value="20"></div><label id="sw"><input type="checkbox"><div class="tr"></div></label>',
});
const { document } = dom;
Object.assign(document.getElementById('r'), { min: '0', max: '100' });
const box = { left: 0, top: 0, right: 200, bottom: 30, width: 200, height: 30 };

const { GlassSlider } = await import('../js/glass-slider.js');
const { GlassSwitch } = await import('../js/glass-switch.js');
const { textLines } = await import('../js/glass-menu.js');

test('a value the browser sets while the slider settles moves the thumb there at once', () => {
  const input = document.getElementById('r');
  const s = new GlassSlider(input);
  s.stretch.snap(4);
  s.v.snap(0.65);
  s.wake();
  input.value = '9';
  fire(input, 'input');
  assert.equal(s.v.v, 0.09, 'the thumb stays at the old value');
  assert.equal(s.v.idle, true);
  assert.equal(s.stretch.v, 4, 'the stretch was cut off');
  s.stop();
});

test('the events a drag sends do not cut its own motion short', () => {
  const input = document.getElementById('r');
  const s = new GlassSlider(input);
  let heard = 0;
  input.addEventListener('input', () => heard++);
  input.value = '20';
  s.value0 = '20';
  s.v.snap(0.8);
  s.wake();
  input.value = '80';
  s.pointer = { id: 1, x0: 0, moved: true };
  s.end(true);
  assert.equal(heard, 1);
  assert.equal(input.value, '20');
  assert.equal(s.v.v, 0.8, 'a cancelled drag jumps back instead of moving back');
  assert.equal(s.v.t, 0.2);
  s.stop();
});

test('a touch cancelled right after a tap leaves the switch drawn at its real state', async () => {
  const label = document.getElementById('sw');
  label.getBoundingClientRect = () => box;
  const input = label.querySelector('input');
  const s = new GlassSwitch(label);
  s.colours = () => {};
  const at = id => ({ pointerId: id, clientX: 10, clientY: 10 });
  s.down(at(1));
  s.release({ ...at(1), type: 'pointerup' });
  assert.equal(input.checked, true);
  s.down(at(2));
  s.release({ ...at(2), type: 'pointercancel' });
  await new Promise(r => setTimeout(r, 250));
  assert.equal(input.checked, true);
  assert.equal(s.x.t, 1, 'the knob never leaves the Off side');
  assert.equal(s.tone.t, 1);
  assert.equal(s.grow.t, 0, 'the lens stays up');
  s.stop();
});

test('a menu label that wraps is drawn line by line', () => {
  const LINE = 6;
  const text = 'first second';
  const createRange = document.createRange;
  document.createRange = () => {
    let from = 0;
    let to = text.length;
    const rect = (a, b) => {
      const row = Math.floor(a / LINE);
      return { left: (a % LINE) * 10, top: row * 20, width: (b - a) * 10, height: 20 };
    };
    return {
      selectNodeContents() {},
      setStart: (_n, i) => {
        from = i;
      },
      setEnd: (_n, i) => {
        to = i;
      },
      getBoundingClientRect: () => rect(from, to),
      getClientRects: () => [rect(0, LINE), rect(LINE, text.length)],
    };
  };
  try {
    const lines = textLines({ data: text });
    assert.deepEqual(
      lines.map(l => [l.text, l.box.top]),
      [
        ['first', 0],
        ['second', 20],
      ],
    );
  } finally {
    document.createRange = createRange;
  }
});
