// @ts-check
/* The Login Service screen and its sign-in button. The login service itself is
   answered here: the container under test cannot reach one. */

const { test, expect } = require('@playwright/test');
const { seedConfig, setInlineRow } = require('./helpers');

const PASSWORD = 'current password';
const ACCOUNT = { id: 'acct1', label: 'sam@example.com', connectedAt: Date.UTC(2026, 10, 3, 12) };
const STORED = {
  configured: true,
  name: 'Pocket ID',
  address: 'https://id.example.com',
  clientId: 'stackyard',
  callback: 'https://stackyard.example.com/api/auth/oidc/callback',
  accounts: [ACCOUNT],
};

/* The suite opens the container over plain http, where the sign-in button and
   the suggested callback address are left out.
   @param {import('@playwright/test').Page} page @param {boolean} secure */
const pretendHttps = (page, secure) =>
  page.addInitScript(value => Object.defineProperty(window, 'isSecureContext', { get: () => value }), secure);

test.beforeEach(({ page }) => pretendHttps(page, true));

/** @param {import('@playwright/test').Page} page @param {object} service
    @param {(body: any) => { status?: number, json: object }} [onSave] */
async function openService(page, service, onSave) {
  let current = service;
  /** @type {any[]} */
  const saves = [];
  await seedConfig(page.request, { items: [] });
  await page.route('**/api/auth/oidc', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: current });
    saves.push(route.request().postDataJSON());
    const answer = onSave ? onSave(saves.at(-1)) : { json: current };
    if (!answer.status) current = answer.json;
    return route.fulfill(answer);
  });
  await page.goto('/admin/#general');
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: /^Login Service/ }).click();
  await expect(page.locator('#gen-login-service')).toBeVisible();
  return saves;
}

const EMPTY = { configured: false, accounts: [] };

/** @param {import('@playwright/test').Page} page */
const openDetails = async page => {
  await page.getByRole('button', { name: /^Service Details/ }).click();
  await expect(page.locator('#gen-login-service-details')).toBeVisible();
};

/** @param {import('@playwright/test').Page} page */
const openChange = async page => {
  await openDetails(page);
  await page.getByRole('button', { name: 'Change Service…' }).click();
  return page.getByRole('dialog', { name: 'Change Service' });
};

/** @param {import('@playwright/test').Page} page @param {number} n */
const stepHead = (page, n) => page.locator(`#ls-step-${n}-h`);

/** @param {import('@playwright/test').Page} page */
async function fillService(page, { secret = 'a secret value' } = {}) {
  await page.getByRole('button', { name: 'I Added It' }).click();
  await expect(stepHead(page, 2)).toHaveAttribute('aria-expanded', 'true');
  const details = page.locator('#ls-step-2');
  await details.getByLabel('Issuer Address').fill('https://id.example.com');
  await details.getByLabel('Client ID').fill('stackyard');
  if (secret) await details.getByLabel('Client Secret').fill(secret);
  return details;
}

const SAVED_NO_ACCOUNT = { ...STORED, name: 'id.example.com', accounts: [] };

test('the checklist copies the callback, saves the service, then offers to connect an account', async ({ page }) => {
  const saves = await openService(page, EMPTY, () => ({ json: SAVED_NO_ACCOUNT }));
  await expect(page.locator('#ls-summary')).toBeHidden();
  await expect(page.locator('#srv-save')).toBeHidden();
  await expect(stepHead(page, 1)).toHaveAttribute('aria-expanded', 'true');
  await expect(stepHead(page, 2)).toBeDisabled();
  await expect(stepHead(page, 3)).toBeDisabled();
  const callback = new URL('/api/auth/oidc/callback', page.url()).href;
  await expect(page.locator('#ls-step-1')).toContainText(callback);

  const details = await fillService(page);
  await expect(stepHead(page, 1)).toHaveAccessibleName(/Step 1 of 3, done/);
  await expect(page.getByLabel('Client Secret')).toBeVisible();
  await details.getByRole('button', { name: 'Check and Save' }).click();
  await expect(stepHead(page, 3)).toHaveAttribute('aria-expanded', 'true');
  await expect(stepHead(page, 3)).toBeFocused();
  await expect(stepHead(page, 2)).toHaveAccessibleName(/Step 2 of 3, done/);
  await expect(page.locator('#ls-step-2 input[type="password"]').first()).toHaveValue('');
  expect(saves).toEqual([
    { address: 'https://id.example.com', clientId: 'stackyard', clientSecret: 'a secret value', name: '', callback },
  ]);

  await page.getByRole('button', { name: 'Later' }).click();
  await expect(page.locator('#ls-steps')).toBeHidden();
  await expect(page.locator('#ie-ls-name-v')).toHaveText('id.example.com');
  await expect(page.locator('#ls-connect')).toHaveText('Connect an Account…');
  await expect(page.locator('#ls-connect')).toBeFocused();
  await expect(page.locator('#srv-save')).toBeVisible();
  await expect(page.locator('#srv-save')).toBeDisabled();
});

