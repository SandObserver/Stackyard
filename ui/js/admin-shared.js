/* Stateless helpers shared by the admin modules. Mutable state stays out. */

import { errorAdvice } from '/js/admin-error.js?v=98a82d49';
import { recoversSession, toastHoldMs } from '/js/admin-logic.js?v=81fd47cf';
import { blockingScreenFor, recoveryShown, showBlockingScreen } from '/js/config-recovery.js?v=6829e445';
import { formatList, formatNumber } from '/js/format-number.js?v=263fa390';
import { html, raw, setHtml } from '/js/html.js?v=48f9dc21';
import { t } from '/js/i18n.js?v=82ba9da2';
import { iconSvg } from '/js/icon-set.js?v=6f7482eb';
import { iconChain } from '/js/icons.js?v=76c29d43';
import { slideBlock } from '/js/modal.js?v=ed478f21';
import { EASE_IOS } from '/js/motion-curve.js?v=7fea8800';
import { el, isolate, pageDir, plainInput, q, qa, userDir } from '/js/utils.js?v=198f8609';

const API = '';

let tt;
let _toastWired = false;
let _warnHolds = false;
/** @type {HTMLElement|null} */
let _toastReturn = null;

function hideToast() {
  const e = el('toast');
  if (!e) return;
  clearTimeout(tt);
  const active = /** @type {HTMLElement|null} */ (document.activeElement);
  if (active && e.contains(active)) {
    if (_toastReturn?.isConnected) _toastReturn.focus();
    else active.blur();
  }
  _toastReturn = null;
  e.classList.remove('show');
  const act = /** @type {HTMLButtonElement|null} */ (q('.toast-act', e));
  if (act) act.onclick = null;
  setTimeout(() => {
    if (e.classList.contains('show')) return;
    e.className = '';
    if (act) act.hidden = true;
  }, 200);
}

const TOAST_ICON = Object.freeze({ ok: 'success', warn: 'warning', err: 'failure' });

/** @param {string} m @param {'ok'|'warn'|'err'} [tone] 'warn' is for an action
    that worked with a caveat. Neither 'warn' nor 'err' goes away on its own.
    An 'ok' replaces a 'warn' only after the user next presses a key or a
    pointer outside the toast, so the same action's success cannot hide it.
    @param {{ label: string, run: () => void } | null} [action] one button that
      does what the message asks for.
    @returns {void} */
export const toast = (m, tone = 'ok', action = null) => {
  const e = el('toast');
  const msg = el('toast-msg');
  if (!e || !msg) return;
  const showing = e.classList.contains('show');
  if (tone === 'ok' && _warnHolds && showing && e.classList.contains('warn')) return;
  _warnHolds = tone === 'warn';
  const ico = q('.toast-ico', e);
  if (ico) setHtml(ico, html`${raw(iconSvg(TOAST_ICON[tone] || 'info', 20))}`);
  /* An error interrupts. A repeat of the same words is read again only when
     the text changes, so it is cleared first. */
  msg.setAttribute('role', tone === 'err' ? 'alert' : 'status');
  msg.setAttribute('aria-live', tone === 'err' ? 'assertive' : 'polite');
  if (showing && msg.textContent === m) {
    msg.textContent = '';
    setTimeout(() => {
      if (!msg.textContent) msg.textContent = m;
    }, 50);
  } else msg.textContent = m;
  const act = /** @type {HTMLButtonElement|null} */ (q('.toast-act', e));
  if (act) {
    act.hidden = !action;
    act.textContent = action ? action.label : '';
    act.onclick = action
      ? ev => {
          ev.stopPropagation();
          hideToast();
          action.run();
        }
      : null;
  }
  e.className = `show ${tone}`;
  clearTimeout(tt);
  if (!_toastWired) {
    _toastWired = true;
    const toneOf = () => (e.classList.contains('err') ? 'err' : e.classList.contains('warn') ? 'warn' : 'ok');
    const hold = () => clearTimeout(tt);
    const release = () => {
      clearTimeout(tt);
      const ms = toastHoldMs(toneOf(), msg.textContent || '', 'release');
      if (ms != null) tt = setTimeout(hideToast, ms);
    };
    e.addEventListener('mouseenter', hold);
    e.addEventListener('focusin', ev => {
      const from = /** @type {HTMLElement|null} */ (ev.relatedTarget);
      if (from && !e.contains(from)) _toastReturn = from;
      hold();
    });
    e.addEventListener('mouseleave', release);
    e.addEventListener('focusout', release);
    e.addEventListener('click', hideToast);
    const acted = ev => {
      if (!e.contains(/** @type {Node|null} */ (ev.target))) _warnHolds = false;
    };
    document.addEventListener('pointerdown', acted, true);
    document.addEventListener('keydown', acted, true);
    document.addEventListener('visibilitychange', () => {
      clearTimeout(tt);
      if (document.hidden || !e.classList.contains('show')) return;
      if (act && !act.hidden) return;
      if (e.matches(':hover') || e.contains(document.activeElement)) return;
      release();
    });
  }
  const ms = action ? null : toastHoldMs(tone, m, 'show');
  if (ms != null && !document.hidden) tt = setTimeout(hideToast, ms);
};

