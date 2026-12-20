const NS  = 'http://www.w3.org/2000/svg';

const _lang = new URLSearchParams(location.search).get('lang') || 'en';
const _script = _lang.split('-')[0];
const _rtl = _script === 'fa';
const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';

const BX = 22, BY = 22, BW = 262, BR = 18;
const LEAD_H = 40, TIME_SIZE = 90, DATE_SIZE = 25, LEAD_SIZE = 24, LEAD_MIN = 22, DATE_MIN_PX = 11;
const MW = BW - 18, MX = (306 - MW) / 2, CX = 153;

let _timezone = '', _showDate = true, _tickId = null;
let _lib = null, _dateYear = null, _dateParts = null, _wt = null, _zoneTime = null, _two = null, _nextMinute = null;
let _reduceMotion = () => false;
let _slots = null, _shown = '', _drawn = false, _leadH = LEAD_H;

const w = () => document.getElementById('widget');
const mx = x => (_rtl ? 306 - x : x);

function el(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}

function textWidth(cls, size, s) {
  const t = el('text', { class: cls, 'font-size': size }, document.getElementById('ink'));
  t.textContent = s;
  const width = t.getComputedTextLength();
  t.remove();
  return width;
}

function artScale() {
  const art = document.getElementById('art');
  return Math.max(art.clientWidth / 306, art.clientHeight / 300) || 1;
}

function measureSlots(sample) {
  const digits = /[۰-۹]/.test(sample) ? '۰۱۲۳۴۵۶۷۸۹' : '0123456789';
  const at = size => ({
    size,
    adv: Math.max(...[...digits].map(c => textWidth('time', size, c))) * 0.9,
    colon: textWidth('time', size, ':') * 1.05,
  });
  let m = at(TIME_SIZE);
  const max = MW - 36, total = m.adv * 4 + m.colon;
  if (total > max) m = at(_lib.fitSize(total, TIME_SIZE, max));
  return m;
}

function hm(d) {
  const t = _zoneTime(d);
  return `${_two(t.hours)}:${_two(t.minutes)}`;
}

function balloons(ink, leadW, bottom) {
  const g = el('g', { transform: _rtl ? 'translate(306 0) scale(-1 1)' : '' }, ink);
  const ty = BY + _leadH / 2 + 6;
  const shapes = [
    ['polygon', { points: `${BX + 14},${ty - 8} ${BX + 18},${ty + 8} -8,${ty + 30}` }],
    ['rect', { x: BX, y: BY, width: leadW, height: _leadH, rx: BR }],
    ['rect', { x: MX, y: BY + _leadH - 8, width: MW, height: bottom - (BY + _leadH - 8), rx: BR }],
  ];
  for (const [tag, a] of shapes) el(tag, { ...a, class: 'outline' }, g);
  for (const [tag, a] of shapes) el(tag, { ...a, class: 'bubble' }, g);
}

function layoutRows() {
  const y2 = BY + _leadH - 8;
  const timeBase = y2 + 14 + TIME_SIZE * 0.72;
  const dateBase = _showDate ? timeBase + 18 + DATE_SIZE * 0.74 : timeBase;
  return { timeBase, dateBase, bottom: dateBase + 14 };
}

function drawLead(ink, line) {
  const fit = rows => _lib.fitSize(Math.max(...rows.map(r => textWidth('words', LEAD_SIZE, r))), LEAD_SIZE, BW - 30, LEAD_MIN);
  let rows = [line];
  let size = fit(rows);
  if (textWidth('words', size, line) > BW - 29) {
    rows = _lib.splitLine(line);
    size = fit(rows);
  }
  const step = size * 1.15;
  _leadH = LEAD_H + (rows.length - 1) * step;
  const leadW = Math.max(...rows.map(r => textWidth('words', size, r))) + 30;
  const layout = layoutRows();
  balloons(ink, leadW, layout.bottom);
  const lead = el('g', { id: 'lead' }, ink);
  rows.forEach((r, i) => {
    const t = el('text', { class: 'words', x: mx(BX + leadW / 2), y: BY + 12 + 22 * 0.74 + i * step,
      'font-size': size, 'text-anchor': 'middle' }, lead);
    t.textContent = r;
  });
  return layout;
}

function drawLoading(line) {
  const ink = document.getElementById('ink');
  ink.replaceChildren();
  const rows = drawLead(ink, line);
  const bar = (cy, width, height) => el('rect', { class: 'placeholder', x: mx(CX) - width / 2, y: cy - height / 2,
    width, height, rx: Math.min(8, height / 2) }, ink);
  bar(rows.timeBase - TIME_SIZE * 0.36, 176, 52);
  if (_showDate) bar(rows.dateBase - DATE_SIZE * 0.36, 104, 12);
}

function drawFace(d) {
  const ink = document.getElementById('ink');
  ink.replaceChildren();
  const line = _wt('ui.captainLine', 'Captain, it’s {weekday}!', { weekday: _dateParts(d).weekday });
  const rows = drawLead(ink, line);
  const time = el('g', { id: 'time' }, ink);
  const figures = hm(d);
  _slots = measureSlots(figures);
  let x = mx(CX) - (_slots.adv * 4 + _slots.colon) / 2;
  for (const c of figures) {
    const width = c === ':' ? _slots.colon : _slots.adv;
    const t = el('text', { class: 'time', x: x + width / 2, 'font-size': _slots.size, 'text-anchor': 'middle',
      y: c === ':' ? rows.timeBase - _slots.size * 0.07 : rows.timeBase }, time);
    t.textContent = c;
    x += width;
  }
  if (_showDate) {
    const date = _dateYear(d);
    const size = _lib.fitSize(textWidth('words', DATE_SIZE, date), DATE_SIZE, BW - 30, DATE_MIN_PX / artScale());
    const t = el('text', { class: 'words', id: 'date', x: mx(CX), y: rows.dateBase, 'font-size': size,
      'text-anchor': 'middle' }, ink);
    t.textContent = date;
  }
  _shown = figures;
  w().setAttribute('aria-label', [line, figures, _showDate ? _dateYear(d) : ''].filter(Boolean).join(' '));
}

