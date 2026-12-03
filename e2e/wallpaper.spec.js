// @ts-check
/* The fit setting from the dropdown to the wallpaper layer. A break in that
   chain leaves the control present and doing nothing, which is what the admin
   page cannot show. */

const { test, expect } = require('@playwright/test');
const { seedConfig, readConfig, dismissSetupPrompt, setInlineRow } = require('./helpers');
const { BASE_URL } = require('./base-url');

const WALLPAPER = { type: 'url', url: '/icons/wallpaper/none.png', brightness: 1, fit: 'fill' };

test.beforeEach(async ({ request }) => {
  await seedConfig(request, { items: [], settings: { background: { ...WALLPAPER } } });
  await dismissSetupPrompt(request);
});

/* The page fills these fields from the config after it loads. A click before
   that lands is overwritten. */
async function openAppearance(page) {
  await page.goto('/admin/');
  await page.locator('.nl[data-sec="appearance"]').click();
  await page.locator('#bg-fit-btn').waitFor({ state: 'visible' });
  await expect(page.locator('#ie-bgurl-v')).toContainText('/icons/wallpaper/');
}

test('choosing Fit stores it with no Save press', async ({ page, request }) => {
  await openAppearance(page);
  await expect(page.locator('#bg-save')).toHaveCount(0);
  const saved = page.waitForResponse(r => r.url().includes('/api/config') && r.request().method() === 'POST');
  await page.locator('#bg-fit-btn').click();
  await page.locator('#bg-fit-list li[data-val="fit"]').click();
  await expect(page.locator('#bg-fit-list li[data-val="fit"]')).toHaveAttribute('aria-selected', 'true');
  expect((await saved).ok()).toBeTruthy();

  const cfg = await readConfig(request);
  expect(cfg.settings.background.fit).toBe('fit');
});

test('choosing Fit from the keyboard stores it with no further input', async ({ page, request }) => {
  await openAppearance(page);
  const saved = page.waitForResponse(r => r.url().includes('/api/config') && r.request().method() === 'POST');
  await page.locator('#bg-fit-btn').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  expect((await saved).ok()).toBeTruthy();
  expect((await readConfig(request)).settings.background.fit).toBe('fit');
});

test('the saved choice is shown again when the page is reopened', async ({ page, request }) => {
  await seedConfig(request, { items: [], settings: { background: { ...WALLPAPER, fit: 'fit' } } });
  await openAppearance(page);
  await expect(page.locator('#bg-fit-list li[data-val="fit"]')).toHaveAttribute('aria-selected', 'true');
});

test('the settings pages show the wallpaper the same way the dashboard does', async ({ page, request }) => {
  const sizeOnAdmin = async () => {
    await page.goto('/admin/');
    await page.locator('.nl[data-sec="appearance"]').click();
    await expect(page.locator('#ie-bgurl-v')).toContainText('/icons/wallpaper/');
    return page.evaluate(() => getComputedStyle(document.documentElement, '::before').backgroundSize);
  };

  expect(await sizeOnAdmin()).toBe('cover');

  await seedConfig(request, { items: [], settings: { background: { ...WALLPAPER, fit: 'fit' } } });
  expect(await sizeOnAdmin()).toBe('contain');
});

test('fill covers the viewport and fit shows the whole image', async ({ page, request }) => {
  /* The wallpaper is applied after the tiles are built. Wait for the value. */
  const expectSize = async want => {
    await page.goto('/');
    await page.locator('#pages').waitFor();
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.documentElement, '::before').backgroundSize))
      .toBe(want);
  };

  await expectSize('cover');

  await seedConfig(request, { items: [], settings: { background: { ...WALLPAPER, fit: 'fit' } } });
  await expectSize('contain');
});

