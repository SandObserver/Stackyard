// @ts-check
const { test, expect } = require('@playwright/test');
const { seedConfig, app } = require('./helpers');

test.beforeEach(async ({ request }) => {
  await seedConfig(request, { items: [app('alpha', 'Alpha')] });
});

/** @param {import('@playwright/test').Page} page */
const openGeneral = async page => {
  await page.goto('/admin/#general');
  await expect(page.locator('body.authed')).toBeAttached();
  await expect(page.locator('#gen-main')).toBeVisible();
};

/** @param {import('@playwright/test').Page} page @param {string} id @param {string} value */
const setField = (page, id, value) =>
  page.evaluate(
    ([field, v]) => {
      const node = /** @type {HTMLInputElement} */ (document.getElementById(field));
      node.value = v;
      node.dispatchEvent(new Event('change', { bubbles: true }));
    },
    [id, value],
  );

/** @param {import('@playwright/test').Page} page @param {object} reply */
const probeAnswers = (page, reply) => page.route('**/api/docker/test', route => route.fulfill({ json: reply }));

test('Docker Socket and Proxmox open their own screens and come back to their rows', async ({ page }) => {
  await openGeneral(page);
  const docker = page.getByRole('button', { name: /^Docker Socket/ });
  await docker.click();
  await expect(page.locator('#gen-docker')).toBeVisible();
  await expect(page.locator('#gen-main')).toBeHidden();
  await expect(page.locator('#gen-docker .sec-title')).toBeFocused();
  await expect(page.locator('#gen-docker .sec-hdr-actions #srv-save')).toBeAttached();

  await page.locator('#gen-docker [data-gen-back]').click();
  await expect(page.locator('#gen-main')).toBeVisible();
  await expect(docker).toBeFocused();
  await expect(page.locator('#gen-main .sec-hdr-actions #srv-save')).toBeAttached();

  await page.getByRole('button', { name: /^Proxmox/ }).click();
  await expect(page.locator('#gen-proxmox')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#gen-main')).toBeVisible();
  await expect(page.locator('#gen-proxmox')).toBeHidden();
});

test('a section picked in the sidebar or tab bar leaves the second screen', async ({ page }) => {
  await openGeneral(page);
  await page.getByRole('button', { name: /^Proxmox/ }).click();
  await expect(page.locator('#gen-proxmox')).toBeVisible();
  await page.locator('.nl[data-sec="display"]:visible, .mtab[data-sec="display"]:visible').first().click();
  await expect(page).toHaveURL(/#display$/);
  await expect(page.locator('#sec-display')).toBeVisible();
  await expect(page.locator('#sec-general')).toBeHidden();
  await page.locator('.nl[data-sec="general"]:visible, .mtab[data-sec="general"]:visible').first().click();
  await expect(page.locator('#gen-main')).toBeVisible();
  await expect(page.locator('#gen-proxmox')).toBeHidden();
});

test('Connections stay on General with Health Checks off', async ({ page }) => {
  await openGeneral(page);
  await page.locator('label.tog:has(#srv-hc-en)').click();
  await expect(page.locator('#srv-hc-en')).not.toBeChecked();
  await expect(page.locator('#srv-show-healthy-row')).toBeHidden();
  await expect(page.getByRole('button', { name: /^Docker Socket/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Proxmox/ })).toBeVisible();
});

test('Test reports the Docker API version, or asks for an address first', async ({ page }) => {
  await probeAnswers(page, { ok: true, version: '1.47' });
  await openGeneral(page);
  await page.getByRole('button', { name: /^Docker Socket/ }).click();
  await page.locator('#docker-test').click();
  await expect(page.locator('#docker-status')).toHaveText('Enter the Docker Socket URL first.');
  await setField(page, 'srv-socket', 'http://socket-proxy:2375');
  await page.locator('#docker-test').click();
  await expect(page.locator('#docker-status')).toHaveText('Connected (Docker API 1.47)');
});

test('a socket address saved on its screen shows as set on General', async ({ page, request }) => {
  await probeAnswers(page, { ok: true, version: '1.47' });
  await openGeneral(page);
  await expect(page.locator('#go-docker-v')).toHaveText('Not set');
  await page.getByRole('button', { name: /^Docker Socket/ }).click();
  await setField(page, 'srv-socket', 'http://socket-proxy:2375');
  const saved = page.waitForResponse(r => r.url().endsWith('/api/config') && r.request().method() === 'POST');
  await page.locator('#srv-save').click();
  await saved;
  const { settings } = await (await request.get('/api/config')).json();
  expect(settings.server.socketProxyUrl).toBe('http://socket-proxy:2375');
  await page.locator('#gen-docker [data-gen-back]').click();
  await expect(page.locator('#go-docker-v')).toHaveText('Configured');
});

test('a wrong socket address saved from General opens its screen with the error', async ({ page }) => {
  await probeAnswers(page, {
    ok: false,
    fatal: true,
    error: 'Not a Docker socket proxy.',
    code: 'upstream.not-docker',
  });
  await openGeneral(page);
  await setField(page, 'srv-socket', 'http://10.0.0.9:80');
  await page.locator('#srv-save').click();
  await expect(page.locator('#gen-docker')).toBeVisible();
  await expect(page.locator('#gen-docker .field-err')).toBeVisible();
});

test('Show Healthy Badge on stores the badge as shown', async ({ page, request }) => {
  await openGeneral(page);
  await expect(page.locator('#srv-show-healthy')).not.toBeChecked();
  await page.locator('label.tog:has(#srv-show-healthy)').click();
  const saved = page.waitForResponse(r => r.url().endsWith('/api/config') && r.request().method() === 'POST');
  await page.locator('#srv-save').click();
  await saved;
  const { settings } = await (await request.get('/api/config')).json();
  expect(settings.server.hideHealthyBadge).toBe(false);
});

/** @param {import('@playwright/test').Page} page @param {boolean} animated */
const browserBack = (page, animated) =>
  page.evaluate(ua => {
    history.replaceState(null, '', '#general');
    dispatchEvent(new PopStateEvent('popstate', { state: null, hasUAVisualTransition: ua }));
    return document.getElementById('gen-main')?.getAnimations().length ?? -1;
  }, animated);

test('a back step the browser already animated shows General without a second motion', async ({ page }) => {
  await openGeneral(page);
  await page.getByRole('button', { name: /^Docker Socket/ }).click();
  await expect(page.locator('#gen-docker')).toBeVisible();
  expect(await browserBack(page, true)).toBe(0);
  await expect(page.locator('#gen-main')).toBeVisible();

  await page.getByRole('button', { name: /^Docker Socket/ }).click();
  await expect(page.locator('#gen-docker')).toBeVisible();
  expect(await browserBack(page, false)).toBeGreaterThan(0);
});

test('Back pressed with the keyboard shows General without motion', async ({ page }) => {
  await openGeneral(page);
  await page.getByRole('button', { name: /^Docker Socket/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#gen-docker')).toBeVisible();
  await page.locator('#gen-docker [data-gen-back]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#gen-main')).toBeVisible();
  expect(await page.evaluate(() => document.getElementById('gen-main')?.getAnimations().length)).toBe(0);
});

test('a reload on a second screen stays there, and Back still returns to General', async ({ page }) => {
  await openGeneral(page);
  await page.getByRole('button', { name: /^Docker Socket/ }).click();
  await expect(page).toHaveURL(/#general\/docker$/);
  await page.reload();
  await expect(page.locator('#gen-docker')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#gen-main')).toBeVisible();
  await expect(page).toHaveURL(/#general$/);
});
