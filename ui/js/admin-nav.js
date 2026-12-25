import { currentSectionId, resolveAdminSection } from '/js/admin-logic.js?v=303aa7c5';
import { fadeOpacity } from '/js/admin-shared.js?v=b1b80239';
import { initGlideSelect, syncGlideSelect } from '/js/glide-select.js?v=fcf546f8';
import { t } from '/js/i18n.js?v=b85e8a06';
import { animateIcon, pickIcon } from '/js/icon-motion.js?v=9e755088';
import { el, qa, storeGet, storeSet } from '/js/utils.js?v=bc53c376';

const STORE = 'admin_sec';

let shown = '';
let titled = false;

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
  function show(requested, picked, ev, from) {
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
    if (picked && changed && !keyboard) fadeOpacity(el('sec-' + id));
    links.forEach(l => {
      const on = l.dataset.sec === id;
      l.classList.toggle('active', on);
      if (on) l.setAttribute('aria-current', 'page');
      else l.removeAttribute('aria-current');
    });
    if (changed && !keyboard && from?.classList.contains('mtab')) {
      const svg = from.querySelector('svg.ni');
      if (svg instanceof SVGSVGElement) pickIcon(svg, id);
    }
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
    if (shown && location.hash !== `#${shown}`) history.replaceState(null, '', `#${shown}`);
  }
  links.forEach(l =>
    l.addEventListener('click', e => {
      show(l.dataset.sec, true, e, l);
      unwritten = true;
      writeHash();
    }),
  );
  addEventListener('popstate', () => {
    if (unwritten) writeHash();
  });
  const renamedHash = () => {
    const h = location.hash.slice(1);
    if (h && currentSectionId(h) !== h) writeHash();
  };
  addEventListener('hashchange', () => {
    show(location.hash.slice(1), true);
    renamedHash();
  });
  show(location.hash.slice(1) || storeGet(STORE));
  renamedHash();
  initGlideSelect();
}
