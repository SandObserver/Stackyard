// @ts-check
const { test, expect } = require('@playwright/test');
const { seedConfig, rowByName } = require('./helpers');

test.beforeEach(async ({ request }) => {
  await seedConfig(request, {
    items: [
      {
        id: 'np',
        type: 'widget',
        widgetType: 'nowplaying',
        label: 'Media',
        widgetSize: 'small',
        widgetConfig: { provider: 'navidrome' },
      },
    ],
  });
});

const openMedia = async (page, section) => {
  await page.goto('/admin/');
  await page.locator(`${section}[data-sec="dashboard"]`).click();
  await rowByName(page, 'Media').getByRole('button', { name: /^Edit/ }).click();
  await expect(page.locator('#dash-edit-view')).toBeVisible();
  return page.locator('.row[data-field="provider"]');
};

test('on a phone, four media servers become a menu and the label stays whole', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const row = await openMedia(page, '.mtab');
  await expect(row.locator('.row-dd')).toBeVisible();
  await expect(row.locator('.segr')).toHaveCount(0);
  const label = row.locator('.rl');
  expect(await label.evaluate(el => el.scrollWidth <= el.clientWidth && el.getClientRects().length === 1)).toBe(true);
  expect(await label.evaluate(el => el.getBoundingClientRect().height)).toBeLessThan(30);
});

test('on a wide screen, four media servers stay a segmented control', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const row = await openMedia(page, '.nl');
  await expect(row.locator('.segr')).toBeVisible();
  await expect(row.locator('.row-dd')).toHaveCount(0);
});