for (const [what, reply] of [
  ['returns no image', route => route.fulfill({ json: { url: null } })],
  ['fails', route => route.abort()],
]) {
  test(`Settings says so when the Unsplash wallpaper ${what}`, async ({ page, request }) => {
    await seedConfig(request, { items: [], settings: { background: { type: 'unsplash', query: 'x' } } });
    await page.route('**/api/wallpaper', reply);
    await page.goto('/admin/');
    await expect(page.locator('#toast')).toHaveClass(/\berr\b/);
    await expect(page.locator('#toast')).toHaveText('The wallpaper could not be loaded.');
  });
}

test('a failed wallpaper link goes back to the last saved wallpaper, not the one at page load', async ({ page }) => {
  let fetches = 0;
  await page.route('**/api/wallpaper/fetch', route =>
    ++fetches === 1 ? route.fulfill({ json: { url: '/icons/wallpaper/saved-later.png' } }) : route.abort(),
  );
  await openAppearance(page);
  const posted = [];
  page.on('request', r => {
    if (r.url().endsWith('/api/config') && r.method() === 'POST') posted.push(JSON.parse(r.postData() || '{}'));
  });

  const saved = page.waitForResponse(r => r.url().includes('/api/config') && r.request().method() === 'POST');
  await setInlineRow(page, 'ie-bgurl', 'bg-url-inp', 'https://example.invalid/first.jpg');
  await expect(page.locator('#ie-bgurl-v')).toContainText('saved-later.png');
  expect((await saved).ok()).toBeTruthy();
  expect(posted.map(c => c.settings.background.url)).toEqual(['/icons/wallpaper/saved-later.png']);

  await setInlineRow(page, 'ie-bgurl', 'bg-url-inp', 'https://example.invalid/second.jpg');
  await expect(page.locator('#toast')).toHaveClass(/\berr\b/);
  await expect(page.locator('#ie-bgurl-v')).toContainText('saved-later.png');
  expect(posted).toHaveLength(1);
});

/* Later than the re-check the file choice schedules, or the test passes without the fix. */
async function slowUpload(page, ms = 500) {
  await page.route('**/api/wallpaper/upload', async route => {
    await new Promise(r => setTimeout(r, ms));
    await route.fulfill({ json: { url: '/icons/wallpaper/uploaded.png' } });
  });
}

const PNG = { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('png') };

test('an uploaded wallpaper is saved with no further input', async ({ page, request }) => {
  await slowUpload(page);
  await openAppearance(page);

  const saved = page.waitForResponse(r => r.url().includes('/api/config') && r.request().method() === 'POST');
  await page.locator('#bg-upload').setInputFiles(PNG);
  await expect(page.locator('#ie-bgurl-v')).toContainText('uploaded.png');
  expect((await saved).ok()).toBeTruthy();
  const cfg = await readConfig(request);
  expect(cfg.settings.background.url).toBe('/icons/wallpaper/uploaded.png');
});

test('an upload that lands while a wallpaper save runs is saved after it', async ({ page, request }) => {
  await slowUpload(page, 1500);
  await page.route('**/api/config', async route => {
    if (route.request().method() === 'POST') await new Promise(r => setTimeout(r, 3000));
    await route.continue();
  });
  await openAppearance(page);
  const saved = page.waitForResponse(r => r.url().includes('/api/config') && r.request().method() === 'POST');
  await page.locator('#bg-fit-btn').click();
  await page.locator('#bg-fit-list li[data-val="fit"]').click();

  await page.locator('#bg-upload').setInputFiles(PNG);
  expect((await saved).ok()).toBeTruthy();
  await expect(page.locator('#ie-bgurl-v')).toContainText('uploaded.png');
  expect((await readConfig(request)).settings.background.url).toBe('/icons/wallpaper/none.png');

  await expect
    .poll(async () => (await readConfig(request)).settings.background.url, { timeout: 15000 })
    .toBe('/icons/wallpaper/uploaded.png');
  expect((await readConfig(request)).settings.background.fit).toBe('fit');
});

