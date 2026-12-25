/* Renders a widget's declared `fields` into a config form and reads the values
   back. Each builder returns { el, get, control, liveValue }. */

import { t } from '/js/i18n.js?v=6224d6b3';
import { html, raw, setHtml } from '/js/html.js?v=48f9dc21';
import {
  addDescribedBy,
  apiPost,
  appendReference,
  fadeIn,
  PE_SVG,
  reveal,
  wireInlineEdit,
} from '/js/admin-shared.js?v=2f56ea8a';
import { iconSvg } from '/js/icon-set.js?v=ce956ad9';
import { createListbox } from '/js/listbox.js?v=9e15a508';
import { renderColorControl } from '/js/admin-color-control.js?v=68209076';
import {
  seedCarried,
  applyOptionSet,
  collectFieldValues,
  requiredFieldMissing,
  groupBounds,
  isPlainField,
} from '/js/admin-logic.js?v=09756602';
import { optionsErrorAdvice, TONE } from '/js/admin-error.js?v=85192c78';
import { qi } from '/js/utils.js?v=0382af3e';
import { formatNumber } from '/js/format-number.js?v=66b1a56b';
import { SAVED_ROW } from '/js/saved-row.js?v=44039df6';
import { visibleFieldFlags } from '/js/widget-types.js?v=8f176790';
import { slideBlock, uniqueId } from '/js/modal.js?v=f36ad622';

const SEARCH_SVG = iconSvg('search', 15);

function _tag(field) {
  return field.optional ? html` <span class="opt-span">(${t('app.optional')})</span>` : '';
}

/** @param {boolean} required */
const _ariaRequired = required => raw(required ? ' aria-required="true"' : '');

/** @param {Element} wrap @param {string} text @param {(Element|null|undefined)[]} controls */
function _hint(wrap, text, controls) {
  const h = document.createElement('p');
  h.className = 'grp-tip in-card';
  h.id = uniqueId('wcf-hint');
  h.textContent = text;
  wrap.appendChild(h);
  for (const c of controls) addDescribedBy(c, h.id);
}

function _ieRow(field, value, inputType) {
  const has = value != null && value !== '';
  const ph = field.placeholder || '';
  const row = document.createElement('div');
  row.className = 'row ie-row';
  row.id = uniqueId('wcf-ie');
  setHtml(
    row,
    html`<span class="rl">${field.label}${_tag(field)}</span><span class="rv${has ? '' : ' is-ph'}">${has ? value : ph}</span><input class="row-inp d-none" type="${inputType}" autocomplete="off"${_ariaRequired(!field.optional)} value="${has ? value : field.default != null ? field.default : ''}"><button class="pe" type="button" aria-label="${t('common.editNamed', { name: field.label })}">${raw(PE_SVG)}</button>`,
  );
  const inp = qi('.row-inp', row);
  if (inputType === 'number') inp.setAttribute('inputmode', 'decimal');
  /** @type {HTMLButtonElement|null} */
  let action = null;
  if (field.opens) {
    action = document.createElement('button');
    action.type = 'button';
    action.className = 'row-btn';
    action.setAttribute('aria-label', t('widgetCfg.search'));
    setHtml(action, raw(SEARCH_SVG));
    row.appendChild(action);
  }
  wireInlineEdit(row, inp, {
    type: inputType,
    placeholder: ph,
    fill: false,
    plain: isPlainField(field),
    onCommit: () => inp.dispatchEvent(new Event('change', { bubbles: true })),
  });
  const get = () => {
    const v = inp.value.trim();
    if (v === '') return null;
    if (inputType === 'number') {
      const n = Number(v);
      return Number.isNaN(n) ? null : [field.key, n];
    }
    return [field.key, v];
  };
  if (field.hint) {
    const w = document.createElement('div');
    w.appendChild(row);
    _hint(w, field.hint, [inp, row.querySelector('.pe')]);
    return { el: w, get, control: inp, liveValue: () => inp.value, action };
  }
  return { el: row, get, control: inp, liveValue: () => inp.value, action };
}

