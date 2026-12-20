import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { relativeLuminance, toneForLuminances } from '../js/label-contrast.js';
import { pageWithScripts } from './widget-source.mjs';

const page = pageWithScripts(new URL('../widgets/backup/backup.html', import.meta.url));
const lift = re => {
  const m = re.exec(page)?.[0];
  assert.ok(m, `${re} is gone from the widget`);
  return m;
};

const rgbOf = hex => [0, 2, 4].map(i => parseInt(hex.slice(1 + i, 3 + i), 16));
const toneForColor = c => toneForLuminances([relativeLuminance(...rgbOf(c))]);
const NAMED = new Function(`${lift(/const NAMED = \{[^}]*\};/)}; return NAMED;`)();
const TINTS = lift(/const IDLE_TINT = [^;]*;/);
const statusInk = new Function('toneForColor', `${lift(/const statusInk = [^\n]*/)}; return statusInk;`)(toneForColor);

/* The rule the widget used before it took the shared one: whichever ink scores higher. */
function oldNeedsDark(hex) {
  const L = relativeLuminance(...rgbOf(hex));
  return (L + 0.05) / 0.0617 > 1.05 / (L + 0.05);
}

test('the four status colours keep the ink they had', () => {
  assert.deepEqual(Object.keys(NAMED).sort(), ['blue', 'gray', 'green', 'red', 'yellow']);
  for (const [name, hex] of Object.entries(NAMED)) {
    assert.equal(statusInk(hex), oldNeedsDark(hex) ? '#1c1c1e' : '#fff', name);
  }
  assert.equal(statusInk(null), '#fff');
});

