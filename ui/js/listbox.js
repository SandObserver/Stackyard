// @ts-check
/* The picker for every list in the admin.

   Keep the list on <body>. Inside its row the settings panel clips it.

   Do not use popover. The top layer makes iOS collapse its browser toolbar,
   which exposes a strip of page canvas and misplaces the menu. */

import { nextActiveIndex, singleChoice } from '/js/admin-logic.js?v=09756602';
import { fluidHoverClear, fluidHoverKb } from '/js/fluid-hover.js?v=69494d88';
import { formatList } from '/js/format-number.js?v=66b1a56b';
import { html, raw, setHtml } from '/js/html.js?v=48f9dc21';
import { t } from '/js/i18n.js?v=6224d6b3';
import { pageDir, qa } from '/js/utils.js?v=0382af3e';
import { EASE_IOS } from '/js/motion-curve.js?v=d3ff7fc5';
import { iconSvg } from '/js/icon-set.js?v=ce956ad9';
import { growMenu } from '/js/glass-menu.js?v=6e041aff';

const CHEV = iconSvg('chevrons', 22, 'solid', 'dd-chev');
const BACK = iconSvg('back', 18, 'solid');

const PUSH_MS = 350;

/** A list that takes several choices opens as its own screen on a phone. */
const phoneScreen = () => document.documentElement.classList?.contains('is-mobile') === true;

/** Push the screen in from the trailing edge, or back out to it. A fade under
    reduced motion. @param {HTMLElement} node @param {boolean} out */
function slide(node, out) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const off = still ? { opacity: 0 } : { transform: `translateX(${pageDir() * 100}%)` };
  const on = still ? { opacity: 1 } : { transform: 'none' };
  return node.animate(out ? [on, off] : [off, on], {
    duration: still ? 180 : PUSH_MS,
    easing: EASE_IOS,
    fill: 'forwards',
  });
}

const TYPEAHEAD_MS = 800;

let seq = 0;

/* The lists live on <body> while their rows do not, and the admin rebuilds a
   form by replacing its children. Without this every rebuild strands one list
   per picker on the page for the rest of the session. */
const mounted = new Set();
function pruneDetached() {
  for (const m of mounted) {
    /* `placed` is set a microtask after creation, by which time the caller has
       attached the row. Before that the entry is new, not abandoned. */
    if (!m.placed || m.dd.isConnected) continue;
    m.list.remove();
    mounted.delete(m);
  }
}

const FOCUSABLE = 'a[href],button,input,select,textarea,[tabindex]';

/** The list is last on <body>, so the browser's own Tab would leave the form.

    @param {HTMLElement} from @param {1|-1} step */
function focusBeside(from, step) {
  const all = qa(FOCUSABLE, document).filter(
    n =>
      n === from ||
      (n.tabIndex >= 0 &&
        !(/** @type {any} */ (n).disabled) &&
        n.getClientRects().length &&
        !n.closest('.row-dd-list')),
  );
  const next = all[all.indexOf(from) + step];
  (next || from).focus();
}

/** An entry with `group` and no `value` is a heading. The keyboard skips it.

    @typedef {{ value?: string, label?: string, group?: string, lang?: string }} ListboxOption */

/** How long after a touch the browser's own click for it can still arrive. */
const CLICK_WINDOW_MS = 400;

/** Drops the browser's click for a touch already acted on. Only a click inside
    `area` is that click; a tap elsewhere is a new press.
    @param {DOMRect} area */
export function dropNextClick(area) {
  const until = performance.now() + CLICK_WINDOW_MS;
  const stop = () => document.removeEventListener('click', block, true);
  const block = (/** @type {MouseEvent} */ e) => {
    if (e.detail === 0 || e.timeStamp > until) return stop();
    const inside =
      e.clientX >= area.left && e.clientX <= area.right && e.clientY >= area.top && e.clientY <= area.bottom;
    if (!inside) return;
    stop();
    e.preventDefault();
    e.stopPropagation();
  };
  document.addEventListener('click', block, true);
  setTimeout(stop, CLICK_WINDOW_MS);
}