function _secret(field, isSet, typed) {
  const row = document.createElement('div');
  row.className = 'row ie-row';
  row.id = uniqueId('wcf-secret');
  const display = isSet ? t('common.configured') : t('common.notSet');
  const carried = typeof typed === 'string' && typed.trim() !== '';
  setHtml(
    row,
    html`<span class="rl">${field.label}${_tag(field)}</span><span class="rv is-ph">${carried ? t('widgetCfg.newValueSet') : display}</span><input class="row-inp d-none" type="password" data-1p-ignore data-lpignore="true" autocomplete="new-password"${_ariaRequired(!field.optional && !isSet)}><button class="pe" type="button" aria-label="${t('common.editNamed', { name: field.label })}">${raw(PE_SVG)}</button>`,
  );
  const inp = qi('.row-inp', row);
  if (carried) inp.value = typed;
  wireInlineEdit(row, inp, {
    type: 'password',
    placeholder: isSet ? t('widgetCfg.replaceSecret') : field.placeholder || '',
    fill: false,
    render: (valEl, v) => {
      valEl.textContent = v ? t('widgetCfg.newValueSet') : display;
    },
    onCommit: () => inp.dispatchEvent(new Event('change', { bubbles: true })),
  });
  /* Leave a blank secret out. The server then keeps the stored one. */
  const get = () => {
    const v = inp.value.trim();
    return v === '' ? null : [field.key, v];
  };
  const hint = field.hint;
  const api = { get, control: inp, liveValue: () => inp.value, hasStored: () => isSet };
  if (hint) {
    const w = document.createElement('div');
    w.appendChild(row);
    _hint(w, hint, [inp, row.querySelector('.pe')]);
    return { el: w, ...api };
  }
  return { el: row, ...api };
}

function _toggle(field, value) {
  const on = value != null ? !!value : !!field.default;
  const row = document.createElement('div');
  row.className = 'row';
  setHtml(
    row,
    html`<span class="rl">${field.label}</span><label class="tog"><input type="checkbox" role="switch"${on ? ' checked' : ''} aria-label="${field.label}"><div class="tr"></div></label>`,
  );
  const input = row.querySelector('input');
  const get = () => [field.key, input.checked];
  if (field.hint) {
    const w = document.createElement('div');
    w.appendChild(row);
    _hint(w, field.hint, [input]);
    return { el: w, get, control: input, liveValue: () => input.checked };
  }
  return { el: row, get, control: input, liveValue: () => input.checked };
}

/** @returns {Promise<{ options: any[], truncated: boolean }>} */
export async function fetchFieldOptions(field, ctx) {
  const cfg = ctx && ctx.getDraft ? ctx.getDraft() : {};
  const wid = (ctx && ctx.widgetId) || '__preview__';
  const d = await apiPost(`/api/widget-options/${encodeURIComponent(wid)}`, {
    widgetType: ctx && ctx.widgetType,
    endpoint: field.optionsFrom,
    widgetConfig: cfg,
    row: (ctx && ctx.row) || undefined,
  });
  return { options: Array.isArray(d?.options) ? d.options : [], truncated: d?.truncated === true };
}

/** A status line for a picker that loads its options. */
function _loadStatus() {
  const status = document.createElement('span');
  status.className = 'row-status end';
  status.setAttribute('role', 'status');
  return status;
}

/** Loads a picker's options as it opens. The list is asked for again only
    when another field has changed since the last load.
    @param {(options: any[]) => void} apply
    @returns {(status: HTMLElement) => Promise<boolean>} whether to open the list */
function _optionsLoader(field, ctx, apply) {
  const own = [field.key, ...(Array.isArray(field.carries) ? field.carries : [])];
  const draftKey = () => {
    const draft = structuredClone(ctx && ctx.getDraft ? ctx.getDraft() : {});
    const host = ctx && ctx.row ? draft?.[ctx.row.key]?.[ctx.row.index] : draft;
    if (host && typeof host === 'object') for (const k of own) delete host[k];
    return JSON.stringify(draft);
  };
  let loadedFor = '';
  return async status => {
    const key = draftKey();
    if (key === loadedFor) return true;
    status.textContent = t('widgetCfg.fetching');
    status.className = 'row-status end';
    try {
      const got = await fetchFieldOptions(field, ctx);
      apply(got.options);
      const count = got.options.length;
      if (count) loadedFor = key;
      status.textContent = !count
        ? t('widgetCfg.noOptions')
        : got.truncated
          ? t('widgetCfg.loadedSome', { count })
          : '';
      status.className = 'row-status end' + (got.truncated ? ' warn' : '');
      return count > 0;
    } catch (e) {
      const advice = optionsErrorAdvice(e);
      status.textContent = t(advice.key, advice.vars);
      status.className = 'row-status end ' + (advice.tone === TONE.WARN ? 'warn' : 'err');
      appendReference(status, e);
      return false;
    }
  };
}

