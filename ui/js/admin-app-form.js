import { COLOR_PRESETS, renderColorControl } from '/js/admin-color-control.js?v=68209076';
import { badgeErrorAdvice, TONE } from '/js/admin-error.js?v=85192c78';
import {
  clearsStoredSecret,
  failureIsMissingApiPath,
  folderChildren,
  isBareHostUrl,
  isDockBlocked,
  nextActiveIndex,
  sameIconName,
  urlHasLogin,
} from '/js/admin-logic.js?v=09756602';
import {
  addDescribedBy,
  apiGet,
  apiPost,
  appendReference,
  clearFieldError,
  errorAction,
  errorText,
  fadeIn,
  initInlineEdit,
  PE_SVG,
  apiUpload,
  reveal,
  setStatus,
  setTogDisabled,
  showFieldError,
  swapContent,
  toast,
  wireInlineEdit,
} from '/js/admin-shared.js?v=2f56ea8a';
import { activityAuth, activityHasAuth, POLL_MAX, POLL_MIN } from '/js/admin-save-logic.js?v=4b116314';
import { state } from '/js/admin-state.js?v=064b9b85';
import { BADGE_DEFAULT, MAX_LABELS } from '/js/badge-logic.js?v=89dda50d';
import { fluidHoverClear, fluidHoverKb } from '/js/fluid-hover.js?v=69494d88';
import { formatNumber } from '/js/format-number.js?v=66b1a56b';
import { html, raw, setHtml } from '/js/html.js?v=48f9dc21';
import { t } from '/js/i18n.js?v=6224d6b3';
import { iconSvg } from '/js/icon-set.js?v=ce956ad9';
import {
  cdnIconRef,
  iconChain,
  iconRefLabel,
  loadLocalIcons,
  resolveIcon,
  splitIconRef,
  throughServer,
} from '/js/icons.js?v=3f5b5a25';
import { iconFadesOn } from '/js/label-contrast.js?v=cbe9bac7';
import { DOCK_MAX, ICON_MAX_BYTES, URL_MAX } from '/js/limits.js?v=5f233b2c';
import { createListbox } from '/js/listbox.js?v=9e15a508';
import { slideBlock } from '/js/modal.js?v=f36ad622';
import { defaultTileColor, tileColor } from '/js/palette.js?v=8406ec36';
import {
  el,
  focusFirst,
  initial,
  inp as inpById,
  isolate,
  paintSolidTile,
  qa,
  qi,
  q as qSel,
  tgt,
} from '/js/utils.js?v=0382af3e';

export function buildFolderForm(body, item) {
  const children = folderChildren(item);
  const apps = state.items.filter(i => i.type === 'app' && !i.dock);
  children.forEach(cid => {
    if (!apps.some(a => a.id === cid)) {
      const a = state.items.find(i => i.id === cid);
      if (a) apps.push(a);
    }
  });

  setHtml(
    body,
    html`
    <div class="grp">
      <div class="row ie-row" id="ie-fname">
        <span class="rl">${t('folder.name')}</span>
        <span class="rv${item?.label ? '' : ' is-ph'}">${item?.label || t('folder.namePh')}</span>
        <input id="f-fname" type="text" value="${item?.label || ''}" class="d-none" aria-required="true">
        <button class="pe" type="button">${raw(PE_SVG)}</button>
      </div>
      <div class="row" id="folder-apps-row">
        <span class="rl">${t('folder.addApps')}</span>
      </div>
    </div>
    <p class="grp-tip">${t('folder.tip')}</p>`,
  );

  initInlineEdit('ie-fname', 'f-fname', { placeholder: t('folder.namePh') });
  _wireFolderApps(apps, children);
}

function _wireFolderApps(apps, children) {
  const row = el('folder-apps-row');
  if (!row) return;
  const box = createListbox({
    label: t('folder.addApps'),
    multiple: true,
    options: apps.map(a => ({ value: a.id, label: a.label || a.id })),
    value: children,
    emptyText: t('folder.noApps'),
    summary: sel =>
      sel.length === 0
        ? t('folder.selectApps')
        : sel.length === 1
          ? sel[0].label
          : t('widgetCfg.selectedCount', { count: sel.length }),
  });
  state._folderApps = box;
  row.appendChild(box.el);
}

const tog = (id, on, name) =>
  html`<label class="tog"><input type="checkbox" role="switch" id="${id}" ${on ? 'checked' : ''} aria-label="${name}"><div class="tr"></div></label>`;

export function buildSettingsTileForm(body, item) {
  const dockBlocked = isDockBlocked(state.items, item, DOCK_MAX);
  setHtml(
    body,
    html`
    <div class="grp">
      <div class="row"><span class="rl">${t('general.showSettingsAria')}</span>${tog('f-shown', !item?.hidden, t('general.showSettingsAria'))}</div>
      <div class="row"><span class="rl">${t('app.showInDock')}</span>${tog('f-dock', !!item?.dock, t('app.showInDock'))}</div>
    </div>
    <p class="grp-tip d-none" id="dock-tip"></p>`,
  );
  const shown = inpById('f-shown');
  const dock = inpById('f-dock');
  const tip = el('dock-tip');
  const sync = () => {
    const reason = !shown.checked
      ? t('general.dockNeedsShown')
      : dockBlocked
        ? t('app.dockFull', { max: formatNumber(DOCK_MAX) })
        : '';
    if (!shown.checked) dock.checked = false;
    tip.textContent = reason;
    tip.classList.toggle('d-none', !reason);
    setTogDisabled(dock, !!reason, 'dock-tip');
  };
  shown.addEventListener('change', sync);
  sync();
}