/** How long the rest of a double-click can follow a pick. */
const MULTI_CLICK_MS = 1000;

const MULTI_CLICK_EVENTS = ['mousedown', 'mouseup', 'click', 'dblclick'];

/** Drops the second press of a double-click on an option. The list has closed
    by then, so that press would act on whatever lies under it. */
export function dropMultiClick() {
  const stop = () => {
    clearTimeout(timer);
    for (const type of MULTI_CLICK_EVENTS) window.removeEventListener(type, block, true);
  };
  const block = (/** @type {MouseEvent} */ e) => {
    if (e.detail < 2) return stop();
    e.preventDefault();
    e.stopPropagation();
  };
  for (const type of MULTI_CLICK_EVENTS) window.addEventListener(type, block, true);
  const timer = setTimeout(stop, MULTI_CLICK_MS);
}

/** @param {string} nameId @param {string} valueId
    @returns {{ el: HTMLElement, button: HTMLButtonElement, text: HTMLElement }} */
export function pickerButton(nameId, valueId) {
  const el = document.createElement('div');
  el.className = 'row-dd';
  setHtml(
    el,
    html`<button class="row-dd-btn" type="button" aria-labelledby="${nameId} ${valueId}"><span class="row-dd-text" id="${valueId}"></span>${raw(CHEV)}</button>`,
  );
  const button = /** @type {HTMLButtonElement} */ (el.querySelector('.row-dd-btn'));
  const text = /** @type {HTMLElement} */ (el.querySelector('.row-dd-text'));
  return { el, button, text };
}

/** The close of the list that is open, so opening another closes it.
    @type {((instant: boolean) => void) | null} */
let closeOpen = null;

/** Builds a picker and returns it with its own small API.

    @param {{ options?: ListboxOption[], value?: string|string[],
              multiple?: boolean, label: string, placeholder?: string,
              summary?: (selected: ListboxOption[]) => string,
              onChange?: (value: any) => void, emptyText?: string,
              id?: string, beforeOpen?: () => Promise<boolean> }} opts
    @returns {{ el: HTMLElement, button: HTMLElement, list: HTMLElement,
                getValue: () => any, setValue: (v: any) => void,
                setOptions: (o: ListboxOption[], v?: any) => void,
                setLabel: (l: string) => void,
                open: () => Promise<void>,
                close: () => void }} */