function _picklist(field, value, ctx, size) {
  const count =
    field.countBySize && size && field.countBySize[size] != null
      ? field.countBySize[size]
      : field.count != null
        ? field.count
        : 1;
  const rowLabel = field.rowLabel || field.label;
  const chosen = Array.isArray(value) ? value.slice(0, count) : [];
  while (chosen.length < count) chosen.push(null);

  const wrap = document.createElement('div');
  wrap.className = 'wcf-group';
  const hdr = document.createElement('h2');
  hdr.className = 'grp-hdr';
  hdr.textContent = field.label;
  wrap.appendChild(hdr);
  const card = document.createElement('div');
  card.className = 'grp';
  wrap.appendChild(card);

  let opts = Array.isArray(field.options) ? field.options.slice() : [];
  const load = field.optionsFrom
    ? _optionsLoader(field, ctx, options => {
        opts = options;
        paint();
      })
    : null;
  const sels = [];
  const shown = cur => {
    const out = opts.map(o => ({ value: String(o.value), label: o.label != null ? String(o.label) : String(o.value) }));
    if (cur && !opts.some(o => String(o.value) === cur)) out.unshift({ value: cur, label: cur });
    out.unshift({ value: '', label: t('widgetCfg.empty') });
    return out;
  };
  for (let i = 0; i < count; i++) {
    const row = document.createElement('div');
    row.className = 'row';
    const name = `${rowLabel} ${formatNumber(i + 1)}`;
    setHtml(row, html`<span class="rl">${name}</span>`);
    const cur = chosen[i] != null ? String(chosen[i]) : '';
    const status = _loadStatus();
    const lb = createListbox({
      label: name,
      options: shown(cur),
      value: cur,
      beforeOpen: load ? () => load(status) : undefined,
    });
    if (load) row.appendChild(status);
    row.appendChild(lb.el);
    card.appendChild(row);
    sels.push(lb);
  }

  function paint() {
    sels.forEach(lb => lb.setOptions(shown(lb.getValue() || ''), lb.getValue() || ''));
  }

  const get = () => [field.key, sels.map(lb => lb.getValue() || null)];
  return { el: wrap, get, control: null, liveValue: () => null };
}

function _select(field, value, ctx, config = {}) {
  const wrap = document.createElement('div');
  const row = document.createElement('div');
  row.className = 'row';
  let opts = Array.isArray(field.options) ? field.options.slice() : [];
  const carryKeys = Array.isArray(field.carries) ? field.carries : [];
  let carried = seedCarried(config, carryKeys);
  let chosen = value != null ? String(value) : field.default != null ? String(field.default) : '';
  setHtml(row, html`<span class="rl">${field.label}${_tag(field)}</span>`);
  /* Keep a stored value the list does not offer, or opening the picker
     discards it. */
  const shown = () => {
    const out = opts.map(o => ({ value: String(o.value), label: o.label != null ? String(o.label) : String(o.value) }));
    if (chosen && !opts.some(o => String(o.value) === chosen)) out.unshift({ value: chosen, label: chosen });
    if (field.optional || !out.length) out.unshift({ value: '', label: t('widgetCfg.none') });
    return out;
  };
  /* A native select lands on its first option when nothing is stored. Fetched
     options arrive after the field is built, so this runs on every paint. */
  const normalise = () => {
    if (!field.optional && !chosen && opts.length) chosen = String(opts[0].value);
  };
  normalise();
  const status = _loadStatus();
  const load = field.optionsFrom
    ? _optionsLoader(field, ctx, options => {
        const before = chosen;
        opts = options;
        chosen = lb.getValue() || chosen;
        paint();
        syncCarried();
        if (chosen !== before) row.dispatchEvent(new Event('change', { bubbles: true }));
      })
    : null;
  const lb = createListbox({
    label: field.label,
    options: shown(),
    value: chosen,
    beforeOpen: load ? () => load(status) : undefined,
    onChange: v => {
      chosen = v == null ? '' : String(v);
      syncCarried();
      row.dispatchEvent(new Event('change', { bubbles: true }));
    },
  });
  if (!field.optional) lb.list.setAttribute('aria-required', 'true');
  if (load) row.appendChild(status);
  row.appendChild(lb.el);
  wrap.appendChild(row);

  const paint = () => {
    normalise();
    lb.setOptions(shown(), chosen);
  };

  function syncCarried() {
    if (!carryKeys.length) return;
    carried = applyOptionSet(
      carried,
      opts.find(x => String(x.value) === chosen),
      carryKeys,
    );
  }

  if (field.hint) _hint(wrap, field.hint, [lb.button]);

  const get = () => [field.key, chosen, carryKeys.length ? carried : null];
  return { el: wrap, get, control: wrap, liveValue: () => chosen, pick: () => lb.open() };
}

