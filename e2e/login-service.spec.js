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

test('a new login service is saved with the callback address of this page', async ({ page }) => {
  const saves = await openService(page, { configured: false, accounts: [] }, body => ({
    json: { ...STORED, ...body, clientSecret: undefined, accounts: [] },
  }));
  await expect(page.locator('#srv-save')).toBeDisabled();
  await setInlineRow(page, 'ie-ls-name', 'ls-name', 'Pocket ID');
  await setInlineRow(page, 'ie-ls-address', 'ls-address', 'https://id.example.com');
  await setInlineRow(page, 'ie-ls-client', 'ls-client', 'stackyard');
  await setInlineRow(page, 'ie-ls-secret', 'ls-secret', 'a secret value');
  await expect(page.locator('#ie-ls-secret')).not.toContainText('a secret value');
  await page.locator('#srv-save').click();
  await expect(page.locator('#ie-ls-secret-v')).toHaveText('Configured');
  expect(saves).toEqual([
    {
      name: 'Pocket ID',
      address: 'https://id.example.com',
      clientId: 'stackyard',
      clientSecret: 'a secret value',
      callback: new URL('/api/auth/oidc/callback', page.url()).href,
    },
  ]);
  await expect(page.locator('#srv-save')).toBeDisabled();
});

test('a missing secret and a refused address are shown at their rows, and nothing else is saved', async ({ page }) => {
  let configWrites = 0;
  const saves = await openService(page, { configured: false, accounts: [] }, () => ({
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
  await setInlineRow(page, 'ie-ls-address', 'ls-address', 'https://id.example.com');
  await setInlineRow(page, 'ie-ls-client', 'ls-client', 'stackyard');
  await page.locator('#srv-save').click();
  await expect(page.locator('#ls-secret')).toHaveAttribute('aria-invalid', 'true');
  expect(saves).toHaveLength(0);

  await page.locator('#ls-secret').fill('s');
  await page.locator('#ls-secret').press('Enter');
  await page.locator('#srv-save').click();
  await expect(page.locator('.field-err')).toContainText('https://real.example.com');
  await expect(page.locator('#ls-address')).toHaveAttribute('aria-invalid', 'true');
  expect(saves).toHaveLength(1);
  expect(configWrites).toBe(0);
});

test('changing the client asks before connected accounts are dropped', async ({ page }) => {
  const saves = await openService(page, STORED, body => ({ json: { ...STORED, ...body, accounts: [] } }));
  await setInlineRow(page, 'ie-ls-client', 'ls-client', 'other');
  await setInlineRow(page, 'ie-ls-secret', 'ls-secret', 's');
  await page.locator('#srv-save').click();
  const dialog = page.getByRole('dialog', { name: 'Remove All Connected Accounts?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(saves).toHaveLength(0);
  await page.locator('#srv-save').click();
  await dialog.getByLabel('Current password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#ls-accounts')).toBeHidden();
  expect(saves).toHaveLength(1);
  expect(saves[0].currentPassword).toBe(PASSWORD);
});

test('the service is removed with its own button, and the page is empty again', async ({ page }) => {
  const saves = await openService(page, STORED, () => ({ json: { configured: false, accounts: [] } }));
  await page.locator('#ls-remove').click();
  const dialog = page.getByRole('dialog', { name: 'Remove Login Service?' });
  await expect(dialog).toContainText('Your password keeps working.');
  await dialog.getByLabel('Current password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('#ls-remove')).toBeHidden();
  await expect(page.locator('#ie-ls-address-v')).toHaveText('Not set');
  await expect(page.locator('#ls-connect')).toBeDisabled();
  await expect(page.locator('#srv-save')).toBeDisabled();
  expect(saves).toEqual([{ address: '', currentPassword: PASSWORD }]);
});

test('an address that cannot be reached or trusted is marked at its row', async ({ page }) => {
  const answers = ['network.self-signed', 'network.refused'];
  await openService(page, { configured: false, accounts: [] }, () => ({
    status: 400,
    json: { error: 'x', kind: 'network', code: answers.shift() },
  }));
  await setInlineRow(page, 'ie-ls-address', 'ls-address', 'https://id.example.com');
  await setInlineRow(page, 'ie-ls-client', 'ls-client', 'stackyard');
  await setInlineRow(page, 'ie-ls-secret', 'ls-secret', 's');
  await page.locator('#srv-save').click();
  await expect(page.locator('.field-err')).toContainText('does not trust');
  await expect(page.locator('#ls-address')).toHaveAttribute('aria-invalid', 'true');
  await page.locator('#ls-address').press('Enter');
  await page.locator('#srv-save').click();
  await expect(page.locator('.field-err')).toContainText('refused the connection');
});

test('a login service edit does not hold up turning protection on again', async ({ page }) => {
  await openService(page, { configured: false, accounts: [] });
  await page.route('**/api/auth/check', route =>
    route.fulfill({ json: { enabled: false, authenticated: true, passwordSet: false, setupPrompted: true } }),
  );
  await page.reload();
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await page.locator('#ls-address').evaluate(node => {
    /** @type {HTMLInputElement} */ (node).value = 'https://left.example.com';
  });
  let asked = 0;
  await page.route('**/api/auth/set-password', route => {
    asked++;
    return route.fulfill({ status: 403, json: { error: 'x', kind: 'invalid', code: 'invalid.setup-code' } });
  });
  await page.locator('label.tog:has(#sec-en)').click();
  await setInlineRow(page, 'ie-pw', 'sec-pw', 'copper harbour lamp 99');
  await setInlineRow(page, 'ie-pw2', 'sec-pw2', 'copper harbour lamp 99');
  await page.locator('#srv-save').click();
  const dialog = page.getByRole('dialog', { name: 'Set a password here' });
  await dialog.locator('input').fill('ABCD');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => asked).toBe(1);
  await expect(page.locator('.field-err')).toHaveCount(0);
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

  test('a refused copy says so and never says Copied', async ({ page }) => {
    const btn = await openWithClipboard(page, false);
    await btn.click();
    await expect(page.locator('#toast-msg')).toContainText('Could not copy');
    await expect(btn).not.toHaveClass(/\b(busy|done)\b/);
  });
});

test('a changed callback address alone is not reported as saved', async ({ page }) => {
  const saves = await openService(page, { configured: false, accounts: [] });
  await setInlineRow(page, 'ie-ls-callback', 'ls-callback', 'https://other.example.com/api/auth/oidc/callback');
  await page.locator('#srv-save').click();
  await expect(page.locator('.field-err')).toContainText('https://');
  await expect(page.locator('#ls-address')).toHaveAttribute('aria-invalid', 'true');
  expect(saves).toHaveLength(0);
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
  await expect(page.locator('#ls-body')).toBeHidden();
  fail = false;
  await page.locator('#ls-retry').click();
  await expect(page.locator('#ie-ls-address-v')).toHaveText(STORED.address);
  await expect(page.locator('#srv-save')).toBeDisabled();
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
  await expect(page.locator('#ls-body')).toBeVisible();
  await expect(page.locator('#srv-save')).toBeDisabled();
});

test('a long address keeps its label above and its full width while it is edited on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const address = 'https://authentication.northwind-industries.example.com/application/o/stackyard-dashboard/';
  await openService(page, { ...STORED, address });
  const row = page.locator('#ie-ls-address');
  await expect(row.locator('.rv')).toHaveText(address);
  await row.locator('.pe').click();
  const input = page.locator('#ls-address');
  await expect(input).toHaveValue(address);
  const [label, field, box] = await Promise.all([
    row.locator('.rl').boundingBox(),
    input.boundingBox(),
    row.boundingBox(),
  ]);
  if (!label || !field || !box) throw new Error('the row is not laid out');
  expect(field.y).toBeGreaterThanOrEqual(label.y + label.height);
  expect(field.width).toBeGreaterThan(box.width - 40);
  expect(await input.evaluate(node => node.scrollLeft)).toBe(0);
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