function fadeIn(node, rise, delay = 0) {
  if (!node) return;
  const from = _reduceMotion() || !rise ? { opacity: 0 } : { opacity: 0, transform: `translateY(${rise}px)` };
  node.animate([from, { opacity: 1, transform: 'none' }], { duration: 240, delay, easing: EASE, fill: 'backwards' });
}

function reveal(d) {
  const ink = document.getElementById('ink');
  const old = ink.cloneNode(true);
  for (const n of [old, ...old.querySelectorAll('[id]')]) n.removeAttribute('id');
  drawFace(d);
  ink.after(old);
  const blur = _reduceMotion() ? 'none' : 'blur(2px)';
  old.animate([{ opacity: 1, filter: 'none' }, { opacity: 0, filter: blur }],
    { duration: 200, easing: 'ease', fill: 'forwards' }).onfinish = () => old.remove();
  fadeIn(document.getElementById('lead'), 0);
  fadeIn(document.getElementById('time'), 8);
  fadeIn(document.getElementById('date'), 8, 40);
}

function step(d) {
  const before = _shown;
  const old = [...document.querySelectorAll('#time text')].map(t => t.cloneNode(true));
  drawFace(d);
  if (document.hidden || hm(d).length !== before.length) return;
  const now = [...document.querySelectorAll('#time text')];
  for (const i of _lib.changedFigures(before, _shown)) {
    const o = old[i], n = now[i];
    if (!o || !n) continue;
    n.before(o);
    const reduce = _reduceMotion();
    const out = reduce
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [{ opacity: 1, transform: 'none', filter: 'none' }, { opacity: 0, transform: 'translateY(-12px)', filter: 'blur(2px)' }];
    const into = reduce
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: 'translateY(12px)', filter: 'blur(2px)' }, { opacity: 1, transform: 'none', filter: 'none' }];
    o.animate(out, { duration: 240, easing: EASE, fill: 'forwards' }).onfinish = () => o.remove();
    n.animate(into, { duration: 240, easing: EASE });
  }
}

function pour() {
  const surface = 31 * _lib.beerLevel();
  document.getElementById('beer').style.transform = `translateY(${-surface}px)`;
}

function scene(d) {
  const part = _lib.partOfDay(_zoneTime(d).hours);
  const cls = `widget ${part}${_script === 'fa' ? ' fa' : _script === 'zh' ? ' zh' : ''}${_drawn ? '' : ' still'}`;
  if (w().className !== cls) w().className = cls;
  document.getElementById('room').setAttribute('transform', _rtl ? 'translate(306 0) scale(-1 1)' : '');
}

function tick() {
  const d = new Date();
  scene(d);
  if (!_drawn) reveal(d);
  else step(d);
  _drawn = true;
  pour();
  if (_tickId) clearTimeout(_tickId);
  _tickId = setTimeout(tick, _nextMinute(d));
}

const FONT_SAMPLES = {
  fa: [['400 24px Vazirmatn', 'کاپیتان ۰۱۲۳۴۵۶۷۸۹'], ['600 24px Vazirmatn', '۰۱۲۳۴۵۶۷۸۹']],
  zh: [['24px "Patrick Hand"', '0123456789:'], ['24px "ZCOOL KuaiLe"', '船长星期年月日']],
};
function loadFonts() {
  const list = FONT_SAMPLES[_script] || [['24px "Patrick Hand"', 'Captain 0123456789:']];
  return Promise.all(list.map(([font, text]) => document.fonts.load(font, text).catch(() => {})));
}

async function boot() {
  const toolboxLoad = import('/js/widget-toolbox.js?v=3dad2038');
  const datesLoad = import('/js/clock-date.js?v=e9eb38ad');
  const config = Promise.all([toolboxLoad, datesLoad]).then(([t, d]) => d.clockSettings(t.getConfig));
  const [toolbox, lib, dates] = await Promise.all([
    toolboxLoad,
    import('/js/clock-captain.js?v=c571e432'),
    datesLoad,
  ]);
  _lib = lib;
  _wt = toolbox.wt;
  _reduceMotion = toolbox.reducedMotion;
  _two = dates.twoDigits(_lang);
  _nextMinute = dates.msToNextMinute;
  _zoneTime = dates.zoneTime();
  scene(new Date());
  await Promise.all([toolbox.loadStrings(), loadFonts()]);
  drawLoading(_wt('ui.captainLoading', 'Captain, it’s…'));
  const settings = await config;
  _timezone = settings.timeZone;
  _showDate = settings.showDate;
  if (!dates.zoneOk(_timezone)) {
    document.getElementById('ink').replaceChildren();
    return dates.showUnknownZone(toolbox, w());
  }
  _zoneTime = dates.zoneTime(_timezone);
  _dateYear = dates.clockDateWithYear(_lang, _timezone);
  _dateParts = dates.clockDateParts(_lang, 'long', true, _timezone);
  tick();
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && _drawn && hm(new Date()) !== _shown) tick();
});

boot();
