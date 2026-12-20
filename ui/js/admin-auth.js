import { announce, apiGet, apiPost } from '/js/admin-shared.js?v=dc684768';
import { initI18n, t } from '/js/i18n.js?v=b85e8a06';
import { loginErrorAdvice, serviceErrorAdvice } from '/js/admin-error.js?v=f4addcd7';
import { passwordMeter, contextWords, meterColor } from '/js/password-policy.js?v=e16ebd1a';
import { el, inp as inpById, isolate, qa, returnPath, setLiveText } from '/js/utils.js?v=2e77b757';
import { blockingScreenFor, showBlockingScreen } from '/js/config-recovery.js?v=59a4cf80';
import { fillUsernames, setRevealed, wireReveal } from '/js/password-reveal.js?v=91f12746';
import { trackKeyboard } from '/js/keyboard-inset.js?v=04c6fe98';

/** @typedef {{ name: string, elsewhere?: boolean }} Service */

/** @param {() => void} onLogin @param {{ key: string, owner?: boolean } | null} [result] what a sign-in elsewhere came to */
export async function checkAuth(onLogin, result = null) {
  try {
    const d = await apiGet('/api/auth/check');
    if (!d.enabled || d.authenticated) return true;
    await initI18n(d.language || 'en');
    document.title = t('nav.pageTitle');
    showLoginScreen(onLogin, { service: d.signIn, result });
    return false;
  } catch (e) {
    if (e.status === 401) {
      showLoginScreen(onLogin);
      return false;
    }
    return !blockingScreenFor(e);
  }
}

/** Show the sign-in box over whatever is on screen, and resolve once the person
    is back in. A modal dialog, so it stacks above an open dialog and a
    half-filled editor underneath survives.

    @returns {Promise<boolean>} */
export function requireLogin() {
  /* Offer no login service here. Leaving the page loses the open editor. */
  return new Promise(resolve => {
    showLoginScreen(() => resolve(true));
  });
}

/** @type {HTMLElement|null} */
let focusBefore = null;
let revealWired = false;
/** @type {(() => void)|null} */
let stopKeyboard = null;

/** Shows the dots of a `.sv-btn` when an answer takes longer than 300 ms.
    @param {HTMLElement} btn @returns {() => void} stops them */
function waitDots(btn) {
  const timer = setTimeout(() => btn.classList.add('busy'), 300);
  return () => {
    clearTimeout(timer);
    btn.classList.remove('busy');
  };
}

/** @param {() => void} onLogin
    @param {{ service?: Service, result?: { key: string, owner?: boolean } | null }} [opts] */
