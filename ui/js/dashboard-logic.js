// @ts-check
/* Keep this module free of the DOM, of fetch and of module state. */

/** A widget size no layout table holds becomes medium. Layout sums the table's
    values, and an undefined one never fits.
    @param {any[]} items @param {Record<string, number>} sizes @returns {any[]} */
export function withKnownSizes(items, sizes) {
  for (const it of items) {
    if (it?.type === 'widget' && it.widgetSize != null && !Object.hasOwn(sizes, it.widgetSize))
      it.widgetSize = 'medium';
  }
  return items;
}

/** Whether the open dashboard should reload to pick up a config change. The
    field fingerprint is only a fallback for a page whose loaded copy predates
    `_rev`. It misses any field nobody listed.

    @param {any} loaded the config this page was built from
    @param {any} fetched what the poll just received
    @returns {boolean} */
export function configChanged(loaded, fetched) {
  if (!fetched || typeof fetched !== 'object') return false;
  if (fetched._rev != null && loaded?._rev != null) return fetched._rev !== loaded._rev;
  return fingerprint(fetched) !== fingerprint(loaded);
}

/** @typedef {{ status: number, body?: any } | null} RestoreCheck null when the
    server never answered; `body` is undefined when the reply was not JSON. */

/** What a page restored by Back does once its sign-in and config checks are in.

    @param {RestoreCheck} auth the /api/auth/check reply
    @param {RestoreCheck} config the /api/config reply
    @param {(config: any) => boolean} changed
    @returns {'show' | 'reload' | 'offline'} */
export function restoreAction(auth, config, changed) {
  const answered = (/** @type {RestoreCheck} */ c) =>
    !!c && c.status >= 200 && c.status < 300 && !!c.body && typeof c.body === 'object';
  if (!auth) return 'offline';
  if (!answered(auth) || (auth.body.enabled && !auth.body.authenticated)) return 'reload';
  if (!config) return 'offline';
  if (!answered(config) || changed(config.body)) return 'reload';
  return 'show';
}

/** @param {any} c */
function fingerprint(c) {
  return JSON.stringify(c?.items?.map(i => `${i?.id}|${i?.label}|${i?.href}`)) + JSON.stringify(c?.settings);
}

/* Desktop tiles keep one size. A narrower window gets fewer columns. */
export const DESKTOP_COL = { width: 152.67, gap: 25, min: 4, max: 6 };

/** @param {number} avail the width the grid may take, in CSS px */
export function desktopCols(avail) {
  /* Half a pixel of slack: six 152.67px columns measure 1041.02px. */
  const fit = Math.floor((avail + DESKTOP_COL.gap + 0.5) / (DESKTOP_COL.width + DESKTOP_COL.gap));
  return Math.max(DESKTOP_COL.min, Math.min(DESKTOP_COL.max, fit));
}

/** Must match the sparse auto-placement of `.grid`, or a tile lands below the page.

    @template T
    @param {T[]} tiles in display order
    @param {(tile: T) => [number, number]} span columns and rows a tile takes
    @param {number} cols @param {number} rows
    @returns {T[][]} */
export function desktopPages(tiles, span, cols, rows) {
  /** @type {T[][]} */
  const pages = [];
  /** @type {T[]} */
  let cur = [];
  /** @type {boolean[][]} */
  let taken = [];
  let r = 0,
    c = 0;
  const free = (
    /** @type {number} */ row,
    /** @type {number} */ col,
    /** @type {number} */ w,
    /** @type {number} */ h,
  ) => {
    for (let y = row; y < row + h; y++) for (let x = col; x < col + w; x++) if (taken[y]?.[x]) return false;
    return true;
  };
  for (const tile of tiles) {
    const [sw, sh] = span(tile);
    const w = Math.min(Math.max(1, sw || 1), cols);
    const h = Math.max(1, sh || 1);
    const place = () => {
      for (;;) {
        for (; c + w <= cols; c++) if (free(r, c, w, h)) return r;
        r++;
        c = 0;
      }
    };
    let row = place();
    if (row + h > rows && cur.length) {
      pages.push(cur);
      cur = [];
      taken = [];
      r = 0;
      c = 0;
      row = place();
    }
    for (let y = row; y < row + h; y++) {
      taken[y] ??= [];
      for (let x = c; x < c + w; x++) taken[y][x] = true;
    }
    c += w;
    cur.push(tile);
  }
  if (cur.length) pages.push(cur);
  return pages;
}

/** @param {number} n @param {number} totalPages @returns {number} */
export function clampPage(n, totalPages) {
  return Math.max(0, Math.min(totalPages - 1, n));
}

/** The page index to open on, clamped to the pages that exist.

    @param {string|null} stored @param {number} totalPages @returns {number} */
