// @ts-check
const { test, expect } = require('@playwright/test');
const { seedConfig, readConfig, app, rowByName } = require('./helpers');

test.use({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });

const docked = (id, label) => ({ ...app(id, label), dock: true });

async function openList(page) {
  await page.goto('/admin/');
  await page.locator('.mtab[data-sec="dashboard"]').click();
  await page.locator('#btn-add').waitFor({ state: 'visible' });
}

/** Swipe a row by `dx` px with one finger. Negative opens the trailing actions. */
async function swipe(row, dx) {
  await row.evaluate(async (el, by) => {
    const r = el.getBoundingClientRect();
    const y = r.top + r.height / 2;
    let x = by < 0 ? r.right - 40 : r.left + 40;
    const fire = (type, cx) =>
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 9,
          pointerType: 'touch',
          isPrimary: true,
          clientX: cx,
          clientY: y,
        }),
      );
    fire('pointerdown', x);
    const step = by / 14;
    for (let i = 0; i < 14; i++) {
      x += step;
      fire('pointermove', x);
      await new Promise(f => requestAnimationFrame(f));
    }
    fire('pointerup', x);
  }, dx);
}

function waitForSave(page) {
  return page.waitForResponse(r => r.url().includes('/api/config') && r.request().method() === 'POST');
}

test('swiping left offers Move and Delete, and Move puts the app in a folder', async ({ page, request }) => {
  const box = { id: 'box', type: 'folder', label: 'Box', children: [] };
  await seedConfig(request, { items: [app('alpha', 'Alpha'), box] });
  await openList(page);
  const row = rowByName(page, 'Alpha');
  await swipe(row, -160);
  const move = row.getByRole('button', { name: 'Move', exact: true });
  await expect(move).toBeVisible();
  await expect(row.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
  await move.click();
  const sheet = page.getByRole('dialog', { name: 'Move to Folder' });
  await expect(sheet.getByRole('button', { name: 'Home Screen' })).toBeDisabled();
  const saved = waitForSave(page);
  await sheet.getByRole('button', { name: 'Box' }).click();
  expect((await saved).status()).toBe(200);
  const items = (await readConfig(request)).items;
  expect(items.find(i => i.id === 'box').children).toEqual(['alpha']);
});

test('swiping right docks an app, and a full Dock disables the button', async ({ page, request }) => {
  await seedConfig(request, {
    items: [docked('d1', 'D1'), docked('d2', 'D2'), docked('d3', 'D3'), app('alpha', 'Alpha'), app('bravo', 'Bravo')],
  });
  await openList(page);
  const row = rowByName(page, 'Alpha');
  await swipe(row, 120);
  const saved = waitForSave(page);
  await row.getByRole('button', { name: 'Dock', exact: true }).click();
  expect((await saved).status()).toBe(200);
  expect((await readConfig(request)).items.find(i => i.id === 'alpha').dock).toBe(true);
  const full = rowByName(page, 'Bravo');
  await swipe(full, 120);
  await expect(full.getByRole('button', { name: 'Dock', exact: true })).toBeDisabled();
});

test('closed swipe actions stay out of reach of assistive tech', async ({ page, request }) => {
  await seedConfig(request, { items: [app('alpha', 'Alpha')] });
  await openList(page);
  await expect(rowByName(page, 'Alpha').getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
});
