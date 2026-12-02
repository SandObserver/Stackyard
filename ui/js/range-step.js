// @ts-check

/** The value a key press or an assistive step gives a slider with a coarse
    step. Values are on a grid of `coarse` from 0. A change of more than one
    fine step, such as Home or End, is kept.
    @param {number} value the value after the browser's step
    @param {number|null} before the value before it, or null when unknown
    @param {{ step: number, coarse: number, min: number, max: number }} r */
export function coarseStep(value, before, { step, coarse, min, max }) {
  const unit = x => Math.round(x / step);
  const n = unit(value);
  const k = unit(coarse);
  const lo = Math.ceil(unit(min) / k) * k;
  const hi = Math.floor(unit(max) / k) * k;
  let o = before === null ? null : unit(before);
  if (o === null) {
    if ((n - 1) % k === 0) o = n - 1;
    else if ((n + 1) % k === 0) o = n + 1;
  }
  let target;
  if (o === null) target = Math.round(n / k) * k;
  else if (Math.abs(n - o) !== 1) return value;
  else target = n > o ? (Math.floor(o / k) + 1) * k : (Math.ceil(o / k) - 1) * k;
  target = Math.min(hi, Math.max(lo, target));
  const places = (String(step).split('.')[1] || '').length;
  return Number((target * step).toFixed(places));
}

/** @type {WeakMap<HTMLInputElement, number>} */
const seen = new WeakMap();
/** @type {HTMLInputElement|null} */
let pressed = null;

/** @param {EventTarget|null} t @returns {HTMLInputElement|null} */
const coarseRange = t => (t instanceof HTMLInputElement && t.type === 'range' && t.dataset.keyStep ? t : null);

/** @param {Event} e */
function onInput(e) {
  const input = coarseRange(e.target);
  if (!input) return;
  if (input !== pressed) {
    const v = coarseStep(Number(input.value), seen.get(input) ?? null, {
      step: Number(input.step) || 1,
      coarse: Number(input.dataset.keyStep),
      min: Number(input.min) || 0,
      max: input.max === '' ? 100 : Number(input.max),
    });
    if (String(v) !== input.value) input.value = String(v);
  }
  seen.set(input, Number(input.value));
}

/** @param {Event} e */
function onSeen(e) {
  const input = coarseRange(e.target);
  if (input) seen.set(input, Number(input.value));
}

let started = false;
/** Sliders with `data-key-step` move by that step for keys and VoiceOver and
    keep their fine step for a drag. Calling it again does nothing. */
export function watchRangeSteps() {
  if (started) return;
  started = true;
  document.addEventListener(
    'pointerdown',
    e => {
      pressed = coarseRange(e.target);
      onSeen(e);
    },
    true,
  );
  for (const type of ['pointerup', 'pointercancel'])
    window.addEventListener(type, () => {
      pressed = null;
    });
  document.addEventListener('focusin', onSeen, true);
  document.addEventListener('input', onInput, true);
  document.addEventListener('change', onSeen, true);
}
