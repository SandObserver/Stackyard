// @ts-check
/* The fit setting from the dropdown to the wallpaper layer. A break in that
   chain leaves the control present and doing nothing, which is what the admin
   page cannot show. */

const { test, expect } = require('@playwright/test');
const { seedConfig, readConfig, dismissSetupPrompt, setInlineRow } = require('./helpers');
const { BASE_URL } = require('./base-url');

const WALLPAPER = { type: 'url', url: '/icons/wallpaper/none.png', brightness: 1, fit: 'fill' };
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQEREBAAB8AD2SgCfbAAAAAElFTkSuQmCC',
  'base64',
);

test.beforeEach(async ({ request }) => {
  await seedConfig(request, { items: [], settings: { background: { ...WALLPAPER } } });
  await dismissSetupPrompt(request);
});

/* The page fills these fields from the config after it loads. A click before
   that lands is overwritten. */
async function openDisplay(page) {
  await page.goto('/admin/');
  await page.locator('.nl[data-sec="display"]').click();
  await page.locator('#bg-fit-btn').waitFor({ state: 'visible' });
  await expect(page.locator('#ie-bgurl-v')).toContainText('/icons/wallpaper/');
}

test('choosing Fit stores it with no Save press', async ({ page, request }) => {
  await openDisplay(page);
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
  await openDisplay(page);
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
  await openDisplay(page);
  await expect(page.locator('#bg-fit-list li[data-val="fit"]')).toHaveAttribute('aria-selected', 'true');
});

test('the settings pages show the wallpaper the same way the dashboard does', async ({ page, request }) => {
  const sizeOnAdmin = async () => {
    await page.goto('/admin/');
    await page.locator('.nl[data-sec="display"]').click();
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
  await openDisplay(page);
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
  await openDisplay(page);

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
  await openDisplay(page);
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
    await page.locator('.nl[data-sec="display"]').click();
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

  test('a new key shows a new photo at once', async ({ page }) => {
    await expect(page.locator('html')).toHaveCSS('--bg-image', /photo-1/);
    await page.route('**/api/wallpaper', route =>
      route.fulfill({ json: { url: 'https://images.unsplash.com/photo-2?ixid=x&w=2880&h=1800' } }),
    );
    await setInlineRow(page, 'ie-apikey', 'bg-apikey-inp', 'another-key');
    await expect(page.locator('html')).toHaveCSS('--bg-image', /photo-2/);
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
  await openDisplay(page);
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

test.describe('Shuffle', () => {
  const photo = n => `https://images.unsplash.com/photo-${n}?ixid=x&w=2880&h=1800`;
  let shown = 1;

  test.beforeEach(async ({ page, request }) => {
    shown = 1;
    await seedConfig(request, { items: [], settings: { background: { type: 'unsplash', brightness: 1 } } });
    await page.route('**/api/wallpaper', route => route.fulfill({ json: { url: photo(shown) } }));
    await page.route('https://images.unsplash.com/**', route =>
      route.fulfill({ body: PIXEL, contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' } }),
    );
    await page.goto('/admin/');
    await page.locator('.nl[data-sec="display"]').click();
    await page.locator('#bg-shuffle').waitFor({ state: 'visible' });
  });

  test('shows another photo and keeps its width', async ({ page }) => {
    await page.route('**/api/wallpaper/next', route => {
      shown = 2;
      return route.fulfill({ json: { url: photo(2), credit: null, pick: 'ab12' } });
    });
    const btn = page.locator('#bg-shuffle');
    const width = (await btn.boundingBox())?.width;
    await btn.click();
    await expect(btn).toHaveClass(/\bbusy\b/);
    expect((await btn.boundingBox())?.width).toBe(width);
    await expect(btn).toHaveClass(/\bdone\b/);
    expect((await btn.boundingBox())?.width).toBe(width);
    await expect(page.locator('html')).toHaveCSS('--bg-image', /photo-2/);
    await expect(btn).not.toHaveClass(/\b(busy|done)\b/, { timeout: 4000 });
  });

  test('a tap while the die plays shuffles again at once', async ({ page }) => {
    let calls = 0;
    await page.route('**/api/wallpaper/next', route => {
      calls += 1;
      shown = calls + 1;
      return route.fulfill({ json: { url: photo(shown), credit: null, pick: `ab${calls}` } });
    });
    const btn = page.locator('#bg-shuffle');
    await btn.click();
    await expect(btn).toHaveClass(/\bgo\b/);
    await btn.click();
    await expect.poll(() => calls).toBe(2);
    await expect(page.locator('html')).toHaveCSS('--bg-image', /photo-3/);
  });

  test('says when the Unsplash key is over its hourly limit', async ({ page }) => {
    await page.route('**/api/wallpaper/next', route =>
      route.fulfill({
        status: 429,
        json: { error: 'x', kind: 'upstream', code: 'upstream.unsplash-limit' },
      }),
    );
    await page.locator('#bg-shuffle').click();
    await expect(page.locator('#toast')).toContainText('This Unsplash key has used up its hourly limit.');
    await expect(page.locator('#bg-shuffle')).not.toHaveClass(/\bbusy\b/);
  });
});

test('a dashboard with no wallpaper shows the default one and follows the theme and rotation', async ({
  page,
  request,
}) => {
  await seedConfig(request, { items: [], settings: {} });
  const shown = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--bg-image'));
  await page.emulateMedia({ colorScheme: 'dark' });
  for (const path of ['/', '/admin/']) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(path);
    await expect.poll(shown).toContain('/default-wallpaper-dark.avif');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(shown).toContain('/default-wallpaper-light.avif');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(shown).toContain('/default-wallpaper-phone-light.avif');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(shown).toContain('/default-wallpaper-phone-dark.avif');
  }
});

test('a key added while nothing is set turns Unsplash on', async ({ page, request }) => {
  await request.post('/api/settings/unsplash-key', { data: { apiKey: '' }, headers: { Origin: BASE_URL } });
  await seedConfig(request, { items: [], settings: {} });
  await page.route('**/api/wallpaper', route =>
    route.fulfill({ json: { url: 'https://images.unsplash.com/photo-1?ixid=x&w=2880&h=1800' } }),
  );
  await page.goto('/admin/');
  await page.locator('.nl[data-sec="display"]').click();
  await expect(page.locator('#ie-apikey-v')).toHaveText('Not set');
  await setInlineRow(page, 'ie-apikey', 'bg-apikey-inp', 'first-key');
  await expect(page.locator('#ie-apikey-v')).toHaveText('Configured');
  await expect(page.locator('#bg-brightness-row')).toBeVisible();
  expect((await readConfig(request)).settings.background.type).toBe('unsplash');
});

test('Brightness appears only when there is a picture to dim', async ({ page, request }) => {
  /* An earlier test can leave a key. The server keeps it through a config write. */
  await request.post('/api/settings/unsplash-key', { data: { apiKey: '' }, headers: { Origin: BASE_URL } });
  await seedConfig(request, { items: [], settings: {} });
  await page.goto('/admin/');
  await page.locator('.nl[data-sec="display"]').click();
  await expect(page.locator('#bg-brightness-row')).toBeHidden();
  await seedConfig(request, { items: [], settings: { background: { ...WALLPAPER } } });
  await openDisplay(page);
  await expect(page.locator('#bg-brightness-row')).toBeVisible();
});
