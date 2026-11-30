// @ts-check
/* A pick in a Settings menu changes only what it names. */

const { test, expect } = require('@playwright/test');
const { seedConfig, openDashboardList, rowByName, readConfig } = require('./helpers');

const FRAME = {
  id: 'frame',
  type: 'widget',
  widgetType: 'custom',
  label: 'Frame',
  widgetSize: 'large',
  url: 'https://example.invalid/frame',
};

test.beforeEach(async ({ request }) => {
  await seedConfig(request, { items: [FRAME] });
});

const openFrame = async page => {
  await openDashboardList(page);
  await rowByName(page, 'Frame').getByRole('button', { name: /^Edit/ }).click();
  await expect(page.locator('#dash-edit-view')).toBeVisible();
  await page.locator('#f-wtype-btn').click();
  return page.locator('#f-wtype-list li[data-val="custom"]');
};

test('picking the widget type already chosen keeps the size', async ({ page, request }) => {
  const option = await openFrame(page);
  await option.click();
  await expect(page.locator('#ev-body input[name="wsize"][value="large"]')).toBeChecked();
  await page.locator('#ev-save').click();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  expect((await readConfig(request)).items[0].widgetSize).toBe('large');
});

test('a double-click on an option acts on nothing beneath the closed menu', async ({ page }) => {
  const option = await openFrame(page);
  await option.dblclick();
  await expect(page.locator('#f-wtype-list')).toBeHidden();
  await expect(page.locator('#ev-body .ie-row.editing')).toHaveCount(0);
  await expect(page.locator('#ev-body input[name="wsize"][value="large"]')).toBeChecked();
  const selected = await page.evaluate(() => String(getSelection()));
  expect(selected).toBe('');
});