export function buildAppForm(body, item) {
  const dockBlocked = isDockBlocked(state.items, item, DOCK_MAX);
  const globalHealthOn = inpById('srv-hc-en')?.checked !== false;
  const mon = item?.monitoring || {};
  const hc = mon.healthcheck || {
    enabled: !!item?.container,
    container: item?.container || '',
  };
  const act = mon.activity || {
    enabled: !!item?.badge?.enabled,
    url: item?.badge?.url || '',
    interval: item?.badge?.interval || 30,
  };
  const staticBadge = mon.staticBadge || {};
  const hasStatic = !!staticBadge.enabled;
  const hcType = hc.proxmoxGuest ? 'pve' : hc.pingUrl ? 'ping' : 'con';
  const skipTls = !!item?.skipTlsVerify;
  const login = act.login?.username ? act.login : null;
  const hasAuth = activityHasAuth(act);

  /* Split the string around its placeholder. Word order differs per language. */
  const [pollBefore, pollAfter] = t('app.pollInterval').split('{seconds}');

  setHtml(
    body,
    html`
    <div class="grp">
      ${_ieRow('ie-name', t('app.name'), 'f-lbl', item?.label, t('app.namePh'), 'text', true)}
      ${_ieRow('ie-url', t('app.url'), 'f-href', item?.href, t('app.urlPh'), 'url', true)}
    </div>
    <div id="href-login" class="reveal${urlHasLogin(item?.href || '') ? ' open' : ''}"><div class="reveal-in"><p class="grp-tip warn" id="href-login-tip">${t('app.hrefHasLogin')}</p></div></div>

    <h2 class="grp-hdr">${t('app.icon')}</h2>
    <div class="grp" id="ipw">
      <div class="icon-src-anchor">
      <div class="row icon-src-row">
        <span class="icon-prev" id="ipv">${state.siurl ? html`<img src="${throughServer(resolveIcon(state.siurl))}" alt="" id="ipv-img">` : html`<span>${initial(item?.label)}</span>`}</span>
        <input class="icon-srch" id="ip-in" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" role="combobox" aria-expanded="false" aria-controls="iprs" aria-autocomplete="list" aria-describedby="ip-status" aria-label="${t('app.icon')}" placeholder="${t('app.iconPh')}" value="${iconFieldText(state.siurl)}">
        <span class="ipr-src" id="ip-src"${raw(iconSourceText(state.siurl) ? '' : ' hidden')}>${iconSourceText(state.siurl)}</span>
        <button type="button" class="row-btn" id="ip-upload-lbl">${t('app.upload')}</button>
        <input type="file" id="ip-upload" class="file-hidden" tabindex="-1" aria-hidden="true" accept=".svg,.png,.ico,image/svg+xml,image/png,image/x-icon">
      </div>
      <div class="iprs" id="iprs" role="listbox" aria-label="${t('app.iconResults')}"></div>
      </div>
      <p class="visually-hidden" id="ip-status" role="status" aria-live="polite"></p>
      <div id="icon-variant-slot"></div>
      <div id="icon-color-slot"></div>
    </div>
    <p class="grp-tip" id="icon-faint-tip" hidden></p>

    <div class="grp">
      <div class="row"><span class="rl">${t('app.showInDock')}</span>${tog('f-dock', !!item?.dock, t('app.showInDock'))}</div>
    </div>
    ${dockBlocked ? html`<p class="grp-tip" id="dock-full-tip">${t('app.dockFull', { max: formatNumber(DOCK_MAX) })}</p>` : ''}

    <h2 class="grp-hdr">${t('app.badge')}</h2>
    <div class="grp">
      <div class="row"><span class="rl">${t('app.healthCheck')}</span>${tog('hc-en', hc.enabled, t('app.healthCheck'))}</div>
      <div id="hc-sub" class="reveal${hc.enabled ? ' open' : ''} row-wrap"><div class="reveal-in">
        <div class="row"><span class="rl" id="hc-type-lbl">${t('app.type')}</span><div class="segr" role="group" aria-labelledby="hc-type-lbl">
          <label class="segr-opt"><input type="radio" name="hc-type" id="hc-type-con" ${hcType === 'con' ? 'checked' : ''}><span class="segr-dot"></span><span>${t('app.container')}</span></label>
          <label class="segr-opt"><input type="radio" name="hc-type" id="hc-type-ping" ${hcType === 'ping' ? 'checked' : ''}><span class="segr-dot"></span><span>${t('app.ping')}</span></label>
          <label class="segr-opt"><input type="radio" name="hc-type" id="hc-type-pve" ${hcType === 'pve' ? 'checked' : ''}><span class="segr-dot"></span><span>${t('app.proxmox')}</span></label>
        </div></div>
        <div id="hc-con-row" ${hcType === 'con' ? '' : 'hidden'}>${_ieRow('ie-hc-con', t('app.container'), 'hc-con', hc.container, t('app.containerPh'))}</div>
        <div id="hc-pve-row" ${hcType === 'pve' ? '' : 'hidden'}>
          <div class="row"><span class="rl">${t('app.guest')}</span><div id="hc-pve-slot"></div></div>
          <div class="row"><span class="rl"></span><span id="hc-pve-status" class="row-status" role="status"></span></div>
        </div>
        <div id="hc-ping-row" ${hcType === 'ping' ? '' : 'hidden'}>
          ${_ieRow('ie-hc-ping', t('app.pingUrl'), 'hc-ping', hc.pingUrl, t('app.pingUrlPh'), 'url')}
          <div class="row"><span class="rl"></span><span id="hc-ping-status" class="row-status" role="status"></span><button type="button" class="row-btn" id="hc-ping-test">${t('app.test')}</button></div>
        </div>
      </div></div>
      <div class="row"><span class="rl">${t('app.fixedLabel')}</span>${tog('static-en', hasStatic, t('app.fixedLabel'))}</div>
      <div id="static-sub" class="reveal${hasStatic ? ' open' : ''} row-wrap"><div class="reveal-in">
        ${_ieRow('ie-static-label', t('app.labelText'), 'f-static-label', staticBadge.label, t('app.labelPh'))}
        <div id="static-color-slot"></div>
      </div></div>
      <div class="row"><span class="rl">${t('app.liveActivity')}</span>${tog('act-en', act.enabled, t('app.liveActivity'))}</div>
      <div id="act-sub" class="reveal${act.enabled ? ' open' : ''} row-wrap"><div class="reveal-in">
        ${_ieRow('ie-burl', t('app.apiUrl'), 'f-burl', act.url, t('app.apiUrlPh'), 'url')}
        <div class="row"><span class="rl"></span><span id="bst" class="row-status" role="status"></span><button type="button" class="row-btn" id="bfetch">${t('app.fetch')}</button></div>
        <div id="auth-row-wrap">
          <div class="row"><span class="rl">${t('app.authentication')}</span>${tog('auth-en', hasAuth, t('app.authentication'))}</div>
          <div id="auth-sub" class="reveal${hasAuth ? ' open' : ''}"><div class="reveal-in">
            <div class="row kv-hdr"><span class="rl">${t('app.signIn')}</span></div>
            ${_ieRow('ie-buser', t('app.username'), 'f-buser', login?.username, t('common.notSet'))}
            <div class="row ie-row" id="ie-bpass"><span class="rl">${t('app.password')}</span><span class="rv is-ph">${login?.passwordSet ? t('common.configured') : t('common.notSet')}</span><input id="f-bpass" type="password" autocomplete="new-password" data-1p-ignore data-lpignore="true" class="d-none"><button class="pe" type="button">${raw(PE_SVG)}</button></div>
            <div class="row kv-hdr"><span class="rl">${t('app.addToUrl')} <span class="rl-sub">${t('app.queryParams')}</span></span></div>
            <div id="bpar-rows" class="kv-rows"></div>
            <div class="row kv-hdr"><span class="rl">${t('app.addToHeader')}</span></div>
            <div id="bhdr-rows" class="kv-rows"></div>
          </div></div>
        </div>
        <div id="poll-row"><div class="row"><span class="rl">${t('app.poll')}</span><div class="poll-inline">${pollBefore}<input id="f-bint" type="number" inputmode="numeric" min="${POLL_MIN}" max="${POLL_MAX}" step="1" value="${act.interval || 30}" aria-label="${t('app.poll')}">${pollAfter}</div></div></div>
      </div></div>
    </div>
    ${globalHealthOn ? '' : html`<p class="grp-tip" id="hc-off-tip">${t('app.healthGlobalOff')}</p>`}
    <div id="act-labels-wrap" class="bprow-hidden">
      <div id="act-labels"></div>
      <p class="grp-tip" id="act-label-order">${t('app.labelOrderTip')}</p>
      <div class="albl-add-wrap"><button type="button" class="albl-add" id="act-add-label">${t('app.addLabel')}</button></div>
      <p class="grp-tip" id="act-label-max" hidden>${t('app.labelMax', { count: MAX_LABELS })}</p>
      <div id="act-combine-row" class="bprow-hidden">
        <div class="grp"><div class="row"><span class="rl">${t('app.combineValues')}</span>${tog('act-combine', !!act.combine || !!state.slegacySum, t('app.combineValues'))}</div></div>
        <p class="grp-tip" id="act-combine-tip">${t('app.combineTip')}</p>
      </div>
    </div>

    <div class="grp">
      <div class="row"><span class="rl">${t('app.allowSelfSigned')}</span>${tog('f-skip-tls', skipTls, t('app.allowSelfSigned'))}</div>
    </div>
    <p class="grp-tip" id="self-signed-tip">${t('app.selfSignedTip')}</p>`,
  );
  addDescribedBy(el('f-skip-tls'), 'self-signed-tip');
  addDescribedBy(el('act-combine'), 'act-combine-tip');
  if (!globalHealthOn) addDescribedBy(el('hc-en'), 'hc-off-tip');

  initInlineEdit('ie-name', 'f-lbl', {
    placeholder: t('app.namePh'),
    onCommit() {
      updPrev();
    },
  });
  initInlineEdit('ie-url', 'f-href', {
    placeholder: t('app.urlPh'),
    plain: true,
    onCommit(value) {
      reveal(el('href-login'), urlHasLogin(value));
    },
  });
  initInlineEdit('ie-hc-con', 'hc-con', { placeholder: t('app.containerPh'), plain: true });
  initInlineEdit('ie-hc-ping', 'hc-ping', { placeholder: t('app.pingUrlPh'), plain: true });
  initInlineEdit('ie-static-label', 'f-static-label', { placeholder: t('app.labelPh') });
  initInlineEdit('ie-burl', 'f-burl', { placeholder: t('app.apiUrlPh'), onCommit: warnUrlLogin, plain: true });
  initInlineEdit('ie-buser', 'f-buser', { placeholder: t('common.notSet'), plain: true });
  for (const id of ['f-href', 'hc-ping', 'f-burl']) {
    const field = inpById(id);
    if (!field) continue;
    field.setAttribute('inputmode', 'url');
    field.maxLength = URL_MAX;
  }
  const passSet = !!login?.passwordSet;
  const passRow = el('ie-bpass');
  const passInp = inpById('f-bpass');
  if (passRow && passInp)
    wireInlineEdit(passRow, passInp, {
      type: 'password',
      placeholder: passSet ? t('widgetCfg.replaceSecret') : '',
      fill: false,
      render: (valEl, v) => {
        valEl.textContent = v ? t('widgetCfg.newValueSet') : passSet ? t('common.configured') : t('common.notSet');
      },
    });

  /* The markup carries no style attribute, so the preview is painted here. */
  const pv0 = el('ipv');
  if (pv0) paintSolidTile(pv0, state.scol);
  renderColorControl(el('icon-color-slot'), {
    value: state.scol || 'auto',
    idPrefix: 'icon-col',
    variant: 'tile',
    presets: COLOR_PRESETS.icon,
    label: t('common.color'),
    onChange(v) {
      state.scol = v;
      const pv = el('ipv');
      if (pv) paintSolidTile(pv, state.scol);
      syncFaintTip();
    },
  });
  addDescribedBy(el('icon-col-style-btn'), 'icon-faint-tip');
  renderColorControl(el('static-color-slot'), {
    value: staticBadge.color || BADGE_DEFAULT,
    idPrefix: 'static-col',
    variant: 'badge',
    presets: COLOR_PRESETS.label,
    label: t('common.color'),
  });
  state._bpar = normKvRows(act.params);
  state._bhdr = normKvRows(act.headers);
  renderKvRows(el('bpar-rows'), state._bpar, t('app.value'));
  renderKvRows(el('bhdr-rows'), state._bhdr, '…');

  wireIcon();
  shownIcon = '';
  faintRun++;
  if (state.siurl) updPrev();

  setTogDisabled(el('f-dock'), dockBlocked, 'dock-full-tip');
  const hcEn = el('hc-en');
  const showHide = (id, on) => {
    const node = el(id);
    if (!node) return;
    if (node.classList.contains('reveal')) reveal(node, on);
    else node.hidden = !on;
  };
  hcEn?.addEventListener('change', e => {
    showHide('hc-sub', tgt(e).checked);
  });
  const guests = wireGuestPicker(item?.monitoring?.healthcheck?.proxmoxGuest);
  if (inpById('hc-type-pve')?.checked) guests.load();
  document.querySelectorAll('input[name="hc-type"]').forEach(r =>
    r.addEventListener('change', () => {
      const ping = !!inpById('hc-type-ping')?.checked;
      const pve = !!inpById('hc-type-pve')?.checked;
      swapContent(el('hc-con-row')?.parentElement, () => {
        showHide('hc-con-row', !ping && !pve);
        showHide('hc-ping-row', ping);
        showHide('hc-pve-row', pve);
      });
      if (pve) guests.load();
    }),
  );
  el('hc-ping-test')?.addEventListener('click', testPing);
  el('static-en')?.addEventListener('change', e => showHide('static-sub', tgt(e).checked));
  el('act-en')?.addEventListener('change', e => showHide('act-sub', tgt(e).checked));
  el('auth-en')?.addEventListener('change', e => showHide('auth-sub', tgt(e).checked));
  el('bfetch')?.addEventListener('click', fetchBadge);
  el('act-combine')?.addEventListener('change', () => {
    captureActLabels();
    syncActMode();
  });
  el('act-add-label')?.addEventListener('click', addActLabel);
  const savedStatus = el('bst');
  if (savedStatus && state.spaths.length)
    savedStatus.textContent = t('app.labelsSaved', { count: state.spaths.length });
  syncActMode();
}

