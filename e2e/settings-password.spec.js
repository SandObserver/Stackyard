// @ts-check

const { test, expect } = require('@playwright/test');
const { seedConfig, asIfNoPassword, setInlineRow } = require('./helpers');

const NEW = 'quiet otter lantern 42';

test.beforeEach(async ({ request, page }) => {
  await seedConfig(request, { items: [] });
  await asIfNoPassword(page);
  await page.goto('/admin/');
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await page.locator('.nl[data-sec="general"]').click();
  await page.locator('label.tog:has(#sec-en)').click();
});

test('a typed password never shows in its row, and a different confirmation is refused', async ({ page }) => {
  let sets = 0;
  await page.route('**/api/auth/set-password', route => {
    sets++;
    return route.fulfill({ json: { ok: true } });
  });
  await setInlineRow(page, 'ie-pw', 'sec-pw', NEW);
  await expect(page.locator('#ie-pw-v')).toHaveText('New value set');
  await expect(page.locator('#ie-pw')).not.toContainText(NEW);
  await expect(page.locator('#ie-pw2-wrap')).toHaveClass(/open/);

  await setInlineRow(page, 'ie-pw2', 'sec-pw2', `${NEW}x`);
  await expect(page.locator('#ie-pw2-v')).toHaveText('New value set');
  await expect(page.locator('.field-err', { hasText: 'Enter the same password twice.' })).toBeVisible();
  await page.locator('#srv-save').click();
  await expect(page.locator('#sec-pw2')).toHaveAttribute('aria-invalid', 'true');
  expect(sets).toBe(0);

  const confirm = page.locator('#sec-pw2');
  await expect(confirm).toBeFocused();
  await confirm.fill(NEW);
  await confirm.press('Enter');
  await expect(page.locator('.field-err')).toHaveCount(0);
  await expect(confirm).not.toHaveAttribute('aria-invalid', 'true');
});

test('the reveal button shows both fields and keeps the row open', async ({ page }) => {
  await page.locator('#ie-pw .rv').click();
  const field = page.locator('#sec-pw');
  await field.fill(NEW);
  const eye = page.locator('#ie-pw .pw-reveal');
  await expect(eye).toHaveAccessibleName('Show password');
  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  await expect(field).toHaveAttribute('type', 'text');
  await expect(page.locator('#sec-pw2')).toHaveAttribute('type', 'text');
  await expect(page.locator('#ie-pw')).toHaveClass(/editing/);
  await expect(field).toBeFocused();
  await expect(eye.locator('use')).toHaveAttribute('href', /-eye-slash$/);
});

test('the strength meter and the length rule show only while a password is typed', async ({ page }) => {
  const bars = page.locator('#sec-pw-bars');
  const hint = page.locator('#sec-pw-hint');
  const rule = page.locator('#pw-hint-wrap');
  await expect(rule).not.toHaveClass(/\bopen\b/);
  await setInlineRow(page, 'ie-pw', 'sec-pw', 'short');
  await expect(bars).toBeHidden();
  await expect(hint).toBeHidden();
  await expect(rule).not.toHaveClass(/\bopen\b/);

  await page.locator('#ie-pw .rv').click();
  await page.locator('#sec-pw').fill(NEW);
  await expect(bars).toBeVisible();
  await expect(hint).toHaveText('Long enough');
  await expect(rule).toHaveClass(/\bopen\b/);
  await expect(page.locator('#pw-hint-static')).toBeVisible();
  await expect(page.locator('#pw-hint-static')).toHaveText('Use at least 15 characters.');
});

test('a first password asks for the setup code, and a wrong code keeps the dialog open', async ({ page }) => {
  /** @type {any[]} */
  const bodies = [];
  const replies = [
    { status: 403, json: { error: 'The setup code is incorrect.', kind: 'invalid', code: 'invalid.setup-code' } },
    { json: { ok: true } },
  ];
  await page.route('**/api/auth/set-password', route => {
    bodies.push(route.request().postDataJSON());
    return route.fulfill(/** @type {any} */ (replies.shift()));
  });
  await page.route('**/api/auth/toggle', route => route.fulfill({ json: { ok: true } }));
  await setInlineRow(page, 'ie-pw', 'sec-pw', NEW);
  await setInlineRow(page, 'ie-pw2', 'sec-pw2', NEW);
  await page.evaluate(() => {
    const form = /** @type {HTMLFormElement} */ (document.getElementById('sec-pw-form'));
    form.addEventListener('submit', () => {
      /** @type {any} */ (window).submitted = /** @type {HTMLInputElement} */ (
        form.elements.namedItem('password')
      ).value;
    });
  });
  await page.locator('#srv-save').click();

  const prompt = page.locator('dialog.dlg-box');
  const field = prompt.getByLabel('Setup code');
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('autocomplete', 'one-time-code');
  await expect(field).toHaveAttribute('autocapitalize', 'characters');
  await expect(field).toHaveAttribute('autocorrect', 'off');
  await expect(field).toHaveAttribute('enterkeyhint', 'done');
  await expect(prompt.locator('.dlg-err')).toHaveAttribute('role', 'alert');
  await expect(prompt).toContainText('Enter the setup code from the container log.');
  await field.fill('WRONG-CODE');
  await prompt.getByRole('button', { name: 'Save' }).click();
  await expect(prompt.locator('.dlg-err')).toHaveText(
    'The setup code is incorrect. Copy it again from the container log.',
  );
  await expect(field).toBeFocused();

  await field.fill('ABCD-EFGH');
  await prompt.getByRole('button', { name: 'Save' }).click();
  await expect(prompt).toHaveCount(0);
  expect(bodies.map(b => b.code)).toEqual(['WRONG-CODE', 'ABCD-EFGH']);
  expect(bodies[1].password).toBe(NEW);
  expect(await page.evaluate(() => /** @type {any} */ (window).submitted), 'a password manager sees no submit').toBe(
    NEW,
  );
  await expect(page).toHaveURL(/\/admin\/(#general)?$/);
});