test('a saved service with no account reopens at the last step until Later', async ({ page }) => {
  await openService(page, SAVED_NO_ACCOUNT);
  await expect(stepHead(page, 3)).toHaveAttribute('aria-expanded', 'true');
  await expect(stepHead(page, 1)).toHaveAccessibleName(/done/);
  await page.getByRole('button', { name: 'Later' }).click();
  await expect(page.locator('#ls-summary')).toBeVisible();
  await page.reload();
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: /^Login Service/ }).click();
  await expect(page.locator('#ls-summary')).toBeVisible();
  await expect(page.locator('#ls-steps')).toBeHidden();
});

test('a step that is done opens again and keeps what was typed', async ({ page }) => {
  await openService(page, EMPTY);
  const details = await fillService(page);
  await stepHead(page, 1).click();
  await expect(page.getByRole('button', { name: 'I Added It' })).toBeVisible();
  await expect(details.getByLabel('Client ID')).toBeHidden();
  await stepHead(page, 2).click();
  await expect(details.getByLabel('Client ID')).toHaveValue('stackyard');
  await expect(details.getByLabel('Client Secret')).toHaveValue('a secret value');
});

test('details corrected before an account is connected need the password', async ({ page }) => {
  const saves = await openService(page, SAVED_NO_ACCOUNT, body => ({
    json: { ...SAVED_NO_ACCOUNT, clientId: body.clientId },
  }));
  await stepHead(page, 2).click();
  const details = page.locator('#ls-step-2');
  await expect(details.getByLabel('Issuer Address')).toHaveValue(STORED.address);
  await details.getByLabel('Client ID').fill('corrected');
  await details.getByLabel('Client Secret').fill('s');
  await details.getByLabel('Client Secret').press('Enter');
  await expect(details.getByRole('alert')).toHaveText('Enter your Stackyard password.');
  await details.getByLabel('Current password').fill(PASSWORD);
  await details.getByLabel('Current password').press('Enter');
  await expect(stepHead(page, 3)).toHaveAttribute('aria-expanded', 'true');
  expect(saves).toHaveLength(1);
  expect(saves[0]).toMatchObject({ clientId: 'corrected', currentPassword: PASSWORD });
});

test('the last step connects with the password and goes where the server says', async ({ page, baseURL }) => {
  await openService(page, {
    ...SAVED_NO_ACCOUNT,
    callback: new URL('/api/auth/oidc/callback', baseURL).href,
  });
  await page.route('**/api/auth/oidc/connect', route =>
    route.request().postDataJSON().currentPassword === 'right'
      ? route.fulfill({ json: { ok: true, url: '/admin/?signin=algorithm' } })
      : route.fulfill({ status: 403, json: { error: 'x', kind: 'invalid', code: 'invalid.current-password' } }),
  );
  const account = page.locator('#ls-step-3');
  await account.getByLabel('Current password').fill('wrong');
  await account.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(account.getByRole('alert')).toHaveText('The current password is incorrect.');
  await account.getByLabel('Current password').fill('right');
  await account.getByLabel('Current password').press('Enter');
  await expect(page.locator('#toast-msg')).toContainText('The login service signs');
  await expect(stepHead(page, 3)).toBeFocused();
  expect(new URL(page.url()).search).toBe('');
});

