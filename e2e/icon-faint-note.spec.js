// @ts-check
const { test, expect } = require('@playwright/test');
const { BASE_URL } = require('./base-url');
const { seedConfig, app, openDashboardList, rowByName } = require('./helpers');

const ICON = `${BASE_URL}/e2e-faint-icon.svg`;
const WHITE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="#fff"/></svg>';

test.beforeEach(async ({ request }) => {
  await seedConfig(request, {
    items: [
      { ...app('pale', 'Pale'), color: 'auto', iconUrl: ICON },
      { ...app('plain', 'Plain'), color: 'auto' },
    ],
  });
});

test('a faint icon still being read does not speak in the next app', async ({ page }) => {
  let release = () => {};
  const held = new Promise(r => {
    release = r;
  });
  let requests = 0;
  let heldOne = false;
  await page.route(ICON, async route => {
    requests++;
    if (requests > 1) {
      heldOne = true;
      await held;
    }
    await route.fulfill({ body: WHITE, contentType: 'image/svg+xml' });
  });
  await openDashboardList(page);
  await rowByName(page, 'Pale').getByRole('button', { name: /^Edit/ }).click();
  await expect.poll(() => heldOne).toBe(true);
  await page.locator('#ev-back').click();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  await rowByName(page, 'Plain').getByRole('button', { name: /^Edit/ }).click();
  await expect(page.locator('#dash-edit-view')).toBeVisible();
  release();
  await page.waitForTimeout(500);
  await expect(page.locator('#ip-status')).not.toContainText('hard to see');
  await expect(page.locator('#icon-faint-tip')).toBeHidden();
});