test.describe('Unsplash key', () => {
  const UNSPLASH = { type: 'unsplash', brightness: 0.62, collection: '' };
  const PIXEL = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQEREBAAB8AD2SgCfbAAAAAElFTkSuQmCC',
    'base64',
  );

  test.beforeEach(async ({ page, request }) => {
    await seedConfig(request, { items: [], settings: { background: { ...UNSPLASH } } });
    const res = await request.post('/api/settings/unsplash-key', {
      data: { apiKey: 'stored-key' },
      headers: { Origin: BASE_URL },
    });
    expect(res.ok()).toBeTruthy();
    await page.route('**/api/wallpaper', route =>
      route.fulfill({ json: { url: 'https://images.unsplash.com/photo-1?ixid=x&w=2880&h=1800' } }),
    );
    await page.route('https://images.unsplash.com/**', route =>
      route.fulfill({ body: PIXEL, contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' } }),
    );
    await page.goto('/admin/');
    await page.locator('.nl[data-sec="appearance"]').click();
    await expect(page.locator('#ie-apikey-v')).toHaveText('Configured');
  });

  test('opening the field and saving another change does not send a key', async ({ page }) => {
    const sent = [];
    page.on('request', r => {
      if (r.url().includes('/api/settings/unsplash-key') && r.method() === 'POST') sent.push(r.postData());
    });
    await page.locator('#ie-apikey .rv').click();
    const input = page.locator('#bg-apikey-inp');
    await expect(input).toHaveValue('');
    await expect(input).toHaveAttribute('type', 'password');
    await page.locator('#ie-apikey .rl').click();
    await expect(page.locator('#ie-apikey-v')).toHaveText('Configured');

    const saved = page.waitForResponse(r => r.url().includes('/api/config') && r.request().method() === 'POST');
    await setInlineRow(page, 'ie-bgcol', 'bg-col-inp', 'AGVpqBZnzUE');
    expect((await saved).ok()).toBeTruthy();
    await expect(page.locator('#toast')).not.toHaveClass(/\berr\b/);
    expect(sent).toEqual([]);
  });

  test('a typed key is sent once and the field is emptied', async ({ page }) => {
    const posted = page.waitForRequest(r => r.url().includes('/api/settings/unsplash-key') && r.method() === 'POST');
    await setInlineRow(page, 'ie-apikey', 'bg-apikey-inp', 'new-key');
    expect(JSON.parse((await posted).postData() || '{}')).toEqual({ apiKey: 'new-key' });
    await expect(page.locator('#ie-apikey-v')).toHaveText('Configured');
    await expect(page.locator('#bg-apikey-inp')).toHaveValue('');
  });
});

test('a pasted link that lands after a newer upload does not replace it', async ({ page, request }) => {
  await page.route('**/api/wallpaper/fetch', async route => {
    await new Promise(r => setTimeout(r, 2500));
    await route.fulfill({ json: { url: '/icons/wallpaper/linked.png' } });
  });
  await page.route('**/api/wallpaper/upload', route =>
    route.fulfill({ json: { url: '/icons/wallpaper/uploaded.png' } }),
  );
  await openAppearance(page);
  const linkDone = page.waitForResponse(r => r.url().includes('/api/wallpaper/fetch'));
  await setInlineRow(page, 'ie-bgurl', 'bg-url-inp', 'https://example.invalid/slow.jpg');
  const saved = page.waitForResponse(r => r.url().includes('/api/config') && r.request().method() === 'POST');
  await page.locator('#bg-upload').setInputFiles(PNG);
  expect((await saved).ok()).toBeTruthy();
  await linkDone;
  /* Without this wait the test passes without the fix. */
  await page.waitForTimeout(500);
  await expect(page.locator('#ie-bgurl-v')).toContainText('uploaded.png');
  expect((await readConfig(request)).settings.background.url).toBe('/icons/wallpaper/uploaded.png');
});