/** One label's stored styling, keyed by value path. @param {string} path */
function actLabel(path) {
  if (!state.slabels) state.slabels = Object.create(null);
  if (!state.slabels[path]) state.slabels[path] = { name: '', unit: '', color: BADGE_DEFAULT, min: '' };
  return state.slabels[path];
}

/** Read every rendered label card back into state. Run this before anything
    re-renders the list. Skipping it loses the edits in the DOM. */
export function captureActLabels() {
  state.spaths.forEach((path, i) => {
    const l = actLabel(path);
    const read = id => inpById(id)?.value?.trim();
    const name = read(`albl-name-${i}`);
    if (name !== undefined) l.name = name;
    const unit = read(`albl-unit-${i}`);
    if (unit !== undefined) l.unit = unit;
    const min = read(`albl-min-${i}`);
    if (min !== undefined) l.min = min;
    const col = inpById(`albl-col-${i}-val`)?.value;
    if (col) l.color = col;
  });
}

/** Carry a label's styling to its new path. Styling is keyed by path, so
    without this the card resets to the defaults. */
function repathActLabel(from, to) {
  if (from === to) return;
  const l = state.slabels?.[from];
  if (l && !state.slabels[to]) state.slabels[to] = l;
}

function syncActMode() {
  const addWrap = el('act-add-label')?.closest('.albl-add-wrap');
  if (addWrap) clearFieldError(addWrap);
  const ready = state.fnums.length > 0 || state.spaths.length > 0;
  el('act-labels-wrap')?.classList.toggle('bprow-hidden', !ready);
  el('act-combine-row')?.classList.toggle('bprow-hidden', state.spaths.length < 2);
  const add = el('act-add-label');
  if (add) {
    add.hidden = state.spaths.length >= MAX_LABELS;
    const tip = el('act-label-max');
    if (tip) tip.hidden = !add.hidden;
  }
  const host = el('act-labels');
  if (!host) return;
  if (!ready) {
    host.replaceChildren();
    return;
  }
  renderActLabels(host);
}

