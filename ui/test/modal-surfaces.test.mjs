/* Every surface that covers the page must keep focus inside itself.

   A focus trap stops Tab and nothing else: the page behind stays readable to a
   screen reader. A native dialog makes it inert instead.

   So each surface opens as a modal, no trap or hand-rolled equivalent
   reappears, and the one surface that must not be dismissed by Escape still
   refuses it. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

/* Every modal surface must keep focus inside itself. There are two ways to do
   that and no third: a native dialog opened with showModal, which the browser
   contains and makes the rest of the page inert, or the shared trap here. A
   surface that rolls its own is the defect the next test forbids.

   The list moves as surfaces convert. Each entry names the mechanism it is
   entitled to, so converting one is an edit here rather than a deletion. */
test('every modal surface keeps focus, one way or the other', () => {
  const contains = { dialog: /\bshowModal\(\)/g, trap: /\btrapFocus\(|\bwrapTab\(/g };
  const sites = [
    ['js/ui.js', 'dialog', 2, 'the two folder overlays'],
    ['js/modal.js', 'dialog', 1, 'the admin modal'],
    ['js/dashboard-setup.js', 'dialog', 1, 'the setup prompt'],
    ['js/spotlight.js', 'dialog', 1, 'the search overlay'],
  ];
  /* Comments name these mechanisms while explaining them. */
  const source = file => read(file).replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [file, how, count, what] of sites) {
    const found = (source(file).match(contains[how]) || []).length;
    assert.equal(found, count, `${what}: expected ${count} ${how} site(s) in ${file}, found ${found}`);
  }
});

const pageModules = () =>
  fs
    .readdirSync(path.join(root, 'js'))
    .filter(f => f.endsWith('.js'))
    .map(f => [`js/${f}`, read(`js/${f}`)]);

test('a converted surface leaves no trap behind', () => {
  /* A trap released nowhere keeps a listener on a removed element, so a
     converted surface must hold neither a trap nor a handle to release. */
  for (const [file, src] of pageModules()) {
    assert.doesNotMatch(src, /trapFocus/, `${file} still arms the trap`);
    assert.doesNotMatch(src, /release\w*Trap/, `${file} still holds a trap handle`);
  }
});

test('nothing keeps its own copy of the trap', () => {
  for (const [file, src] of pageModules()) {
    assert.doesNotMatch(src, /e\.shiftKey && document\.activeElement === first/, `${file} still carries its own trap`);
  }
});

/* modal.js closes the dialog when a click lands on the dialog element itself,
   which is also where padding on it would be clicked. */
test('an alert settles down from a larger size and dissolves in place, keeping its blur', () => {
  const css = read('css/admin.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const open =
    /@media \(prefers-reduced-motion: no-preference\)\{\.dlg-box\[open\]:not\(\.wide\)\{animation:([^}]*)\}\}/.exec(
      css,
    );
  assert.ok(open, 'the alert open must sit behind no-preference so Reduce Motion keeps the fade');
  assert.match(open[1], /^alert-in \.25s linear\(0,[^)]*,1\),alert-glass-in 60ms linear$/);
  assert.match(css, /@keyframes alert-in\{from\{transform:scale\(1\.1\)\}\}/);
  const out = /\.dlg-box\.closing:not\(\.wide\)\{animation:alert-out 85ms linear forwards\}/.exec(css);
  assert.ok(out);
  const frames = /@keyframes alert-out\{to\{([^}]*)\}\}/.exec(css)[1];
  assert.doesNotMatch(frames, /opacity|transform/, 'Safari drops the backdrop blur below opacity 1');
  assert.match(frames, /backdrop-filter:blur\(0\)/);
  assert.match(css, /html\.is-mobile \.dlg-box:not\(\.wide,\.action-sheet\)\{max-width:320px\}/);
});

test('a prompt with choices fades its text with its box on a desktop, not on a phone', () => {
  const css = read('css/admin.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [state, run] of [
    ['[open]', 'alert-ink-in 60ms linear'],
    ['.closing', 'alert-ink-out 85ms linear forwards'],
  ])
    assert.ok(css.includes(`,html:not(.is-mobile) .dlg-box.action-sheet${state} > *{animation:${run}}`), state);
});

test('the admin dialog box has no padding of its own', () => {
  const rule = /\.dlg-box\{([^}]*)\}/.exec(read('css/admin.css').replace(/\/\*[\s\S]*?\*\//g, ''));
  assert.ok(rule, 'the .dlg-box rule is gone');
  assert.match(rule[1], /padding:0[;}]?/);
  assert.match(read('js/modal.js'), /e\.target === box/, 'the close test changed; revisit this rule');
});

test('an admin dialog fades and scales in from its centre, and fades only under reduced motion', () => {
  const css = read('css/admin.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.dlg-box\[open\]\{animation:pop-in var\(--t-reveal\) var\(--ease-reveal\)\}/);
  assert.match(css, /@keyframes pop-in\{from\{opacity:0;transform:scale\(\.97\)\}\}/);
  assert.doesNotMatch(/\.dlg-box\{([^}]*)\}/.exec(css)[1], /transform-origin/, 'it must scale about its centre');
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\)\{\.dlg-box\[open\]\{animation-name:swap-in;animation-duration:\.18s!important\}\}/,
  );
});