/** Runs `fn` 300 ms from now, or once no dialog is open, whichever is later.
    @param {() => void} fn @returns {() => void} cancels the call */
function afterDialogs(fn) {
  let timer = setTimeout(function tick() {
    if (document.querySelector('dialog.dlg-box[open]')) timer = setTimeout(tick, 150);
    else fn();
  }, 300);
  return () => clearTimeout(timer);
}

/** Disabling a control drops its focus, so it is given back once the control works again.
    @param {HTMLElement} node @param {boolean} had */
function refocus(node, had) {
  if (had && (!document.activeElement || document.activeElement === document.body)) node.focus();
}

/** A Save press that ignores a second press and shows the saving label on a slow write.
    @param {HTMLButtonElement} btn @param {(...args: any[]) => Promise<any>} run
    @param {() => void} [after] @returns {(...args: any[]) => Promise<void>} */
export function busyPress(btn, run, after) {
  return async (...args) => {
    if (btn.getAttribute('aria-busy') === 'true') return;
    const had = document.activeElement === btn;
    clearSaveMark(btn);
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    const cancel = afterDialogs(() => btn.classList.add('busy'));
    try {
      await run(...args);
    } finally {
      cancel();
      btn.classList.remove('busy');
      btn.removeAttribute('aria-busy');
      btn.disabled = false;
      after?.();
      refocus(btn, had);
    }
  };
}

/** A row action that ignores a second press and shows a status line on a slow run.
    @param {HTMLButtonElement|HTMLInputElement} node
    @param {(...args: any[]) => Promise<any>} run @returns {(...args: any[]) => Promise<void>} */
export function rowBusy(node, run) {
  return async (...args) => {
    if (node.getAttribute('aria-busy') === 'true') return;
    const had = document.activeElement === node;
    node.disabled = true;
    node.setAttribute('aria-busy', 'true');
    /** @type {HTMLElement|null} */
    let status = null;
    let fill = 0;
    const cancel = afterDialogs(() => {
      const line = document.createElement('span');
      status = line;
      line.className = 'row-status end';
      line.setAttribute('role', 'status');
      node.closest('.row')?.querySelector('.row-btns')?.before(line);
      /* Keep the delay. Text present when the region is inserted is not announced. */
      fill = setTimeout(() => {
        line.textContent = t('common.working');
      }, 100);
    });
    try {
      await run(...args);
    } finally {
      cancel();
      clearTimeout(fill);
      status?.remove();
      node.removeAttribute('aria-busy');
      node.disabled = false;
      refocus(node, had);
    }
  };
}

function scrollBehavior() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

/** @type {(row: Element|null) => void} */
let _revealRow = () => {};

/** @param {(row: Element|null) => void} fn */
export function setRowRevealer(fn) {
  _revealRow = fn;
}

/** @param {string} rowId */
function openGeneralAt(rowId) {
  if (location.hash === '#general') dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = 'general';
  setTimeout(() => {
    const row = el(rowId);
    _revealRow(row);
    const target = /** @type {HTMLElement|null} */ (row?.querySelector('.pe, input, button') ?? row);
    row?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
    target?.focus();
  }, 250);
}

const SOURCE_ROW = new Map([
  ['invalid.socket-missing', 'ie-socket'],
  ['invalid.proxmox-missing', 'ie-pve-url'],
]);

/** @param {unknown} e
    @returns {{ label: string, run: () => void } | null} */
export function errorAction(e) {
  const err = /** @type {any} */ (e);
  const code = typeof err?.code === 'string' ? err.code : '';
  const source = SOURCE_ROW.get(code);
  if (source) {
    const off = !(/** @type {HTMLInputElement|null} */ (el('srv-hc-en'))?.checked);
    const row = off && code === 'invalid.proxmox-missing' ? 'srv-hc-en' : source;
    return { label: t('toast.openGeneral'), run: () => openGeneralAt(row) };
  }
  if (err?.status === 409 || code === 'invalid.password-changed')
    return { label: t('toast.reload'), run: () => location.reload() };
  return null;
}

/** @param {Element|null} st
    @param {'ok'|'warn'|'err'|''} tone '' for a neutral line
    @param {string} text
    @param {{ label: string, run: () => void } | null} [action]
    @returns {void} */
export function setStatus(st, tone, text, action = null) {
  if (!st) return;
  st.classList.remove('ok', 'warn', 'err');
  if (tone) st.classList.add(tone);
  st.replaceChildren();
  if (tone) {
    const ico = document.createElement('span');
    ico.className = 'st-ico';
    setHtml(ico, html`${raw(iconSvg(TOAST_ICON[tone], 14))}`);
    st.append(ico);
  }
  st.append(text);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'st-act';
    b.textContent = action.label;
    b.addEventListener('click', action.run);
    st.append(' ', b);
  }
}