/** Fetched values, plus any path the config already uses so a saved label
    stays selectable before its API is re-fetched. */
function actValueOptions() {
  const seen = new Set();
  const out = [];
  for (const n of state.fnums) {
    if (seen.has(n.path)) continue;
    seen.add(n.path);
    out.push({ path: n.path, label: n.label || n.path, value: n.value, computed: !!n.computed });
  }
  for (const p of state.spaths) {
    if (seen.has(p)) continue;
    seen.add(p);
    out.push({ path: p, label: p, value: null, computed: false });
  }
  return out;
}

function _valueSelectOptions() {
  const opts = actValueOptions();
  const groups = [
    { name: t('app.values'), rows: opts.filter(o => !o.computed) },
    { name: t('app.computedFromArray'), rows: opts.filter(o => o.computed) },
  ].filter(g => g.rows.length);
  const entryOf = o => ({ value: o.path, label: o.value == null ? o.label : `${o.label} \u2014 ${o.value}` });
  if (groups.length < 2) return opts.map(entryOf);
  return groups.flatMap(g => [{ group: g.name }, ...g.rows.map(entryOf)]);
}

function _valueSelect(idx) {
  return html`<div class="row" id="albl-path-row-${idx}"><span class="rl">${t('app.value')}</span></div>`;
}

function renderActLabels(host) {
  host.replaceChildren();
  state.spaths.forEach((path, i) => {
    const l = actLabel(path);
    const hdr = document.createElement('div');
    hdr.className = 'grp-hdr grp-hdr-row albl-hdr' + (i === 0 ? ' albl-hdr-first' : '');
    hdr.dataset.idx = String(i);
    setHtml(
      hdr,
      html`<span class="albl-grip" aria-hidden="true">${raw(GRIP_SVG)}</span><h3>${t('app.labelN', { n: formatNumber(i + 1) })}</h3>`,
    );
    const ctl = document.createElement('span');
    ctl.className = 'albl-ctl';
    const mkBtn = (txt, aria, cls, disabled, onClick, icon) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      if (icon) setHtml(b, html`${raw(iconSvg(icon, 14))}`);
      else b.textContent = txt;
      b.setAttribute('aria-label', aria);
      b.disabled = disabled;
      b.onclick = onClick;
      return b;
    };
    ctl.append(
      mkBtn('', t('app.moveUp'), 'albl-move', i === 0, () => moveActLabel(i, -1), 'arrow-up'),
      mkBtn('', t('app.moveDown'), 'albl-move', i === state.spaths.length - 1, () => moveActLabel(i, 1), 'arrow-down'),
      mkBtn(t('widgetCfg.remove'), t('app.removeLabel'), 'grp-hdr-rm', false, () => {
        captureActLabels();
        state.spaths.splice(i, 1);
        syncActMode();
        focusFirst(
          actLabelBtns(i, '.grp-hdr-rm')[0],
          actLabelBtns(i - 1, '.grp-hdr-rm')[0],
          el('act-add-label'),
          el('bfetch'),
        );
      }),
    );
    hdr.appendChild(ctl);
    host.appendChild(hdr);

    const card = document.createElement('div');
    card.className = 'grp';
    setHtml(
      card,
      html`${_valueSelect(i)}
      ${_ieRow(`ie-albl-name-${i}`, _optRow(t('app.labelText')), `albl-name-${i}`, l.name, t('app.labelPh'))}
      <div id="albl-col-slot-${i}"></div>
      ${_ieRow(`ie-albl-unit-${i}`, _optRow(t('app.unit')), `albl-unit-${i}`, l.unit, t('app.unitPh'))}
      ${_ieRow(`ie-albl-min-${i}`, _optRow(t('app.badgeMin')), `albl-min-${i}`, l.min, t('app.badgeMinPh'), 'number')}`,
    );
    host.appendChild(card);
    initInlineEdit(`ie-albl-name-${i}`, `albl-name-${i}`, { placeholder: t('app.labelPh') });
    initInlineEdit(`ie-albl-unit-${i}`, `albl-unit-${i}`, { placeholder: t('app.unitPh') });
    initInlineEdit(`ie-albl-min-${i}`, `albl-min-${i}`, { placeholder: t('app.badgeMinPh') });
    renderColorControl(el(`albl-col-slot-${i}`), {
      value: l.color || BADGE_DEFAULT,
      idPrefix: `albl-col-${i}`,
      variant: 'badge',
      presets: COLOR_PRESETS.activity,
      label: t('common.color'),
    });
    const pathRow = el(`albl-path-row-${i}`);
    if (pathRow) {
      const box = createListbox({
        id: `albl-path-${i}`,
        label: t('app.value'),
        options: _valueSelectOptions(),
        value: path,
        onChange: next => {
          captureActLabels();
          if (state.spaths.includes(String(next))) {
            box.setValue(state.spaths[i]);
            showFieldError(el(`albl-path-row-${i}`), t('app.labelValueTaken'));
            return;
          }
          repathActLabel(state.spaths[i], String(next));
          state.spaths[i] = String(next);
          syncActMode();
        },
      });
      pathRow.appendChild(box.el);
    }
  });
  wireActLabelDrag(host);
}