function _pills(field, value) {
  const wrap = document.createElement('div');
  const row = document.createElement('div');
  row.className = 'row';
  row.dataset.field = field.key;
  const opts = Array.isArray(field.options) ? field.options : [];
  let sel = value != null ? value : field.default != null ? field.default : opts[0] ? opts[0].value : '';
  const name = uniqueId('wcf-' + field.key);
  setHtml(
    row,
    html`<span class="rl">${field.label}</span><div class="segr" role="group" aria-label="${field.label}">${opts.map(o => html`<label class="segr-opt"><input type="radio" name="${name}" value="${o.value}"${String(o.value) === String(sel) ? ' checked' : ''}><span class="segr-dot"></span><span>${o.label}</span></label>`)}</div>`,
  );
  wrap.appendChild(row);
  const group = row.querySelector('.segr');
  group.querySelectorAll('input').forEach(r =>
    r.addEventListener('change', () => {
      if (r.checked) {
        sel = r.value;
        wrap.dispatchEvent(new Event('change'));
      }
    }),
  );

  /* A segmented control cannot shrink: its labels do not wrap, so it can be
     wider than the screen. When it does not fit it becomes the picker. */
  const label = row.querySelector('.rl');
  const fullWidth = el => {
    const flex = el.style.flex;
    el.style.flex = '0 0 max-content';
    const w = el.getBoundingClientRect().width;
    el.style.flex = flex;
    return w;
  };
  const fits = () => {
    if (!row.clientWidth) return true;
    return group.scrollWidth <= row.clientWidth - fullWidth(label) - 24;
  };
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => {
      if (fits()) return;
      ro.disconnect();
      const box = createListbox({
        label: field.label,
        options: opts.map(o => ({ value: String(o.value), label: String(o.label) })),
        value: sel,
        onChange: v => {
          sel = String(v);
          row.dispatchEvent(new Event('change', { bubbles: true }));
        },
      });
      const hadFocus = group.contains(document.activeElement);
      group.replaceWith(box.el);
      if (hadFocus) box.el.querySelector('button')?.focus();
    });
    ro.observe(row);
  }
  const hintFor = v => opts.find(o => String(o.value) === String(v))?.hint || field.hint || '';
  if (opts.some(o => o.hint) || field.hint) {
    const h = document.createElement('p');
    h.className = 'grp-tip in-card';
    h.id = uniqueId('wcf-hint');
    const paint = () => {
      h.textContent = hintFor(sel);
      h.hidden = !h.textContent;
    };
    paint();
    group.setAttribute('aria-describedby', h.id);
    wrap.addEventListener('change', paint);
    row.addEventListener('change', paint);
    wrap.appendChild(h);
  }
  const get = () => [field.key, sel];
  return { el: wrap, get, control: wrap, liveValue: () => sel };
}

function _multiselect(field, value) {
  const wrap = document.createElement('div');
  const row = document.createElement('div');
  row.className = 'row';
  const opts = Array.isArray(field.options) ? field.options : [];
  let cur = new Set(
    Array.isArray(value) ? value.map(String) : Array.isArray(field.default) ? field.default.map(String) : [],
  );
  /* Reads what it is handed, not `cur`. The button is painted before the
     change is reported back. */
  const summary = sel =>
    sel.length === 0 ? t('widgetCfg.noneSelected') : t('widgetCfg.selectedCount', { count: sel.length });
  setHtml(row, html`<span class="rl">${field.label}</span>`);
  const lb = createListbox({
    label: field.label,
    multiple: true,
    options: opts.map(o => ({ value: String(o.value), label: String(o.label) })),
    value: [...cur],
    summary,
    onChange: v => {
      cur = new Set(v);
      row.dispatchEvent(new Event('change', { bubbles: true }));
    },
  });
  row.appendChild(lb.el);
  wrap.appendChild(row);
  if (field.hint) _hint(wrap, field.hint, [lb.button]);
  const get = () => [field.key, opts.map(o => String(o.value)).filter(v => cur.has(v))];
  return { el: wrap, get, control: wrap, liveValue: () => [...cur] };
}

