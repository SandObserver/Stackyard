import { iconChain } from '/js/icons.js?v=76c29d43';
import { toneForColor } from '/js/label-contrast.js?v=ad7a0e63';
import { SETTINGS_ICON, SETTINGS_ICON_LIGHT } from '/js/settings-icon.js?v=4079b66a';
import { t } from '/js/i18n.js?v=82ba9da2';
import { clearTiles, defaultTileColor, pageTheme, tileColor } from '/js/palette.js?v=8406ec36';

export const mk = (tag, a = {}) => {
  const e = document.createElement(tag);
  Object.assign(e, a);
  return e;
};
/** @param {Element|null|undefined} root */
export function loadImagesNow(root) {
  root?.querySelectorAll('img[loading="lazy"]').forEach(img => {
    /** @type {HTMLImageElement} */ (img).loading = 'eager';
  });
}
/** @param {Promise<unknown>} work @param {number} ms @returns {Promise<void>} */
export function within(work, ms) {
  return new Promise(resolve => {
    const done = () => resolve();
    work.then(done, done);
    setTimeout(done, ms);
  });
}

/* Site storage blocked by the browser throws on every access. */
/** @param {string} key @returns {string|null} */
export function storeGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** @param {string} key @param {string} value */
export function storeSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

/* Every colour an item renders with passes through here, and the value can
   arrive in an imported config. It is assigned to a background, where a CSS
   url() fetches from whatever host it names. */
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|(?:rgb|hsl)a?\([0-9a-z%.,\s/+-]*\)|[a-z]{3,20})$/i;

/** Reject an invalid colour. Repairing one by deleting characters paints a
    colour nobody chose.
    @param {unknown} c @param {string} fallback @returns {string} */
export const cssColor = (c, fallback) => {
  const v = String(c ?? '').trim();
  return v && SAFE_COLOR.test(v) ? v : fallback;
};

export const clr = c => {
  const theme = pageTheme();
  if (!c) return defaultTileColor(theme);
  return tileColor(c, theme) || cssColor(c, defaultTileColor(theme));
};

/** The ink for a solid tile fill. @param {string} fill @returns {'light'|'dark'} */
const solidInk = fill => toneForColor(fill) ?? (pageTheme() === 'light' ? 'dark' : 'light');

/** Paints a solid tile and the ink of what sits on it.
    @param {HTMLElement} node @param {string|undefined} colour as stored */
export function paintSolidTile(node, colour) {
  const fill = clr(colour);
  node.style.background = fill;
  node.style.color = solidInk(fill) === 'dark' ? 'var(--on-tint-dark)' : 'var(--on-tint)';
}

/** How a tile shows. `ink` is the tone of what sits on it. Clear mode makes
    every tile glass.
    @param {string} colour as stored @returns {{ fill: string, glass: boolean, ink: 'light'|'dark' }} */
export function tileLook(colour) {
  const fill = clr(colour);
  if (clearTiles()) return { fill, glass: true, ink: 'light' };
  return { fill, glass: colour === 'clear', ink: solidInk(fill) };
}

/** Loads an icon down its fallback chain.
    @param {HTMLImageElement} img @param {string} raw as stored
    @param {() => void} exhausted called when no file loads */
export function loadIcon(img, raw, exhausted) {
  const chain = iconChain(raw);
  if (!chain.length) return exhausted();
  let step = 0;
  const next = () => {
    step++;
    if (step < chain.length) img.src = chain[step];
    else exhausted();
  };
  img.onerror = next;
  /* A 403 fires load, not onerror. A blocked image has zero dimensions. */
  img.onload = () => {
    if (img.naturalWidth === 0) next();
  };
  img.src = chain[0];
}
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
/** The first visible character, upper-cased. Indexing a string splits an emoji
    into half a surrogate pair, which draws as a replacement box.
    @param {string|null|undefined} text @returns {string} */