/** @type {WeakMap<Element, number>} */
const _savedTimers = new WeakMap();

const SAVE_EASE = 'cubic-bezier(.35,.15,.25,1)';

/** @param {Element} b */
function resetSaveMark(b) {
  for (const n of b.querySelectorAll('.sv-i, .sv-i *')) for (const a of n.getAnimations()) a.cancel();
}

/** @param {Element} b @param {boolean} ok */
function playSaveMark(b, ok) {
  const svg = b.querySelector('.sv-i');
  if (!svg) return;
  resetSaveMark(b);
  const dots = [...svg.querySelectorAll('.sv-c')];
  const marks = [...svg.querySelectorAll(ok ? '.sv-k' : '.sv-x')];
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fromDots = b.classList.contains('busy') && !still;
  if (!fromDots) for (const d of dots) d.animate([{ opacity: 0 }], { duration: 0, fill: 'forwards' });
  if (still) {
    for (const m of marks) m.animate([{ strokeDashoffset: 0, opacity: 1 }], { duration: 0, fill: 'forwards' });
    return;
  }
  const gather = fromDots ? 120 : 0;
  if (fromDots) {
    const to = ok ? [0, -6, -12] : [6, 0, -6];
    dots.forEach((d, i) => {
      d.animate(
        [
          { transform: 'translateX(0)', opacity: 1 },
          { transform: `translateX(${to[i]}px)`, opacity: 1 },
          { transform: `translateX(${to[i]}px)`, opacity: 0 },
        ],
        { duration: gather + 40, easing: 'cubic-bezier(.55,0,.45,1)', fill: 'forwards' },
      );
    });
  }
  for (const m of marks)
    m.animate(
      [
        { strokeDashoffset: 1, opacity: 1 },
        { strokeDashoffset: 0, opacity: 1 },
      ],
      {
        duration: ok ? 240 : 180,
        delay: gather,
        easing: SAVE_EASE,
        fill: 'both',
      },
    );
  if (!ok)
    svg.animate(
      [
        { transform: 'translateX(0)' },
        { transform: 'translateX(-2px)' },
        { transform: 'translateX(2px)' },
        { transform: 'translateX(0)' },
      ],
      { duration: 200, delay: gather + 200, easing: 'ease-in-out' },
    );
}

/** @param {Element} b */
function clearSaveMark(b) {
  clearTimeout(_savedTimers.get(b));
  _savedTimers.delete(b);
  b.classList.remove('saved', 'failed');
  resetSaveMark(b);
}

/** @param {HTMLElement} b @param {'saved'|'failed'} cls @param {number} ms */
function showSaveMark(b, cls, ms) {
  clearSaveMark(b);
  playSaveMark(b, cls === 'saved');
  b.classList.add(cls);
  _savedTimers.set(
    b,
    window.setTimeout(() => {
      b.classList.remove(cls);
      _savedTimers.set(
        b,
        window.setTimeout(() => resetSaveMark(b), 200),
      );
    }, ms),
  );
}

/** Keep `quiet` for list moves. Otherwise the save announcement replaces the position
    announcement before a screen reader reads it.
    @param {Element|null|undefined} btn
    @param {boolean} [quiet]
    @returns {void} */
export function confirmSaved(btn, quiet = false) {
  const b = /** @type {HTMLElement|null|undefined} */ (btn);
  if (el('toast')?.classList.contains('err')) hideToast();
  if (!b?.isConnected || !b.getClientRects().length || !b.querySelector('.sv-i')) {
    if (!quiet) toast(t('toast.saved'));
    return;
  }
  showSaveMark(b, 'saved', 1500);
  if (!quiet) announce(t('toast.saved'));
}

/** @param {Element|null|undefined} btn */
export function failedSave(btn) {
  const b = /** @type {HTMLElement|null|undefined} */ (btn);
  if (!b?.isConnected || !b.getClientRects().length || !b.querySelector('.sv-i')) return;
  showSaveMark(b, 'failed', 2000);
}

/** @param {Element|null} node */
export function sectionSave(node) {
  return node?.closest('.sec')?.querySelector('.sec-hdr-actions .sv-btn') ?? null;
}

let _fieldErrSeq = 0;
/** @type {WeakMap<Element, AbortController>} */
const _fieldErrWatch = new WeakMap();
const TEXT_TYPES = new Set(['text', 'url', 'password', 'number', 'search', 'email']);

/** Says under a row what is wrong with its field and marks the field invalid.
    The message goes once the field is edited. A row not on screen, such as one
    on another page of a group, falls back to the toast.

    @param {Element|null|undefined} row a `.row`
    @param {string} message
    @param {{ focus?: boolean }} [opts] focus: false when called from the
      field's own blur, or focus is pulled back on every blur.
    @returns {void} */