test('a missing secret and a refused address are shown in the step, and nothing else is saved', async ({ page }) => {
  let configWrites = 0;
  const saves = await openService(page, EMPTY, () => ({
    status: 502,
    json: {
      error: 'x',
      kind: 'upstream',
      code: 'upstream.oidc-issuer',
      detail: { issuer: 'https://real.example.com' },
    },
  }));
  await page.route('**/api/config', route => {
    if (route.request().method() === 'POST') configWrites++;
    return route.continue();
  });
  const details = await fillService(page, { secret: '' });
  await details.getByRole('button', { name: 'Check and Save' }).click();
  await expect(details.getByRole('alert')).toHaveText('Enter the client secret from your login service.');
  await expect(details.getByLabel('Client Secret')).toHaveAttribute('aria-invalid', 'true');
  expect(saves).toHaveLength(0);

  await details.getByLabel('Client Secret').fill('s');
  await details.getByLabel('Client Secret').press('Enter');
  await expect(details.getByRole('alert')).toContainText('https://real.example.com');
  await expect(details.locator('.dlg-field:has([type="url"]) + [role="alert"]')).toBeVisible();
  await expect(details.getByLabel('Issuer Address')).toHaveAttribute('aria-invalid', 'true');
  expect(saves).toHaveLength(1);
  expect(configWrites).toBe(0);
});

test('unsaved settings keep Save in reach, and a refusal that returns while the last one slides away stays', async ({
  page,
}) => {
  await openService(page, SAVED_NO_ACCOUNT);
  await page.goBack();
  await setInlineRow(page, 'ie-ip', 'srv-ip', '192.0.2.10');
  await expect(page.locator('#srv-save')).toBeEnabled();
  await page.getByRole('button', { name: /^Login Service/ }).click();
  await expect(page.locator('#srv-save')).toBeVisible();
  const account = page.locator('#ls-step-3');
  await account.getByLabel('Current password').fill('a');
  await page.keyboard.press('Enter');
  await expect(account.getByRole('alert')).toHaveText('Save your changes first.');
  await page.waitForTimeout(300);
  await page.keyboard.type('b');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await expect(account.getByRole('alert')).toBeVisible();
});

test('an address that cannot be reached or trusted is marked in the step', async ({ page }) => {
  const answers = ['network.self-signed', 'network.refused'];
  await openService(page, EMPTY, () => ({ status: 400, json: { error: 'x', kind: 'network', code: answers.shift() } }));
  const details = await fillService(page);
  const save = details.getByRole('button', { name: 'Check and Save' });
  await save.click();
  await expect(details.getByRole('alert')).toContainText('does not trust');
  await expect(details.getByLabel('Issuer Address')).toHaveAttribute('aria-invalid', 'true');
  await save.click();
  await expect(details.getByRole('alert')).toContainText('refused the connection');
});

test('Change Service warns that accounts go and needs the password', async ({ page }) => {
  const saves = await openService(page, STORED, body => ({ json: { ...STORED, ...body, accounts: [] } }));
  await openDetails(page);
  await page.getByRole('button', { name: 'Change Service…' }).click();
  const sheet = page.getByRole('dialog', { name: 'Change Service' });
  await expect(sheet).toContainText('removes them');
  await expect(sheet.getByLabel('Issuer Address')).toHaveValue(STORED.address);
  await sheet.getByLabel('Client ID').fill('other');
  await sheet.getByLabel('Client Secret').fill('s');
  await sheet.getByRole('button', { name: 'Check and Save' }).click();
  await expect(sheet.getByRole('alert')).toHaveText('Enter your Stackyard password.');
  expect(saves).toHaveLength(0);
  await sheet.getByLabel('Current password').fill(PASSWORD);
  await sheet.getByRole('button', { name: 'Check and Save' }).click();
  await expect(sheet).toBeHidden();
  expect(saves).toHaveLength(1);
  expect(saves[0]).toMatchObject({ clientId: 'other', name: 'Pocket ID', currentPassword: PASSWORD });
});

test('Enter while Change Service is being checked sends nothing more', async ({ page }) => {
  /** @type {any[]} */
  const saves = [];
  await openService(page, STORED);
  const held = Promise.withResolvers();
  await page.route('**/api/auth/oidc', async route => {
    if (route.request().method() === 'GET') return route.fallback();
    saves.push(route.request().postDataJSON());
    await held.promise;
    return route.fulfill({ status: 403, json: { error: 'x', kind: 'invalid', code: 'invalid.current-password' } });
  });
  const sheet = await openChange(page);
  await sheet.getByLabel('Client Secret').fill('s');
  const password = sheet.getByLabel('Current password');
  await password.fill('wrong');
  for (let i = 0; i < 4; i++) await password.press('Enter');
  held.resolve(undefined);
  await expect(sheet.getByRole('alert')).toHaveText('The current password is incorrect.');
  expect(saves).toHaveLength(1);
  await password.press('Enter');
  await expect.poll(() => saves.length).toBe(2);
});

