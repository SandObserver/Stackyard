import { closeBadgePopover, holdBadgePopover } from '/js/badge-popover.js?v=7bc2776b';
import { clampPage, fitDots, PAGE_TURN_MS } from '/js/dashboard-logic.js?v=50623f7d';
import { formatNumber } from '/js/format-number.js?v=263fa390';
import { easing, glide, isScripted } from '/js/frame-motion.js?v=53045133';
import { t } from '/js/i18n.js?v=b85e8a06';
import { EASE_IOS } from '/js/motion-curve.js?v=d3ff7fc5';
import { el, inertAllBut, pageDir, qa, storeSet } from '/js/utils.js?v=2e77b757';
import { setRefreshRate } from '/js/widget-frame.js?v=04822760';

export const PAGE_STORE = 'dash_page';

/* Every page is mounted at once, so widgets the user has swiped away from keep
   polling. Off-screen frames run at a fraction of their configured rate. */
const OFF_PAGE_RATE = 4;

export const overlayOpen = () => !!document.querySelector('dialog[open], .cfg-recovery');

const PAGE_FOCUSABLE = 'a[href], button, iframe, [tabindex]:not([tabindex="-1"])';

/** @param {import('/js/dashboard-state.js?v=41ad5eb2').DashboardState} dash */
export function createPager(dash) {
  const pageEase = easing(EASE_IOS);
  let _rateBound = false;
  let _willChangeTimer = 0;

  /** @param {Event} e */
  const onFrameLoad = e => {
    if (/** @type {Element} */ (e.target).tagName === 'IFRAME') applyPollRates();
  };
  function applyPollRates() {
    const strip = el('pages');
    if (!strip) return;
    /* A frame that has not loaded yet carries no toolbox to tell. A refresh
       loads a new frame element. */
    if (!_rateBound) {
      _rateBound = true;
      strip.addEventListener('load', onFrameLoad, true);
    }
    Array.from(strip.children).forEach((page, i) => {
      const rate = i === dash.pg ? 1 : OFF_PAGE_RATE;
      setRefreshRate(page, rate);
      qa('iframe', /** @type {HTMLElement} */ (page)).forEach(ifr => {
        const frame = /** @type {HTMLIFrameElement} */ (ifr);
        try {
          /** @type {any} */ (frame.contentWindow)?.__setPollRate?.(rate);
        } catch {
          /* A frame mid-navigation has no reachable window. */
        }
      });
    });
  }

  /** @param {HTMLElement} strip @param {number} n @param {number} ms
      @param {() => void} landed runs when the strip comes to rest */
  function slidePages(strip, n, ms, landed) {
    const shift = `translateX(${-pageDir() * n * 100}%)`;
    if (!isScripted()) {
      strip.style.transform = shift;
      const runs = strip.getAnimations();
      if (runs.length) Promise.allSettled(runs.map(a => a.finished)).then(landed);
      else landed();
      return;
    }
    const m = getComputedStyle(strip).transform;
    const from = m === 'none' ? 0 : new DOMMatrixReadOnly(m).m41;
    const to = -pageDir() * n * strip.offsetWidth;
    glide(
      strip,
      ms,
      pageEase,
      p => {
        strip.style.transform = `translateX(${from + (to - from) * p}px)`;
      },
      () => {
        strip.style.transform = shift;
        landed();
      },
    );
  }

  /** @param {number} [ms] how long the move takes */
  function goTo(n, announce = true, bump = true, ms = PAGE_TURN_MS) {
    const was = dash.pg;
    dash.pg = clampPage(n, dash.totalPages);
    if (dash.pg !== was) closeBadgePopover();
    if (dash.pg !== was && announce) announcePage(dash.pg, dash.totalPages);
    storeSet(PAGE_STORE, String(dash.pg));
    const strip = el('pages');
    const focused = document.activeElement;
    syncPageInert(dash.pg);
    const landed = holdBadgePopover();
    followFocus(strip, dash.pg, focused);
    slidePages(strip, dash.pg, ms, landed);
    strip.style.willChange = 'transform';
    clearTimeout(_willChangeTimer);
    _willChangeTimer = window.setTimeout(() => {
      if (!strip.classList.contains('dragging')) strip.style.willChange = 'auto';
    }, PAGE_TURN_MS + 50);
    const dots = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.dot')]);
    dots.forEach((d, i) => {
      d.classList.toggle('on', i === dash.pg);
      if (i === dash.pg) d.setAttribute('aria-current', 'true');
      else d.removeAttribute('aria-current');
    });
    fitDots(dots, dash.pg);
    if (dash.mob && bump && dash.CB.mobPillBump) dash.CB.mobPillBump(dash.pg);
    syncPager(dash.totalPages);
    applyPollRates();
  }

  /** @param {number} total */
  function syncPager(total) {
    const pager = /** @type {HTMLInputElement|null} */ (el('mob-pager'));
    if (!pager) return;
    pager.hidden = !dash.mob || total < 2;
    pager.max = String(Math.max(1, total));
    pager.value = String(dash.pg + 1);
    pager.setAttribute(
      'aria-valuetext',
      t('home.pageAnnounce', { page: formatNumber(dash.pg + 1), total: formatNumber(total) }),
    );
  }

  return { goTo };
}

/** @typedef {ReturnType<typeof createPager>} Pager */

/** Only for a page change the user made.
    @param {number} index @param {number} total */
function announcePage(index, total) {
  const live = el('page-live');
  if (!live) return;
  live.textContent = t('home.pageAnnounce', { page: formatNumber(index + 1), total: formatNumber(total) });
}

/** Move focus left on a page that turned inert onto the page now shown.
    @param {HTMLElement} strip @param {number} current @param {Element|null} focused */
function followFocus(strip, current, focused) {
  if (!focused || !strip.contains(focused)) return;
  const page = strip.children[current];
  if (!page || page.contains(focused)) return;
  const next = [...page.querySelectorAll(PAGE_FOCUSABLE), ...document.querySelectorAll('#dots .dot.on')].find(
    n => !(/** @type {HTMLElement} */ (n).hidden),
  );
  /* Keep preventScroll. A focus scroll moves the strip off its page. */
  /** @type {HTMLElement|undefined} */ (next)?.focus({ preventScroll: true });
}

/** @param {number} current */
function syncPageInert(current) {
  const strip = el('pages');
  if (strip) inertAllBut(strip, current);
}