export function showFieldError(row, message, { focus = true } = {}) {
  if (!row?.isConnected) {
    toast(message, 'err');
    return;
  }
  if (focus) _revealRow(row);
  clearFieldError(row);
  const box = /** @type {HTMLElement} */ (row);
  const note = document.createElement('p');
  note.className = 'grp-tip in-card field-err';
  note.id = `field-err-${++_fieldErrSeq}`;
  note.textContent = message;
  box.after(note);
  slideBlock(note, true);
  box.classList.add('row-invalid');
  const controls = qa('input:not([type="hidden"]), select, textarea, [role="combobox"], button', box);
  for (const c of controls) {
    const pen = c.classList.contains('pe');
    if (c.tagName === 'BUTTON' && !pen && !c.classList.contains('row-dd-btn')) continue;
    if (!pen) c.setAttribute('aria-invalid', 'true');
    addDescribedBy(c, note.id);
  }
  const ac = new AbortController();
  _fieldErrWatch.set(box, ac);
  const clear = ev => {
    const tgt = ev.target;
    if (ev.type === 'change' && tgt instanceof HTMLInputElement && TEXT_TYPES.has(tgt.type)) return;
    clearFieldError(box);
  };
  box.addEventListener('input', clear, { signal: ac.signal });
  box.addEventListener('change', clear, { signal: ac.signal });
  if (!focus) {
    announce(message);
    return;
  }
  const pen = /** @type {HTMLElement|null} */ (box.querySelector('.pe'));
  if (pen && box.classList.contains('ie-row') && !box.classList.contains('editing')) pen.click();
  else {
    const target = /** @type {HTMLElement|undefined} */ (
      controls.find(c => !c.classList.contains('d-none') && /** @type {HTMLElement} */ (c).offsetParent)
    );
    target?.focus();
  }
  box.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
}

/** @param {Element} row */
export function clearFieldError(row) {
  if (!row.classList.contains('row-invalid')) return;
  _fieldErrWatch.get(row)?.abort();
  _fieldErrWatch.delete(row);
  row.classList.remove('row-invalid');
  const note = /** @type {HTMLElement|null} */ (row.nextElementSibling);
  const noteId = note?.classList.contains('field-err') ? note.id : '';
  if (note && noteId) {
    note.removeAttribute('id');
    note.classList.replace('field-err', 'field-err-out');
    slideBlock(note, false, () => note.remove());
  }
  for (const c of qa('[aria-invalid="true"]', row)) c.removeAttribute('aria-invalid');
  if (!noteId) return;
  for (const c of qa('[aria-describedby]', row)) removeDescribedBy(c, noteId);
}

/** @param {Element|null|undefined} node @param {string} id */
export function addDescribedBy(node, id) {
  if (!node || !id) return;
  const ids = (node.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  if (!ids.includes(id)) node.setAttribute('aria-describedby', [...ids, id].join(' '));
}

/** @param {Element|null|undefined} node @param {string} id */
export function removeDescribedBy(node, id) {
  if (!node || !id) return;
  const ids = (node.getAttribute('aria-describedby') || '').split(/\s+/).filter(x => x && x !== id);
  if (ids.length) node.setAttribute('aria-describedby', ids.join(' '));
  else node.removeAttribute('aria-describedby');
}

export const REQ_MARK = html` <span class="req" aria-hidden="true">*</span>`;

export const REQ_MARKS_CHANGED = 'req-marks-changed';
const _legendRoots = new WeakSet();

/** @param {HTMLElement} root */
export function syncRequiredLegend(root) {
  if (!_legendRoots.has(root)) {
    _legendRoots.add(root);
    root.addEventListener(REQ_MARKS_CHANGED, () => syncRequiredLegend(root));
  }
  const group = qa('.req', root)
    .find(m => !m.closest('.req-legend'))
    ?.closest('.grp');
  const anchor = group?.closest('.wcf-group') ?? group;
  const legends = qa('.req-legend', root);
  if (anchor && legends.length === 1 && anchor.nextElementSibling === legends[0]) return;
  for (const old of legends) old.remove();
  if (!anchor) return;
  const legend = document.createElement('p');
  legend.className = 'grp-tip req-legend';
  const mark = document.createElement('span');
  mark.className = 'req';
  mark.setAttribute('aria-hidden', 'true');
  mark.textContent = '*';
  legend.append(mark, ` ${t('common.required')}`);
  anchor.after(legend);
}

/** @param {string} text */
export function announce(text) {
  const region = el('sr-announce');
  if (!region) return;
  region.textContent = '';
  setTimeout(() => {
    region.textContent = text;
  }, 100);
}

/** @param {Element|null} node */
export function fadeOpacity(node) {
  if (!node || typeof node.animate !== 'function') return;
  node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: EASE_IOS });
}

/** @param {Element|null} node */
export function fadeIn(node) {
  if (!node || typeof node.animate !== 'function' || typeof matchMedia !== 'function') return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  node.animate(
    still
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'none' },
        ],
    { duration: 200, easing: EASE_IOS },
  );
}

