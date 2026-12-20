let _timezone = '';
let _showDate = true;
let _tickId   = null;

const _lang = new URLSearchParams(location.search).get('lang') || 'en';
let _dateLong = null, _dateShort = null, _zoneTime = null, _two = null, _nextMinute = null, _clockLabel = null;

function layout() {
  const [hy, my] = _showDate ? [82, 116] : [88, 124];
  for (const k of ['hh', 'hh-over']) document.getElementById(k).setAttribute('y', hy);
  for (const k of ['mm', 'mm-clip']) document.getElementById(k).setAttribute('y', my);
  document.getElementById('date-line').style.display = _showDate ? '' : 'none';
}

const DATE_PX = 13.77, DATE_MIN_PX = 11;
function fitDate(el, d) {
  for (const text of [d.full, d.date]) {
    el.textContent = text;
    el.style.fontSize = '';
    for (let size = DATE_PX; el.scrollWidth > el.clientWidth && size > DATE_MIN_PX; ) {
      size = Math.max(DATE_MIN_PX, size - 0.51);
      el.style.fontSize = size + 'px';
    }
    if (el.scrollWidth <= el.clientWidth) return;
  }
}

function tick() {
  const now = new Date(), t = _zoneTime(now);
  document.getElementById('widget').setAttribute('aria-label', _clockLabel(t, _dateLong(now)));
  const hh = _two(t.hours), mm = _two(t.minutes);
  for (const k of ['hh', 'hh-over']) document.getElementById(k).textContent = hh;
  for (const k of ['mm', 'mm-clip']) document.getElementById(k).textContent = mm;
  if (_showDate) {
    fitDate(document.getElementById('date-line'), _dateShort(now));
  }
  if (_tickId) clearTimeout(_tickId);
  _tickId = setTimeout(tick, _nextMinute(now));
}

async function boot() {
  const [toolbox, dates] = await Promise.all([
    import('/js/widget-toolbox.js?v=3dad2038'),
    import('/js/clock-date.js?v=e9eb38ad'),
  ]);
  const settings = await dates.clockSettings(toolbox.getConfig);
  _timezone = settings.timeZone;
  _showDate = settings.showDate;
  if (!dates.zoneOk(_timezone)) return dates.showUnknownZone(toolbox, document.getElementById('widget'));
  const { clockDateFormatter, clockDateParts, zoneTime } = dates;
  _zoneTime = zoneTime(_timezone);
  _dateLong = clockDateFormatter(_lang, 'long', _timezone);
  _dateShort = clockDateParts(_lang, 'short', true, _timezone);
  _two = dates.twoDigits(_lang);
  _nextMinute = dates.msToNextMinute;
  _clockLabel = dates.clockLabel;
  layout();
  tick();
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && _zoneTime) tick();
});

boot();
