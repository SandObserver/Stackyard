import { iconChain } from '/js/icons.js?v=76c29d43';
import {
  widgetSrc,
  cardClears,
  cardEdge,
  cardPreset,
  fixedAppearance,
  overlayHref,
  uniqueTitle,
  WIDGET_DESIGN,
} from '/js/widget-types.js?v=cc8184ea';
import {
  mk,
  inertAllBut,
  loadIcon,
  miniLook,
  initial,
  isDashboardEmpty,
  renderEmptyState,
  mkWrap as _mkWrap,
  ICON_R,
  pageDir,
  el,
  q,
  qa,
  setCentredText,
  setUserText,
} from '/js/utils.js?v=d577b1b9';
import { mountScaledWidget, teardownWidgets } from '/js/widget-frame.js?v=9e6cf3cb';
import { t, currentLang } from '/js/i18n.js?v=82ba9da2';
import { applyFolderTones } from '/js/label-contrast.js?v=4c71668c';
import { DEFAULT_WIDGET_SIZE } from '/js/limits.js?v=ec76ba0c';
import {
  BASE_VW,
  mobileMetrics,
  gridColumnWidth,
  gridCellCount,
  dockFit,
  WIDEST_PHONE,
} from '/js/mobile-metrics.js?v=ae661544';
import {
  animate,
  easing,
  everyFrame,
  glide,
  isScripted,
  requestFrame,
  stopGlide,
} from '/js/frame-motion.js?v=0f77b7c2';
import { openFolderGlass } from '/js/dashboard-glass.js?v=942edbc1';
import {
  dotStep,
  fingerSpeed,
  rubberBand,
  settleMs,
  swipeSettle,
  SWIPE_LOCK_PX,
} from '/js/dashboard-logic.js?v=1098482c';
import { formatNumber } from '/js/format-number.js?v=263fa390';
import { EASE_IOS, EASE_OUT, EASE_SPRING } from '/js/motion-curve.js?v=d3ff7fc5';

/* Matches the --pill-inset transition in dashboard.css. */
const PILL_MS = 250;
const pillEase = easing(EASE_IOS);
const FADE_EASE = 'cubic-bezier(.23,1,.32,1)';

let _state = null;
export function initUI(state) {
  _state = state;
}

const items = () => _state.items;
const S = () => _state.S;
const breg = (...a) => _state.breg(...a);
const bunreg = (...a) => _state.bunreg(...a);
const bupd = (...a) => _state.bupd(...a);
const BEL = () => _state.BEL;
const CB = () => _state.CB;
const widgetReg = () => _state?.widgetReg || Object.create(null);
/** The iOS 27 open folder, in pt at the reference phone width. One size for one
    page or many. */
const FOLDER_PT = {
  boxW: 298,
  boxH: 315,
  radius: 32,
  icon: 75,
  gap: 18,
  top: 17.3,
  dot: 7,
  dotPitch: 17,
  dotsFromBottom: 17.7,
  titleSize: 28,
  titleInset: 25.7,
  titleLift: 62,
};
const mkWrap = (item, sz, r, isz, cls) => _mkWrap(item, sz, r, isz, cls, breg);

const folderName = f => (f.label ? t('type.folderNamed', { name: f.label }) : t('type.folder'));

/* A tap outside a widget lands in the parent document. Widgets expose
   window.__clearActive. */
function clearMobWidgets(exceptWin) {
  qa('.mob-widget-card iframe, .widget iframe').forEach(ifr => {
    try {
      const w = /** @type {HTMLIFrameElement} */ (ifr).contentWindow;
      if (w && w !== exceptWin && /** @type {any} */ (w).__clearActive) /** @type {any} */ (w).__clearActive();
    } catch {}
  });
}
const clearOnTouch = () => clearMobWidgets();
/* A module-level guard, so a second import does not bind the listener twice. */
const _win = /** @type {any} */ (window);
if (!_win.__wActiveMsgBound) {
  _win.__wActiveMsgBound = true;
  window.addEventListener('message', e => {
    /* Widgets are same-origin iframes. Nothing else may drive the dashboard. */
    if (e.origin !== window.location.origin) return;
    if (e.data && e.data.type === 'widget-active') clearMobWidgets(e.source);
  });
}

function css(node, props) {
  for (const [k, v] of Object.entries(props)) node.style.setProperty(k, v);
  return node;
}

function mkMiniIcon(child, pointerEvents) {
  const bg = mk('div');
  bg.className = 'folder-mini-bg';
  const look = miniLook(child.color ?? '');
  bg.style.background = look.fill;
  bg.dataset.color = child.color ?? '';
  if (pointerEvents === 'none') bg.style.pointerEvents = 'none';
  if (child.iconUrl && iconChain(child.iconUrl).length) {
    const img = mk('img', { alt: '', loading: 'lazy', draggable: false });
    img.className = 'folder-mini-img';
    if (pointerEvents === 'none') img.style.pointerEvents = 'none';
    bg.appendChild(img);
    loadIcon(img, child.iconUrl, () => {
      img.style.display = 'none';
    });
    return bg;
  }
  const s = mk('span');
  s.className = look.ink === 'dark' ? 'folder-mini-fb fb-on-light' : 'folder-mini-fb';
  s.dir = 'ltr';
  if (pointerEvents === 'none') s.style.pointerEvents = 'none';
  s.textContent = initial(child.label);
  bg.appendChild(s);
  return bg;
}

/** The miniature icon grid a folder tile shows. @param {number} size */
export function mkFolderGlyph(folder, size) {
  const wrap = mk('div');
  wrap.className = 'dyn-fold-wrap glass-surface';
  css(wrap, {
    '--br': Math.round(size * ICON_R) + 'px',
    '--gap': Math.round(size * 0.04) + 'px',
    '--pad': Math.round(size * 0.1) + 'px',
  });
  (folder.children || [])
    .slice(0, 9)
    .map(id => items().find(i => i.id === id))
    .filter(Boolean)
    .forEach(child => {
      const cell = mk('div');
      cell.className = 'dyn-fold-cell';
      cell.appendChild(mkMiniIcon(child, 'none'));
      wrap.appendChild(cell);
    });
  return wrap;
}

const PRESS_EASE = easing('ease-out');
const RELEASE_EASE = easing('cubic-bezier(.23,1,.32,1)');

/** Steps a GPU-glass tile's hover and press in the glass frame.
    @param {HTMLElement} trigger @param {HTMLElement} target */