export const initial = text => {
  for (const { segment } of GRAPHEMES.segment(text || '?')) return segment.toUpperCase();
  return '?';
};
/** A name for a translated sentence, isolated so its punctuation stays with it
    in the other direction.
    @param {string} text @returns {string} */
export const isolate = text => `\u2068${text}\u2069`;
/* The plate is a colour the user chose, so the ink has to be measured from it.
   White on the palette's own yellow reads at 1.5:1. */
/** @param {string} l @param {number} sz @param {string} plate @param {'light'|'dark'} [ink] wins over the plate's */
export const letterTile = (l, sz, plate, ink) => {
  const e = mk('span');
  e.className = 'fb';
  /* A right-to-left page mirrors a lone bracket: "<" draws as ">". */
  e.dir = 'ltr';
  const tone = ink ?? toneForColor(plate) ?? (pageTheme() === 'light' ? 'dark' : 'light');
  if (tone === 'dark') e.classList.add('fb-on-light');
  e.style.fontSize = Math.round(sz * 0.32) + 'px';
  e.textContent = initial(l);
  return e;
};
export { esc } from '/js/html.js?v=48f9dc21';

/* A name the user typed has its own direction. Without that an English name
   inside a Persian dashboard lays out right-to-left and an over-long one loses
   its head rather than its tail.

   The isolation goes on a <bdi> around the text, not on the block. `dir` sets
   alignment as well as bidi, so a Latin name on the block dragged its whole row
   to the other edge: a title and its subtitle ended up on opposite sides.

   @param {HTMLElement} node @param {string} text @returns {HTMLElement} */
export const setUserText = (node, text) => {
  node.textContent = '';
  const bdi = mk('bdi');
  bdi.textContent = text;
  node.appendChild(bdi);
  return node;
};

/** @param {boolean} address @returns {'ltr'|'auto'} */
export const userDir = address => (address ? 'ltr' : 'auto');

/* For a one-line box that truncates. A <bdi> inside it leaves the box's own
   direction to the page, and a Latin name in a Persian page then loses its
   head. The box's CSS must align it to the page edge.

   @param {HTMLElement} node @param {string} text @param {boolean} [address] */
export const setUserLine = (node, text, address = false) => {
  node.dir = userDir(address);
  node.textContent = text;
  return node;
};

/** @type {WeakMap<Element, ReturnType<typeof setTimeout>>} */
const liveTimers = new WeakMap();

/** Clears the region first, so the same text is read again.
    @param {Element} node @param {string} text */
export function setLiveText(node, text) {
  clearTimeout(liveTimers.get(node));
  liveTimers.delete(node);
  if (!text || node.textContent !== text) {
    node.textContent = text;
    return;
  }
  node.textContent = '';
  liveTimers.set(
    node,
    setTimeout(() => {
      liveTimers.delete(node);
      node.textContent = text;
    }, 50),
  );
}

/* A centred label that ellipsises. The block's direction decides which end is
   cut, so it takes dir="auto" and no <bdi>: dir="auto" skips text inside a bdi
   and would resolve to ltr.

   @param {HTMLElement} node @param {string} text @returns {HTMLElement} */
export const setCentredText = (node, text) => {
  node.dir = 'auto';
  node.textContent = text;
  return node;
};

/* A page strip is laid out in the page's direction, so the next page sits to the
   left in one direction and to the right in the other. translateX has no logical
   form, and a strip moved the wrong way leaves the screen: 1 where a page
   advances leftwards, -1 where it advances rightwards.

   The same number mirrors the inputs. A leftward drag and the right arrow ask
   for the next page in one direction and the previous page in the other. */
export const pageDir = () => (getComputedStyle(document.documentElement).direction === 'rtl' ? -1 : 1);

/* A tile label is one line and ellipsises. The full name is on the anchor's
   accessible name either way, so this is for a pointer: a tooltip only where the
   text is actually cut, because one on every tile is noise.

   @param {ParentNode} [root] */
