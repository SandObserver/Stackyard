// @ts-check
/* Choosing a language, and what the choice reaches. Every other translation
   check reads the catalogues or the source on disk. */

const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { seedConfig, dismissSetupPrompt, app } = require('./helpers');

const GERMAN_SAVE = 'Speichern';

async function seed(request, settings = {}) {
  await seedConfig(request, { items: [app('one', 'Sonarr'), app('two', 'Grafana')], settings });
  await dismissSetupPrompt(request);
}

/* ── choosing a language ──────────────────────────────────────────────────── */

test('a language chosen in Settings is saved and survives a reload', async ({ page, request }) => {
  await seed(request);
  await page.goto('/admin/');
  /* The picker is rebuilt when the config load finishes, which detaches an
     already-open list and loses the click on it. */
  await page.locator('body.authed').waitFor({ state: 'attached' });

  await page.locator('#lang-btn').click();
  await page.locator('#lang-list li[data-val="de"]').click();
  await page.locator('#srv-save').click();

  /* Read it back from the server, not from the page that just wrote it. */
  await expect.poll(async () => (await (await request.get('/api/config')).json()).settings?.language).toBe('de');

  /* Do not reload here. A language change reloads the page itself, and a second
     navigation aborts the first. */
  await expect(page.locator('#srv-save .sv-lbl')).toHaveText(GERMAN_SAVE);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});

test('the dashboard renders in the saved language', async ({ page, request }) => {
  await seed(request, { language: 'de' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

for (const [hint, message, retry] of [
  [null, 'Failed to load dashboard config.', 'Try Again'],
  ['de', 'Dashboard-Konfiguration konnte nicht geladen werden.', 'Erneut versuchen'],
]) {
  test(`a failed config load explains itself in ${hint ?? 'English'}`, async ({ page }) => {
    if (hint) await page.addInitScript(lang => localStorage.setItem('sy-boot', JSON.stringify({ lang })), hint);
    await page.route('**/api/config', route =>
      route.request().method() === 'GET'
        ? route.fulfill({ status: 500, json: { error: 'Disk full', kind: 'server' } })
        : route.fallback(),
    );
    await page.goto('/admin/');
    await page.locator('.nl[data-sec="dashboard"]').click();
    const fail = page.locator('#al .dash-load-fail');
    await expect(fail).toContainText(message);
    await expect(fail.getByRole('button', { name: retry })).toBeVisible();
    await expect(page.locator('#toast')).not.toContainText('toast.');
  });
}

test('Persian sets the direction as well as the language', async ({ page, request }) => {
  await seed(request, { language: 'fa' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});

test('the sign-in screen and its errors use the saved language', async ({ page, request }) => {
  const fa = JSON.parse(fs.readFileSync(path.join(__dirname, '../ui/i18n/fa.json'), 'utf8'));
  await seed(request, { language: 'fa' });
  await page.context().clearCookies();
  /* A real lockout here would block every later sign-in on this container. */
  await page.route('**/api/auth/login', route =>
    route.fulfill({ status: 429, json: { error: 'Too many attempts.', kind: 'blocked', code: 'blocked.rate-limit' } }),
  );
  await page.goto('/admin/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('#login-btn')).toHaveText(fa.login.signIn);
  await expect(page).toHaveTitle(fa.nav.pageTitle);
  await page.locator('#login-pw').fill('wrong-password');
  await page.locator('#login-btn').click();
  await expect(page.locator('#login-err')).toHaveText(fa.toast.tooManyAttempts);
});

/* A widget is an iframe and does not load the i18n module. The language must
   arrive on its URL. */
test('a widget frame is given the language', async ({ page, request }) => {
  await seedConfig(request, {
    items: [{ id: 'w1', type: 'widget', widgetType: 'clock', widgetSize: 'medium', label: 'Clock' }],
    settings: { language: 'fa' },
  });
  await dismissSetupPrompt(request);
  await page.goto('/');
  const frame = page.locator('iframe').first();
  await frame.waitFor({ state: 'attached' });
  expect(await frame.getAttribute('src')).toMatch(/[?&]lang=fa\b/);
});

/* ── the development locales ──────────────────────────────────────────────── */

test('the pseudolocale renders and is not offered as a language', async ({ page, request }) => {
  await seed(request);
  await page.goto('/admin/?lang=en-XA');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-XA');
  /* Every message is bracketed and accented, so the Save button is neither. */
  await expect(page.locator('#srv-save .sv-lbl')).toHaveText(/^\[.*\]$/);
  await expect(page.locator('#srv-save')).not.toHaveText('Save');

  await page.locator('#lang-btn').click();
  await expect(page.locator('#lang-list li[data-val="en-XA"]')).toHaveCount(0);
});

test('key mode names each string instead of translating it', async ({ page, request }) => {
  await seed(request);
  await page.goto('/admin/?lang=cimode');
  await expect(page.locator('#srv-save .sv-lbl')).toHaveText('common.save');
});

test('a development locale is not written to the config', async ({ page, request }) => {
  await seed(request, { language: 'de' });
  await page.goto('/admin/?lang=en-XA');
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await expect(page.locator('#srv-save .sv-lbl')).toHaveText(/^\[.*\]$/);

  await page.locator('#log-level-btn').click();
  await page.locator('#log-level-list li[data-val="error"]').click();
  await page.locator('#srv-save').click();

  const settings = async () => (await (await request.get('/api/config')).json()).settings;
  await expect.poll(async () => (await settings())?.logLevel).toBe('error');
  expect((await settings())?.language).toBe('de');
});

/* ── the words fit ────────────────────────────────────────────────────────── */

/* The pseudolocale pads every message by about 40%. Only undesigned overflow
   counts: text cut off with no ellipsis, or spilling out of its box. */
const CLIPPED = `() => {
  const out = [];
  for (const e of document.querySelectorAll('button, .rl, .nl, h1, h2, label, .grp-hdr')) {
    if (!e.offsetParent) continue;
    if (!e.textContent.trim()) continue;
    /* Screen-reader-only text is clipped to a 1px box on purpose. */
    if (e.closest('.visually-hidden')) continue;
    if (e.scrollWidth <= e.clientWidth + 1) continue;
    if (getComputedStyle(e).textOverflow === 'ellipsis') continue;
    out.push((e.id || e.className) + ': ' + e.textContent.trim().slice(0, 40));
  }
  return out;
}`;

for (const [name, url, loaded] of [
  ['the dashboard', '/?lang=en-XA', 'body.ready'],
  ['Settings', '/admin/?lang=en-XA', 'body.authed'],
]) {
  test(`${name} clips no text when every string is 40% longer`, async ({ page, request }) => {
    await seed(request);
    await page.goto(url);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-XA');
    await page.locator(loaded).waitFor({ state: 'attached' });
    const clipped = await page.evaluate(`(${CLIPPED})()`);
    expect(clipped, `these elements overflow their box:\n${JSON.stringify(clipped, null, 2)}`).toEqual([]);
  });
}

test('Settings clips no text at a narrow width', async ({ page, request }) => {
  await seed(request);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/?lang=en-XA');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-XA');
  await page.locator('body.authed').waitFor({ state: 'attached' });
  const clipped = await page.evaluate(`(${CLIPPED})()`);
  expect(clipped, `these elements overflow their box:\n${JSON.stringify(clipped, null, 2)}`).toEqual([]);
});
