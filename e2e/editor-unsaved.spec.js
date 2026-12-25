// @ts-check
/* Leaving the editor with edits that are not saved. */

const { test, expect } = require('@playwright/test');
const { seedConfig, app, openDashboardList, rowByName, setInlineRow, readConfig } = require('./helpers');

test.beforeEach(async ({ request }) => {
  await seedConfig(request, { items: [app('alpha', 'Alpha')] });
});

const openAlpha = async page => {
  await openDashboardList(page);
  await rowByName(page, 'Alpha').getByRole('button', { name: /^Edit/ }).click();
  await expect(page.locator('#dash-edit-view')).toBeVisible();
};

test('Back without an edit leaves at once', async ({ page }) => {
  await openAlpha(page);
  await page.locator('#ev-back').click();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Back after an edit asks first, and Cancel keeps the edit', async ({ page }) => {
  await openAlpha(page);
  await setInlineRow(page, 'ie-name', 'f-lbl', 'Alpha Renamed');
  await page.locator('#ev-back').click();
  const dialog = page.getByRole('dialog', { name: 'Discard Changes?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('#dash-edit-view')).toBeVisible();
  await expect(page.locator('#ie-name .rv')).toHaveText('Alpha Renamed');
});

test('Discard leaves the editor and saves nothing', async ({ page, request }) => {
  await openAlpha(page);
  await setInlineRow(page, 'ie-name', 'f-lbl', 'Alpha Renamed');
  await page.locator('#ev-back').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard Changes' }).click();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  await expect(rowByName(page, 'Alpha')).toBeVisible();
  expect((await readConfig(request)).items[0].label).toBe('Alpha');
});

test('Save Changes saves the edit and leaves the editor', async ({ page, request }) => {
  await openAlpha(page);
  await setInlineRow(page, 'ie-name', 'f-lbl', 'Alpha Renamed');
  await page.locator('#ev-back').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  await expect(rowByName(page, 'Alpha Renamed')).toBeVisible();
  expect((await readConfig(request)).items[0].label).toBe('Alpha Renamed');
});

test('an edit put back as it was is not a change', async ({ page }) => {
  await openAlpha(page);
  await setInlineRow(page, 'ie-name', 'f-lbl', 'Alpha Renamed');
  await setInlineRow(page, 'ie-name', 'f-lbl', 'Alpha');
  await page.locator('#ev-back').click();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('closing the tab with an open edit asks first', async ({ page }) => {
  await openAlpha(page);
  await setInlineRow(page, 'ie-name', 'f-lbl', 'Alpha Renamed');
  const asked = new Promise(resolve =>
    page.once('dialog', async d => {
      resolve(d.type());
      await d.dismiss();
    }),
  );
  await page.close({ runBeforeUnload: true });
  expect(await asked).toBe('beforeunload');
});

test('the browser Back from the editor returns to the list', async ({ page }) => {
  await openAlpha(page);
  await page.goBack();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  await expect(rowByName(page, 'Alpha')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/admin/');
});

test('the browser Back after an edit asks first, and Cancel stays', async ({ page }) => {
  await openAlpha(page);
  await setInlineRow(page, 'ie-name', 'f-lbl', 'Alpha Renamed');
  await page.goBack();
  const dialog = page.getByRole('dialog', { name: 'Discard Changes?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('#dash-edit-view')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goBack();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard Changes' }).click();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  expect(await page.evaluate(() => history.state)).toBeNull();
});

test('saving leaves no history step behind', async ({ page }) => {
  await openAlpha(page);
  expect(await page.evaluate(() => history.state)).not.toBeNull();
  await page.locator('#ev-save').click();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
});

test('on a phone, Back, Delete and Save stay on screen at the end of a long form', async ({ page, request }) => {
  await seedConfig(request, {
    items: [
      app('alpha', 'Alpha'),
      { id: 'sys', type: 'widget', widgetType: 'system-summary', label: 'System', widgetSize: 'medium' },
    ],
  });
  await page.setViewportSize({ width: 393, height: 695 });
  await page.goto('/admin/');
  await page.locator('.mtab[data-sec="dashboard"]').click();
  await rowByName(page, 'System').getByRole('button', { name: /^Edit/ }).click();
  await expect(page.locator('#ev-title')).toBeVisible();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
  await expect
    .poll(async () => Math.abs((await page.locator('#dash-edit-view > .sec-hdr').boundingBox()).y))
    .toBeLessThanOrEqual(1);
  await expect(page.locator('#ev-save')).toBeInViewport();
  await expect(page.locator('#ev-title')).not.toBeInViewport();
});

test('a section picked while the editor is open stays after the editor closes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('admin_sec', 'dashboard'));
  await page.goto('/admin/');
  await expect(page.locator('body.authed')).toBeAttached();
  await rowByName(page, 'Alpha').getByRole('button', { name: /^Edit/ }).click();
  await expect(page.locator('#dash-edit-view')).toBeVisible();
  const tab = name => page.locator(`.nl[data-sec="${name}"]:visible, .mtab[data-sec="${name}"]:visible`).first();
  await tab('display').click();
  await expect(page.locator('#sec-display')).toBeVisible();
  await tab('dashboard').click();
  await page.locator('#ev-back').click();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  await expect(page).toHaveURL(/#dashboard$/);
  await expect(page.locator('#sec-dashboard')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('admin_sec'))).toBe('dashboard');
});

test('a reload or a copied link opens the editor the address names', async ({ page, context }) => {
  await openAlpha(page);
  await expect(page).toHaveURL(/#dashboard\/edit\/alpha$/);
  await page.reload();
  await expect(page.locator('#dash-edit-view')).toBeVisible();
  await expect(page.locator('#ie-name .rv')).toHaveText('Alpha');
  await page.goBack();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  await expect(page).toHaveURL(/#dashboard$/);

  const copy = await context.newPage();
  await copy.goto('/admin/#dashboard/edit/alpha');
  await expect(copy.locator('#dash-edit-view')).toBeVisible();
  await copy.goBack();
  await expect(copy.locator('#dash-list-view')).toBeVisible();
  const stale = await context.newPage();
  await stale.goto('/admin/#dashboard/edit/gone');
  await expect(stale.locator('#dash-list-view')).toBeVisible();
  await expect(stale).toHaveURL(/#dashboard$/);
});
