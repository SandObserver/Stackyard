import { currentSectionId, parseAdminHash, resolveAdminSection } from '/js/admin-logic.js?v=8287b2ed';
import { fadeOpacity } from '/js/admin-shared.js?v=45f35325';
import { initGlideSelect, syncGlideSelect } from '/js/glide-select.js?v=fcf546f8';
import { t } from '/js/i18n.js?v=6224d6b3';
import { animateIcon } from '/js/icon-motion.js?v=11de06ea';
import { el, qa, storeGet, storeSet } from '/js/utils.js?v=0382af3e';

const STORE = 'admin_sec';

let shown = '';
let titled = false;
/** @type {Map<string, () => string>} */
const sectionHashes = new Map();

/** The address a section writes when it is picked, for a section that keeps
    more than its name there. @param {string} section @param {() => string} hashOf */
export function setSectionHash(section, hashOf) {
  sectionHashes.set(section, hashOf);
}

/** @type {Map<string, { leave?: () => void, open?: () => void }>} */
const sectionRoutes = new Map();

/** `leave` runs before another picked section writes its address. `open` runs
    when the address changes to one in the section.
    @param {string} section @param {{ leave?: () => void, open?: () => void }} route */
export function setSectionRoute(section, route) {
  sectionRoutes.set(section, route);
}

/** Call once the catalog has loaded. */
export function titleSettingsPage() {
  titled = true;
  const key = el('sec-' + shown)
    ?.querySelector('.sec-title[data-i18n]')
    ?.getAttribute('data-i18n');
  document.title = key ? t('nav.sectionTitle', { section: t(key) }) : t('nav.pageTitle');
}

export function scrollSettingsTop() {
  scrollTo(0, 0);
}

/** @param {string} sec */
const navIcon = sec => (sec === 'display' ? 'appearance' : sec);

/** Give each sidebar and tab bar icon its motion. */
export function animateNavIcons() {
  for (const b of document.querySelectorAll('.nl[data-sec], .mtab[data-sec]')) {
    const svg = b.querySelector('svg.ni');
    if (svg instanceof SVGSVGElement) animateIcon(svg, navIcon(/** @type {HTMLElement} */ (b).dataset.sec || ''), b);
  }
}

/** Show one Settings section at a time, picked from the sidebar, the tab bar or
    the address hash, and remember it for the next visit. */
export function initNav() {
  const links = qa('.nl, .mtab');
  const sections = qa('.sec', document).map(s => s.id.replace(/^sec-/, ''));
  shown = '';

  /* Do not scroll on the restoring first call. Only a picked section. */
  function show(requested, picked, ev) {
    const id = resolveAdminSection(requested, sections);
    if (id === null) return;
    if (requested && id !== currentSectionId(requested))
      console.warn('admin: unknown section', requested, '- showing', id);
    const changed = id !== shown;
    shown = id;
    qa('.sec', document).forEach(s => {
      s.hidden = s.id !== 'sec-' + id;
    });
    const keyboard = ev?.detail === 0;
    const tabbed = ev?.currentTarget instanceof Element && ev.currentTarget.matches('.mtab');
    if (picked && changed && !keyboard && !tabbed) fadeOpacity(el('sec-' + id));
    links.forEach(l => {
      const on = l.dataset.sec === id;
      l.classList.toggle('active', on);
      if (on) l.setAttribute('aria-current', 'page');
      else l.removeAttribute('aria-current');
    });
    syncGlideSelect(document, { snap: keyboard });
    storeSet(STORE, id);
    if (titled) titleSettingsPage();
    if (picked) scrollSettingsTop();
  }
  /* Never write the hash on a Back step entry. Dropping the step then crosses a
     fragment change, and the hashchange shows the section below the step. */
  let unwritten = false;
  function writeHash() {
    if (history.state !== null) return;
    unwritten = false;
    const want = sectionHashes.get(shown)?.() ?? `#${shown}`;
    if (shown && location.hash !== want) history.replaceState(null, '', want);
  }
  links.forEach(l =>
    l.addEventListener('click', e => {
      const from = shown;
      show(l.dataset.sec, true, e);
      if (shown !== from) sectionRoutes.get(from)?.leave?.();
      unwritten = true;
      writeHash();
    }),
  );
  addEventListener('popstate', () => {
    if (unwritten) writeHash();
  });
  const renamedHash = () => {
    const h = parseAdminHash(location.hash).section;
    if (h && currentSectionId(h) !== h) writeHash();
  };
  addEventListener('hashchange', e => {
    const next = parseAdminHash(location.hash).section;
    const oldURL = /** @type {HashChangeEvent} */ (e).oldURL;
    if (!oldURL || !next || currentSectionId(next) !== shown) show(next, true);
    renamedHash();
    if (next && currentSectionId(next) === shown) sectionRoutes.get(shown)?.open?.();
  });
  show(parseAdminHash(location.hash).section || storeGet(STORE));
  renamedHash();
  initGlideSelect();
}