const _optRow = label => html`${label} <span class="rl-sub">${t('app.optional')}</span>`;

const GRIP_SVG = iconSvg('grip', 14);

function addActLabel() {
  captureActLabels();
  const addWrap = el('act-add-label')?.closest('.albl-add-wrap');
  if (state.spaths.length >= MAX_LABELS) {
    showFieldError(addWrap, t('app.labelMax', { count: MAX_LABELS }), { focus: false });
    return;
  }
  const free = actValueOptions().find(o => !state.spaths.includes(o.path));
  if (!free) {
    showFieldError(addWrap, t('app.noValuesLeft'), { focus: false });
    return;
  }
  const add = el('act-add-label');
  const hadFocus = document.activeElement === add;
  state.spaths.push(free.path);
  syncActMode();
  if (hadFocus && add?.hidden) focusFirst(actLabelBtns(state.spaths.length - 1, '.grp-hdr-rm')[0]);
}

function moveActLabel(from, delta) {
  const to = from + delta;
  if (to < 0 || to >= state.spaths.length) return;
  captureActLabels();
  const hadFocus = !!el('act-labels')?.contains(document.activeElement);
  const [p] = state.spaths.splice(from, 1);
  state.spaths.splice(to, 0, p);
  syncActMode();
  if (!hadFocus) return;
  const [up, down] = actLabelBtns(to, '.albl-move');
  focusFirst(delta < 0 ? up : down, delta < 0 ? down : up);
}

function actLabelBtns(i, sel) {
  const hdr = el('act-labels')?.querySelector(`.albl-hdr[data-idx="${i}"]`);
  return hdr ? qa(sel, hdr) : [];
}

/** Drag a label header to reorder. Keep the arrows: a pointer drag is
    unreachable by keyboard. */
function wireActLabelDrag(host) {
  let from = -1;
  const headers = () => /** @type {HTMLElement[]} */ ([...host.querySelectorAll('.albl-hdr')]);
  for (const hdr of headers()) {
    hdr.addEventListener('pointerdown', e => {
      const ev = /** @type {PointerEvent} */ (e);
      if (ev.button != null && ev.button !== 0) return;
      if (/** @type {HTMLElement} */ (ev.target).closest('button')) return;
      from = Number(hdr.dataset.idx);
      hdr.classList.add('albl-dragging');
      hdr.setPointerCapture(ev.pointerId);
    });
    hdr.addEventListener('pointermove', e => {
      if (from < 0) return;
      e.preventDefault();
      const ev = /** @type {PointerEvent} */ (e);
      for (const other of headers()) {
        if (other === hdr) continue;
        const r = other.getBoundingClientRect();
        if (ev.clientY < r.top || ev.clientY > r.bottom) continue;
        const to = Number(other.dataset.idx);
        hdr.classList.remove('albl-dragging');
        const at = from;
        from = -1;
        moveActLabel(at, to - at);
        return;
      }
    });
    const end = () => {
      hdr.classList.remove('albl-dragging');
      from = -1;
    };
    hdr.addEventListener('pointerup', end);
    hdr.addEventListener('pointercancel', end);
  }
}

/** The inline-edit row markup. The pencil's accessible name is set by
    initInlineEdit, from the row's own label. */
function _ieRow(rowId, label, inpId, val, ph, type = 'text', required = false) {
  const has = val != null && val !== '';
  return html`<div class="row ie-row" id="${rowId}"><span class="rl">${label}</span><span class="rv${has ? '' : ' is-ph'}">${has ? val : ph}</span><input id="${inpId}" type="${type}" value="${val || ''}" class="d-none"${raw(required ? ' aria-required="true"' : '')}><button class="pe" type="button">${raw(PE_SVG)}</button></div>`;
}

const SOURCE_LABEL = {
  di: 'dashboardicons',
  selfhst: 'selfh.st',
  simple: 'simple-icons',
  lobe: 'lobehub',
};

/** The icon field shows a catalogue icon by its name. The stored value stays the reference.
    @param {string} ref */
const iconFieldText = ref => iconRefLabel(ref)?.name ?? ref;

/** @param {string} ref */
function iconSourceText(ref) {
  const named = iconRefLabel(ref);
  return named ? t('app.iconFrom', { source: SOURCE_LABEL[named.source] || named.source }) : '';
}

/** @param {string} ref */
function showIconRef(ref) {
  const inp = inpById('ip-in');
  if (inp) inp.value = iconFieldText(ref);
  const src = el('ip-src');
  if (!src) return;
  src.textContent = iconSourceText(ref);
  src.hidden = !src.textContent;
}

const VARIANT_LABEL = { base: 'app.iconVariantBase', light: 'app.iconVariantLight', dark: 'app.iconVariantDark' };

let ipList = [];
let ipActive = -1;
let ipOutsideWired = false;

function ipClose() {
  const rs = el('iprs');
  if (!rs) return;
  rs.classList.remove('open');
  rs.replaceChildren();
  inpById('ip-in')?.setAttribute('aria-expanded', 'false');
  inpById('ip-in')?.removeAttribute('aria-activedescendant');
  fluidHoverClear(rs);
  ipList = [];
  ipActive = -1;
}

function ipSay(msg) {
  const s = el('ip-status');
  if (s) s.textContent = msg;
}

function ipMessage(main, hint = '') {
  const rs = el('iprs');
  if (!rs) return;
  ipList = [];
  ipActive = -1;
  const d = document.createElement('p');
  d.className = 'ipr-msg';
  const strong = document.createElement('strong');
  strong.textContent = main;
  d.append(strong);
  if (hint) {
    d.append(document.createElement('br'));
    d.append(document.createTextNode(hint));
  }
  rs.replaceChildren(d);
  rs.classList.add('open');
  inpById('ip-in')?.setAttribute('aria-expanded', 'true');
  inpById('ip-in')?.removeAttribute('aria-activedescendant');
}