export const PUSH_MS = 350;

/** @type {{ from: HTMLElement, to: HTMLElement, flipped: boolean, turn: () => void, end: () => void }|null} */
let push = null;

export const settlePush = () => push?.end();

/** @param {HTMLElement|null} from @param {HTMLElement|null} to
    @param {{ back?: boolean, top?: boolean }} [opts] */
export function pushViews(from, to, { back = false, top = false } = {}) {
  const scrolled = scrollY;
  from?.classList.add('d-none');
  to?.classList.remove('d-none');
  if (push && push.from === to && push.to === from) {
    push.turn();
    return;
  }
  push?.end();
  const sec = to?.parentElement;
  const still = typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!from || !to || !sec || typeof to.animate !== 'function' || still) {
    if (top) scrollTo(0, 0);
    fadeIn(to);
    return;
  }
  const dir = pageDir();
  sec.classList.add('is-pushing');
  from.classList.add('push-view', 'push-out');
  to.classList.add('push-view');
  const slot = to.offsetTop;
  if (top) scrollTo(0, 0);
  const lift = slot - scrolled + scrollY;
  from.style.top = `${lift}px`;
  const upper = back ? from : to;
  const lower = back ? to : from;
  upper.classList.add('push-up');
  upper.style.zIndex = '40';
  upper.style.boxShadow = `${-dir * 8}px 0 28px rgba(0,0,0,.25)`;
  const dim = document.createElement('div');
  dim.className = 'push-dim';
  lower.append(dim);
  const timing = /** @type {KeyframeAnimationOptions} */ ({ duration: PUSH_MS, easing: EASE_IOS, fill: 'both' });
  const off = `translateX(${dir * 100}%)`;
  const under = `translateX(${-dir * 30}%)`;
  /** @type {[HTMLElement, 'transform'|'opacity', string, string][]} */
  const parts = back
    ? [
        [upper, 'transform', 'none', off],
        [lower, 'transform', under, 'none'],
        [dim, 'opacity', '1', '0'],
      ]
    : [
        [upper, 'transform', off, 'none'],
        [lower, 'transform', 'none', under],
        [dim, 'opacity', '0', '1'],
      ];
  let anims = parts.map(([node, prop, a, b]) => node.animate([{ [prop]: a }, { [prop]: b }], timing));
  anims[0].onfinish = end;
  from.inert = true;
  const run = { from, to, flipped: false, turn, end };
  push = run;
  function turn() {
    run.flipped = !run.flipped;
    from.inert = !run.flipped;
    to.inert = run.flipped;
    const width = upper.offsetWidth || 1;
    const shifted = Math.abs(new DOMMatrixReadOnly(getComputedStyle(upper).transform).m41) / width;
    const left = back === run.flipped ? shifted : 1 - shifted;
    const now = parts.map(([node, prop]) => getComputedStyle(node)[prop]);
    const old = anims;
    const again = { ...timing, duration: Math.max(1, PUSH_MS * left) };
    anims = parts.map(([node, prop, a, b], i) =>
      node.animate([{ [prop]: now[i] }, { [prop]: run.flipped ? a : b }], again),
    );
    anims[0].onfinish = end;
    for (const a of old) a.cancel();
  }
  function end() {
    if (push !== run) return;
    push = null;
    for (const a of anims) a.cancel();
    dim.remove();
    const kept = run.flipped ? from : to;
    const was = scrollY;
    for (const v of [from, to]) {
      v.inert = false;
      v.classList.remove('push-view', 'push-out', 'push-up');
      v.style.removeProperty('top');
      v.style.removeProperty('z-index');
      v.style.removeProperty('box-shadow');
    }
    sec.classList.remove('is-pushing');
    if (kept === from) scrollTo(0, was + slot - lift);
  }
}

/** @param {ParentNode} root */
export function clearFieldErrors(root) {
  for (const row of qa('.row-invalid', root)) clearFieldError(row);
}

/* Carry `kind`, `code` and `detail`, so callers branch on data, never on
   message text. Dropping a field here fails silently: the advice falls back to
   the kind and the screen says something true but never the specific sentence. */
/** An error carrying the API's structured fields.
    @typedef {Error & { status?: number, kind?: string, code?: string,
                        detail?: Record<string, unknown>, requestId?: string }} ApiError */

/** @param {number} status @param {any} body @returns {ApiError} */
function tagged(status, body) {
  const screen = status === 403 || status === 503 ? blockingScreenFor(body) : null;
  if (screen && !recoveryShown()) showBlockingScreen(screen);
  const e = /** @type {ApiError} */ (new Error((body && body.error) || 'HTTP ' + status));
  e.status = status;
  if (body && typeof body.kind === 'string') e.kind = body.kind;
  if (body && typeof body.code === 'string') e.code = body.code;
  if (body && body.detail && typeof body.detail === 'object') e.detail = body.detail;
  if (body && typeof body.requestId === 'string') e.requestId = body.requestId;
  return e;
}