/* The wrapper gives `showIf` one element to hide. The control appends several
   rows. */
function _color(field, value) {
  const wrap = document.createElement('div');
  const idPrefix = uniqueId('wcf-' + String(field.key).replace(/[^a-zA-Z0-9_-]/g, ''));
  const initial =
    value != null && value !== '' ? String(value) : field.default != null ? String(field.default) : '#0091FF';
  const ctl = renderColorControl(wrap, {
    value: initial,
    idPrefix,
    presets: field.presets,
    label: field.label,
    onChange: () => wrap.dispatchEvent(new Event('change')),
  });
  if (field.hint) {
    const h = document.createElement('p');
    h.className = 'grp-tip in-card';
    h.textContent = field.hint;
    wrap.appendChild(h);
  }
  const get = () => [field.key, ctl.getValue()];
  return { el: wrap, get, control: wrap, liveValue: () => ctl.getValue() };
}

function _visible(b) {
  return b.wrap ? b.wrap.classList.contains('open') : b.el.style.display !== 'none';
}

/** @returns {{ label: string, row: Element }[]} */
function _missingIn(built) {
  const out = [];
  const add = b =>
    out.push({ label: b.field.label, row: b.el.classList.contains('row') ? b.el : b.el.querySelector('.row') || b.el });
  for (const b of built) {
    if (b.field.showIf && !_visible(b)) continue;
    if (b.field.type === 'secret' && !b.field.optional) {
      /* Blank means "keep the stored value". */
      if (!b.get() && !b.hasStored()) add(b);
      continue;
    }
    if (requiredFieldMissing(b.field, b.get())) add(b);
  }
  return out;
}

function _wireShowIf(built) {
  /* Null prototype. A showIf naming "toString" would otherwise resolve to
     Object.prototype.toString and be called as a field reader. */
  const liveByKey = Object.create(null);
  for (const b of built) if (b.liveValue) liveByKey[b.field.key] = b.liveValue;
  const fields = built.map(b => b.field);
  const readValue = key => (liveByKey[key] ? liveByKey[key]() : undefined);
  /* The wrapper takes the row's own place, so a single-row field keeps the
     wrapper that draws its separator. */
  for (const b of built) {
    if (!b.field.showIf || !b.el.parentNode) continue;
    const wrap = document.createElement('div');
    wrap.className = b.el.classList.contains('row') ? 'row-wrap reveal' : 'reveal';
    const inner = document.createElement('div');
    inner.className = 'reveal-in';
    b.el.replaceWith(wrap);
    inner.appendChild(b.el);
    wrap.appendChild(inner);
    b.wrap = wrap;
  }
  /* A card with nothing left in it still draws its border and claims its gap. */
  const cards = [...new Set(built.map(b => b.el.closest('.grp')).filter(Boolean))];
  const cardHasRow = card =>
    [...card.querySelectorAll('.row')].some(r => !r.classList.contains('d-none') && !r.closest('.reveal:not(.open)'));
  const syncCards = () => {
    for (const card of cards) {
      const empty = !cardHasRow(card);
      card.classList.toggle('grp-empty', empty);
      const hdr = card.previousElementSibling;
      if (hdr?.classList.contains('grp-hdr')) hdr.classList.toggle('grp-empty', empty);
    }
  };

  let first = true;
  const apply = () => {
    const shown = visibleFieldFlags(fields, readValue);
    built.forEach((b, i) => {
      if (!b.field.showIf) return;
      if (b.wrap) reveal(b.wrap, shown[i], first);
      else b.el.style.display = shown[i] ? '' : 'none';
    });
    /* Again after the transition: a closing card still holds its rows. */
    syncCards();
    setTimeout(syncCards, 400);
    first = false;
  };
  for (const b of built) {
    if (b.control) b.control.addEventListener('change', apply);
    if (b.control && b.control.tagName === 'INPUT' && (b.control.type === 'text' || b.control.type === 'number'))
      b.control.addEventListener('input', apply);
  }
  apply();
}