function ipSetActive(i, { scroll = true } = {}) {
  const rs = el('iprs');
  const opts = qa('.ipr', rs);
  if (!opts.length || i == null) return;
  ipActive = i;
  opts.forEach((o, n) => {
    const on = n === ipActive;
    o.classList.toggle('kb-active', on);
    o.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const act = opts[ipActive];
  inpById('ip-in')?.setAttribute('aria-activedescendant', act.id);
  if (scroll) act.scrollIntoView({ block: 'nearest' });
  fluidHoverKb(act);
}

function ipChoose(i) {
  const pick = ipList[i];
  if (!pick) return;
  setIconRef(pick.ref);
  renderIconVariants([]);
  ipClose();
  inpById('ip-in')?.focus();
  loadIconVariants(pick.ref);
}

function setIconRef(ref) {
  state.siurl = ref;
  showIconRef(ref);
  updPrev();
}

/* Which file suits the dashboard is the user's choice, never the admin theme. */
function renderIconVariants(variants) {
  const slot = el('icon-variant-slot');
  if (!slot) return;
  if (!variants.length) return void slot.replaceChildren();
  setHtml(
    slot,
    html`<div class="row">
      <span class="rl">${t('app.iconVariant')}</span>
      <div class="segr" role="group" aria-label="${t('app.iconVariant')}">
        ${variants.map(
          v =>
            html`<label class="segr-opt"><input type="radio" name="ip-var" value="${v.ref}"${v.ref === state.siurl ? ' checked' : ''}><span class="segr-dot"></span><span>${t(VARIANT_LABEL[v.key] || 'app.iconVariantBase')}</span></label>`,
        )}
      </div>
    </div>`,
  );
  slot.querySelectorAll('input').forEach(r => {
    r.onchange = () => {
      if (r.checked) setIconRef(r.value);
    };
  });
}

/* Only the catalogue knows which files an icon has. */
async function loadIconVariants(ref) {
  if (!ref || ref.includes('/')) return;
  try {
    const d = await apiGet(`/api/icons/variants?ref=${encodeURIComponent(ref)}`);
    if (state.siurl !== ref) return;
    const variants = d.variants || [];
    /* The catalogue lists this name but holds no file under it. */
    if (variants.length && !variants.some(v => v.ref === ref)) setIconRef(variants[0].ref);
    renderIconVariants(variants);
  } catch {}
}

function wireIcon() {
  const inp = inpById('ip-in'),
    rs = el('iprs');
  if (!inp) return;
  let t0;
  /* Each keystroke starts a search and the slow ones finish last. The token
     stops a stale result replacing a newer one. */
  let run = 0;
  const search = async v => {
    const mine = ++run;
    const q = v.replace(/\.(svg|png|ico)$/i, '');
    try {
      const d = await apiGet(`/api/icons/search?q=${encodeURIComponent(q)}`);
      if (mine !== run) return;
      showIPRes(d.results || [], v);
    } catch (e) {
      if (mine !== run) return;
      /* No catalogue to confirm against, so the typed name is all that is left. */
      updPrev();
      const demo = /** @type {{ code?: string }} */ (e)?.code === 'blocked.demo';
      const why = t(demo ? 'app.iconSearchDemo' : 'app.iconSearchFailed');
      ipMessage(why, demo ? '' : t('app.iconTryUpload'));
      ipSay(why);
    }
  };
  inp.oninput = () => {
    const v = inp.value.trim();
    clearTimeout(t0);
    state.siurl = v;
    const src = el('ip-src');
    if (src) src.hidden = true;
    /* Nothing to look up: empty, an address, or a file already on this server. */
    if (!v || v.includes('/') || resolveIcon(v)) {
      run++;
      updPrev();
      ipClose();
      renderIconVariants([]);
      return;
    }
    /* A half-typed name is never requested. Each miss is held for a day in a
       cache of 300, so typing evicts icons that do exist. */
    ipMessage(t('app.iconSearching'));
    t0 = setTimeout(() => search(v), 300);
  };

  inp.onkeydown = e => {
    if (e.isComposing || e.keyCode === 229) return;
    const open = rs?.classList.contains('open');
    /* Arrows only. nextActiveIndex also answers Home and End, which belong to
       the caret while focus is in a text field. */
    if (ipList.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const moved = nextActiveIndex(e.key, ipActive, ipList.length);
      if (moved != null) {
        e.preventDefault();
        return void ipSetActive(moved);
      }
    }
    if (e.key === 'Enter' && ipActive >= 0) {
      e.preventDefault();
      return void ipChoose(ipActive);
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      ipClose();
    }
    if (e.key === 'Tab' && open) ipClose();
  };

  const upInput = inpById('ip-upload');
  const upBtn = /** @type {HTMLButtonElement} */ (el('ip-upload-lbl'));
  if (upBtn && upInput) {
    upBtn.onclick = () => upInput.click();
    upInput.onchange = async () => {
      const file = upInput.files[0];
      if (!file) return;
      const origText = upBtn.textContent;
      upBtn.textContent = '↑ ' + t('appearance.uploading');
      upBtn.disabled = true;
      try {
        const form = new FormData();
        form.append('icon', file, file.name);
        const d = await apiUpload('/api/icons/upload', form, file, ICON_MAX_BYTES);
        await loadLocalIcons();
        state.siurl = d.filename;
        showIconRef(d.filename);
        renderIconVariants([]);
        ipClose();
        updPrev();
        toast(t('toast.uploaded', { name: isolate(d.filename) }));
      } catch (e) {
        toast(t('toast.uploadFailed', { err: errorText(e) }), 'err');
      } finally {
        upBtn.textContent = origText;
        upBtn.disabled = false;
        upInput.value = '';
      }
    };
  }

  if (!ipOutsideWired) {
    ipOutsideWired = true;
    document.addEventListener('click', e => {
      if (!el('ipw')?.contains(/** @type {Node} */ (e.target))) ipClose();
    });
  }
  loadIconVariants(state.siurl);
}

function ipRow(i, iconRef, name, source, urls = [], variants = []) {
  const r = document.createElement('button');
  r.type = 'button';
  r.className = 'ipr';
  r.id = `ipr-${i}`;
  r.setAttribute('role', 'option');
  r.setAttribute('aria-selected', 'false');
  const img = document.createElement('img');
  img.alt = '';
  /* Ordered by the catalogue, whose first entry is the file it actually holds. */
  const srcs = [...urls, ...variants.flatMap(v => v.urls || [])].filter(Boolean).map(throughServer);
  if (!srcs.length) srcs.push(...iconChain(iconRef));
  let step = 0;
  img.src = srcs[0] || '';
  img.onerror = () => {
    step++;
    if (step < srcs.length) img.src = srcs[step];
    else {
      img.onerror = null;
      img.removeAttribute('src');
      img.style.visibility = 'hidden';
    }
  };
  const sp = document.createElement('span');
  sp.className = 'ipr-name';
  /* A Latin name truncates at the wrong end in a right-to-left locale without
     this, and unicode-bidi:plaintext does nothing in WebKit. */
  sp.dir = 'auto';
  sp.textContent = name;
  r.append(img, sp);
  if (source) {
    const src = document.createElement('span');
    src.className = 'ipr-src';
    src.textContent = t('app.iconFrom', { source: SOURCE_LABEL[source] || source });
    r.append(src);
  }
  /* Enter acts on the cursor, so the pointer has to move all of it: a row that
     is announced as active while another is marked selected sends Enter to a
     row nothing is pointing at. */
  r.onpointerenter = () => ipSetActive(i, { scroll: false });
  r.onclick = () => ipChoose(i);
  return r;
}

function showIPRes(list, rawInput) {
  const rs = el('iprs');
  if (!rs) return;
  const typed = cdnIconRef(rawInput);
  const match = list.find(
    ic => sameIconName(ic.name, rawInput) || sameIconName(splitIconRef(ic.ref).slug, rawInput) || ic.ref === typed,
  );
  if (match) {
    /* The tile draws the matched catalogue's file, so the saved value has to be
       that catalogue's reference. Keeping the typed text would save a name that
       resolves to a different catalogue and loads nothing. */
    state.siurl = match.ref;
    updPrev(match.urls);
  } else if (!list.length) updPrev();
  if (!list.length) {
    if (!typed) return ipClose();
    /* The name may still be a file a catalogue holds without listing it. */
    ipList = [{ ref: typed, name: typed, source: '', variants: [] }];
    rs.replaceChildren(ipRow(0, typed, typed, ''));
    const msg = document.createElement('p');
    msg.className = 'ipr-msg';
    msg.textContent = t('app.iconTryUpload');
    rs.append(msg);
    rs.classList.add('open');
    inpById('ip-in')?.setAttribute('aria-expanded', 'true');
    ipActive = -1;
    ipSay(t('app.iconNoMatch', { q: rawInput }));
    return;
  }
  ipList = list;
  ipActive = -1;
  rs.replaceChildren(...list.map((ic, i) => ipRow(i, ic.ref, ic.name, ic.source, ic.urls, ic.variants)));
  rs.classList.add('open');
  inpById('ip-in')?.setAttribute('aria-expanded', 'true');
  inpById('ip-in')?.removeAttribute('aria-activedescendant');
  ipSay(t('app.iconResultCount', { count: list.length }));
}

function setInitialGlyph(p) {
  const l = inpById('f-lbl')?.value || '?';
  const s = document.createElement('span');
  s.textContent = initial(l);
  p.replaceChildren(s);
  shownIcon = '';
  syncFaintTip();
}

let shownIcon = '';
/** @type {Map<string, Promise<Uint8ClampedArray|null>>} */
const iconPixels = new Map();
const PIXEL_SIZE = 48;

/** @param {string} src */
function readIconPixels(src) {
  let done = iconPixels.get(src);
  if (!done) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = src;
    done = img.decode().then(
      () => {
        try {
          const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
          if (!ctx) return null;
          ctx.canvas.width = ctx.canvas.height = PIXEL_SIZE;
          ctx.drawImage(img, 0, 0, PIXEL_SIZE, PIXEL_SIZE);
          return ctx.getImageData(0, 0, PIXEL_SIZE, PIXEL_SIZE).data;
        } catch {
          return null;
        }
      },
      () => null,
    );
    iconPixels.set(src, done);
  }
  return done;
}

/** @param {string} hex #RRGGBB @returns {[number, number, number]} */
const rgbOfHex = hex => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

let faintRun = 0;
function syncFaintTip() {
  const tip = el('icon-faint-tip');
  if (!tip) return;
  const run = ++faintRun;
  const show = (/** @type {string} */ key) => {
    const text = key ? t(key) : '';
    if (text && tip.hidden) ipSay(text);
    tip.textContent = text;
    tip.hidden = !text;
  };
  if (!shownIcon || (state.scol && state.scol !== 'auto')) return show('');
  readIconPixels(shownIcon).then(data => {
    if (run !== faintRun || !tip.isConnected) return;
    if (!data) return show('');
    const fades = (/** @type {'light'|'dark'} */ theme) =>
      iconFadesOn(data, rgbOfHex(state.scol ? tileColor(state.scol, theme) : defaultTileColor(theme)));
    show(fades('light') ? 'app.iconFaintLight' : fades('dark') ? 'app.iconFaintDark' : '');
  });
}
/* Several attempts are in flight at once and the half-typed ones finish last.
   The token stops a stale failure replacing a finished preview. */
let prevRun = 0;
function updPrev(explicit) {
  const p = el('ipv');
  if (!p) return;
  const run = ++prevRun;
  paintSolidTile(p, state.scol);
  if (!state.siurl) {
    setInitialGlyph(p);
    return;
  }
  const fallbacks = explicit?.length ? explicit.map(throughServer) : iconChain(state.siurl);
  if (!fallbacks.length) {
    setInitialGlyph(p);
    return;
  }
  let step = 0;
  const img = document.createElement('img');
  img.alt = '';
  img.onerror = () => {
    if (run !== prevRun) return;
    step++;
    if (step < fallbacks.length) {
      img.src = fallbacks[step];
    } else {
      setInitialGlyph(p);
    }
  };
  img.onload = () => {
    if (run !== prevRun) return;
    shownIcon = img.src;
    syncFaintTip();
  };
  img.src = fallbacks[0];
  p.replaceChildren(img);
}

/** @param {unknown} saved */
function wireGuestPicker(saved) {
  const slot = el('hc-pve-slot');
  const st = el('hc-pve-status');
  const current = Number.isInteger(Number(saved)) && Number(saved) > 0 ? String(saved) : '';
  const fallback = current ? [{ value: current, label: current }] : [];
  const box = createListbox({
    id: 'hc-pve',
    label: t('app.guest'),
    options: fallback,
    value: current,
    placeholder: t('app.chooseGuest'),
    emptyText: t('app.noGuests'),
  });
  state._pveGuest = box;
  slot?.appendChild(box.el);
  let loaded = false;
  return {
    async load() {
      if (loaded) return;
      loaded = true;
      setStatus(st, '', t('app.loadingGuests'));
      try {
        const r = await apiGet('/api/proxmox/guests');
        const options = (r.guests || []).map(g => ({ value: String(g.vmid), label: `${g.name} (${g.vmid})` }));
        if (current && !options.some(o => o.value === current)) options.unshift(...fallback);
        box.setOptions(options, box.getValue() || current);
        setStatus(st, '', '');
      } catch (e) {
        loaded = false;
        setStatus(st, 'err', errorText(e), errorAction(e));
      }
    },
  };
}

async function testPing() {
  const url = inpById('hc-ping')?.value?.trim();
  const st = el('hc-ping-status');
  if (!url) {
    setStatus(st, '', t('app.enterUrlFirst'));
    return;
  }
  setStatus(st, '', t('app.testing'));
  const skipTls = inpById('f-skip-tls')?.checked || false;
  try {
    const r = await apiPost('/api/ping', { url, skipTls });
    if (r.ok) setStatus(st, 'ok', t('app.reachable', { status: r.status }));
    else {
      setStatus(st, 'err', r.status ? t('app.httpError', { status: r.status }) : errorText(r));
      appendReference(st, r);
    }
  } catch (e) {
    setStatus(st, 'err', errorText(e));
    appendReference(st, e);
  }
}

/* An empty value on a row with valueSet means "keep the stored one". */
function normKvRows(v) {
  if (Array.isArray(v))
    return v.map(r => ({
      key: r.key || '',
      value: r.value != null ? r.value : '',
      secret: !!r.secret,
      valueSet: !!r.valueSet,
    }));
  if (v && typeof v === 'object')
    return Object.entries(v).map(([key, value]) => ({ key, value: String(value), secret: false, valueSet: false }));
  return [];
}

/* An untouched secret row is sent with no value, so the server keeps the stored
   one. */
export function serializeKvRows(rows) {
  const out = [];
  for (const r of rows || []) {
    const key = (r.key || '').trim();
    if (!key) continue;
    const row = { key, secret: !!r.secret };
    if (r.value !== '') row.value = r.value;
    else if (r.valueSet) row.valueSet = true;
    else row.value = '';
    out.push(row);
  }
  return out;
}

function renderKvRows(host, rows, ph) {
  if (!host) return;
  host.replaceChildren();
  rows.forEach(row => host.appendChild(kvRowEl(host, rows, row, ph)));
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'kv-add';
  setHtml(add, html`<span>${t('common.add')}</span>`);
  add.onclick = () => {
    rows.push({ key: '', value: '', secret: false, valueSet: false });
    renderKvRows(host, rows, ph);
    const added = qa('.kv-row', host).at(-1);
    fadeIn(added);
    focusFirst(added?.querySelector('.kv-k'));
  };
  host.appendChild(add);
}

function kvRowEl(host, rows, row, ph) {
  const rowEl = document.createElement('div');
  rowEl.className = 'kv-row';
  const valPh = row.secret && row.valueSet && row.value === '' ? t('common.configured') : ph;
  setHtml(
    rowEl,
    html`
    <input class="kv-k" type="text" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="${t('app.headerKeyPh')}" value="${row.key}" aria-label="${t('app.headerKey')}">
    <input class="kv-v" type="${row.secret ? 'password' : 'text'}" placeholder="${valPh}" value="${row.value}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" aria-label="${t('app.headerValue')}">
    <label class="kv-cred" title="${t('app.secretTip')}"><input type="checkbox" ${row.secret ? 'checked' : ''} aria-label="${t('app.secret')}"><span class="kv-box"></span><span class="kv-cred-lbl">${t('app.secret')}</span></label>
    <button class="kv-del" type="button" aria-label="${t('widgetCfg.remove')}">✕</button>`,
  );
  const kEl = qi('.kv-k', rowEl),
    vEl = qi('.kv-v', rowEl),
    cEl = qi('.kv-cred input', rowEl),
    dEl = qSel('.kv-del', rowEl);
  kEl.oninput = () => {
    row.key = kEl.value;
  };
  vEl.oninput = () => {
    row.value = vEl.value;
    row.valueSet = false;
  };
  cEl.onchange = () => {
    row.secret = cEl.checked;
    vEl.type = cEl.checked ? 'password' : 'text';
    /* The server refuses to refill a non-secret row, so unticking clears the
       credential on save. Clear valueSet too, or the row is sent as "keep what
       you have". */
    if (clearsStoredSecret(row, cEl.checked)) {
      row.valueSet = false;
      vEl.value = '';
      vEl.placeholder = ph;
    }
  };
  dEl.onclick = () => {
    const idx = rows.indexOf(row);
    if (idx < 0) return;
    rows.splice(idx, 1);
    slideBlock(rowEl, false, () => {
      renderKvRows(host, rows, ph);
      const dels = qa('.kv-del', host);
      focusFirst(dels[idx], dels[idx - 1], qSel('.kv-add', host));
    });
  };
  return rowEl;
}

/** @returns {boolean} whether the warning is shown */
function warnUrlLogin() {
  const st = el('bst');
  if (!st) return false;
  const has = urlHasLogin(inpById('f-burl')?.value || '');
  if (has) {
    setStatus(st, 'warn', t('app.urlHasLogin'));
  } else if (st.textContent === t('app.urlHasLogin')) setStatus(st, '', '');
  return has;
}

async function fetchBadge() {
  const url = inpById('f-burl')?.value?.trim();
  const st = el('bst');
  if (!url) {
    setStatus(st, '', t('app.enterUrlFirst'));
    return;
  }
  if (warnUrlLogin()) return;
  setStatus(st, '', t('app.fetching'));
  const btn = inpById('bfetch');
  if (btn) btn.disabled = true;
  try {
    const { params, headers, login } = activityAuth({
      authEn: inpById('auth-en')?.checked || false,
      actParams: serializeKvRows(state._bpar),
      actHeaders: serializeKvRows(state._bhdr),
      actLogin: { username: inpById('f-buser')?.value?.trim() || '', password: inpById('f-bpass')?.value || '' },
    });
    const skipTls = inpById('f-skip-tls')?.checked || false;
    const r = await apiPost('/api/badge-proxy', {
      url,
      params,
      headers,
      login,
      skipTls,
      itemId: state.eid ?? undefined,
    });
    state.fnums = r.numbers || [];
    if (!state.fnums.length) {
      if (isBareHostUrl(url)) setStatus(st, 'warn', t('app.needsApiPath'));
      else setStatus(st, 'ok', t('app.connectedNoValues'));
    } else setStatus(st, 'ok', t('app.foundValues', { count: state.fnums.length }));
    if (state.fnums.length && !state.spaths.length) addActLabel();
    else syncActMode();
  } catch (e) {
    /* Branch on the error's `kind`, never on words inside its message. */
    const advice = badgeErrorAdvice(e);
    const missingPath = failureIsMissingApiPath(url, advice);
    const tone = missingPath || advice.tone === TONE.WARN ? 'warn' : 'err';
    setStatus(st, tone, missingPath ? t('app.needsApiPathError') : t(advice.key, advice.vars));
    appendReference(st, e);
    if (advice.openAuth && !missingPath) {
      const authCb = inpById('auth-en');
      const authSub = el('auth-sub');
      if (authCb && !authCb.checked) {
        authCb.checked = true;
        if (authSub) authSub.classList.add('open');
      }
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}