export function glassPress(trigger, target) {
  let scale = 1;
  let dim = 1;
  let hover = false;
  let down = false;
  /** @type {AbortController|null} */
  let held = null;
  const write = () => {
    const st = target.style;
    if (scale === 1) st.removeProperty('--press-transform');
    else st.setProperty('--press-transform', `scale(${scale})`);
    if (dim === 1) st.removeProperty('--press-filter');
    else st.setProperty('--press-filter', `brightness(${dim})`);
  };
  let stop = () => {};
  const go = () => {
    stop();
    if (!isScripted()) {
      scale = 1;
      dim = 1;
      write();
      return;
    }
    const [s0, d0] = [scale, dim];
    const s1 = down ? 0.92 : hover ? 1.03 : 1;
    const d1 = down ? 0.88 : 1;
    if (s0 === s1 && d0 === d1) return;
    const scaleEase = down ? PRESS_EASE : RELEASE_EASE;
    const ms = down ? 100 : 200;
    let elapsed = 0;
    stop = everyFrame(dt => {
      elapsed += dt * 1000;
      const p = Math.min(1, elapsed / ms);
      scale = p === 1 ? s1 : s0 + (s1 - s0) * scaleEase(p);
      dim = p === 1 ? d1 : d0 + (d1 - d0) * PRESS_EASE(p);
      write();
      return p < 1;
    });
  };
  const release = () => {
    held?.abort();
    held = null;
    if (!down) return;
    down = false;
    go();
  };
  const press = () => {
    if (down) return;
    down = true;
    held = new AbortController();
    for (const type of ['pointerup', 'pointercancel', 'blur'])
      window.addEventListener(type, release, { signal: held.signal });
    go();
  };
  trigger.addEventListener('pointerenter', e => {
    hover = e.pointerType === 'mouse';
    go();
  });
  trigger.addEventListener('pointerleave', () => {
    hover = false;
    go();
  });
  trigger.addEventListener('pointerdown', e => {
    if (e.button === 0) press();
  });
  trigger.addEventListener('keydown', e => {
    if (e.key === ' ' && !e.repeat) press();
  });
  trigger.addEventListener('keyup', e => {
    if (e.key === ' ') release();
  });
  trigger.addEventListener('blur', release);
}

export function mkFolder(item) {
  const showLabel = S().showLabels?.desktop !== false;
  const iw = showLabel ? 72 : 78;
  const a = mk('button');
  a.type = 'button';
  a.className = 'icon';
  a.setAttribute('aria-label', folderName(item));
  a.setAttribute('aria-haspopup', 'dialog');
  a.dataset.tileName = folderName(item);
  if (!showLabel) a.title = item.label || t('type.folder');
  a.onclick = () => {
    openFolderDesktop(item, a);
  };
  const box = mk('div');
  box.className = 'dyn-folder-box';
  css(box, { '--iw': iw + 'px' });
  const wrap = mk('div');
  wrap.className = 'folder-icon-grid glass-surface';
  (item.children || [])
    .slice(0, 9)
    .map(id => items().find(i => i.id === id))
    .filter(Boolean)
    .forEach(child => {
      const cell = mk('div');
      cell.className = 'folder-mini-cell';
      cell.appendChild(mkMiniIcon(child, null));
      wrap.appendChild(cell);
    });
  box.appendChild(wrap);
  glassPress(a, box);
  const fb_ = mk('div');
  fb_.className = 'badge';
  box.appendChild(fb_);
  breg(item.id, fb_);
  a.appendChild(box);
  if (showLabel) {
    const l = mk('div');
    l.className = 'ilabel';
    l.style.width = iw + 12 + 'px';
    setCentredText(l, item.label || t('type.folder'));
    a.appendChild(l);
  }
  return a;
}

const SWIPE_CLICK_MS = 600;

/** Runs `fn` on a tap or a click. A touch that moved the pager's lock
    distance is a swipe and runs nothing.
    @param {HTMLElement} node @param {() => void} fn */