test('the widget keeps no luminance rule of its own', () => {
  assert.doesNotMatch(page, /function needsDark|Math\.pow\(\(v\+0\.055\)/);
});

function fakeEl() {
  const attrs = new Map();
  const props = new Map();
  const classes = new Set();
  return {
    textContent: '',
    innerHTML: '',
    dir: '',
    clientWidth: 100,
    scrollWidth: 0,
    attrs,
    props,
    style: {
      setProperty: (k, v) => props.set(k, v),
      removeProperty: k => props.delete(k),
    },
    classList: {
      add: (...cs) => cs.forEach(c => classes.add(c)),
      remove: c => classes.delete(c),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      contains: c => classes.has(c),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute(k) {
      attrs.delete(k);
      this[k] = '';
    },
  };
}

function backupCards(jobSlots) {
  const els = new Map();
  const document = {
    getElementById: id => {
      if (!els.has(id)) els.set(id, fakeEl());
      return els.get(id);
    },
  };
  const fns = [
    lift(/function slotList\(\) \{[\s\S]*?\n\}/),
    lift(/function fitName\([\s\S]*?\n\}/),
    lift(/function applyCard\(idx, job\) \{[\s\S]*?\n\}/),
    lift(/function applyCardIdle\(idx\) \{[\s\S]*?\n\}/),
    lift(/function applyError\(line, label = line\) \{[\s\S]*?\n\}/),
    lift(/function applyCardError\(idx, line, label = line\) \{[\s\S]*?\n\}/),
  ].join('\n');
  const api = new Function(
    'document',
    '_jobSlots',
    'CARD_COUNT',
    'html',
    'setHtml',
    'errorLine',
    'linkTo',
    'paintTimes',
    `let _isMobile=false, _shownJobs=null, _links=[], _canvases={}, _names=[];
     const wt=(k,t,v={})=>t.replace(/\\{(\\w+)\\}/g,(m,n)=>v[n]), markOf=s=>s, paintMark=()=>{};
     const cardLink=()=>'', statusColor=()=>null, statusInk=()=>'#fff', drawPh=()=>{};
     ${TINTS}
     ${fns}
     return { applyCard, applyError };`,
  )(
    document,
    jobSlots,
    jobSlots.length,
    (s, ...v) => s.reduce((out, part, i) => out + part + (i < v.length ? v[i] : ''), ''),
    (el, v) => {
      el.innerHTML = v;
    },
    () => 'Out of reach',
    () => {},
    (idx, job) => {
      const front = document.getElementById(`front-${idx}`);
      front.setAttribute('role', 'img');
      front.setAttribute('aria-label', job.name);
    },
  );
  return { ...api, el: id => document.getElementById(id) };
}

test('after a failure recovers, empty and unreported slots drop the error', () => {
  const cards = backupCards(['job-a', 'job-b', null]);
  cards.applyError('Out of reach');
  for (const idx of [0, 1, 2]) {
    assert.equal(cards.el(`front-${idx}`).attrs.get('aria-label'), 'Out of reach');
    assert.equal(cards.el(`back-${idx}`).classList.contains('err'), true);
  }
  cards.applyCard(0, { name: 'Photos', status: 'healthy' });
  cards.applyCard(1, null);
  cards.applyCard(2, null);

  assert.equal(cards.el('front-0').attrs.get('aria-label'), 'Photos');
  for (const idx of [1, 2]) {
    const front = cards.el(`front-${idx}`);
    assert.equal(front.attrs.has('role'), false, `slot ${idx} keeps role=img`);
    assert.equal(front.attrs.has('aria-label'), false, `slot ${idx} keeps the old error`);
    assert.equal(cards.el(`back-meta-${idx}`).innerHTML, '&nbsp;<br>&nbsp;');
  }
  assert.equal(cards.el('front-name-1').textContent, '—');
  assert.equal(cards.el('back-name-1').textContent, '—');
  assert.equal(cards.el('front-name-2').textContent, '', 'an empty slot shows a dash');
  assert.equal(cards.el('back-name-2').textContent, '');
  for (const idx of [0, 1, 2]) assert.equal(cards.el(`back-${idx}`).classList.contains('err'), false);
  assert.equal(cards.el('front-1').props.get('--status-color'), 'rgba(100,100,110,0.28)');
  assert.equal(cards.el('front-2').props.get('--status-color'), 'rgba(100,100,110,0.14)');
});

test('a backup card takes a finger through the shared two-tap reveal', () => {
  assert.match(page, /twoTap\(wrap, \{[^\n]*open: \(\) => openUrl\(cardLink\(idx\)\), timeout: 3000 \}\)/);
  assert.doesNotMatch(page, /addEventListener\('touch(start|move|end)'/);
});

test('a Backup card back takes its fill and error ink from the theme', () => {
  const markup = readFileSync(new URL('../widgets/backup/backup.html', import.meta.url), 'utf8');
  const script = readFileSync(new URL('../widgets/backup/backup.js', import.meta.url), 'utf8');
  assert.match(markup, /html\[data-theme="light"\] \.card-back\.rest \{ background: rgba\(0,0,0,0\.06\); \}/);
  assert.match(markup, /html\[data-theme="light"\] \.card-back\.err \{ color: #1C1C1E; \}/);
  assert.doesNotMatch(script, /back\.style\.(background|color)\s*=\s*'(rgba\(255|#fff)/);
});

test('a pause ending tomorrow counts as a day ahead across a clock change', () => {
  const daysAhead = new Function(`${lift(/const daysAhead = [^\n]*/)}; return daysAhead;`)();
  const zone = process.env.TZ;
  try {
    for (const [tz, spring, fall] of [
      ['Europe/Berlin', '2026-03-29', '2026-10-25'],
      ['America/Toronto', '2026-03-08', '2026-11-01'],
    ]) {
      process.env.TZ = tz;
      for (const date of [spring, fall]) {
        const now = new Date(`${date}T10:00:00`).getTime();
        const next = new Date(now);
        next.setDate(next.getDate() + 1);
        assert.equal(daysAhead(next.getTime(), now), 1, `${tz} ${date}`);
        assert.equal(daysAhead(now + 3600000, now), 0, `${tz} ${date} later today`);
      }
    }
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});