function _object(field, value, ctx) {
  const cfg = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const wrap = document.createElement('div');
  const hdr = document.createElement('h2');
  hdr.className = 'grp-hdr';
  hdr.textContent = field.label;
  wrap.appendChild(hdr);
  const card = document.createElement('div');
  card.className = 'grp';
  wrap.appendChild(card);

  const subCtx = {
    widgetId: ctx && ctx.widgetId,
    widgetType: ctx && ctx.widgetType,
    getDraft: () => (ctx && ctx.getDraft ? ctx.getDraft() : {}),
  };
  const built = [];
  for (const sf of Array.isArray(field.fields) ? field.fields : []) {
    if (sf.type === 'group' || sf.type === 'object') continue;
    const b = _buildSimple(sf, cfg, subCtx);
    b.field = sf;
    if (!b.el.classList.contains('row')) b.el.classList.add('row-wrap');
    card.appendChild(b.el);
    built.push(b);
  }
  _wireShowIf(built);
  if (field.hint) {
    const h = document.createElement('p');
    h.className = 'grp-tip';
    h.textContent = field.hint;
    wrap.appendChild(h);
  }

  const get = () => [
    field.key,
    collectFieldValues(built.map(b => ({ field: b.field, visible: _visible(b), kv: b.get() }))),
  ];
  return { el: wrap, get, control: null, liveValue: () => null, missing: () => _missingIn(built) };
}

function _group(field, rows, size, ctx) {
  const { min, max } = groupBounds(field, size);
  const subFields = Array.isArray(field.fields) ? field.fields : [];
  const secretKeys = subFields.filter(sf => sf.type === 'secret').map(sf => sf.key);
  const tracked = secretKeys.length > 0;
  const newRow = () => (tracked ? { [SAVED_ROW]: null } : {});
  let data = Array.isArray(rows)
    ? rows.map((r, i) =>
        tracked ? { ...r, [SAVED_ROW]: r && Object.hasOwn(r, SAVED_ROW) ? r[SAVED_ROW] : i } : { ...r },
      )
    : [];
  while (data.length < min) data.push(newRow());
  if (data.length > max) data.length = max;

  const wrap = document.createElement('div');
  wrap.className = 'wcf-group';
  const rowsHost = document.createElement('div');
  wrap.appendChild(rowsHost);
  const addWrap = document.createElement('div');
  addWrap.className = 'grp';
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'wcf-add-row';
  setHtml(addBtn, html`<span class="rl wcf-add-label">${t('common.addNamed', { name: field.label })}</span>`);
  addWrap.appendChild(addBtn);
  wrap.appendChild(addWrap);
  const fixed = min === max;
  if (fixed) addWrap.style.display = 'none';
  if (field.hint) {
    const h = document.createElement('p');
    h.className = 'grp-tip';
    h.textContent = field.hint;
    wrap.appendChild(h);
  }

  let rowBuilt = [];
  let removing = false;

  function render() {
    rowsHost.replaceChildren();
    rowBuilt = [];
    data.forEach((rowData, idx) => {
      const hdr = document.createElement('div');
      hdr.className = 'grp-hdr grp-hdr-row';
      setHtml(hdr, html`<h2>${field.label} ${formatNumber(idx + 1)}</h2>`);
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'grp-hdr-rm';
      rm.textContent = t('widgetCfg.remove');
      rm.disabled = data.length <= min;
      if (fixed) rm.style.display = 'none';
      rm.onclick = () => {
        if (removing) return;
        removing = true;
        captureCurrent();
        /* Keep both in step. get() pairs them by index during the slide. */
        data.splice(idx, 1);
        rowBuilt.splice(idx, 1);
        let left = 2;
        const done = () => {
          if (--left) return;
          removing = false;
          captureCurrent();
          render();
        };
        slideBlock(hdr, false, done);
        slideBlock(card, false, done);
      };
      hdr.appendChild(rm);
      rowsHost.appendChild(hdr);

      const card = document.createElement('div');
      card.className = 'grp';
      /* Read through ctx, never copied. The form assigns it only once every
         field is built. */
      const rowCtx = {
        widgetId: ctx && ctx.widgetId,
        widgetType: ctx && ctx.widgetType,
        row: { key: field.key, index: idx },
        getDraft: () => (ctx && ctx.getDraft ? ctx.getDraft() : {}),
      };
      const built = [];
      for (const sf of subFields) {
        if (sf.type === 'group' || sf.type === 'object') continue;
        const b = _buildSimple(sf, rowData, rowCtx);
        b.field = sf;
        if (!b.el.classList.contains('row')) b.el.classList.add('row-wrap');
        card.appendChild(b.el);
        built.push(b);
      }
      _wireShowIf(built);
      rowsHost.appendChild(card);
      rowBuilt.push(built);
    });
    if (!fixed) addBtn.parentElement.style.display = data.length >= max ? 'none' : '';
  }

  function captureCurrent() {
    data = rowBuilt.map((built, i) => {
      const row = collectFieldValues(built.map(b => ({ field: b.field, visible: _visible(b), kv: b.get() })));
      const before = data[i] || {};
      if (!tracked) return row;
      for (const k of secretKeys) if (!Object.hasOwn(row, k) && before[k + 'Set'] === true) row[k + 'Set'] = true;
      row[SAVED_ROW] = before[SAVED_ROW] ?? null;
      return row;
    });
  }

  addBtn.onclick = () => {
    captureCurrent();
    data.push(newRow());
    render();
    fadeIn(rowsHost.lastElementChild);
    fadeIn(rowsHost.lastElementChild?.previousElementSibling ?? null);
  };
  render();

  const get = () => {
    captureCurrent();
    return [field.key, data];
  };
  const missing = () =>
    rowBuilt.flatMap((built, i) =>
      _missingIn(built).map(m => ({ ...m, label: `${m.label} (${field.label} ${formatNumber(i + 1)})` })),
    );
  return { el: wrap, get, control: null, liveValue: () => null, missing };
}