test('Change Service keeps the stored callback address and says so', async ({ page, baseURL }) => {
  const saves = await openService(page, STORED, body => ({ json: { ...STORED, ...body } }));
  const sheet = await openChange(page);
  await expect(sheet).toContainText('The callback address stays');
  await expect(sheet).toContainText(STORED.callback);
  await sheet.getByLabel('Client Secret').fill('s');
  await sheet.getByLabel('Current password').fill(PASSWORD);
  await sheet.getByRole('button', { name: 'Check and Save' }).click();
  await expect(sheet).toBeHidden();
  expect(saves[0].callback).toBe(STORED.callback);

  const here = new URL('/api/auth/oidc/callback', baseURL).href;
  await openService(page, { ...STORED, callback: here });
  await page.reload();
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: /^Login Service/ }).click();
  await expect(await openChange(page)).not.toContainText('The callback address stays');
});

test('the default name of a service on a port does not move to another service', async ({ page }) => {
  const service = { ...STORED, name: 'auth.example.com', address: 'https://auth.example.com:9443' };
  const saves = await openService(page, service, body => ({ json: { ...service, ...body } }));
  await expect(page.locator('#ie-ls-name-v')).toHaveClass(/\bis-ph\b/);
  const sheet = await openChange(page);
  await sheet.getByLabel('Issuer Address').fill('https://new.example.com');
  await sheet.getByLabel('Client Secret').fill('s');
  await sheet.getByLabel('Current password').fill(PASSWORD);
  await sheet.getByRole('button', { name: 'Check and Save' }).click();
  await expect(sheet).toBeHidden();
  expect(saves[0].name).toBe('');
});

test('a corrected secret does not stay in the page', async ({ page }) => {
  await openService(page, SAVED_NO_ACCOUNT, () => ({ json: SAVED_NO_ACCOUNT }));
  await stepHead(page, 2).click();
  const details = page.locator('#ls-step-2');
  await details.getByLabel('Client Secret').fill('corrected secret');
  await details.getByLabel('Current password').fill(PASSWORD);
  await details.getByRole('button', { name: 'Check and Save' }).click();
  await expect(stepHead(page, 3)).toBeFocused();
  for (const input of await details.locator('input[type="password"]').all()) await expect(input).toHaveValue('');
});

test('Later works when the browser stores nothing', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await openService(page, SAVED_NO_ACCOUNT);
  await page.getByRole('button', { name: 'Later' }).click();
  await expect(page.locator('#ls-summary')).toBeVisible();
  await expect(page.locator('#ls-connect')).toBeFocused();
});

test('the steps come back for a new service, not after the last account is removed', async ({ page }) => {
  const saves = await openService(page, STORED, body => ({ json: body.address ? SAVED_NO_ACCOUNT : EMPTY }));
  await page.route('**/api/auth/oidc/remove', route => route.fulfill({ json: { ...STORED, accounts: [] } }));
  await page.getByRole('button', { name: 'Remove sam@example.com' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('#ls-accounts')).toBeHidden();
  await page.route('**/api/auth/oidc', route =>
    route.request().method() === 'GET' ? route.fulfill({ json: { ...STORED, accounts: [] } }) : route.fallback(),
  );
  await page.reload();
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: /^Login Service/ }).click();
  await expect(page.locator('#ls-summary')).toBeVisible();

  await page.locator('#ls-remove').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Current password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Remove' }).click();
  const details = await fillService(page);
  await details.getByRole('button', { name: 'Check and Save' }).click();
  await expect(stepHead(page, 3)).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#ls-summary')).toBeHidden();
  expect(saves).toHaveLength(2);
});

test('a rename of a service that is gone says the setting changed elsewhere', async ({ page }) => {
  await openService(page, STORED, () => ({
    status: 400,
    json: { error: 'x', kind: 'invalid', code: 'invalid.oidc-secret' },
  }));
  await setInlineRow(page, 'ie-ls-name', 'ls-name', 'Home ID');
  await page.locator('#srv-save').click();
  await expect(page.locator('#toast-msg')).toContainText('was changed elsewhere');
});

