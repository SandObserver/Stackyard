import { initAboutLogo, initVersion } from '/js/admin-about.js?v=0cb7017c';
import { render } from '/js/admin-list.js?v=7744c5e7';
import { titleSettingsPage } from '/js/admin-nav.js?v=94e08e2e';
import { loadSettings } from '/js/admin-settings.js?v=186430ca';
import { syncPickerLabels } from '/js/admin-settings-controls.js?v=fc628cd7';
import { announce, apiGet, errorText, nameEditPen, toast } from '/js/admin-shared.js?v=45f35325';
import { collapsedFolders, state } from '/js/admin-state.js?v=064b9b85';
import {
  applyBackground,
  firstViewWait,
  rememberBackground,
  resolveBackground,
  showBackground,
} from '/js/background.js?v=82ac19e9';
import { html, setHtml } from '/js/html.js?v=48f9dc21';
import { initI18n, t } from '/js/i18n.js?v=6224d6b3';
import { loadLocalIcons } from '/js/icons.js?v=3f5b5a25';
import { q, qa, within } from '/js/utils.js?v=0382af3e';
import { bootHintLang, saveBootHint, wallpaperSettings } from '/js/wallpaper-cache.js?v=dfced102';

/** Load the config into the admin page, and show the wallpaper behind it.
    @param {{ writes: { loaded: (items: any[]) => void, drawn: () => void }, restore?: () => void }} page */
export function createPageLoad({ writes, restore }) {
  let bgCall = 0;
  let bgShown = false;
  let translated = false;

  async function applyBg() {
    const call = ++bgCall;
    const root = document.documentElement;
    const s = wallpaperSettings(state._settings);
    let bg = null;
    try {
      bg = await resolveBackground(s);
    } catch {}
    if (call !== bgCall) return;
    if (bg || !bgShown) rememberBackground(s, bg);
    if (bg) {
      const was = root.style.getPropertyValue('--bg-image');
      if (was === bg.image) applyBackground(root, bg);
      else showBackground(root, bg, { prev: bgShown && !!was, animate: document.body.classList.contains('loaded') });
      bgShown = true;
      return;
    }
    root.style.removeProperty('--boot-bg');
    if (!bgShown && s.type === 'unsplash') toast(t('toast.wallpaperUnavailable'), 'err');
  }

  async function load() {
    const iconsReq = loadLocalIcons();
    const widgetsReq = apiGet('/api/widgets').catch(() => null);
    const c = await apiGet('/api/config');
    await iconsReq;
    writes.loaded(c.items || []);
    state.items = c.items || [];
    state._settings = c.settings || {};
    saveBootHint({ lang: await initI18n(c.settings?.language || 'en') });
    translated = true;
    document.documentElement.classList.remove('lang-pending');
    qa('.ie-row').forEach(nameEditPen);
    titleSettingsPage();
    initVersion();
    initAboutLogo();
    syncPickerLabels();
    const wr = await widgetsReq;
    state._widgetReg = Object.create(null);
    (wr?.widgets || []).forEach(w => {
      state._widgetReg[w.name] = w;
    });
    state._widgetRejected = wr?.rejected || [];
    state.items.filter(i => i.type === 'folder').forEach(f => collapsedFolders.add(f.id));
    document.body.classList.add('authed');
    render();
    writes.drawn();
    /* Load the settings first. The app form reads the health check switch. */
    loadSettings(c, { applyBg });
    syncPickerLabels();
    restore?.();
    await within(applyBg(), firstViewWait());
  }

  /** Put the message and Try Again under the header of every section, and hide
      the controls, which would show and save blank values.
      @param {string} message */
  function showFailure(message) {
    qa('.load-fail').forEach(n => n.remove());
    for (const hdr of qa(
      '[data-gen-view] > .sec-hdr, #sec-display > .sec-hdr, #dash-list-view > .sec-hdr, #sec-about > .sec-hdr',
    )) {
      const box = document.createElement('div');
      box.className = 'load-fail';
      /* An inline onclick is blocked by the CSP. */
      setHtml(box, html`<p>${message}</p><button class="retry-btn" type="button">${t('home.retry')}</button>`);
      q('.retry-btn', box)?.addEventListener('click', () => location.reload());
      const title = hdr.nextElementSibling;
      (title?.classList.contains('sec-title') ? title : hdr).after(box);
    }
    document.body.classList.add('authed', 'load-failed');
    announce(message);
  }

  /** Load, or show the failure with a way to try again. */
  const loadOrShowFailure = () => {
    document.body.classList.remove('load-stopped');
    return load()
      .catch(async e => {
        if (!translated) {
          try {
            await initI18n(bootHintLang());
            translated = true;
          } catch {}
        }
        showFailure(t('toast.configLoadFailed', { err: errorText(e) }));
      })
      .finally(() => {
        document.documentElement.classList.remove('lang-pending');
        document.body.classList.add('loaded');
      });
  };

  return { load, applyBg, loadOrShowFailure };
}
