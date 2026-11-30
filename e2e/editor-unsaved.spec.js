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

test('Back after an edit asks first, and Keep Editing keeps the edit', async ({ page }) => {
  await openAlpha(page);
  await setInlineRow(page, 'ie-name', 'f-lbl', 'Alpha Renamed');
  await page.locator('#ev-back').click();
  const dialog = page.getByRole('dialog', { name: 'Discard Changes?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Keep Editing' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Keep Editing' }).click();
  await expect(page.locator('#dash-edit-view')).toBeVisible();
  await expect(page.locator('#ie-name .rv')).toHaveText('Alpha Renamed');
});

test('Discard leaves the editor and saves nothing', async ({ page, request }) => {
  await openAlpha(page);
  await setInlineRow(page, 'ie-name', 'f-lbl', 'Alpha Renamed');
  await page.locator('#ev-back').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  await expect(rowByName(page, 'Alpha')).toBeVisible();
  expect((await readConfig(request)).items[0].label).toBe('Alpha');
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