function _buildSimple(field, config, ctx) {
  const value = config[field.key];
  switch (field.type) {
    case 'secret':
      return _secret(field, config[field.key + 'Set'] === true, value);
    case 'number':
      return _ieRow(field, value, 'number');
    case 'toggle':
      return _toggle(field, value);
    case 'color':
      return _color(field, value);
    case 'select':
      return field.variant === 'pills' ? _pills(field, value) : _select(field, value, ctx, config);
    case 'multiselect':
      return _multiselect(field, value);
    case 'picklist':
      return _picklist(field, value, ctx, ctx && ctx.size);
    default:
      return _ieRow(field, value, 'text');
  }
}

export function renderWidgetConfigForm(container, fields, config = {}, opts = {}) {
  container.replaceChildren();
  const built = [];
  const ctx = {
    widgetId: (opts && opts.widgetId) || null,
    widgetType: (opts && opts.widgetType) || null,
    size: (opts && opts.size) || null,
    getDraft: null,
  };
  const notify = key => {
    opts.onChange?.(key);
  };

  let card = null;
  const flush = () => {
    card = null;
  };
  for (const f of fields) {
    if (!f || !f.key) continue;
    if (f.type === 'group' || f.type === 'object' || f.type === 'picklist') {
      flush();
      const b =
        f.type === 'group'
          ? _group(f, config[f.key], opts && opts.size, ctx)
          : f.type === 'object'
            ? _object(f, config[f.key], ctx)
            : _picklist(f, config[f.key], ctx, ctx.size);
      b.field = f;
      container.appendChild(b.el);
      built.push(b);
      continue;
    }
    const b = _buildSimple(f, config, ctx);
    b.field = f;
    if (!card) {
      card = document.createElement('div');
      card.className = 'grp';
      container.appendChild(card);
    }
    if (!b.el.classList.contains('row')) b.el.classList.add('row-wrap');
    card.appendChild(b.el);
    if (b.control) b.control.addEventListener('change', () => notify(f.key));
    built.push(b);
  }

  _wireShowIf(built);
  for (const b of built) {
    const target = b.action && built.find(x => x.field.key === b.field.opens);
    if (target?.pick) b.action.addEventListener('click', () => target.pick());
  }

  const api = {
    root: container,
    getValues(readOpts = {}) {
      return collectFieldValues(
        built.map(b => ({ field: b.field, visible: _visible(b), kv: b.get() })),
        readOpts,
      );
    },
    validate() {
      const missing = _missingIn(built);
      for (const b of built) {
        if (b.missing && (!b.field.showIf || _visible(b))) missing.push(...b.missing());
      }
      return missing;
    },
  };
  ctx.getDraft = () => api.getValues({ includeTransient: true });
  return api;
}