/** The code and request id a failure carries, for a support request, or ''.
    @param {unknown} e @returns {string} */
export function errorReference(e) {
  const x = /** @type {{ code?: unknown, requestId?: unknown }} */ (e && typeof e === 'object' ? e : {});
  const parts = [];
  if (typeof x.code === 'string' && /^[a-z]+(\.[a-z-]+)?$/.test(x.code)) parts.push(x.code);
  if (typeof x.requestId === 'string' && /^[0-9a-f]{8}$/.test(x.requestId)) parts.push(x.requestId);
  return parts.join(' · ');
}

/** Adds a collapsed Details line with the failure's code and request id.
    @param {HTMLElement | null} st @param {unknown} e */
export function appendReference(st, e) {
  const ref = errorReference(e);
  if (!st || !ref) return;
  const more = document.createElement('details');
  more.className = 'st-ref';
  const summary = document.createElement('summary');
  summary.textContent = t('common.details');
  const code = document.createElement('code');
  code.textContent = ref;
  more.append(summary, code);
  st.append(more);
}

/** An error whose message is already a sentence in the reader's language. */
export class ShownError extends Error {}

/** The sentence for a failed action. Never the API's own text: it is English
    written for a log.
    @param {unknown} e @returns {string} */
export function errorText(e) {
  if (e instanceof ShownError) return e.message;
  const { key, vars } = errorAdvice(e);
  if (vars && typeof vars.max === 'number') vars.max = formatNumber(vars.max);
  return t(key, vars);
}

/** For a raw `fetch`. A body that is not JSON is the web server answering on
    its own.

    @param {Response} r @returns {Promise<Error>} */
export async function responseError(r) {
  const text = await r.text().catch(() => '');
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (!body && r.status === 413) return new ShownError(t('toast.imageTooLarge'));
  return tagged(r.status, body);
}

/* Set by the admin entry point, never imported. The sign-in screen imports this
   module, so importing it back is a cycle. */
/** @type {(() => Promise<boolean>) | null} */
let _reauth = null;

/** @param {() => Promise<boolean>} fn */
export function setReauthHandler(fn) {
  _reauth = fn;
}

/* One sign-in however many requests fail at once. */
/** @type {Promise<boolean> | null} */
let _signingIn = null;
function reauthenticate() {
  if (!_reauth) return Promise.resolve(false);
  if (!_signingIn) {
    _signingIn = Promise.resolve(_reauth()).finally(() => {
      _signingIn = null;
    });
  }
  return _signingIn;
}

/* Retried once only. A second 401 after a successful sign-in is the server
   refusing the request itself. */
export const apiGet = async (p, recover = true) => {
  const r = await fetch(API + p, { cache: 'no-store' });
  if (recover && recoversSession(p, r.status) && (await reauthenticate())) return apiGet(p, false);
  if (!r.ok) {
    const d = r.status === 401 ? null : await r.json().catch(() => null);
    throw tagged(r.status, d || (r.status === 401 ? { error: 'Unauthorised', kind: 'auth' } : null));
  }
  return r.json();
};
export const apiPost = async (p, b, recover = true) => {
  const r = await fetch(API + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
  });
  if (recover && recoversSession(p, r.status) && (await reauthenticate())) return apiPost(p, b, false);
  if (!r.ok) {
    const d = await r.json().catch(() => null);
    throw tagged(r.status, d || (r.status === 401 ? { error: 'Unauthorised', kind: 'auth' } : null));
  }
  const body = await r.json();
  /* Every config write goes through here, and a withheld credential has to be
     said out loud. */
  const withheld = withheldText(body);
  if (withheld) toast(withheld, 'warn');
  return body;
};

/** Posts a file. A file over `maxBytes` is refused before it is sent.
    @param {string} p @param {FormData} form @param {File} file @param {number} maxBytes
    @param {boolean} [recover] */
export const apiUpload = async (p, form, file, maxBytes, recover = true) => {
  if (file.size > maxBytes) throw tagged(413, { kind: 'invalid', code: 'invalid.too-large' });
  const r = await fetch(API + p, { method: 'POST', body: form });
  if (recover && recoversSession(p, r.status) && (await reauthenticate()))
    return apiUpload(p, form, file, maxBytes, false);
  if (!r.ok) throw await responseError(r);
  return r.json();
};

/** @param {unknown} list @returns {string[]} */
const labelsIn = list =>
  (Array.isArray(list) ? list : [])
    .map(w => w.label)
    .filter(Boolean)
    .map(isolate);

/** @param {any} body a config write's reply
    @returns {string} the notice naming the credentials it withheld, or '' */
export function withheldText(body) {
  const names = labelsIn(body?.withheld);
  return names.length ? t('toast.secretsWithheld', { items: formatList(names) }) : '';
}

/** @param {any} body a restore's reply
    @returns {string} the notice naming the credentials the backup did not hold, or '' */