function showLoginScreen(onLogin, { service, result } = {}) {
  const s = /** @type {HTMLDialogElement|null} */ (el('login-screen'));
  const btn = inpById('login-btn');
  const pw = inpById('login-pw');
  const err = el('login-err');
  const rev = /** @type {HTMLButtonElement|null} */ (el('login-reveal'));
  let signedIn = false;
  if (rev && pw && !revealWired) {
    revealWired = true;
    wireReveal(rev, [pw]);
  }
  if (s) {
    s.oncancel = e => e.preventDefault();
    /* Keep. A browser closes a modal on repeated Escape even when cancel is
       prevented, which leaves the page without a way to sign in. */
    s.onclose = () => {
      if (signedIn || !s.isConnected) return;
      s.showModal();
      pw?.focus();
    };
    if (!s.open) {
      focusBefore = /** @type {HTMLElement|null} */ (document.activeElement);
      s.showModal();
      stopKeyboard ??= trackKeyboard(s);
    }
  }

  function clearError() {
    if (err) err.style.display = 'none';
    pw?.removeAttribute('aria-invalid');
    pw?.removeAttribute('aria-describedby');
  }

  /** @param {{ key: string, vars?: Record<string, unknown>, owner?: boolean }} advice @param {boolean} invalid */
  function showError(advice, invalid) {
    if (!err) return;
    const text = t(advice.key, advice.vars);
    setLiveText(err, advice.owner ? `${t('login.usePassword')} ${text}` : text);
    err.style.display = 'block';
    if (invalid) pw?.setAttribute('aria-invalid', 'true');
    pw?.setAttribute('aria-describedby', 'login-err');
  }

  async function doLogin() {
    if (btn) btn.disabled = true;
    const stopDots = btn && waitDots(btn);
    try {
      await apiPost('/api/auth/login', { password: pw?.value || '' });
      signedIn = true;
      if (pw) pw.value = '';
      if (rev && pw) setRevealed([rev], [pw], false);
      stopKeyboard?.();
      stopKeyboard = null;
      s?.close();
      if (focusBefore?.isConnected && focusBefore !== document.body) focusBefore.focus();
      focusBefore = null;
      onLogin?.();
    } catch (e) {
      const screen = blockingScreenFor(e);
      if (screen) {
        signedIn = true;
        stopKeyboard?.();
        stopKeyboard = null;
        s?.close();
        await showBlockingScreen(screen);
        return;
      }
      const advice = loginErrorAdvice(e);
      showError(advice, advice.key === 'login.incorrect');
      if (pw) {
        pw.value = '';
        pw.focus();
      }
    } finally {
      stopDots?.();
      if (btn) btn.disabled = false;
    }
  }

  wireService(service, advice => showError(advice, false), clearError);
  if (result) showError(result, false);

  const form = /** @type {HTMLFormElement|null} */ (el('login-form'));
  if (form) {
    fillUsernames(form);
    form.onsubmit = e => {
      e.preventDefault();
      if (btn?.disabled) return;
      clearError();
      if (pw?.validity.valueMissing) {
        showError({ key: 'login.empty' }, true);
        pw.focus();
        return;
      }
      doLogin();
    };
  }
  pw?.focus();
}

/** @param {Service | undefined} service
    @param {(advice: ReturnType<typeof serviceErrorAdvice>) => void} showError @param {() => void} clearError */
function wireService(service, showError, clearError) {
  const btn = el('login-service');
  const note = el('login-service-note');
  if (!btn || !note) return;
  const here = !!service && !service.elsewhere && window.isSecureContext;
  btn.hidden = !here;
  note.hidden = !service || here;
  if (!service) return;
  const name = isolate(service.name);
  if (!here) {
    note.textContent = t('login.serviceElsewhere', { name });
    return;
  }
  const label = btn.querySelector('.sv-lbl');
  if (label) label.textContent = t('login.signInWith', { name });
  /* Not `disabled`: that drops the focus, and a failed start returns to it. */
  /** @type {(() => void) | null} */
  let stopDots = null;
  const setBusy = on => {
    stopDots?.();
    stopDots = on ? waitDots(btn) : null;
    for (const attr of ['aria-busy', 'aria-disabled'])
      if (on) btn.setAttribute(attr, 'true');
      else btn.removeAttribute(attr);
  };
  btn.onclick = async () => {
    if (btn.getAttribute('aria-busy') === 'true') return;
    clearError();
    setBusy(true);
    try {
      const dashboard = returnPath(location.search, location.origin) !== null;
      const { url } = await apiPost('/api/auth/oidc/start', { dashboard });
      location.assign(url);
      /* The browser may stay, when the person keeps unsaved changes. */
      setTimeout(() => setBusy(false), 3000);
    } catch (e) {
      setBusy(false);
      showError(serviceErrorAdvice(e));
    }
  };
}

export function wirePasswordStrength(inputId, barsId, hintId) {
  const inp = inpById(inputId);
  const bars = qa('.pwbar', el(barsId));
  const hint = el(hintId);
  if (!inp || !bars?.length) return;
  const words = contextWords(location.hostname);
  let band = passwordMeter('', words).key;
  const paint = () => {
    const { lit, tone, key, vars } = passwordMeter(inp.value, words);
    bars.forEach((b, i) => {
      b.style.background = i < lit ? meterColor(tone) : '';
    });
    const text = t(key, vars);
    if (hint) hint.textContent = text;
    if (key !== band) {
      band = key;
      announce(text);
    }
  };
  inp.addEventListener('input', paint);
  paint();
}