export function onTap(node, fn) {
  let x0 = 0,
    y0 = 0,
    moved = false,
    swipedAt = Number.NEGATIVE_INFINITY;
  node.addEventListener(
    'touchstart',
    /** @param {TouchEvent} e */ e => {
      const touch = e.changedTouches[0];
      x0 = touch.clientX;
      y0 = touch.clientY;
      moved = e.touches.length > 1;
    },
    { passive: true },
  );
  node.addEventListener(
    'touchmove',
    /** @param {TouchEvent} e */ e => {
      const touch = e.changedTouches[0];
      if (touch && Math.hypot(touch.clientX - x0, touch.clientY - y0) >= SWIPE_LOCK_PX) moved = true;
    },
    { passive: true },
  );
  node.addEventListener(
    'touchend',
    /** @param {TouchEvent} e */ e => {
      /* Do not stop a swipe. The home pager never sees the lift and the strip stays between pages. */
      if (moved) {
        swipedAt = performance.now();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      fn();
    },
    { passive: false },
  );
  node.addEventListener(
    'click',
    /** @param {MouseEvent} e */ e => {
      const fromSwipe = e.detail !== 0 && performance.now() - swipedAt < SWIPE_CLICK_MS;
      moved = false;
      swipedAt = Number.NEGATIVE_INFINITY;
      if (!fromSwipe) fn();
    },
  );
}

/** @typedef {{ down: (id: number|string, x: number, y: number, t: number) => void,
    move: (id: number|string, x: number, y: number, t: number) => void,
    up: (id: number|string, t: number, fling: boolean) => void,
    cancel: () => void }} SwipeFeed */

/** The returned handle takes touches from elsewhere, such as a widget frame,
    in this page's coordinates.

    @param {EventTarget|null} target where the touches land
    @param {HTMLElement} strip
    @param {{ width: () => number, page: () => number, total: () => number,
      turn: (n: number, ms: number) => void, enabled?: () => boolean, scripted?: () => boolean }} o
      scripted: true while turn glides the strip itself, so the pager leaves it no CSS transition.
    @returns {SwipeFeed} */
export function swipePager(target, strip, o) {
  /** @type {number|string|null} */
  let id = null;
  let x0 = 0,
    y0 = 0,
    axis = '',
    from = 0,
    x = 0,
    speed = fingerSpeed();
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let done;
  const rest = n => -pageDir() * n * o.width();
  /** @type {SwipeFeed} */
  const feed = {
    down(pid, px, py, ts) {
      if (id !== null || (o.enabled && !o.enabled())) return;
      id = pid;
      x0 = px;
      y0 = py;
      axis = '';
      speed = fingerSpeed();
      speed.add(x0, ts);
    },
    move(pid, px, py, ts) {
      if (pid !== id || axis === 'y') return;
      if (!axis) {
        const dx = px - x0,
          dy = py - y0;
        if (Math.hypot(dx, dy) < SWIPE_LOCK_PX) return;
        axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        if (axis === 'y') return;
        clearTimeout(done);
        stopGlide(strip);
        const m = getComputedStyle(strip).transform;
        from = m === 'none' ? 0 : new DOMMatrixReadOnly(m).m41;
        strip.style.transition = 'none';
        strip.style.willChange = 'transform';
        strip.classList.add('dragging');
        x0 = px;
      }
      speed.add(px, ts);
      const ends = [rest(0), rest(Math.max(0, o.total() - 1))];
      const lo = Math.min(...ends),
        hi = Math.max(...ends),
        raw = from + px - x0;
      x = raw > hi ? hi + rubberBand(raw - hi, o.width()) : raw < lo ? lo - rubberBand(lo - raw, o.width()) : raw;
      strip.style.transform = `translateX(${x}px)`;
      requestFrame();
    },
    up(pid, ts, fling) {
      if (id === null || pid !== id) return;
      release(fling ? speed.speed(ts) : 0, false);
    },
    cancel() {
      if (id !== null) release(0, true);
    },
  };
  /** @param {number} v @param {boolean} stay */
  function release(v, stay) {
    id = null;
    if (axis !== 'x') return;
    strip.classList.remove('dragging');
    const page = o.page();
    const n = stay
      ? page
      : swipeSettle({
          page,
          total: o.total(),
          offset: x - rest(page),
          speed: v,
          width: o.width(),
          dir: pageDir(),
        });
    const ms = settleMs(Math.abs(rest(n) - x), Math.sign(rest(n) - x) * v);
    if (o.scripted?.()) {
      strip.style.transition = '';
      o.turn(n, ms);
      return;
    }
    strip.style.transition = `transform ${ms}ms var(--page-ease)`;
    o.turn(n, ms);
    done = setTimeout(() => {
      strip.style.transition = '';
    }, ms);
  }
  if (!target) return feed;
  /** @param {TouchEvent} e */
  const find = e => Array.prototype.find.call(e.changedTouches, p => p.identifier === id);
  target.addEventListener(
    'touchstart',
    /** @param {TouchEvent} e */ e => {
      /* A handler that stops touchend leaves the old finger tracked forever. */
      if (id !== null && e.touches.length === e.changedTouches.length) feed.up(id, e.timeStamp, false);
      if (e.touches.length > 1) {
        feed.cancel();
        return;
      }
      const touch = e.changedTouches[0];
      feed.down(touch.identifier, touch.clientX, touch.clientY, e.timeStamp);
    },
    { passive: true },
  );
  target.addEventListener(
    'touchmove',
    /** @param {TouchEvent} e */ e => {
      const touch = find(e);
      if (touch) feed.move(touch.identifier, touch.clientX, touch.clientY, e.timeStamp);
    },
    { passive: true },
  );
  /** @param {boolean} fling */
  const lift = fling => /** @param {TouchEvent} e */ e => {
    const touch = find(e);
    if (touch) feed.up(touch.identifier, e.timeStamp, fling);
  };
  target.addEventListener('touchend', lift(true), { passive: true });
  target.addEventListener('touchcancel', lift(false), { passive: true });
  return feed;
}

/** @typedef {{ el: HTMLElement, prop: 'opacity'|'transform'|'scrim', from: number[], to: number[],
      duration: number, delay: number, easing: string,
      css?: (v: number[]) => Record<string, string>, now?: () => number[] }} FolderTrack */

/** Opacity as [value], a transform as [x, y, scale]. @param {string} prop @param {number[]} v */
const folderCss = (prop, v) => (prop === 'opacity' ? String(v[0]) : `translate(${v[0]}px, ${v[1]}px) scale(${v[2]})`);

/** @param {FolderTrack} tr @param {number[]} v @returns {Record<string, string>} */
const folderStyle = (tr, v) => tr.css?.(v) ?? { [tr.prop]: folderCss(tr.prop, v) };

/** @param {FolderTrack} tr @param {number[]|null} v null clears it */
function setFolderStyle(tr, v) {
  const style = folderStyle(tr, v ?? tr.to);
  for (const key of Object.keys(style)) Reflect.set(tr.el.style, key, v ? style[key] : '');
}

/** The desktop scrim, its blur and dim from none at [0] to the overlay's own at [1].
    @param {HTMLElement} ov @returns {Pick<FolderTrack, 'css'|'now'>} */
function scrimOf(ov) {
  const cs = getComputedStyle(ov);
  const blur = Number.parseFloat(/blur\(([\d.]+)px\)/.exec(cs.backdropFilter ?? '')?.[1] ?? '0');
  const dim = Number.parseFloat(/brightness\(([\d.]+)\)/.exec(cs.backdropFilter ?? '')?.[1] ?? '1');
  const [r = 0, g = 0, b = 0, a = 1] = ((cs.backgroundColor ?? '').match(/[\d.]+/g) ?? []).map(Number);
  return {
    css: ([k]) => ({
      backdropFilter: `blur(${blur * k}px) brightness(${1 + (dim - 1) * k})`,
      backgroundColor: `rgba(${r}, ${g}, ${b}, ${a * k})`,
    }),
    now: () => {
      const m = (getComputedStyle(ov).backgroundColor ?? '').match(/[\d.]+/g)?.map(Number) ?? [];
      return [a ? (m[3] ?? 1) / a : 1];
    },
  };
}

/** Where a track's element is now. @param {FolderTrack} tr */
function folderNow(tr) {
  if (tr.now) return tr.now();
  const cs = getComputedStyle(tr.el);
  if (tr.prop === 'opacity') return [Number(cs.opacity)];
  const m = cs.transform === 'none' ? new DOMMatrixReadOnly() : new DOMMatrixReadOnly(cs.transform);
  return [m.e, m.f, m.a];
}

/** Runs `go` once the frame that is ready now is on screen.
    @param {() => void} go @returns {() => void} cancels it */
function afterPaint(go) {
  let id = requestAnimationFrame(() => {
    id = requestAnimationFrame(go);
  });
  return () => cancelAnimationFrame(id);
}

/** @typedef {{ play: () => void, step: (ms: number) => void }} Scrim */

/** The scrim is a CSS transition. Safari starts its clock before the first
    frame and runs it ahead of a scripted panel, so hold it at its first frame.
    @param {HTMLElement} ov @returns {Scrim} */
function holdScrim(ov) {
  const runs = ov.getAnimations({ subtree: true }).filter(a => {
    const effect = /** @type {KeyframeEffect|null} */ (a.effect);
    return effect?.target === ov && effect.pseudoElement === '::before';
  });
  const held = () => runs.filter(a => a.playState === 'paused');
  for (const a of runs) {
    a.pause();
    a.currentTime = 0;
  }
  return {
    play: () => held().forEach(a => a.play()),
    step: ms => {
      for (const a of held()) {
        if (ms < Number(a.effect?.getComputedTiming().endTime)) a.currentTime = ms;
        else a.finish();
      }
    },
  };
}

/** @param {FolderTrack[]} tracks @param {boolean} hold keep the end state
    @param {() => void} [done] @param {HTMLElement} [scrim] the phone overlay: its
    scrim and the tracks start together, after the first frame
    @param {boolean} [composited] run on the compositor even while the glass is scripted,
    from the first frame on screen
    @returns {() => void} stops them */
function playFolder(tracks, hold, done, scrim, composited = false) {
  if (!scrim) return runFolder(tracks, hold, done, undefined, composited);
  const held = holdScrim(scrim);
  for (const tr of tracks) setFolderStyle(tr, tr.from);
  let stop = afterPaint(() => {
    if (!isScripted()) for (const tr of tracks) setFolderStyle(tr, null);
    stop = runFolder(tracks, hold, done, held);
  });
  return () => {
    stop();
    held.play();
  };
}

/** @param {FolderTrack[]} tracks @param {boolean} hold @param {() => void} [done]
    @param {Scrim} [scrim] @param {boolean} [composited] @returns {() => void} */
function runFolder(tracks, hold, done, scrim, composited = false) {
  if (composited || !isScripted()) {
    const runs = tracks.map(tr =>
      tr.el.animate([folderStyle(tr, tr.from), folderStyle(tr, tr.to)], {
        duration: tr.duration,
        delay: tr.delay,
        easing: tr.easing,
        fill: hold ? 'both' : 'backwards',
      }),
    );
    let wait = () => {};
    if (composited) {
      for (const a of runs) a.pause();
      wait = afterPaint(() => {
        for (const a of runs) a.play();
      });
    }
    scrim?.play();
    let stopped = false;
    /* A folder opened during this close cancels the shared glass canvas's track. Finish anyway. */
    Promise.allSettled(runs.map(a => a.finished)).then(() => {
      if (!stopped) done?.();
    });
    return () => {
      stopped = true;
      wait();
      for (const a of runs) a.cancel();
    };
  }
  const eases = tracks.map(tr => easing(tr.easing));
  const total = Math.max(...tracks.map(tr => tr.delay + tr.duration));
  /** @param {number} ms */
  const apply = ms =>
    tracks.forEach((tr, i) => {
      const local = tr.duration ? Math.min(1, Math.max(0, (ms - tr.delay) / tr.duration)) : 1;
      const k = eases[i](local);
      setFolderStyle(
        tr,
        tr.from.map((a, j) => a + (tr.to[j] - a) * k),
      );
    });
  apply(0);
  const run = animate(
    total,
    p => p,
    p => {
      scrim?.step(p * total);
      apply(p * total);
    },
    () => {
      if (!hold) for (const tr of tracks) setFolderStyle(tr, null);
      done?.();
    },
  );
  return run.cancel;
}

/** @param {HTMLDialogElement} ov @param {HTMLElement[]} parts
    @param {Element|undefined} tile @param {HTMLElement} panel the folder's glass
    @param {boolean} [phone] the scrim fades in CSS
    @returns {() => void} */
function folderMotion(ov, parts, tile, panel, phone = false) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** @param {HTMLElement} p */
  const intoTile = p => {
    const from = !still && tile?.isConnected ? tile.getBoundingClientRect() : null;
    if (!from?.width) return [0, 0, 1];
    const r = p.getBoundingClientRect();
    const b = p !== panel && p.contains(panel) ? panel.getBoundingClientRect() : r;
    const s = from.width / b.width;
    return [
      from.left + from.width / 2 - r.left - (b.left - r.left) * s - (b.width * s) / 2,
      from.top + from.height / 2 - r.top - (b.top - r.top) * s - (b.height * s) / 2,
      s,
    ];
  };
  for (const p of parts) p.style.transformOrigin = '0 0';
  /** The phone title fades in place. @param {HTMLElement} p */
  const inPlace = p => phone && p !== panel;
  const shut = parts.map(p => (inPlace(p) ? [0, 0, 1] : intoTile(p)));
  const glass = phone ? null : openFolderGlass(ov, panel, panel.getBoundingClientRect());
  const grows = shut.some(s => s[2] < 0.999);
  /* Keep. The reused canvas otherwise stays at the last close's opacity 0. */
  for (const a of glass?.getAnimations() ?? []) a.cancel();
  /** @param {string} prop @param {boolean} open @param {HTMLElement} node */
  const timing = (prop, open, node) =>
    still
      ? { duration: 150, delay: 0, easing: EASE_OUT }
      : inPlace(node)
        ? open
          ? { duration: 268, delay: 120, easing: 'cubic-bezier(.443,.118,.954,.87)' }
          : { duration: 155, delay: 0, easing: 'cubic-bezier(.744,.949,.313,.528)' }
        : prop === 'opacity'
          ? open
            ? { duration: 120, delay: 0, easing: FADE_EASE }
            : { duration: 160, delay: phone ? 140 : 90, easing: FADE_EASE }
          : phone
            ? { duration: open ? 400 : 345, delay: open ? 20 : 0, easing: EASE_SPRING }
            : { duration: open ? 300 : 250, delay: 0, easing: EASE_IOS };
  /* Never fade an overlay. Safari draws no backdrop blur below opacity 1. */
  const faded = parts;
  const release = phone ? () => {} : holdTile(tile);
  const scrim = phone ? null : scrimOf(ov);
  /** @param {HTMLElement} node @returns {FolderTrack} */
  const fade = node => ({ el: node, prop: 'opacity', from: [0], to: [1], ...timing('opacity', true, node) });
  /** @type {FolderTrack[]} */
  const opening = [
    ...faded.map(fade),
    ...parts.map((part, i) => ({
      el: part,
      prop: /** @type {const} */ ('transform'),
      from: shut[i],
      to: [0, 0, 1],
      ...timing('transform', true, part),
    })),
    ...(glass && grows ? [{ ...fade(glass), ...timing('transform', true, glass) }] : []),
    ...(scrim
      ? [
          {
            el: ov,
            prop: /** @type {const} */ ('scrim'),
            from: [0],
            to: [1],
            ...timing('transform', true, ov),
            ...scrim,
          },
        ]
      : []),
  ];
  /** @param {FolderTrack} tr */
  const glides = tr => tr.prop !== 'opacity' || tr.el === glass;
  const phoneScrim = phone && !still ? ov : undefined;
  let stop = playFolder(opening, false, undefined, phoneScrim, !phone);
  return () => {
    if (!ov.isConnected) {
      release();
      return;
    }
    if (ov.contains(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur();
    /* Set before reading the scrim. close() has dropped [open], so the scrim reads as none. */
    if (!phone) ov.dataset.closing = '';
    const now = opening.map(folderNow);
    stop();
    if (phoneScrim && now[parts.indexOf(panel)][0] === 0) {
      ov.remove();
      return;
    }
    if (phone) ov.style.opacity = '1';
    stop = playFolder(
      opening.map((tr, i) => ({
        ...tr,
        from: now[i],
        to: tr.prop === 'transform' ? shut[parts.indexOf(tr.el)] : [0],
        ...timing(glides(tr) ? 'transform' : 'opacity', false, tr.el),
      })),
      true,
      () => {
        ov.remove();
        release();
      },
      phoneScrim,
      !phone,
    );
  };
}

/** @type {WeakMap<HTMLElement, number>} */
const tileHolds = new WeakMap();

/** @param {Element|undefined} tile @returns {() => void} */
function holdTile(tile) {
  if (!tile || !('style' in tile)) return () => {};
  const node = /** @type {HTMLElement} */ (tile);
  const holds = tileHolds.get(node) ?? 0;
  if (!holds) {
    const { transform, filter } = getComputedStyle(node);
    node.style.transition = 'none';
    node.style.transform = transform;
    node.style.filter = filter;
  }
  tileHolds.set(node, holds + 1);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const left = (tileHolds.get(node) ?? 1) - 1;
    tileHolds.set(node, left);
    if (!left) for (const p of ['transition', 'transform', 'filter']) node.style.removeProperty(p);
  };
}

let folderOverlay = null;

export function closeFolders() {
  for (const ov of [folderOverlay, folderOverlayMob]) {
    if (!ov) continue;
    ov.close();
    ov.remove();
  }
  folderOverlay = null;
  folderOverlayMob = null;
}

/** @param {any} folder @param {Element} [tile] */
export function openFolderDesktop(folder, tile) {
  if (folderOverlay) {
    folderOverlay.remove();
    folderOverlay = null;
    return;
  }
  const children = (folder.children || []).map(id => items().find(i => i.id === id)).filter(Boolean);
  const showLabel = S().showLabels?.desktop !== false;
  const ov = /** @type {HTMLDialogElement} */ (mk('dialog'));
  ov.className = 'folder-overlay';
  ov.setAttribute('aria-label', folderName(folder));
  ov.tabIndex = -1;
  const outer = mk('div');
  outer.className = 'folder-outer';
  const title = mk('div');
  title.className = 'folder-title-desktop';
  setUserText(title, folder.label || t('type.folder'));
  const box = mk('div');
  box.className = 'folder-box-desktop glass-surface';
  const iw = showLabel ? 72 : 78,
    isz = showLabel ? 50 : 56;
  const grid = mk('div');
  grid.className = 'dyn-grid';
  css(grid, { '--iw': iw + 'px' });
  children.forEach(child => {
    const a = mk('a', { href: child.href, target: '_blank', rel: 'noreferrer noopener' });
    a.className = 'folder-icon-link';
    a.style.width = iw + 'px';
    a.setAttribute('aria-label', child.label || child.id);
    a.dataset.tileName = child.label || child.id;
    if (!showLabel) a.title = child.label || child.id;
    a.onclick = () => {
      closeDesk();
    };
    a.appendChild(mkWrap(child, iw, Math.round(iw * ICON_R), isz, 'iwrap'));
    if (showLabel) {
      const l = mk('div');
      l.className = 'ilabel';
      l.style.width = iw + 12 + 'px';
      setCentredText(l, child.label || child.id);
      a.appendChild(l);
    }
    grid.appendChild(a);
  });
  box.appendChild(grid);
  const registeredBadges = [];
  children.forEach(c => bupd(c.id));
  qa('.badge', grid).forEach(badge => registeredBadges.push(badge));
  function closeDesk() {
    ov.close();
  }
  /* Escape and the tile's own toggle arrive here alike, and a badge registered
     to an element that has gone keeps the dashboard repainting it. */
  let shrink = () => ov.remove();
  ov.addEventListener('close', () => {
    registeredBadges.forEach(badge => BEL().forEach((_, id) => bunreg(id, badge)));
    shrink();
    if (folderOverlay === ov) folderOverlay = null;
  });
  ov.onclick = e => {
    if (!box.contains(/** @type {Node} */ (e.target))) closeDesk();
  };
  outer.append(title, box);
  ov.appendChild(outer);
  document.body.appendChild(ov);
  folderOverlay = ov;
  /* Not show(): only showModal makes the dashboard behind it inert, and the
     tiles under the scrim were reachable by Tab and by a screen reader. */
  ov.showModal();
  ov.focus();
  shrink = folderMotion(ov, [outer], tile?.querySelector('.dyn-folder-box') ?? tile, box);
}

function mFolder(item, cw, rh, isz, sc) {
  const showLabel = S().showLabels?.ios === true;
  const eff = showLabel ? Math.round(isz * 0.85) : isz;
  const a = document.createElement('button');
  a.type = 'button';
  a.className = 'dyn-mob-btn';
  a.setAttribute('aria-label', folderName(item));
  a.setAttribute('aria-haspopup', 'dialog');
  a.dataset.tileName = folderName(item);
  css(a, { '--rh': rh + 'px' });
  let _opening = false;
  function _openFolder() {
    if (_opening) return;
    _opening = true;
    setTimeout(() => {
      _opening = false;
    }, 500);
    openFolderMobile(item, a);
  }
  onTap(a, _openFolder);
  const box = mk('div');
  box.className = 'dyn-sz dyn-box';
  css(box, { '--sz': eff + 'px' });
  box.style.pointerEvents = 'none';
  const wrap = mkFolderGlyph(item, eff);
  box.appendChild(wrap);
  const fb_ = mk('div');
  fb_.className = 'badge';
  box.appendChild(fb_);
  breg(item.id, fb_);
  a.appendChild(box);
  if (showLabel) {
    const l = mk('div');
    l.className = 'dyn-fold-label';
    css(l, { '--lfs': Math.max(11, Math.round(12 * sc)) + 'px', '--lw': cw - 4 + 'px' });
    setCentredText(l, item.label || t('type.folder'));
    a.appendChild(l);
  }
  return a;
}

let folderOverlayMob = null;
let phoneGrid = false;
/** @param {any} folder @param {Element} [tile] */
export function openFolderMobile(folder, tile) {
  if (!phoneGrid) return;
  if (folderOverlayMob) {
    folderOverlayMob.remove();
    folderOverlayMob = null;
  }
  const children = (folder.children || []).map(id => items().find(i => i.id === id)).filter(Boolean);
  const showLabel = S().showLabels?.ios === true;
  const pages = [];
  for (let i = 0; i < children.length; i += 9) pages.push(children.slice(i, i + 9));
  let curPage = 0;
  const vw = innerWidth,
    vh = innerHeight;
  const ov = /** @type {HTMLDialogElement} */ (mk('dialog'));
  ov.className = 'folder-overlay-mobile';
  ov.setAttribute('aria-label', folderName(folder));
  ov.tabIndex = -1;

  function closeMob() {
    ov.close();
  }
  /* A badge registered to an element that has gone keeps the dashboard
     repainting it. */
  let shrink = () => ov.remove();
  ov.addEventListener('close', () => {
    qa('.badge', ov).forEach(badge => BEL().forEach((_, id) => bunreg(id, badge)));
    shrink();
    if (folderOverlayMob === ov) folderOverlayMob = null;
  });

  /* Phone size on every window. A wider window centres the folder instead of
     enlarging it. */
  const ptScale = Math.min(vw, WIDEST_PHONE) / BASE_VW;
  const F = FOLDER_PT;
  const boxW = Math.round(F.boxW * ptScale),
    boxH = Math.round(F.boxH * ptScale),
    boxLeft = Math.round((vw - boxW) / 2);
  const folderIconW = Math.round(F.icon * ptScale),
    gap = Math.round(F.gap * ptScale);
  const folderIr = Math.round(folderIconW * ICON_R),
    folderIm = Math.round(folderIconW * 0.64);
  const gridW = folderIconW * 3 + gap * 2;
  const padH = Math.round((boxW - gridW) / 2),
    padVT = Math.round(F.top * ptScale);
  const pageW = boxW;
  const dotSz = Math.round(F.dot * ptScale);
  const sbPx = Math.round(50 * ptScale);
  const titleFs = Math.round(F.titleSize * ptScale),
    titleLift = Math.round(F.titleLift * ptScale);
  const boxTop = Math.max(sbPx + titleLift, Math.round((vh - boxH) / 2));
  const boxR = Math.round(F.radius * ptScale);
  const titleLeft = boxLeft + Math.round(F.titleInset * ptScale);

  const titleEl = mk('div');
  titleEl.className = 'folder-title-mobile dyn-title-mob';
  css(titleEl, {
    '--tfs': titleFs + 'px',
    'inset-inline-start': titleLeft + 'px',
    width: boxW - Math.round(F.titleInset * ptScale) + 'px',
    top: 'max(var(--sa-top), ' + (boxTop - titleLift) + 'px)',
  });
  setUserText(titleEl, folder.label || t('type.folder'));

  const box = mk('div');
  box.className = 'dyn-box-mob glass-surface';
  css(box, {
    '--left': boxLeft + 'px',
    '--bw': boxW + 'px',
    '--bh': boxH + 'px',
    '--top': boxTop + 'px',
    '--br': boxR + 'px',
  });

  const clipW = mk('div');
  clipW.className = 'dyn-clip';
  const strip = mk('div');
  strip.className = 'dyn-strip';
  css(strip, { '--gh': boxH + 'px', width: pages.length * pageW + 'px' });

  /** @type {HTMLElement[]} */
  let dotEls = [];
  /** @type {HTMLInputElement|null} */
  let pager = null;
  function gotoPage(n) {
    curPage = Math.max(0, Math.min(pages.length - 1, n));
    strip.style.transform = strip.style.webkitTransform = `translateX(${-pageDir() * curPage * pageW}px)`;
    dotEls.forEach((d, j) => d.classList.toggle('on', j === curPage));
    if (pager) {
      pager.value = String(curPage + 1);
      pager.setAttribute(
        'aria-valuetext',
        t('home.pageAnnounce', { page: formatNumber(curPage + 1), total: formatNumber(pages.length) }),
      );
    }
    inertAllBut(strip, curPage);
  }

  function buildPage(apps) {
    const p = mk('div');
    p.className = 'dyn-page-grid';
    css(p, {
      '--gw': pageW + 'px',
      '--gh': boxH + 'px',
      '--gap': gap + 'px',
      '--fiw': folderIconW + 'px',
      '--pad': `${padVT}px ${padH}px 0`,
    });
    for (let i = 0; i < 9; i++) {
      const child = apps[i];
      if (child) {
        const a = mk('a', { href: child.href, target: '_blank', rel: 'noreferrer noopener' });
        a.className = 'dyn-fold-anchor';
        a.setAttribute('aria-label', child.label || child.id);
        a.dataset.tileName = child.label || child.id;
        a.onclick = e => {
          e.stopPropagation();
          closeMob();
        };
        a.appendChild(mkWrap(child, folderIconW, folderIr, folderIm, 'iwrap'));
        if (showLabel) {
          const l = mk('div');
          l.className = 'dyn-fold-inner-label';
          css(l, { '--lfs': Math.max(11, Math.round(11 * ptScale)) + 'px', '--fiw': folderIconW + 'px' });
          setCentredText(l, child.label || child.id);
          a.appendChild(l);
        }
        p.appendChild(a);
      } else {
        p.appendChild(mk('div'));
      }
    }
    return p;
  }

  let dotsEl = null;
  if (pages.length > 1) {
    dotsEl = mk('div');
    dotsEl.className = 'folder-dots dyn-dots-row';
    css(dotsEl, {
      '--dots-mid': Math.round(F.dotsFromBottom * ptScale) + 'px',
      gap: Math.max(2, Math.min(Math.round(F.dotPitch * ptScale), Math.floor(gridW / pages.length)) - dotSz) + 'px',
    });
    dotEls = pages.map(() => {
      const d = mk('span');
      d.className = 'folder-dot dyn-dot';
      css(d, { '--dsz': dotSz + 'px' });
      return d;
    });
    pager = /** @type {HTMLInputElement} */ (mk('input'));
    Object.assign(pager, { type: 'range', min: '1', max: String(pages.length), step: '1', tabIndex: -1 });
    pager.className = 'visually-hidden';
    pager.setAttribute('aria-label', t('home.pageControl'));
    pager.addEventListener('input', () => gotoPage(Number(pager.value) - 1));
    dotsEl.append(...dotEls, pager);
    dotsEl.addEventListener('click', e => {
      const centres = dotEls.map(d => {
        const r = d.getBoundingClientRect();
        return r.left + r.width / 2;
      });
      gotoPage(dotStep(e.clientX, centres, curPage, dotEls[curPage].getBoundingClientRect().width / 2));
    });
  }

  pages.forEach(pg => strip.appendChild(buildPage(pg)));
  clipW.appendChild(strip);
  box.appendChild(clipW);
  if (dotsEl) box.appendChild(dotsEl);
  children.forEach(c => bupd(c.id));

  if (pages.length > 1) {
    gotoPage(0);
    swipePager(box, strip, { width: () => pageW, page: () => curPage, total: () => pages.length, turn: gotoPage });
    ov.addEventListener('keydown', e => {
      if (e.target === pager || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
      const inPage = strip.contains(document.activeElement);
      gotoPage(curPage + (e.key === 'ArrowRight' ? pageDir() : -pageDir()));
      /* Keep preventScroll. A focus scroll moves the clipped strip off its page. */
      if (inPage) strip.children[curPage].querySelector('a')?.focus({ preventScroll: true });
    });
  }
  for (const type of ['touchstart', 'touchmove', 'touchend'])
    box.addEventListener(type, e => e.stopPropagation(), { passive: true });
  ov.append(mk('div', { className: 'top-edge', ariaHidden: 'true' }), titleEl, box);
  ov.onclick = e => {
    if (e.target === ov) closeMob();
  };
  ov.addEventListener(
    'touchend',
    e => {
      if (/** @type {Element} */ (e.target).closest?.('[popover]')) return;
      const touch = e.changedTouches[0],
        rb = box.getBoundingClientRect();
      if (touch.clientX < rb.left || touch.clientX > rb.right || touch.clientY < rb.top || touch.clientY > rb.bottom) {
        e.preventDefault();
        e.stopPropagation();
        closeMob();
      }
    },
    { passive: false },
  );
  document.body.appendChild(ov);
  folderOverlayMob = ov;
  ov.showModal();
  ov.focus();
  applyFolderTones(ov);
  shrink = folderMotion(ov, [titleEl, box], tile, box, true);
}

/* Cells per widget size on the 4x6 home grid. */
const MOB_FOOTPRINT = { small: [2, 2], medium: [4, 2], large: [4, 4], xlarge: [4, 6] };

export function buildMobile() {
  closeFolders();
  /* The previous widgets' observers and timers outlive their DOM. Stop them
     before it is replaced. */
  teardownWidgets();
  BEL().clear();
  const vw = innerWidth,
    vh = innerHeight;
  const dock = items()
    .filter(i => i.type === 'app' && i.dock && !i.hidden)
    .slice(0, 4);
  const { sc, sm, dh, pillH, pillGap, dz } = mobileMetrics(vw, dock.length > 0, vh);
  document.body.classList.toggle('no-dock', !dock.length);
  const gap = Math.round(sm * 0.5);
  css(document.body, {
    '--sc': String(sc),
    '--sm': sm + 'px',
    '--dh': dh + 'px',
    '--dz': dz + 'px',
    '--gap': gap + 'px',
    '--pgh': vh + 'px',
  });
  /* ── Mobile layout: single-pass grid bin-packing ──
     Footprints in cells: icon/folder 1×1, small 2×2, medium 4×2, large 4×4,
     xlarge 4×6. A footprint is a physical size, so it does not change with the
     column count: a wider box gets more columns, not larger widgets. */
  const strip = el('pages');
  strip.replaceChildren();

  function mkPage() {
    const p = mk('div');
    p.className = 'mob-page';
    const g = mk('div');
    g.className = 'mob-grid';
    p.appendChild(g);
    return { page: p, grid: g };
  }

  /* Every size below comes from this box, so the safe-area insets reach the
     layout as the space the stylesheet already reserved. Reading the insets
     instead would take a value the platform has not reported yet.

     Clear the width first. The grid is sized by --mgw, so a rebuild would
     otherwise measure the width it was given last time rather than the space
     it now has, and a reserve that grew would never be taken. */
  css(document.body, { '--mgw': '' });
  const firstPage = mkPage();
  strip.appendChild(firstPage.page);
  const gridBox = firstPage.grid.getBoundingClientRect();
  const { cols: COLS, rows: ROWS } = gridCellCount({
    gridW: gridBox.width,
    gridH: gridBox.height,
    sc,
    vw,
    labels: S().showLabels?.ios === true,
    tallest: Math.max(
      1,
      ...items()
        .filter(i => i.type === 'widget' && !i.hidden)
        .map(i => (MOB_FOOTPRINT[i.widgetSize] || MOB_FOOTPRINT[DEFAULT_WIDGET_SIZE])[1]),
    ),
  });
  css(document.body, { '--mcols': String(COLS), '--mrows': String(ROWS) });
  const rh = gridBox.height / ROWS;
  const rh2 = (gridBox.height - gap * (ROWS - 1)) / ROWS; /* exact row height incl. gaps */
  /* One column width for the whole grid, narrow enough that every widget shape
     present fits its rows. Fitting each card to its own cell instead would make
     a card's width stop matching its column span, and two small widgets would
     no longer measure the same as one medium. */
  const cw2 = gridColumnWidth({
    gridW: gridBox.width,
    rowH: rh2,
    gap,
    cols: COLS,
    footprints: [
      ...new Set(
        items()
          .filter(i => i.type === 'widget' && !i.hidden)
          .map(i => i.widgetSize || DEFAULT_WIDGET_SIZE),
      ),
    ].map(sz => ({
      design: WIDGET_DESIGN[sz] || WIDGET_DESIGN.medium,
      span: MOB_FOOTPRINT[sz] || MOB_FOOTPRINT.medium,
    })),
  });
  const gridW = cw2 * COLS + gap * (COLS - 1);
  const cw = gridW / COLS;
  css(document.body, { '--mgw': Math.round(gridW) + 'px' });
  const maxIsz = Math.round(74 * sc);
  const isz = Math.round(Math.min(cw * 0.9, rh * 0.8, maxIsz));
  phoneGrid = true;
  const showLabel = S().showLabels?.ios === true;
  /* The reference draws a 66 icon and a 28 widget corner, so a widget's corner
     is 0.424 of the icon it sits beside. */
  const wBR = Math.round(isz * 0.424);

  const fp = it => (it.type !== 'widget' ? [1, 1] : MOB_FOOTPRINT[it.widgetSize] || MOB_FOOTPRINT[DEFAULT_WIDGET_SIZE]);

  const inFolder = new Set(
    items()
      .filter(i => i.type === 'folder')
      .flatMap(f => f.children || [])
      .map(String),
  );
  const bare = isDashboardEmpty(items());
  const gridItems = items().filter(i => !i.dock && !i.hidden && !inFolder.has(String(i.id)) && !(bare && i.system));

  function packMobile(list) {
    const pages = [];
    let grid, placements;
    const newPage = () => {
      grid = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
      placements = [];
      pages.push(placements);
    };
    const fits = (r, c, w, h) => {
      if (c + w > COLS || r + h > ROWS) return false;
      for (let i = r; i < r + h; i++) for (let j = c; j < c + w; j++) if (grid[i][j]) return false;
      return true;
    };
    const mark = (r, c, w, h) => {
      for (let i = r; i < r + h; i++) for (let j = c; j < c + w; j++) grid[i][j] = true;
    };
    const tryPlace = (it, w, h) => {
      for (let r = 0; r <= ROWS - h; r++)
        for (let c = 0; c <= COLS - w; c++)
          if (fits(r, c, w, h)) {
            mark(r, c, w, h);
            placements.push({ item: it, c, r, w, h });
            return true;
          }
      return false;
    };
    newPage();
    for (const it of list) {
      const [w, h] = fp(it);
      if (!tryPlace(it, w, h)) {
        newPage();
        tryPlace(it, w, h);
      }
    }
    return pages;
  }
  const pages = packMobile(gridItems);

  /* Scoped to this build, so the names stay stable across a rebuild. */
  const usedWidgetTitles = new Set();
  function widgetTitle(item) {
    return uniqueTitle(item.label || widgetReg()[item.widgetType]?.label || t('type.widget'), usedWidgetTitles);
  }

  function mIcon(item) {
    const eff = showLabel ? Math.round(isz * 0.82) : isz;
    const er = Math.round(eff * ICON_R),
      em = Math.round(eff * 0.64);
    const a =
      item.system === 'settings'
        ? mk('a', { href: '/admin/' })
        : mk('a', { href: item.href, target: '_blank', rel: 'noreferrer noopener' });
    a.className = 'dyn-mob-icon';
    a.setAttribute('aria-label', item.label || item.id);
    a.dataset.tileName = item.label || item.id;
    css(a, { '--cw': '100%', '--rh': rh2 + 'px' });
    a.appendChild(mkWrap(item, eff, er, em, ''));
    if (showLabel) {
      const l = mk('div');
      l.className = 'dyn-mob-label';
      css(l, { '--lfs': Math.max(11, Math.round(12 * sc)) + 'px', '--lw': '100%' });
      setCentredText(l, item.label || item.id);
      a.appendChild(l);
    }
    return a;
  }

  function makeWidgetCard(item) {
    const card = mk('div');
    const sz = item.widgetSize || DEFAULT_WIDGET_SIZE;
    const design = WIDGET_DESIGN[sz] || WIDGET_DESIGN.medium;
    const wtype = item.widgetType || '';
    card.className = 'mob-widget-card';
    if (wtype) card.dataset.wtype = wtype;
    const preset = cardPreset(item, _state.widgetReg);
    if (preset) card.dataset.card = preset;
    if (cardClears(item, _state.widgetReg)) card.dataset.clears = '';
    if (!cardEdge(item, _state.widgetReg)) card.dataset.edgeless = '';
    if (fixedAppearance(item, _state.widgetReg)) card.dataset.appearance = 'dark';
    /* Same aspect as desktop, so the widget renders identically. */
    card.style.cssText =
      `aspect-ratio:${design[0]}/${design[1]};width:100%;max-width:100%;max-height:100%;` +
      `flex-shrink:0;border-radius:${wBR}px;overflow:hidden;position:relative;`;
    /* An iframe swallows the touch, so the home pager never sees the swipe
       without the transparent layer. */
    mountScaledWidget(card, {
      src: widgetSrc(item, widgetReg(), { mobile: true, lang: currentLang() }),
      title: widgetTitle(item),
      design,
      iframeOpts: item.iframe,
      overlayHref: overlayHref(item, widgetReg()),
      mobile: true,
      swipe: () => CB().homeSwipe,
    });
    return card;
  }

  function makeIconEl(item) {
    return item.type === 'folder' ? mFolder(item, cw, rh2, isz, sc) : mIcon(item);
  }

  pages.forEach((placements, i) => {
    /* The first page is already in the document: it is what was measured. */
    const { page, grid } = i === 0 ? firstPage : mkPage();
    placements.forEach(({ item, c, r, w, h }) => {
      const cell = mk('div');
      cell.className = 'mob-cell';
      css(cell, { 'grid-column': `${c + 1}/span ${w}`, 'grid-row': `${r + 1}/span ${h}` });
      cell.appendChild(item.type === 'widget' ? makeWidgetCard(item) : makeIconEl(item));
      grid.appendChild(cell);
    });
    if (i > 0) strip.appendChild(page);
  });
  /* Nothing was placed, so the measuring page would show as a blank first
     page. */
  if (!pages.length) firstPage.page.remove();
  renderEmptyState(items());

  const dw = el('dots');
  dw.style.cssText = 'display:none';
  dw.replaceChildren();

  const dk = el('dock');
  dk.className = 'mdock';
  const maxDockW = vw - Math.round(18 * sc);
  const dockIconSz = Math.round(Math.min(isz, ((maxDockW - Math.round(28 * sc)) / 4) * 0.85));
  const dockIr = Math.round(dockIconSz * ICON_R),
    dockIm = Math.round(dockIconSz * 0.64);
  const dockGap = Math.round(9 * sc);
  const fit = dockFit({ iconSz: dockIconSz, sc });
  const dockPad = Math.round(14 * sc * fit);
  const dockH = Math.round(dh * fit);
  const dockW = Math.min(maxDockW, Math.round((BASE_VW - 18) * sc * fit));
  const spare = dockW - dockPad * 2 - dock.length * dockIconSz;
  const maxIconGap = Math.round(22 * sc);
  const dockIconGap = dock.length > 1 ? Math.max(0, Math.min(maxIconGap, Math.floor(spare / (dock.length - 1)))) : 0;
  dk.hidden = !dock.length;
  dk.style.cssText = `position:fixed;left:50%;bottom:${dockGap}px;transform:translateX(-50%);width:${dockW}px;height:${dockH}px;padding:0 ${dockPad}px;gap:${dockIconGap}px;z-index:400;`;
  dk.replaceChildren();
  dock.forEach(item => {
    const a =
      item.system === 'settings'
        ? mk('a', { href: '/admin/' })
        : mk('a', { href: item.href, target: '_blank', rel: 'noreferrer noopener' });
    a.className = 'dyn-dock-icon';
    const nm = item.label || item.id;
    a.setAttribute('aria-label', nm);
    a.dataset.tileName = nm;
    a.title = nm; /* dock icons never show a label */
    a.appendChild(mkWrap(item, dockIconSz, dockIr, dockIm, ''));
    dk.appendChild(a);
  });

  const pillSearchW = Math.max(Math.round(96 * sc), 92);
  const _pdotSz = Math.round(8 * sc),
    _pdotGap = Math.round(5 * sc),
    _pdotPad = Math.round(14 * sc);
  const pillDotsW = pages.length * (_pdotSz + _pdotGap) - _pdotGap + _pdotPad * 2;
  const pill = el('mob-search-pill');
  pill.style.cssText = `position:fixed;left:50%;bottom:${dockGap + dockH + pillGap}px;transform:translateX(-50%);width:${pillSearchW}px;height:${pillH}px;display:${bare ? 'none' : 'flex'};z-index:500;`;

  const pillNew = /** @type {HTMLElement} */ (pill.cloneNode(true));
  const pillNewDots = q('.msp-dots', pillNew);
  pillNewDots.replaceChildren();
  const pillDotEls = pages.map((_, i) => {
    const d = document.createElement('span');
    d.className = 'msp-dot' + (i === 0 ? ' on' : '');
    pillNewDots.appendChild(d);
    return d;
  });
  pill.parentNode.replaceChild(pillNew, pill);
  onTap(pillNew, () => {
    if (CB().spotOpen) CB().spotOpen('');
  });

  let _pillIdleTimer = null;
  let _pillClipTimer = 0;
  let pillTargetW = pillSearchW;
  const pillDrawnW = () => {
    const drawn =
      parseFloat(pillNew.style.width) - 2 * parseFloat(getComputedStyle(pillNew).getPropertyValue('--pill-inset'));
    return Number.isFinite(drawn) ? drawn : pillTargetW;
  };
  function pillPaging(on) {
    pillNew.classList.toggle('paging', on);
    const to = on ? pillDotsW : pillSearchW;
    if (to === pillTargetW) return;
    const from = pillDrawnW();
    pillTargetW = to;
    clearTimeout(_pillClipTimer);
    const wide = Math.max(from, to);
    const inset = w => `${(wide - w) / 2}px`;
    const settle = () => {
      pillNew.style.transition = 'none';
      pillNew.style.width = to + 'px';
      pillNew.style.setProperty('--pill-inset', '0px');
      pillNew.getBoundingClientRect();
      pillNew.style.transition = '';
    };
    pillNew.style.transition = 'none';
    pillNew.style.width = wide + 'px';
    pillNew.style.setProperty('--pill-inset', inset(from));
    pillNew.getBoundingClientRect();
    pillNew.style.transition = '';
    if (isScripted()) {
      glide(
        pillNew,
        PILL_MS,
        pillEase,
        p => pillNew.style.setProperty('--pill-inset', inset(from + (to - from) * p)),
        settle,
      );
      return;
    }
    pillNew.style.setProperty('--pill-inset', inset(to));
    _pillClipTimer = setTimeout(settle, PILL_MS + 10);
  }
  function pillBump(newPg) {
    if (pillNewDots.children.length < 2) return;
    pillPaging(true);
    pillDotEls.forEach((d, i) => d.classList.toggle('on', i === newPg));
    clearTimeout(_pillIdleTimer);
    _pillIdleTimer = setTimeout(() => pillPaging(false), 1500);
  }
  CB().mobPillBump = pillBump;
  CB().mobPillSync = newPg => {
    Array.from(pillNewDots.children).forEach((d, i) => d.classList.toggle('on', i === newPg));
  };

  document.removeEventListener('touchend', clearOnTouch);
  document.addEventListener('touchend', clearOnTouch, { passive: true });
  return pages.length;
}

/* The desktop build shares the dock and pill elements with buildMobile, which
   styles them inline. */
export function resetMobileChrome() {
  const dk = el('dock');
  dk.className = '';
  dk.style.cssText = '';
  const pill = el('mob-search-pill');
  pill.style.cssText = '';
  pill.classList.remove('paging');
  CB().mobPillBump = null;
  CB().mobPillSync = null;
  document.removeEventListener('touchend', clearOnTouch);
}