test('a name typed while a save finishes stays, and can be saved', async ({ page }) => {
  const saves = await openService(page, STORED, body => ({ json: { ...STORED, name: body.name } }));
  const held = Promise.withResolvers();
  let reads = 0;
  await page.route('**/api/auth/oidc', async route => {
    if (route.request().method() === 'GET') {
      reads++;
      await held.promise;
    }
    return route.fallback();
  });
  await setInlineRow(page, 'ie-ls-name', 'ls-name', 'First');
  await page.locator('#srv-save').click();
  await expect.poll(() => reads).toBe(1);
  await setInlineRow(page, 'ie-ls-name', 'ls-name', 'Second');
  const answered = page.waitForResponse(r => r.url().endsWith('/api/auth/oidc') && r.request().method() === 'GET');
  held.resolve(undefined);
  await answered;
  await expect(page.locator('#srv-save')).toBeEnabled();
  await expect(page.locator('#ie-ls-name-v')).toHaveText('Second');
  await page.locator('#srv-save').click();
  await expect.poll(() => saves.map(s => s.name)).toEqual(['First', 'Second']);
});

test('a name left unsaved does not stop protection from being turned off', async ({ page }) => {
  const saves = await openService(page, STORED);
  let off = 0;
  await page.route('**/api/auth/toggle', route => {
    off++;
    return route.fulfill({ json: { ok: true } });
  });
  await setInlineRow(page, 'ie-ls-name', 'ls-name', 'Home ID');
  await page.locator('#gen-login-service [data-gen-back]').click();
  await page.locator('label.tog:has(#sec-en)').click();
  await page.locator('#srv-save').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Current password').fill(PASSWORD);
  await dialog.locator('.dlg-foot .btn').last().click();
  await expect.poll(() => off).toBe(1);
  expect(saves).toHaveLength(0);
});

test('a page that failed to load shows no sign-in result over the failure', async ({ page }) => {
  await page.route('**/api/config', route => route.fulfill({ status: 500, json: { error: 'x', kind: 'internal' } }));
  await page.goto('/admin/?signin=connected#general');
  await expect(page.locator('body.load-failed')).toBeAttached();
  await page.waitForTimeout(500);
  await expect(page.getByText('Account connected.')).toBeHidden();
});

test('a new button name is saved with Save, without a password, and the service stays', async ({ page }) => {
  const saves = await openService(page, STORED, body => ({ json: { ...STORED, name: body.name } }));
  await expect(page.locator('#ls-name-tip')).toContainText(/Sign in with \u2068?Pocket ID\u2069?/);
  await setInlineRow(page, 'ie-ls-name', 'ls-name', 'Home ID');
  await expect(page.locator('#ls-name-tip')).toContainText(/Sign in with \u2068?Home ID\u2069?/);
  await page.locator('#srv-save').click();
  await expect
    .poll(() => saves)
    .toEqual([{ name: 'Home ID', address: STORED.address, clientId: STORED.clientId, callback: STORED.callback }]);
  await expect(page.locator('#srv-save')).toBeDisabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Service Details is one page down, and Back returns to Login Service', async ({ page }) => {
  await openService(page, STORED);
  await openDetails(page);
  await expect(page.locator('#ls-address-v')).toHaveText(STORED.address);
  await expect(page.locator('#ls-callback-v')).toHaveText(STORED.callback);
  await page.goBack();
  await expect(page.locator('#gen-login-service')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Service Details/ })).toBeFocused();
  await page.goBack();
  await expect(page.locator('#gen-main')).toBeVisible();
});

test('leaving General from Service Details comes back to General itself', async ({ page }) => {
  await openService(page, STORED);
  await openDetails(page);
  await page.locator('.nl[data-sec="appearance"]:visible, .mtab[data-sec="appearance"]:visible').first().click();
  await page.locator('.nl[data-sec="general"]:visible, .mtab[data-sec="general"]:visible').first().click();
  await expect(page.locator('#gen-main')).toBeVisible();
  await expect(page.locator('#gen-login-service-details')).toBeHidden();
});

test('on a page that is not https, set-up cannot start and says why', async ({ page }) => {
  await pretendHttps(page, false);
  await openService(page, EMPTY);
  for (const n of [1, 2, 3]) await expect(stepHead(page, n)).toBeDisabled();
  await expect(page.getByRole('button', { name: 'I Added It' })).toBeHidden();
  await expect(page.locator('#ls-http-tip')).toBeVisible();
});