export function restorePage(stored, totalPages) {
  const n = Number(stored);
  if (stored == null || stored === '' || !Number.isInteger(n) || n < 0) return 0;
  if (!Number.isInteger(totalPages) || totalPages < 1) return 0;
  return clampPage(n, totalPages);
}

/** Where to send the browser once first-run setup is finished.

    @param {unknown} items the dashboard items the page was built from
    @returns {string|null} a path to navigate to, or null to stay put */
export function landingAfterSetup(items) {
  return Array.isArray(items) && items.length === 0 ? '/admin' : null;
}

/** One page per sideways wheel gesture. A trackpad swipe or a thumb wheel sends
    a stream of events, momentum included. The page turns once the stream has
    travelled far enough sideways, and not again until the stream pauses.

    @param {{ threshold?: number, quietMs?: number }} [opts]
    @returns {(dx: number, dy: number, t: number) => -1 | 0 | 1} */
export function wheelPager({ threshold = 40, quietMs = 220 } = {}) {
  let sum = 0;
  let last = Number.NEGATIVE_INFINITY;
  let spent = false;
  return (dx, dy, t) => {
    if (t - last > quietMs) {
      sum = 0;
      spent = false;
    }
    last = t;
    if (spent || Math.abs(dx) <= Math.abs(dy)) return 0;
    sum += dx;
    if (Math.abs(sum) < threshold) return 0;
    spent = true;
    return sum > 0 ? 1 : -1;
  };
}

export const FLICK_SPEED = 0.11;
export const SWIPE_LOCK_PX = 10;
export const PAGE_EASE_SLOPE = 0.72 / 0.32;
export const PAGE_TURN_MS = 280;

/** @returns {{ add: (x: number, t: number) => void, speed: (now: number) => number }} */
export function fingerSpeed(windowMs = 100) {
  /** @type {[number, number][]} */
  let pts = [];
  return {
    add(x, t) {
      pts.push([x, t]);
      pts = pts.filter(p => t - p[1] <= windowMs);
    },
    speed(now) {
      if (pts.length < 2 || now - pts[pts.length - 1][1] > windowMs) return 0;
      const [x0, t0] = pts[0];
      const [x1, t1] = pts[pts.length - 1];
      return t1 > t0 ? (x1 - x0) / (t1 - t0) : 0;
    },
  };
}

export const MAX_DOTS = 10;

/** @param {number} total @param {number} cur @param {number} [max] @returns {Array<'hide'|'edge'|''>} */
export function dotWindow(total, cur, max = MAX_DOTS) {
  if (total <= max) return Array(total).fill('');
  const start = Math.min(Math.max(0, cur - Math.floor(max / 2)), total - max);
  const end = start + max - 1;
  return Array.from({ length: total }, (_, i) => {
    if (i < start || i > end) return 'hide';
    if ((i === start && start > 0) || (i === end && end < total - 1)) return 'edge';
    return '';
  });
}

/** @param {HTMLElement[]} dots @param {number} cur */
export function fitDots(dots, cur) {
  const marks = dotWindow(dots.length, cur);
  dots.forEach((d, i) => {
    d.hidden = marks[i] === 'hide';
    d.classList.toggle('edge', marks[i] === 'edge');
  });
}

/** The page a tap on a row of page dots turns to: one step toward the side of
    the current dot that was tapped. A tap within `still` of its centre keeps the page.
    @param {number} x @param {number[]} centres dot centres in page order @param {number} cur @param {number} [still] */
export function dotStep(x, centres, cur, still = 0) {
  if (Math.abs(x - centres[cur]) <= still) return cur;
  const side = Math.sign(x - centres[cur]);
  return (
    [cur - 1, cur + 1].find(n => n >= 0 && n < centres.length && Math.sign(centres[n] - centres[cur]) === side) ?? cur
  );
}

/** @param {number} over @param {number} dim @returns {number} */
export function rubberBand(over, dim) {
  return (over * 0.55 * dim) / (dim + 0.55 * over);
}

/** `offset` and `speed` are physical: negative is towards the left of the
    screen. `dir` is pageDir(), so the next page is on the left in one direction
    and on the right in the other.

    @param {{ page: number, total: number, offset: number, speed: number, width: number, dir: number }} o
    @returns {number} the page index */
export function swipeSettle({ page, total, offset, speed, width, dir }) {
  const at = page + (-offset * dir) / width;
  const along = -speed * dir;
  let target = Math.round(at);
  if (Math.abs(speed) > FLICK_SPEED) target = along > 0 ? Math.ceil(at) : Math.floor(at);
  return Math.max(0, Math.min(total - 1, target));
}

/** @param {number} distance @param {number} speed @returns {number} ms */
export function settleMs(distance, speed) {
  if (!(speed > 0) || !(distance > 0)) return PAGE_TURN_MS;
  return Math.round(Math.max(120, Math.min(PAGE_TURN_MS, (PAGE_EASE_SLOPE * distance) / speed)));
}
