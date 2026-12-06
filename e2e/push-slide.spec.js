// @ts-check
const { test, expect } = require('@playwright/test');
const { seedConfig, app, rowByName } = require('./helpers');

test.beforeEach(async ({ page, request }) => {
  await seedConfig(request, { items: [app('alpha', 'Alpha')] });
  await page.setViewportSize({ width: 393, height: 695 });
});

/** @param {import('@playwright/test').Page} page */
const settled = page =>
  expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(a => /** @type {KeyframeEffect} */ (a.effect)?.target?.closest?.('.push-view, .push-dim')).length,
      ),
    )
    .toBe(0);

/** @param {import('@playwright/test').Page} page @param {string} selector */
const leftClean = (page, selector) =>
  page.evaluate(s => {
    const node = /** @type {HTMLElement} */ (document.querySelector(s));
    return {
      style: node.getAttribute('style') ?? '',
      classes: [...node.classList].filter(c => c.startsWith('push-')),
      dims: document.querySelectorAll('.push-dim').length,
      pushing: document.querySelectorAll('.is-pushing').length,
    };
  }, selector);

const clean = { style: '', classes: [], dims: 0, pushing: 0 };

test('Docker Socket slides in and Back slides out to its row', async ({ page }) => {
  await page.goto('/admin/#general');
  await expect(page.locator('#gen-main')).toBeVisible();
  const docker = page.getByRole('button', { name: /^Docker Socket/ });
  await docker.click();
  await expect(page.locator('#sec-general.is-pushing')).toBeAttached();
  const paint = await page.evaluate(() => {
    const top = /** @type {HTMLElement} */ (document.getElementById('gen-docker'));
    const pane = /** @type {HTMLElement} */ (top.closest('.cp'));
    const box = top.getBoundingClientRect();
    return {
      screen: getComputedStyle(top).backgroundColor,
      pane: getComputedStyle(pane).backgroundColor,
      reachesBottom: box.bottom >= innerHeight,
    };
  });
  expect(paint.screen).toBe(paint.pane);
  expect(paint.reachesBottom).toBe(true);
  await settled(page);
  await expect(page.locator('#gen-docker')).toBeVisible();
  await expect(page.locator('#gen-main')).toBeHidden();
  expect(await leftClean(page, '#gen-docker')).toEqual(clean);
  expect(await leftClean(page, '#gen-main')).toEqual(clean);

  await page.locator('#gen-docker [data-gen-back]').click();
  await settled(page);
  await expect(page.locator('#gen-main')).toBeVisible();
  await expect(page.locator('#gen-docker')).toBeHidden();
  await expect(docker).toBeFocused();
  expect(await leftClean(page, '#gen-main')).toEqual(clean);
});

test('the Dashboard editor slides in and Back slides out to its row', async ({ page }) => {
  await page.goto('/admin/');
  await page.locator('.mtab[data-sec="dashboard"]').click();
  const edit = rowByName(page, 'Alpha').getByRole('button', { name: /^Edit/ });
  await edit.click();
  await expect(page.locator('#sec-dashboard.is-pushing')).toBeAttached();
  await settled(page);
  await expect(page.locator('#dash-edit-view')).toBeVisible();
  await expect(page.locator('#dash-list-view')).toBeHidden();
  expect(await leftClean(page, '#dash-edit-view')).toEqual(clean);

  await page.locator('#ev-back').click();
  await expect(page.locator('#sec-dashboard.is-pushing')).toBeAttached();
  expect(await page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('dash-edit-view')).inert)).toBe(
    true,
  );
  await settled(page);
  expect(await page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('dash-edit-view')).inert)).toBe(
    false,
  );
  await expect(page.locator('#dash-list-view')).toBeVisible();
  await expect(page.locator('#dash-edit-view')).toBeHidden();
  expect(await leftClean(page, '#dash-list-view')).toEqual(clean);
});

test('Back during the slide turns it around', async ({ page }) => {
  await page.goto('/admin/#general');
  await expect(page.locator('#gen-main')).toBeVisible();
  await page.getByRole('button', { name: /^Proxmox/ }).click();
  await expect(page.locator('#sec-general.is-pushing')).toBeAttached();
  await page.evaluate(() =>
    document
      .querySelector('#gen-proxmox [data-gen-back]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })),
  );
  await settled(page);
  await expect(page.locator('#gen-main')).toBeVisible();
  await expect(page.locator('#gen-proxmox')).toBeHidden();
  expect(await leftClean(page, '#gen-main')).toEqual(clean);
  expect(await leftClean(page, '#gen-proxmox')).toEqual(clean);
});

test('reduced motion switches screens without a slide', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/admin/#general');
  await expect(page.locator('#gen-main')).toBeVisible();
  await page.getByRole('button', { name: /^Docker Socket/ }).click();
  await expect(page.locator('#gen-docker')).toBeVisible();
  await expect(page.locator('.is-pushing')).toHaveCount(0);
});
