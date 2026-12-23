// @ts-check
const { test, expect } = require('@playwright/test');
const { seedConfig, dismissSetupPrompt, asIfNoPassword, app, openDashboardList, rowByName } = require('./helpers');

/** @param {import('@playwright/test').Locator} loc @param {string[]} props */
const styleOf = (loc, props, pseudo = null) =>
  loc.evaluate(
    (el, [p, ps]) => {
      const cs = getComputedStyle(el, ps);
      return Object.fromEntries(p.map(k => [k, cs.getPropertyValue(k)]));
    },
    /** @type {[string[], string|null]} */ ([props, pseudo]),
  );

/* The Brightness slider shows only with a picture. */
const PICTURE = { type: 'url', url: '/icons/wallpaper/none.png', brightness: 0.62, fit: 'fill' };

test.describe('forced colors', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium emulates forced colors');
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
  });

  test('a Settings switch keeps its outline and shows on and off differently', async ({ page, request }) => {
    await seedConfig(request, { items: [app('alpha', 'Alpha')] });
    await page.goto('/admin/');
    await page.locator('body.authed').waitFor({ state: 'attached' });
    /* The page CSP refuses a style tag. A constructed sheet is CSSOM and passes. */
    await page.evaluate(() => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('*,*::after{transition:none!important}');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    });
    const input = page.locator('#set-awake');
    const track = page.locator('#set-awake + .tr');
    const read = async () => ({
      track: await styleOf(track, ['background-color', 'border-top-style']),
      knob: await styleOf(track, ['background-color'], '::after'),
    });
    await input.evaluate(el => {
      /** @type {HTMLInputElement} */ (el).checked = false;
    });
    const off = await read();
    await input.evaluate(el => {
      /** @type {HTMLInputElement} */ (el).checked = true;
    });
    const on = await read();
    expect(off.track['border-top-style']).toBe('solid');
    expect(on.track['background-color']).not.toBe(off.track['background-color']);
    expect(on.knob['background-color']).not.toBe(on.track['background-color']);
    expect(off.knob['background-color']).not.toBe(off.track['background-color']);
  });

  test('a Settings slider keeps its track and thumb', async ({ page, request }) => {
    await seedConfig(request, { items: [app('alpha', 'Alpha')], settings: { background: PICTURE } });
    await page.goto('/admin/');
    await page.locator('body.authed').waitFor({ state: 'attached' });
    await page.locator('.nl[data-sec="display"]').click();
    const slider = page.locator('#bg-br');
    await slider.scrollIntoViewIfNeeded();
    expect((await styleOf(slider, ['border-top-style']))['border-top-style']).toBe('none');
    /* getComputedStyle cannot read a slider thumb in Chromium, so read its pixels.
       The thumb is 24px tall over a 6px track: sample 8px above the centre line. */
    await slider.evaluate(el => {
      /** @type {HTMLInputElement} */ (el).value = '0.55';
    });
    const box = await slider.boundingBox();
    if (!box) throw new Error('the slider is not laid out');
    const mid = box.y + box.height / 2;
    const png = await page.screenshot({ clip: { x: box.x, y: mid - 14, width: box.width, height: 28 } });
    const [thumb, canvas, track] = await page.evaluate(
      async ([src, at]) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
        g.drawImage(img, 0, 0);
        const scale = img.width / at.width;
        const px = g.getImageData(Math.round(at.x * scale), Math.round(6 * scale), 1, 1).data;
        const line = g.getImageData(Math.round(4 * scale), Math.round(14 * scale), 1, 1).data;
        const probe = document.createElement('div');
        probe.style.background = 'Canvas';
        document.body.append(probe);
        const bg = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return [`rgb(${px[0]}, ${px[1]}, ${px[2]})`, bg, `rgb(${line[0]}, ${line[1]}, ${line[2]})`];
      },
      /** @type {[string, { x: number, width: number }]} */ ([
        `data:image/png;base64,${png.toString('base64')}`,
        { x: 1 + 0.5 * (box.width - 2 - 38) + 19, width: box.width },
      ]),
    );
    expect(thumb).not.toBe(canvas);
    expect(track, 'the track is not drawn').not.toBe(canvas);
  });

  test('an app plate keeps its colour', async ({ page, request }) => {
    await seedConfig(request, { items: [{ ...app('alpha', 'Alpha'), color: '#4A2E6B' }] });
    await dismissSetupPrompt(request);
    await page.goto('/');
    const plate = page.locator('.icon .plate').first();
    await plate.waitFor({ state: 'visible' });
    expect((await styleOf(plate, ['background-color']))['background-color']).toBe('rgb(74, 46, 107)');
  });

  test('a Clear letter tile takes the system colours', async ({ page, request }) => {
    await seedConfig(request, { items: [{ ...app('alpha', 'Alpha'), color: '#FFD600' }] });
    await dismissSetupPrompt(request);
    await page.addInitScript(() => localStorage.setItem('sy-style', 'clear'));
    await page.goto('/');
    const plate = page.locator('.icon .plate:has(> .fb)').first();
    await plate.waitFor({ state: 'visible' });
    const system = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('div'));
      probe.style.cssText = 'forced-color-adjust:none;background-color:Canvas;color:LinkText';
      const cs = getComputedStyle(probe);
      const out = { canvas: cs.backgroundColor, link: cs.color };
      probe.remove();
      return out;
    });
    expect((await styleOf(plate, ['background-color']))['background-color']).toBe(system.canvas);
    expect((await styleOf(plate.locator('.fb'), ['color']))['color']).toBe(system.link);
  });

  test('a Clear Dock tile with an icon keeps its colour', async ({ page, request }) => {
    await seedConfig(request, { items: [{ ...app('alpha', 'Alpha'), color: '#4A2E6B', dock: true }] });
    await dismissSetupPrompt(request);
    await page.addInitScript(() => localStorage.setItem('sy-style', 'clear'));
    await page.goto('/');
    const plate = page.locator('#dock .plate').first();
    await plate.waitFor({ state: 'visible' });
    await plate.evaluate(el => el.querySelector(':scope > .fb')?.remove());
    expect((await styleOf(plate, ['background-color']))['background-color']).toBe('rgb(74, 46, 107)');
  });

  test('a Settings slider focus ring takes the system highlight', async ({ page, request }) => {
    await seedConfig(request, { items: [app('alpha', 'Alpha')], settings: { background: PICTURE } });
    await page.goto('/admin/#display');
    await page.locator('body.authed').waitFor({ state: 'attached' });
    const slider = page.locator('#bg-br');
    await slider.scrollIntoViewIfNeeded();
    await slider.focus();
    const highlight = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('div'));
      probe.style.cssText = 'forced-color-adjust:none;color:Highlight';
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    });
    expect((await styleOf(slider, ['outline-color']))['outline-color']).toBe(highlight);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 393, height: 695 }, hasTouch: true, isMobile: true });

    test('the Settings tab bar is opaque', async ({ page, request }) => {
      await seedConfig(request, { items: [app('alpha', 'Alpha')] });
      await page.goto('/admin/');
      const bar = page.locator('.mtabbar');
      await bar.waitFor({ state: 'visible' });
      const bg = (await styleOf(bar, ['background-color']))['background-color'];
      expect(bg).not.toMatch(/rgba\(.*, 0\.\d+\)/);
    });

    test('an open folder covers the dashboard', async ({ page, request }) => {
      await seedConfig(request, {
        items: [{ id: 'box', type: 'folder', label: 'Box', children: ['f1', 'f2'] }, app('f1', 'F1'), app('f2', 'F2')],
      });
      await dismissSetupPrompt(request);
      await page.goto('/');
      await page.locator('#pages .dyn-mob-btn[data-tile-name*="Box"]').tap();
      const overlay = page.locator('dialog.folder-overlay-mobile');
      await expect(overlay).toBeVisible();
      await expect
        .poll(async () => (await styleOf(overlay, ['background-color'], '::before'))['background-color'])
        .not.toMatch(/rgba\(.*, 0(\.\d+)?\)/);
    });
  });

  test('the search row Enter opens is outlined', async ({ page, request }) => {
    await seedConfig(request, { items: [app('one', 'Sonarr'), app('two', 'Radarr')] });
    await dismissSetupPrompt(request);
    await page.goto('/');
    await page.locator('.icon').first().waitFor({ state: 'visible' });
    await page.keyboard.type('arr');
    await expect(page.locator('#sin')).toHaveValue('arr');
    await page.keyboard.press('ArrowDown');
    const sel = page.locator('.sr.sel');
    await expect(sel).toHaveCount(1);
    expect((await styleOf(sel, ['outline-style']))['outline-style']).toBe('solid');
  });

  test('the first-run password field shows its edge and its focus', async ({ page, request }) => {
    await seedConfig(request, { items: [] });
    await asIfNoPassword(page);
    await page.goto('/');
    const field = page.locator('.setup-pw').first();
    await field.waitFor({ state: 'visible' });
    expect((await styleOf(field, ['border-top-style']))['border-top-style']).toBe('solid');
    await field.focus();
    expect((await styleOf(field, ['outline-style']))['outline-style']).toBe('solid');
  });
});

test('the icon search field draws a focus ring', async ({ page, request }) => {
  await seedConfig(request, { items: [app('alpha', 'Alpha')] });
  await openDashboardList(page);
  await rowByName(page, 'Alpha').getByRole('button', { name: /edit/i }).click();
  const field = page.locator('#ip-in');
  await field.focus();
  expect((await styleOf(field, ['outline-style']))['outline-style']).toBe('solid');
});