export function missingText(body) {
  const names = labelsIn(body?.missing);
  return names.length ? t('toast.secretsMissing', { items: formatList(names) }) : '';
}

/* A native `disabled` control is skipped by screen readers. aria-disabled keeps
   it announced but carries no behaviour, so activation is blocked here. */
export function setTogDisabled(input, disabled, describedById) {
  if (!input) return;
  input.setAttribute('aria-disabled', disabled ? 'true' : 'false');
  input.closest('.tog')?.classList.toggle('tog-disabled', disabled);
  if (describedById) {
    if (disabled) addDescribedBy(input, describedById);
    else removeDescribedBy(input, describedById);
  }
  if (input.dataset.togGuard) return;
  input.dataset.togGuard = '1';
  const blocked = () => input.getAttribute('aria-disabled') === 'true';
  input.addEventListener('click', e => {
    if (blocked()) e.preventDefault();
  });
  input.addEventListener('keydown', e => {
    if (blocked() && (e.key === ' ' || e.key === 'Enter')) e.preventDefault();
  });
}

/** Opens or closes a `.reveal` wrapper.

    @param {Element|null} node @param {boolean} open
    @param {boolean} [now] Skip the animation, for state restored from the
      server rather than chosen by the user.
    @returns {void} */
export function reveal(node, open, now = false) {
  if (!node) return;
  const box = /** @type {HTMLElement} */ (node);
  if (box.classList.contains('open') === open) return;
  /* The clip is only for the animation. Left on it cuts off any menu opened
     from a revealed row. */
  box.classList.remove('reveal-done');
  clearTimeout(Number(box.dataset.revealTimer || 0));
  if (open) {
    const settle = () => box.classList.add('reveal-done');
    if (now) settle();
    else box.dataset.revealTimer = String(setTimeout(settle, 400));
  }
  if (now) {
    box.classList.add('reveal-now');
    box.classList.toggle('open', open);
    /* Read back, or both class changes land in one recalculation and it
       animates anyway. */
    void box.offsetHeight;
    box.classList.remove('reveal-now');
    return;
  }
  box.classList.toggle('open', open);
}

/** Replaces a container's content and animates its height from the old to the
    new one.

    @param {Element|null} node The box whose height is animated.
    @param {() => void} apply Renders the new content, synchronously.
    @returns {void} */
export function swapContent(node, apply) {
  if (!node) {
    apply();
    return;
  }
  const box = /** @type {HTMLElement} */ (node);
  const from = box.getBoundingClientRect().height;
  /* Abandon a running swap, or its cleanup lands mid-way and pins a height. */
  box.classList.remove('swapping');
  box.style.height = '';
  box.style.overflow = '';
  box.style.transition = '';
  apply();
  const to = box.getBoundingClientRect().height;
  if (!(from > 0) || Math.abs(to - from) < 1) return;
  box.classList.add('swapping');
  /* Inline, not a class. A disclosure's own rule is more specific and would
     replace this transition with its own. */
  box.style.overflow = 'hidden';
  box.style.transition = 'height var(--t-reveal) var(--ease-reveal)';
  box.style.height = `${from}px`;
  void box.offsetHeight;
  box.style.height = `${to}px`;
  let timer = 0;
  const end = e => {
    if (e && (e.target !== box || e.propertyName !== 'height')) return;
    clearTimeout(timer);
    box.removeEventListener('transitionend', end);
    box.classList.remove('swapping');
    box.style.height = '';
    box.style.overflow = '';
    box.style.transition = '';
  };
  box.addEventListener('transitionend', end);
  /* transitionend never fires if the transition is dropped, and the height
     would stay pinned for the session. */
  timer = setTimeout(end, 600);
}

export const PE_SVG = iconSvg('edit', 17);

/* `root` lets a caller wire a subtree that is not in the document yet. */
/** A function placeholder is resolved on use, not at wiring time: this runs
    before the catalog is fetched, so a translated one has to be read later.
    @param {string} rowId @param {string} inputId
    @param {{ type?: string, placeholder?: string | (() => string),
              onCommit?: (value: string) => void, onCancel?: (value: string) => void, root?: ParentNode,
              plain?: boolean, fill?: boolean, render?: (valEl: Element, value: string) => void,
              empty?: () => string }} [opts] */
export function initInlineEdit(
  rowId,
  inputId,
  { type = 'text', placeholder = '', onCommit, onCancel, root = document, plain = false, fill, render, empty } = {},
) {
  const byId = id => (root === document ? el(id) : root.querySelector('#' + CSS.escape(id)));
  const row = /** @type {HTMLElement} */ (byId(rowId));
  const inp = /** @type {HTMLInputElement} */ (byId(inputId));
  if (!row || !inp) return;
  wireInlineEdit(row, inp, { type, placeholder, onCommit, onCancel, plain, fill, render, empty });
}

/** Name a row's pencil after its label. Call again once the catalog loads.
    @param {Element} row */