test('the service is removed with its own button, and the page is empty again', async ({ page }) => {
  const saves = await openService(page, STORED, () => ({ json: EMPTY }));
  await page.locator('#ls-remove').click();
  const dialog = page.getByRole('dialog', { name: 'Remove Login Service?' });
  await expect(dialog).toContainText('Your password keeps working.');
  await dialog.getByLabel('Current password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('#ls-summary')).toBeHidden();
  await expect(stepHead(page, 1)).toBeFocused();
  await expect(page.locator('#srv-save')).toBeHidden();
  expect(saves).toEqual([{ address: '', currentPassword: PASSWORD }]);
});

test.describe('copying the callback address', () => {
  /** @param {import('@playwright/test').Page} page @param {boolean} works */
  const openWithClipboard = async (page, works) => {
    await page.addInitScript(ok => {
      const copied = [];
      Object.assign(window, { copied });
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async text => {
            if (!ok) throw new Error('refused');
            copied.push(text);
          },
        },
      });
    }, works);
    await openService(page, STORED);
    await openDetails(page);
    return page.locator('#ls-copy');
  };
  const copiedCount = page => page.evaluate(() => /** @type {any} */ (window).copied.length);

  test('the button plays the copy, says Copied, then offers Copy again', async ({ page }) => {
    const btn = await openWithClipboard(page, true);
    const width = (await btn.boundingBox())?.width;
    await btn.click();
    await expect(btn).toHaveClass(/\bbusy\b/);
    await btn.click();
    expect(await copiedCount(page)).toBe(2);
    await expect(btn).toHaveClass(/\bdone\b/);
    await expect(btn.locator('.shf-done')).toHaveCSS('opacity', '1');
    expect((await btn.boundingBox())?.width).toBe(width);
    await expect(btn).not.toHaveClass(/\b(busy|done|go)\b/);
    await expect(page.locator('#toast')).not.toHaveClass(/\bshow\b/);
  });

  test('reduced motion goes straight to Copied', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const btn = await openWithClipboard(page, true);
    await btn.click();
    await expect(btn).toHaveClass(/\bdone\b/, { timeout: 400 });
    await expect(btn).not.toHaveClass(/\b(busy|go)\b/);
  });

  test('there is no Copy button without a clipboard', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    await openService(page, STORED);
    await openDetails(page);
    await expect(page.locator('#ls-callback-v')).toHaveText(STORED.callback);
    await expect(page.locator('#ls-copy')).toBeHidden();
  });

  test('a refused copy says so and never says Copied', async ({ page }) => {
    const btn = await openWithClipboard(page, false);
    await btn.click();
    await expect(page.locator('#toast-msg')).toContainText('Could not copy');
    await expect(btn).not.toHaveClass(/\b(busy|done)\b/);
  });
});

test('a service that could not be loaded says so and can be tried again', async ({ page }) => {
  await seedConfig(page.request, { items: [] });
  let fail = true;
  await page.route('**/api/auth/oidc', route =>
    fail ? route.fulfill({ status: 500, json: { error: 'x', kind: 'internal' } }) : route.fulfill({ json: STORED }),
  );
  await page.goto('/admin/#general');
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: /^Login Service/ }).click();
  await expect(page.locator('#ls-load-status')).toHaveText('Could not load');
  await expect(page.locator('#ls-summary')).toBeHidden();
  await expect(page.locator('#ls-steps')).toBeHidden();
  fail = false;
  await page.locator('#ls-retry').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#ie-ls-name-v')).toHaveText(STORED.name);
  await expect(page.locator('#srv-save')).toBeDisabled();
  await expect(page.locator('#gen-login-service .sec-title')).toBeFocused();
});

test('an account is removed only after the question, and keeps its name apart from the button', async ({ page }) => {
  await openService(page, STORED);
  /** @type {any[]} */
  const removed = [];
  await page.route('**/api/auth/oidc/remove', route => {
    removed.push(route.request().postDataJSON());
    return route.fulfill({ json: { ...STORED, accounts: [] } });
  });
  const remove = page.getByRole('button', { name: 'Remove sam@example.com' });
  await expect(remove).toHaveAccessibleDescription('Connected November 3, 2026');
  await remove.click();
  await expect(page.getByRole('dialog')).toContainText('November 3, 2026');
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('#ls-accounts')).toBeHidden();
  await expect(page.locator('#ls-connect')).toBeFocused();
  expect(removed).toEqual([{ id: 'acct1' }]);
});