export function createListbox(
  {
    options = [],
    value,
    multiple = false,
    label,
    placeholder = '',
    summary,
    onChange,
    emptyText = '',
    id = '',
    beforeOpen,
  } = /** @type {any} */ ({}),
) {
  let opts = options.slice();
  /** @param {unknown} v */
  const choose = v => (multiple ? new Set((Array.isArray(v) ? v : []).map(String)) : new Set(singleChoice(v, opts)));
  let chosen = choose(value);

  /* The list is not a descendant of its button, so the two are tied by id. */
  const listId = id ? `${id}-list` : `lb-${++seq}`;
  const dd = document.createElement('div');
  dd.className = 'row-dd';
  setHtml(
    dd,
    html`<button class="row-dd-btn"${raw(id ? ` id="${id}-btn"` : '')} type="button" aria-haspopup="listbox" aria-expanded="false" aria-controls="${listId}" aria-labelledby="${listId}-name ${listId}-value"><span class="visually-hidden" id="${listId}-name">${label}</span><span class="row-dd-text" id="${listId}-value"></span>${raw(CHEV)}</button>
      <ul class="row-dd-list${multiple ? ' checklist' : ''}" id="${listId}" role="listbox" aria-label="${label}"${raw(multiple ? ' aria-multiselectable="true"' : '')}></ul>`,
  );
  const btn = /** @type {HTMLElement} */ (dd.querySelector('.row-dd-btn'));
  const text = /** @type {HTMLElement} */ (dd.querySelector('.row-dd-text'));
  const name = /** @type {HTMLElement} */ (dd.querySelector('.visually-hidden'));
  const list = /** @type {HTMLElement} */ (dd.querySelector('.row-dd-list'));
  pruneDetached();
  list.remove();
  list.hidden = true;
  document.body.appendChild(list);
  const entry = { dd, list, placed: false };
  mounted.add(entry);
  queueMicrotask(() => {
    entry.placed = true;
  });

  const selected = () => opts.filter(o => o.group == null && chosen.has(String(o.value)));
  const items = () => qa('li[role="option"]', list);

  function paintButton() {
    const sel = selected();
    if (summary) text.textContent = summary(sel);
    else if (!sel.length) text.textContent = placeholder;
    else
      text.textContent = formatList(
        sel.map(o => o.label),
        'plain',
      );
    text.classList.toggle('is-ph', !sel.length && !summary);
    const lang = !summary && sel.length === 1 ? sel[0].lang : '';
    if (lang) text.lang = lang;
    else text.removeAttribute('lang');
  }

  function paintList() {
    if (!opts.length && emptyText) {
      setHtml(list, html`<li class="row-dd-empty">${emptyText}</li>`);
      return;
    }
    setHtml(
      list,
      html`${opts.map(o =>
        o.group != null
          ? html`<li class="row-dd-group" role="presentation">${o.group}</li>`
          : html`<li role="option" data-val="${o.value}" aria-selected="${String(chosen.has(String(o.value)))}">${o.label}</li>`,
      )}`,
    );
    items().forEach(li => {
      li.tabIndex = -1;
      const o = opts.find(x => x.group == null && String(x.value) === li.dataset.val);
      if (o && o.lang) li.lang = o.lang;
    });
  }

  function paint() {
    paintList();
    paintButton();
  }

  let active = -1;
  let open_ = false;
  /* Scoped to the open state. A listener that outlives the list holds the
     detached row it closes over, and the admin rewires on every render. */
  let outside = null;

  function place() {
    const r = btn.getBoundingClientRect();
    const pr = { width: list.offsetWidth, height: list.offsetHeight };
    /* Not the layout viewport. iOS grows the visible area past it. */
    const vh = visualViewport?.height ?? window.innerHeight;
    const vw = visualViewport?.width ?? window.innerWidth;
    const gap = 4;
    const cs = globalThis.getComputedStyle?.(document.documentElement);
    /** @param {string} side */
    const edge = side => Math.max(8, parseFloat(cs?.getPropertyValue(`--safe-${side}`) ?? '') || 0);
    let top = r.bottom + gap;
    if (top + pr.height > vh - edge('bottom')) {
      top = Math.max(edge('top'), r.top - gap - pr.height);
    }
    const rtl = (document.documentElement.getAttribute('dir') || 'ltr') === 'rtl';
    let left = rtl ? r.left : r.right - pr.width;
    left = Math.min(Math.max(edge('left'), left), vw - pr.width - edge('right'));
    list.style.top = `${Math.round(top)}px`;
    list.style.left = `${Math.round(left)}px`;
    list.style.touchAction = list.scrollHeight > list.clientHeight + 1 ? '' : 'none';
    return { left: Math.round(left), top: Math.round(top), width: pr.width, height: pr.height };
  }

  const setActive = i => {
    const o = items();
    if (!o.length || i == null) return;
    active = i;
    o.forEach((li, n) => {
      li.tabIndex = n === active ? 0 : -1;
      li.classList.toggle('kb-active', n === active);
    });
    o[active].focus();
    fluidHoverKb(o[active]);
  };

  /** @type {(() => void) | null} */
  let endGrow = null;

  /** @param {{ animate?: boolean }} [o] */
  const open = ({ animate = false } = {}) => {
    if (open_) return;
    if (multiple && phoneScreen()) {
      openScreen();
      return;
    }
    closeOpen?.(!animate);
    closeOpen = instant => close({ instant });
    endGrow?.();
    const leaving = list.classList.contains('dd-out');
    list.classList.remove('dd-out', 'dd-grow');
    list.hidden = false;
    open_ = true;
    btn.setAttribute('aria-expanded', 'true');
    const at = place();
    outside = new AbortController();
    /* The visible area resizes a frame after the menu opens. */
    visualViewport?.addEventListener('resize', place, { signal: outside.signal });
    visualViewport?.addEventListener('scroll', place, { signal: outside.signal });
    /* A scroll event lands a frame late. Close only when the button moved. */
    const from = btn.getBoundingClientRect();
    document.addEventListener(
      'scroll',
      e => {
        if (list.contains(/** @type {Node} */ (e.target))) return;
        const r = btn.getBoundingClientRect();
        if (Math.abs(r.top - from.top) > 1 || Math.abs(r.left - from.left) > 1) close();
      },
      { capture: true, signal: outside.signal },
    );
    document.addEventListener(
      'click',
      e => {
        /* Read the path, not the target. A pick redraws the list and detaches the target. */
        const path = e.composedPath();
        if (!path.includes(dd) && !path.includes(list)) close();
      },
      { signal: outside.signal },
    );
    const o = items();
    const first = o.findIndex(li => li.getAttribute('aria-selected') === 'true');
    setActive(Math.max(first, 0));
    const stop = animate && !leaving ? growMenu(list, btn, at) : null;
    if (stop) {
      endGrow = () => {
        endGrow = null;
        stop();
      };
    } else if (animate && !leaving) {
      list.classList.add('dd-pre');
      void list.offsetWidth;
      list.classList.replace('dd-pre', 'dd-grow');
      let timer = 0;
      const grown = e => {
        if (e && e.target !== list) return;
        clearTimeout(timer);
        list.removeEventListener('transitionend', grown);
        list.classList.remove('dd-grow');
        endGrow = null;
      };
      list.addEventListener('transitionend', grown);
      timer = setTimeout(grown, 260);
      endGrow = grown;
    }
  };

  /** @type {HTMLElement|null} */
  let screen = null;
  /** @type {Element[]} */
  let inerted = [];

  function openScreen() {
    closeOpen?.(true);
    closeOpen = instant => close({ instant });
    open_ = true;
    btn.setAttribute('aria-expanded', 'true');
    const from = btn
      .closest('#dash-edit-view, [data-gen-view], .sec')
      ?.querySelector('.sec-title')
      ?.textContent?.trim();
    screen = document.createElement('div');
    screen.className = 'ck-view';
    screen.setAttribute('role', 'dialog');
    screen.setAttribute('aria-modal', 'true');
    screen.setAttribute('aria-labelledby', `${listId}-title`);
    setHtml(
      screen,
      html`<div class="ck-hdr"><button class="ev-back" type="button" aria-label="${from ? t('nav.backToNamed', { name: from }) : label}">${raw(BACK)}</button></div><h1 class="sec-title" id="${listId}-title">${label}</h1>`,
    );
    list.classList.remove('dd-pre', 'dd-grow', 'dd-out');
    list.style.top = '';
    list.style.left = '';
    list.style.touchAction = '';
    list.hidden = false;
    screen.append(list);
    inerted = [...document.body.children].filter(n => !n.hasAttribute('inert'));
    for (const n of inerted) n.setAttribute('inert', '');
    document.body.append(screen);
    slide(screen, false);
    /** @type {HTMLElement} */ (screen.querySelector('.ev-back')).onclick = () => close({ focusBtn: true });
    screen.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close({ focusBtn: true });
    });
    focusRow(
      Math.max(
        items().findIndex(li => li.getAttribute('aria-selected') === 'true'),
        0,
      ),
    );
  }

  /** @param {number} i */
  function focusRow(i) {
    const o = items();
    active = i;
    o.forEach((li, n) => {
      li.tabIndex = n === i ? 0 : -1;
    });
    o[i]?.focus({ preventScroll: true });
  }

  /** @param {boolean} instant */
  function closeScreen(instant) {
    const node = screen;
    if (!node) return;
    screen = null;
    for (const n of inerted) n.removeAttribute('inert');
    inerted = [];
    const done = () => {
      clearTimeout(timer);
      if (list.parentNode === node) {
        list.hidden = true;
        document.body.appendChild(list);
      }
      node.remove();
    };
    let timer = 0;
    if (instant) {
      done();
      return;
    }
    node.style.pointerEvents = 'none';
    slide(node, true).onfinish = done;
    /* finish never fires if the animation is dropped. */
    timer = setTimeout(done, PUSH_MS + 100);
  }

  const close = ({ focusBtn = false, instant = false } = {}) => {
    if (open_) closeOpen = null;
    if (screen) {
      open_ = false;
      btn.setAttribute('aria-expanded', 'false');
      items().forEach(li => li.classList.remove('kb-active'));
      closeScreen(instant);
      if (focusBtn) btn.focus();
      return;
    }
    outside?.abort();
    outside = null;
    open_ = false;
    leave(list, instant);
    btn.setAttribute('aria-expanded', 'false');
    items().forEach(li => li.classList.remove('kb-active'));
    fluidHoverClear(list);
    if (focusBtn) btn.focus();
  };

  /** @param {HTMLElement} node @param {boolean} instant */
  function leave(node, instant) {
    if (instant || node.hidden || !node.isConnected) {
      node.hidden = true;
      node.classList.remove('dd-out', 'dd-grow');
      return;
    }
    endGrow?.();
    const r = btn.getBoundingClientRect();
    const L = node.getBoundingClientRect();
    const rtl = getComputedStyle(node).direction === 'rtl';
    node.style.transformOrigin = `${rtl ? 0 : L.width}px ${L.top < r.top ? L.height : 0}px`;
    node.classList.add('dd-out');
    let timer = 0;
    const hide = e => {
      if (e && (e.target !== node || (e.propertyName !== 'transform' && e.propertyName !== 'opacity'))) return;
      clearTimeout(timer);
      node.removeEventListener('transitionend', hide);
      if (open_) return;
      node.hidden = true;
      node.classList.remove('dd-out', 'dd-grow');
      node.style.transformOrigin = '';
    };
    node.addEventListener('transitionend', hide);
    /* transitionend never fires if the transition is dropped. */
    timer = setTimeout(() => hide(), 250);
  }

  function commit(li, instant = false) {
    const val = li.dataset.val;
    if (val == null) return;
    if (multiple) {
      if (chosen.has(val)) chosen.delete(val);
      else chosen.add(val);
      const tapped = screen && !instant;
      const keep = tapped ? items().indexOf(li) : active;
      paint();
      if (tapped) focusRow(keep);
      else setActive(keep);
    } else {
      const same = chosen.size === 1 && chosen.has(val);
      chosen = new Set([val]);
      paint();
      close({ focusBtn: true, instant });
      if (same) return;
    }
    onChange?.(getValue());
    if (!btn.isConnected && btn.id) document.getElementById(btn.id)?.focus();
  }

  let typed = '';
  let typedAt = 0;
  function typeahead(key) {
    const now = Date.now();
    typed = now - typedAt > TYPEAHEAD_MS ? key : typed + key;
    typedAt = now;
    const o = items();
    const from = typed.length === 1 ? active + 1 : active;
    for (let n = 0; n < o.length; n++) {
      const i = (from + n + o.length) % o.length;
      if ((o[i].textContent || '').trim().toLowerCase().startsWith(typed.toLowerCase())) {
        setActive(i);
        return true;
      }
    }
    return false;
  }

  let loading = false;
  /** Opens once `beforeOpen` allows it. @param {{ animate?: boolean }} [o] */
  async function request(o) {
    if (!beforeOpen) return open(o);
    if (loading) return;
    loading = true;
    btn.setAttribute('aria-busy', 'true');
    let go = false;
    try {
      go = await beforeOpen();
    } finally {
      loading = false;
      btn.removeAttribute('aria-busy');
    }
    if (go && btn.isConnected) open(o);
  }

  btn.addEventListener('click', e => {
    e.stopPropagation();
    if (open_) close({ instant: e.detail === 0 });
    else request({ animate: e.detail > 0 });
  });
  btn.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      if (!open_) {
        e.preventDefault();
        request();
      }
    }
  });
  let slideId = null;
  const optionAt = e => {
    const li = document.elementFromPoint(e.clientX, e.clientY)?.closest('li[role="option"]');
    return li && list.contains(li) ? /** @type {HTMLElement} */ (li) : null;
  };
  const mark = li => {
    for (const o of items()) o.classList.toggle('kb-active', o === li);
  };
  list.addEventListener('pointerdown', e => {
    if (screen || e.pointerType === 'mouse' || list.scrollHeight > list.clientHeight + 1) return;
    const li = optionAt(e);
    if (!li) return;
    slideId = e.pointerId;
    list.setPointerCapture(e.pointerId);
    mark(li);
  });
  list.addEventListener('pointermove', e => {
    if (e.pointerId === slideId) mark(optionAt(e));
  });
  list.addEventListener('pointerup', e => {
    if (e.pointerId !== slideId) return;
    slideId = null;
    const li = optionAt(e);
    if (!li) {
      mark(items()[active] ?? null);
      return;
    }
    dropNextClick(list.getBoundingClientRect());
    commit(li);
  });
  list.addEventListener('pointercancel', () => {
    slideId = null;
    mark(items()[active] ?? null);
  });
  list.addEventListener('click', e => {
    const li = /** @type {HTMLElement} */ (e.target).closest('li[role="option"]');
    if (!li) return;
    if (!multiple && e.detail > 0) dropMultiClick();
    commit(/** @type {HTMLElement} */ (li));
  });
  list.addEventListener('keydown', e => {
    const o = items();
    if (!o.length) return;
    const moved = nextActiveIndex(e.key, active, o.length);
    if (moved != null) {
      e.preventDefault();
      setActive(moved);
      return;
    }
    switch (e.key) {
      case ' ':
      case 'Enter':
        e.preventDefault();
        if (o[active]) commit(o[active], true);
        break;
      case 'Escape':
        e.preventDefault();
        close({ focusBtn: true, instant: true });
        break;
      case 'Tab':
        e.preventDefault();
        close({ instant: true });
        focusBeside(btn, e.shiftKey ? -1 : 1);
        break;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && typeahead(e.key)) e.preventDefault();
        break;
    }
  });

  const getValue = () =>
    multiple
      ? opts
          .filter(o => o.group == null)
          .map(o => String(o.value))
          .filter(v => chosen.has(v))
      : [...chosen][0];

  paint();

  return {
    el: dd,
    button: btn,
    list,
    getValue,
    setValue(v) {
      chosen = choose(v);
      paint();
    },
    setOptions(next, v) {
      opts = (next || []).slice();
      if (v !== undefined) {
        chosen = choose(v);
      } else if (!multiple) {
        /* A refreshed list may no longer carry what was chosen. */
        const still = [...chosen].filter(c => opts.some(o => String(o.value) === c));
        chosen = new Set(still);
      }
      paint();
      if (open_) place();
    },
    setLabel(next) {
      list.setAttribute('aria-label', next);
      name.textContent = next;
    },
    open: async () => {
      if (!open_) await request();
    },
    close: () => close(),
  };
}