export function nameEditPen(row) {
  const labelEl = q('.rl', row);
  const pen = q('.pe', row);
  if (labelEl && pen) pen.setAttribute('aria-label', t('common.editNamed', { name: spokenText(labelEl).trim() }));
}

/** @param {Node} node @returns {string} the text without its aria-hidden parts */
function spokenText(node) {
  if (node.nodeType === 3) return node.textContent || '';
  if (node.nodeType !== 1 || /** @type {Element} */ (node).getAttribute('aria-hidden') === 'true') return '';
  return [...node.childNodes].map(spokenText).join('');
}

/** The same row behaviour for elements a caller already holds. `row` needs an id.
    `fill: false` keeps the input's own value on open. `render` replaces how the
    committed value is shown. `plain` is for an address, host, username or key:
    no capitals, correction or spelling marks. `placeholder` shows only in the
    open field. `empty` is what an empty row shows, common.notSet by default.
    Escape restores the value from before the edit and runs `onCancel` with it.
    @param {HTMLElement} row @param {HTMLInputElement} inp
    @param {{ type?: string, placeholder?: string | (() => string), onCommit?: (value: string) => void,
              onCancel?: (value: string) => void, fill?: boolean,
              render?: (valEl: Element, value: string) => void, plain?: boolean, empty?: () => string }} [opts] */
export function wireInlineEdit(
  row,
  inp,
  {
    type = 'text',
    placeholder = '',
    onCommit,
    onCancel,
    fill = true,
    render,
    plain = false,
    empty = () => t('common.notSet'),
  } = {},
) {
  const ph = () => (typeof placeholder === 'function' ? placeholder() : placeholder);
  const valEl = q('.rv', row);
  const pen = q('.pe', row);
  if (!valEl || !pen) return;
  if (!render && valEl.classList.contains('is-ph') && !valEl.hasAttribute('data-i18n')) valEl.textContent = empty();

  inp.type = type;
  inp.placeholder = ph();
  inp.className = 'row-inp';
  inp.setAttribute('enterkeyhint', 'done');
  inp.dir = userDir(plain);
  const syncDir = () => {
    valEl.dir = userDir(plain && !valEl.classList.contains('is-ph'));
  };
  syncDir();
  inp.style.display = '';
  inp.style.cssText = '';
  if (plain) plainInput(inp);
  /* The row's own label carries the translation. A placeholder is a hint, not a
     name, and several readers drop it once the field holds a value. */
  const labelEl = q('.rl', row);
  if (labelEl) {
    if (!labelEl.id) labelEl.id = `${row.id}-rl`;
    inp.setAttribute('aria-labelledby', labelEl.id);
    nameEditPen(row);
  }
  row.insertBefore(inp, pen);

  let before = '';
  function open() {
    if (row.classList.contains('editing')) return;
    row.classList.add('editing');
    inp.placeholder = ph();
    if (fill) inp.value = valEl.classList.contains('is-ph') ? '' : valEl.textContent;
    before = inp.value;
    inp.focus();
    inp.select?.();
  }
  function commit() {
    if (!row.classList.contains('editing')) return;
    row.classList.remove('editing');
    const v = inp.value.trim();
    if (render) render(valEl, v);
    else if (v) {
      valEl.textContent = v;
      valEl.classList.remove('is-ph');
    } else {
      valEl.textContent = empty();
      valEl.classList.add('is-ph');
    }
    syncDir();
    onCommit?.(v);
  }

  function cancel() {
    if (!row.classList.contains('editing')) return;
    row.classList.remove('editing');
    if (inp.value !== before) {
      inp.value = before;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
    onCancel?.(before);
  }

  pen.addEventListener('click', open);
  valEl.addEventListener('click', open);
  row.addEventListener(
    'focusout',
    /** @param {FocusEvent} e */ e => {
      const to = /** @type {Node|null} */ (e.relatedTarget);
      if (!to || !row.contains(to)) commit();
    },
  );
  row.addEventListener(
    'keydown',
    /** @param {KeyboardEvent} e */ e => {
      if (!row.classList.contains('editing')) return;
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter' && e.target === inp) {
        e.preventDefault();
        commit();
        pen.focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
        pen.focus();
      }
    },
  );
}

/* The listbox interaction WAI-ARIA expects for a `.row-dd` checklist. The
   caller owns the markup and what a toggle means. */
export function paintIcon(host, rawIcon, fallbackText = '?', imgCss = '') {
  const letter = () => {
    host.textContent = fallbackText;
  };
  const candidates = rawIcon ? iconChain(rawIcon) : [];
  if (!candidates.length) return letter();
  const img = document.createElement('img');
  img.alt = '';
  if (imgCss) img.style.cssText = imgCss;
  let at = 0;
  img.onerror = () => {
    at++;
    if (at < candidates.length) img.src = candidates[at];
    else {
      img.remove();
      letter();
    }
  };
  img.src = candidates[0];
  host.appendChild(img);
}