test('focus stays on the page after a failed account removal, and after a removal over http', async ({ page }) => {
  await pretendHttps(page, false);
  await openService(page, STORED, () => ({ json: EMPTY }));
  await page.route('**/api/auth/oidc/remove', route => route.fulfill({ status: 500, json: { error: 'x' } }));
  const remove = page.getByRole('button', { name: 'Remove sam@example.com' });
  await remove.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('#toast')).toHaveClass(/\bshow\b/);
  await expect(remove).toBeFocused();

  await page.locator('#ls-remove').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Current password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('#ls-steps')).toBeVisible();
  await expect(page.locator('#gen-login-service .sec-title')).toBeFocused();
});

test('Connect at another address names the right one before it asks for a password', async ({ page }) => {
  await openService(page, STORED);
  await page.locator('#ls-connect').click();
  await expect(page.locator('#toast-msg')).toContainText('https://stackyard.example.com');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Connect asks for the password and goes where the server says', async ({ page, baseURL }) => {
  await openService(page, { ...STORED, callback: new URL('/api/auth/oidc/callback', baseURL).href });
  await page.route('**/api/auth/oidc/connect', route =>
    route.request().postDataJSON().currentPassword === 'right'
      ? route.fulfill({ json: { ok: true, url: '/admin/?signin=connected' } })
      : route.fulfill({ status: 403, json: { error: 'x', kind: 'invalid', code: 'invalid.current-password' } }),
  );
  await expect(page.locator('#ls-connect')).toHaveText('Connect Another Account…');
  await page.locator('#ls-connect').click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input').fill('wrong');
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('The current password is incorrect.');
  await dialog.locator('input').fill('right');
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText('Account connected.')).toBeVisible();
  await expect(page.locator('#gen-login-service')).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
});

test('a click while the login service loads does not light Save', async ({ page }) => {
  await seedConfig(page.request, { items: [] });
  /** @type {() => void} */
  let answer = () => {};
  const held = new Promise(resolve => {
    answer = () => resolve(null);
  });
  await page.route('**/api/auth/oidc', async route => {
    await held;
    return route.fulfill({ json: STORED });
  });
  const checked = page.waitForResponse('**/api/auth/check');
  await page.goto('/admin/#general');
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await checked;
  await page.getByRole('button', { name: /^Login Service/ }).click();
  await expect(page.locator('#ls-load')).toBeVisible();
  await page.locator('#gen-login-service .sec-title').click();
  await page.waitForTimeout(200);
  await expect(page.locator('#srv-save')).toBeDisabled();
  answer();
  await expect(page.locator('#ls-summary')).toBeVisible();
  await expect(page.locator('#srv-save')).toBeDisabled();
});