export function titleWhenTruncated(root = document) {
  for (const label of root.querySelectorAll('.ilabel, .dyn-mob-label, .dyn-fold-label')) {
    const tile = /** @type {HTMLElement|null} */ (label.closest('a, button'));
    if (!tile) continue;
    const text = label.textContent || '';
    if (label.scrollWidth > label.clientWidth + 1) tile.title = text;
    else if (tile.title === text) tile.removeAttribute('title');
  }
}

/* Strip quotes, parens and backslashes. A user URL must not break out of a CSS
   url('...') wrapper. */
export const sanitizeCssUrl = u => String(u || '').replace(/['"\\()]/g, '');

/* ── Typed element lookups ───────────────────────────────────────────────────
   None of these check for null. They look up elements the page itself renders,
   so a missing one is a bug in the markup. */

/** @param {string} id @returns {HTMLElement} */
export const el = id => /** @type {HTMLElement} */ (document.getElementById(id));

/** A form control: input, select or textarea.
    @param {string} id @returns {HTMLInputElement} */
export const inp = id => /** @type {HTMLInputElement} */ (document.getElementById(id));

/** @param {string} sel @param {ParentNode} [root]
    @returns {HTMLElement} */
export const q = (sel, root = document) => /** @type {HTMLElement} */ (root.querySelector(sel));

/** @param {string} sel @param {ParentNode} [root]
    @returns {HTMLInputElement} */
export const qi = (sel, root = document) => /** @type {HTMLInputElement} */ (root.querySelector(sel));

/** @param {string} sel @param {ParentNode} [root]
    @returns {HTMLElement[]} */
export const qa = (sel, root = document) => /** @type {HTMLElement[]} */ ([...root.querySelectorAll(sel)]);

/** The form control an event came from.
    @param {Event} e @returns {HTMLInputElement} */
export const tgt = e => /** @type {HTMLInputElement} */ (e.target);

/** @param {HTMLInputElement} field */
export function plainInput(field) {
  field.setAttribute('autocapitalize', 'none');
  field.setAttribute('autocorrect', 'off');
  field.setAttribute('spellcheck', 'false');
}

/** Focus the first candidate that is attached, enabled and rendered.
    @param {...(Element|null|undefined)} els @returns {boolean} whether one took focus */
export function focusFirst(...els) {
  for (const e of els) {
    const h = /** @type {HTMLElement & { disabled?: boolean }} */ (e);
    if (!h?.isConnected || h.disabled || h.hidden || !h.getClientRects().length) continue;
    h.focus();
    if (document.activeElement === h) return true;
  }
  return false;
}

/** @param {Element} parent @param {number} current */
export function inertAllBut(parent, current) {
  [...parent.children].forEach((child, i) => {
    if (i === current) child.removeAttribute('inert');
    else child.setAttribute('inert', '');
  });
}

export const ICON_R = 0.26;

/** @param {HTMLElement} w @param {{ fill: string, glass: boolean }} look */
function paintPlate(w, look) {
  w.style.setProperty('--tc', look.fill);
  w.style.backgroundColor = look.glass ? '' : look.fill;
  w.classList.toggle('plate-clear', look.glass);
  w.classList.toggle('glass-surface', look.glass);
}

/** @param {'light'|'dark'} ink */
const settingsGlyph = ink => (ink === 'dark' ? SETTINGS_ICON_LIGHT : SETTINGS_ICON);

/* breg is passed in to avoid a circular import. */
export function mkWrap(item, sz, r, isz, cls, breg) {
  const w = mk('div');
  w.className = cls ? `plate ${cls}` : 'plate';
  const colour = item.system === 'settings' ? 'auto' : (item.color ?? '');
  const look = tileLook(colour);
  w.dataset.color = colour;
  w.style.cssText = `width:${sz}px;height:${sz}px;border-radius:${r}px;position:relative;flex-shrink:0;overflow:visible;display:flex;align-items:center;justify-content:center;`;
  paintPlate(w, look);
  /* Read when drawn. An icon can fail after a theme change. */
  const letter = () => {
    const now = tileLook(colour);
    return letterTile(item.label, sz, now.fill, now.ink);
  };
  const rawIcon = item.iconUrl || '';
  if (item.system === 'settings') {
    const si = Math.min(sz, Math.round(isz * 1.22));
    const img = mk('img', { src: settingsGlyph(look.ink), alt: '', draggable: false });
    img.setAttribute('aria-hidden', 'true');
    img.className = 'settings-glyph';
    img.style.cssText = `width:${si}px;height:${si}px;object-fit:contain;position:relative;z-index:3;`;
    img.onerror = () => img.replaceWith(letter());
    w.appendChild(img);
  } else if (rawIcon) {
    const img = mk('img', { alt: '', loading: 'lazy', draggable: false });
    img.setAttribute('aria-hidden', 'true');
    img.style.cssText = `width:${isz}px;height:${isz}px;object-fit:contain;position:relative;z-index:3;`;
    w.appendChild(img);
    loadIcon(img, rawIcon, () => img.replaceWith(letter()));
  } else w.appendChild(letter());
  if (
    breg &&
    (item.monitoring?.healthcheck?.enabled ||
      item.monitoring?.activity?.enabled ||
      item.monitoring?.staticBadge?.enabled ||
      item.container ||
      item.badge?.enabled)
  ) {
    const b = mk('div');
    b.className = 'badge';
    w.appendChild(b);
    breg(item.id, b);
  }
  return w;
}

/** @param {HTMLElement} holder @param {'light'|'dark'} ink */
function retoneContent(holder, ink) {
  holder.querySelector(':scope > .fb, :scope > .folder-mini-fb')?.classList.toggle('fb-on-light', ink === 'dark');
  const img = /** @type {HTMLImageElement|null} */ (holder.querySelector(':scope > img'));
  if (img?.classList.contains('settings-glyph')) img.src = settingsGlyph(ink);
}

/** Repaints every tile for the current theme and display mode.
    @param {ParentNode} [root] */
export function rethemeTiles(root = document) {
  for (const node of root.querySelectorAll('.plate[data-color]')) {
    const w = /** @type {HTMLElement} */ (node);
    const look = tileLook(w.dataset.color ?? '');
    paintPlate(w, look);
    retoneContent(w, look.ink);
  }
  for (const node of root.querySelectorAll('.folder-mini-bg[data-color]')) {
    const m = /** @type {HTMLElement} */ (node);
    const look = miniLook(m.dataset.color ?? '');
    m.style.background = look.fill;
    retoneContent(m, look.ink);
  }
}

/** A folder's miniature tile. Clear mode gives it the tile glass.
    @param {string} colour as stored */
export function miniLook(colour) {
  const look = tileLook(colour);
  return look.glass ? { fill: 'var(--clear-glass)', ink: look.ink } : look;
}

/** @param {any[]} items */
export const isDashboardEmpty = items => !(items || []).some(i => i && !i.system && !i.hidden);

/* Keep this on the body. A child of the page strip counts as a page.

   @param {any[]} items */
export function renderEmptyState(items) {
  document.querySelector('.empty-state')?.remove();
  if (!isDashboardEmpty(items)) return;

  const box = mk('div');
  box.className = 'empty-state';
  const mark = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  mark.setAttribute('class', 'sy-icon empty-state-mark');
  mark.setAttribute('aria-hidden', 'true');
  mark.setAttribute('focusable', 'false');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#sy-solid-logo');
  mark.append(use);
  const title = mk('h2');
  title.className = 'empty-state-title';
  title.textContent = t('home.emptyTitle');
  const sub = mk('p');
  sub.className = 'empty-state-sub';
  sub.textContent = t('home.emptyBody');
  const btn = mk('a', { href: '/admin/' });
  btn.className = 'empty-state-btn';
  btn.textContent = t('home.emptyAction');
  const hint = mk('a', { href: '/admin/#general' });
  hint.className = 'empty-state-hint';
  hint.textContent = t('home.emptyImportLink');
  box.append(mark, title, sub, btn, hint);
  document.body.appendChild(box);
}
