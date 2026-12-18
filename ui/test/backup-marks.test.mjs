import { test } from 'node:test';
import assert from 'node:assert/strict';
import { widgetFunctions, widgetPage } from './widget-source.mjs';

const page = widgetPage('backup', 'backup.html');

function card({ names = ['Photos'], jobs = ['j0'] } = {}) {
  const els = {};
  const el = id => {
    els[id] ??= {
      attrs: {},
      style: { setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      hidden: true,
      textContent: '',
      markup: '',
    };
    return els[id];
  };
  const MARK_PATHS = { healthy: 'H', warning: 'W', failed: 'F', paused: 'P', running: 'R' };
  const fns = widgetFunctions(page, ['paintMark', 'applyCardError'], {
    document: { getElementById: el },
    MARK_PATHS,
    _names: names,
    slotList: () => jobs,
    fitName: (n, text) => {
      n.textContent = text;
    },
    setHtml: (n, markup) => {
      n.markup = markup;
    },
    html: (parts, ...vars) => String.raw({ raw: parts }, ...vars),
    wt: (_key, text, vars = {}) => text.replace(/\{(\w+)\}/g, (_m, k) => vars[k]),
  });
  return { ...fns, els, MARK_PATHS };
}

test('every status has its own symbol', () => {
  const paths = [...page.match(/const MARK_PATHS = \{([\s\S]*?)\};/)[1].matchAll(/(\w+): '([^']+)'/g)];
  assert.deepEqual(
    paths.map(p => p[1]),
    ['healthy', 'warning', 'failed', 'paused', 'running'],
  );
  assert.equal(new Set(paths.map(p => p[2])).size, 5);
  assert.match(page, /s === 'error' \|\| s === 'missed' \? 'failed' : s/);
});

test('a status without a symbol hides the mark', () => {
  const { paintMark, els } = card();
  paintMark(0, 'healthy', '#fff');
  assert.equal(els['mark-0'].hidden, false);
  paintMark(0, 'unknown');
  assert.equal(els['mark-0'].hidden, true);
});

test('a job that cannot be read keeps its name and shows the failed symbol', () => {
  const { applyCardError, els } = card();
  applyCardError(0, 'Out of reach');
  assert.equal(els['front-name-0'].textContent, 'Photos');
  assert.match(els['mark-0'].markup, /d="F"/);
  assert.equal(els['front-0'].attrs['aria-label'], 'Photos: Out of reach');
});

test('an empty slot gets no symbol when the widget fails', () => {
  const { applyCardError, els } = card({ names: ['Kopia'], jobs: [null] });
  applyCardError(0, 'Out of reach');
  assert.equal(els['mark-0'].hidden, true);
});