test('a long issuer address shows in full under its label on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const address = 'https://authentication.northwind-industries.example.com/application/o/stackyard-dashboard/';
  await openService(page, { ...STORED, address });
  await openDetails(page);
  const value = page.locator('#ls-address-v');
  await expect(value).toHaveText(address);
  const [label, box] = await Promise.all([value.locator('xpath=..').locator('.rl').boundingBox(), value.boundingBox()]);
  if (!label || !box) throw new Error('the row is not laid out');
  expect(box.y).toBeGreaterThanOrEqual(label.y + label.height);
  expect(await value.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
});

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  /** @param {import('@playwright/test').Page} page @param {string} url @param {object} [signIn] */
  const signedOut = async (page, url, signIn = { name: 'Pocket ID' }) => {
    await page.route('**/api/auth/check', route =>
      route.fulfill({ json: { enabled: true, authenticated: false, passwordSet: true, setupPrompted: true, signIn } }),
    );
    await page.goto(url);
    await expect(page.locator('#login-pw')).toBeFocused();
  };

  test('the button starts a sign-in that returns to the dashboard', async ({ page }) => {
    await signedOut(page, '/admin/?next=%2F');
    /** @type {any[]} */
    const starts = [];
    await page.route('**/api/auth/oidc/start', route => {
      starts.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true, url: '/health' } });
    });
    /** @type {string[]} */
    const alerts = [];
    page.on('dialog', dialog => {
      alerts.push(dialog.type());
      return dialog.accept();
    });
    await page.getByRole('button', { name: 'Sign in with' }).click();
    await page.waitForURL('**/health');
    expect(alerts, 'the sign-in screen has no changes to lose').toEqual([]);
    expect(starts).toEqual([{ dashboard: true }]);
  });

  test('an account that is not connected is told so, beside the password field', async ({ page }) => {
    await signedOut(page, '/admin/?signin=not-connected');
    await expect(page.locator('#login-err')).toContainText('not connected to Stackyard');
    await expect(page.locator('#login-pw')).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('the result leaves the address, and the way back to the dashboard stays', async ({ page }) => {
    await signedOut(page, '/admin/?next=%2F&signin=not-connected');
    await expect(page.locator('#login-err')).toContainText('not connected to Stackyard');
    expect(new URL(page.url()).search).toBe('?next=%2F');
    await page.reload();
    await expect(page.locator('#login-pw')).toBeFocused();
    await expect(page.locator('#login-err')).toBeHidden();
  });

  test('a slow sign-in shows the dots, in both buttons', async ({ page }) => {
    await signedOut(page, '/admin/');
    /** @type {() => void} */
    let answer = () => {};
    for (const path of ['oidc/start', 'login'])
      await page.route(`**/api/auth/${path}`, async route => {
        await new Promise(resolve => {
          answer = () => resolve(null);
        });
        return route.fulfill({ status: 502, json: { error: 'x', kind: 'network', code: 'network.refused' } });
      });
    const service = page.locator('#login-service');
    await service.click();
    await expect(service).toHaveClass(/\bbusy\b/);
    await expect(service.locator('.sv-i')).toHaveCSS('opacity', '1');
    await expect(service).toHaveAccessibleName(/^Sign in with/);
    answer();
    await expect(page.locator('#login-err')).toBeVisible();
    await expect(service).not.toHaveClass(/\bbusy\b/);

    const signIn = page.locator('#login-btn');
    await page.locator('#login-pw').fill('anything');
    await signIn.click();
    await expect(signIn).toHaveClass(/\bbusy\b/);
    answer();
    await expect(signIn).not.toHaveClass(/\bbusy\b/);
    await expect(signIn).toBeEnabled();
  });

  test('a login service that is down leaves the password working', async ({ page }) => {
    await signedOut(page, '/admin/');
    await page.route('**/api/auth/oidc/start', route =>
      route.fulfill({ status: 502, json: { error: 'x', kind: 'network', code: 'network.refused' } }),
    );
    /* By keyboard: Safari gives no focus to a button that is clicked. */
    await page.locator('#login-service').press('Enter');
    await expect(page.locator('#login-err')).toHaveText('The login service did not answer. Your password still works.');
    await expect(page.locator('#login-service')).toBeEnabled();
    await expect(page.locator('#login-service')).toBeFocused();
    await expect(page.locator('#login-pw')).toBeEnabled();
  });

  test('a problem only the owner can fix names the password first', async ({ page }) => {
    await signedOut(page, '/admin/?signin=algorithm');
    await expect(page.locator('#login-err')).toHaveText(/^Your password still works\. The login service signs/);
  });

  test('a long service name stays inside the button, in a right-to-left language too', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    for (const language of ['en', 'fa'])
      for (const name of ['authentik.homelab.example.com', 'W'.repeat(40)]) {
        await page.route('**/api/auth/check', route =>
          route.fulfill({ json: { enabled: true, authenticated: false, language, signIn: { name } } }),
        );
        await page.goto('/admin/');
        await expect(page.locator('#login-service')).toContainText(name);
        const over = await page.locator('#login-service').evaluate(btn => {
          const range = document.createRange();
          range.selectNodeContents(/** @type {Element} */ (btn.querySelector('.sv-lbl')));
          const text = range.getBoundingClientRect();
          const box = btn.getBoundingClientRect();
          return Math.max(box.left - text.left, text.right - box.right);
        });
        expect(over, `${language} ${name}`).toBeLessThanOrEqual(0);
      }
  });

  test('another address says why there is no button', async ({ page }) => {
    await signedOut(page, '/admin/', { name: 'Pocket ID', elsewhere: true });
    await expect(page.locator('#login-service')).toBeHidden();
    await expect(page.locator('#login-service-note')).toContainText('open Stackyard at the https address');
  });

  test('a page that is not https says why there is no button', async ({ page }) => {
    await pretendHttps(page, false);
    await signedOut(page, '/admin/');
    await expect(page.locator('#login-service')).toBeHidden();
    await expect(page.locator('#login-service-note')).toBeVisible();
  });

  test('with no login service there is no button', async ({ page }) => {
    await page.goto('/admin/');
    await expect(page.locator('#login-pw')).toBeFocused();
    await expect(page.locator('#login-service')).toBeHidden();
    await expect(page.locator('#login-service-note')).toBeHidden();
  });
});
