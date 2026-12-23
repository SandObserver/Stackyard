// @ts-check
const { test, expect } = require('@playwright/test');
const { seedConfig, dismissSetupPrompt, app } = require('./helpers');

const WALLPAPER = { type: 'url', url: '/default-wallpaper-dark.avif', brightness: 1, fit: 'fill' };

test.beforeEach(async ({ request }) => {
  await seedConfig(request, { items: [], settings: { background: { ...WALLPAPER } } });
  await dismissSetupPrompt(request);
});

/** Whether this browser can draw the GPU glass at all. */
const hasWebGL2 = page => page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));

/* A browser without WebGL2 keeps the CSS glass and the CSS page turn. One with
   it must draw the glass and turn pages on the frame clock. Half of each is a
   page that turns without moving, or glass that trails its element. */
test('the page turn belongs to whichever draws the glass', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body.ready')).toHaveCount(1);
  const gpu = await hasWebGL2(page);
  await expect
    .poll(() =>
      page.evaluate(() => ({
        live: document.documentElement.hasAttribute('data-glass-live'),
        canvas: !!document.querySelector('canvas.glass-canvas'),
        turn: getComputedStyle(/** @type {HTMLElement} */ (document.getElementById('pages'))).transitionDuration,
      })),
    )
    .toEqual(gpu ? { live: true, canvas: true, turn: '0s' } : { live: false, canvas: false, turn: '0.28s' });
});

test('Reduce Transparency on this device gives solid surfaces on both pages', async ({ page }) => {
  await page.goto('/admin/');
  await page.locator('.nl[data-sec="display"]').click();
  const toggle = page.locator('label.tog:has(#dev-transparency)');
  await toggle.scrollIntoViewIfNeeded();
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-transparency', 'reduce');
  expect(await page.evaluate(() => localStorage.getItem('sy-transparency'))).toBe('reduce');

  await page.goto('/');
  await expect(page.locator('body.ready')).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('data-transparency', 'reduce');
  await expect(page.locator('html')).not.toHaveAttribute('data-glass-live', '');
  expect(
    await page.evaluate(
      () => getComputedStyle(/** @type {HTMLElement} */ (document.getElementById('dots'))).backdropFilter,
    ),
  ).toBe('none');

  await page.goto('/admin/');
  await page.locator('.nl[data-sec="display"]').click();
  await page.locator('label.tog:has(#dev-transparency)').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-transparency', 'reduce');
});

test('Increase Contrast gives solid surfaces, and turning it off brings the glass back', async ({ page, request }) => {
  await seedConfig(request, {
    items: [{ ...app('a', 'A'), dock: true }],
    settings: { background: { ...WALLPAPER } },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('sy-style', 'clear'));
  await page.emulateMedia({ contrast: 'more' });
  await page.goto('/');
  await expect(page.locator('body.is-mob')).toHaveCount(1);
  const fills = () =>
    page.evaluate(() =>
      ['dock', 'mob-search-pill'].map(id => {
        const st = getComputedStyle(/** @type {HTMLElement} */ (document.getElementById(id)));
        return [st.backgroundColor, st.backgroundImage, st.backdropFilter].join(' ');
      }),
    );
  await expect
    .poll(fills)
    .toEqual([expect.stringMatching(/^rgb\([^)]*\) none none$/), expect.stringMatching(/^rgb\([^)]*\) none none$/)]);
  await page.emulateMedia({ contrast: 'no-preference' });
  await expect(page.locator('html')).not.toHaveAttribute('data-transparency', 'reduce');
  await expect.poll(fills).toEqual([expect.stringContaining('blur('), expect.stringContaining('blur(')]);
});

for (const scheme of /** @type {const} */ (['light', 'dark']))
  for (const style of ['default', 'clear'])
    test(`the Dock and search pill blur at Tinted in ${scheme} with ${style} icons`, async ({ page, request }) => {
      await seedConfig(request, {
        items: [{ ...app('a', 'A'), dock: true }],
        settings: { background: { ...WALLPAPER } },
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme: scheme });
      await page.addInitScript(clear => {
        localStorage.setItem('sy-glass', JSON.stringify({ level: 1 }));
        if (clear) localStorage.setItem('sy-style', 'clear');
      }, style === 'clear');
      await page.goto('/');
      await expect(page.locator('body.is-mob')).toHaveCount(1);
      test.skip(!(await hasWebGL2(page)), 'Without WebGL2 the Dock keeps its CSS glass.');
      await expect(page.locator('html')).toHaveAttribute('data-glass-live', '');
      await expect
        .poll(() =>
          page.evaluate(() =>
            ['dock', 'mob-search-pill'].map(id => {
              const el = document.getElementById(id);
              return el ? getComputedStyle(el).backdropFilter : 'missing';
            }),
          ),
        )
        .toEqual([expect.stringContaining('blur(14px)'), expect.stringContaining('blur(14px)')]);
    });

const dns = {
  id: 'dns',
  type: 'widget',
  widgetType: 'dns',
  label: 'DNS',
  widgetSize: 'small',
  widgetConfig: { provider: 'adguard', dnsUrl: 'http://dns.invalid' },
};

const CLEARS = '.widget[data-clears] iframe, .mob-widget-card[data-clears] iframe';

const CLEAR_CARD = '.widget[data-clears], .mob-widget-card[data-clears]';

/** The card fill, and the frame's own glass mark and page background. */
async function cardState(page) {
  const card = page.locator(CLEAR_CARD).first();
  await card.locator('iframe').waitFor({ state: 'attached' });
  const frame = page.frameLocator(CLEARS).first();
  await frame.locator('body').waitFor({ state: 'attached' });
  const inner = await frame.locator('html').evaluate(html => ({
    glass: html.hasAttribute('data-glass'),
    page: getComputedStyle(html).backgroundColor,
  }));
  return { card: await card.evaluate(el => getComputedStyle(el).backgroundColor), ...inner };
}

test('a widget card in Clear shows the wallpaper, and turns solid with Reduce Transparency', async ({
  page,
  request,
}) => {
  await seedConfig(request, { items: [dns], settings: { background: { ...WALLPAPER } } });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => localStorage.setItem('sy-style', 'clear'));
  await page.goto('/');
  await expect(page.locator('body.ready')).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('data-clear', '');
  await expect
    .poll(async () => {
      const state = await cardState(page);
      const alpha = Number(state.card.match(/rgba\([^)]*, ([\d.]+)\)/)?.[1] ?? 1);
      return { seeThrough: alpha < 1, glass: state.glass, page: state.page };
    })
    .toEqual({ seeThrough: true, glass: true, page: 'rgba(0, 0, 0, 0)' });
  await expect(page.locator(CLEAR_CARD).first()).toHaveCSS('backdrop-filter', /brightness\(.*contrast\(.*saturate\(/);

  await page.evaluate(() => localStorage.setItem('sy-transparency', 'reduce'));
  await page.reload();
  await expect(page.locator('body.ready')).toHaveCount(1);
  await expect.poll(() => cardState(page)).toEqual({ card: 'rgb(28, 28, 30)', glass: false, page: 'rgb(28, 28, 30)' });
});

test('a folder panel keeps its fill until the GPU draws its glass', async ({ page, request }) => {
  const folder = { id: 'media', type: 'folder', label: 'Media', children: ['a'], color: 'dark' };
  const a = app('a', 'A');
  await seedConfig(request, { items: [folder, a], settings: { background: { ...WALLPAPER } } });
  await page.goto('/');
  await expect(page.locator('body.ready')).toHaveCount(1);
  const gpu = await hasWebGL2(page);
  /* The folder layer is made when the page is idle. A folder opened before that keeps its CSS fill. */
  if (gpu) await expect(page.locator('canvas.glass-folder-canvas')).toHaveCount(1);
  await page.getByRole('button', { name: /Media/ }).first().click();
  await expect(page.locator('.folder-overlay')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const ov = /** @type {HTMLElement} */ (document.querySelector('.folder-overlay'));
        const panel = /** @type {HTMLElement} */ (ov.querySelector('.glass-surface'));
        return {
          drawn: ov.hasAttribute('data-glass-drawn') && !!ov.querySelector('canvas.glass-folder-canvas'),
          clear: getComputedStyle(panel).backgroundColor === 'rgba(0, 0, 0, 0)',
        };
      }),
    )
    .toEqual(gpu ? { drawn: true, clear: true } : { drawn: false, clear: false });
});

test('a Clear card on a light system keeps its glass whichever text tone it picks', async ({ page, request }) => {
  await seedConfig(request, { items: [dns], settings: { background: { ...WALLPAPER } } });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('sy-style', 'clear'));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  /* A frame whose scheme differs from its page gets an opaque backdrop. */
  await expect
    .poll(async () => {
      const state = await cardState(page);
      const outer = await page
        .locator(CLEARS)
        .first()
        .evaluate(el => getComputedStyle(el).colorScheme);
      const { inner, theme } = await page
        .frameLocator(CLEARS)
        .first()
        .locator('html')
        .evaluate(html => ({ inner: getComputedStyle(html).colorScheme, theme: html.dataset.theme }));
      return { glass: state.glass, same: outer === inner && inner.split(' ').includes(theme) };
    })
    .toEqual({ glass: true, same: true });
});

const WHITE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFElEQVR4nGP4TyJgGNUwqmH4agAAr639H708R/EAAAAASUVORK5CYII=',
  'base64',
);

test('a Clear card has its final veil in the frame the wallpaper appears', async ({ page, request }) => {
  await seedConfig(request, { items: [dns], settings: { background: { ...WALLPAPER } } });
  await page.route('**/default-wallpaper-dark.avif', route =>
    route.fulfill({ contentType: 'image/png', body: WHITE_PNG }),
  );
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    localStorage.setItem('sy-style', 'clear');
    new MutationObserver((_, watch) => {
      if (!document.documentElement?.style.getPropertyValue('--bg-image')) return;
      if (!document.body?.classList.contains('ready')) return;
      const card = /** @type {HTMLElement|null} */ (document.querySelector('.widget[data-clears]'));
      /** @type {any} */ (window).veilAtShow = card?.style.getPropertyValue('--clear-veil') ?? null;
      watch.disconnect();
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
  });
  await page.goto('/');
  await expect(page.locator('body.ready')).toHaveCount(1);
  const final = () =>
    page
      .locator('.widget[data-clears]')
      .first()
      .evaluate(el => el.style.getPropertyValue('--clear-veil'));
  await expect.poll(final).not.toBe('');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => /** @type {any} */ (window).veilAtShow)).toBe(await final());
});

/* Wallpaper shift in points on an iPhone folder icon of 75 points, at points
   measured from its corner. */
const CORNER_SHIFT = [
  { at: [13, 13], shift: [4.9, 4.9] },
  { at: [15, 15], shift: [2.8, 2.8] },
  { at: [10, 10], shift: [9.7, 9.7] },
  { at: [7, 16], shift: [11.1, 6.7] },
];

test('the glass corner bends the wallpaper like an iPhone folder icon', async ({ page }) => {
  await page.goto('/');
  test.skip(!(await hasWebGL2(page)), 'no WebGL2');
  const shifts = await page.evaluate(
    async ({ module, spots }) => {
      const { createGlassContext } = await import(module);
      const SIZE = 75;
      const SCALE = 2;
      /* Red is the column and green the row a pixel came from. */
      const wall = new ImageData(SIZE * SCALE, SIZE * SCALE);
      for (let i = 0; i < wall.width * wall.height; i++) {
        const x = i % wall.width;
        const y = Math.floor(i / wall.width);
        wall.data.set([(x / wall.width) * 255, (y / wall.height) * 255, 0, 255], i * 4);
      }
      const canvas = document.createElement('canvas');
      const layer = createGlassContext().layer(canvas);
      layer.setWallpaper(await createImageBitmap(wall), [0, 0, SIZE, SIZE], 0);
      layer.resize(SIZE, SIZE);
      layer.draw([{ rect: { left: 0, top: 0, width: SIZE, height: SIZE }, radius: 19.5, alpha: 1, kind: 'tile' }], {
        bend: 0.9,
        dispersion: 0,
        brightness: 1,
        tint: [0, 0, 0, 0],
        frost: [0, 0, 0, 0],
      });
      const flat = new OffscreenCanvas(canvas.width, canvas.height);
      const ctx = /** @type {OffscreenCanvasRenderingContext2D} */ (flat.getContext('2d'));
      ctx.drawImage(canvas, 0, 0);
      const k = canvas.width / SIZE;
      return spots.map(([x, y]) => {
        const [r, g] = ctx.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data;
        return [(r / 255) * SIZE - x, (g / 255) * SIZE - y];
      });
    },
    { module: '/js/glass-gpu.js', spots: CORNER_SHIFT.map(c => c.at) },
  );
  CORNER_SHIFT.forEach(({ at, shift }, i) => {
    for (const axis of [0, 1])
      expect(Math.abs(shifts[i][axis] - shift[axis]), `${at} axis ${axis}: ${shifts[i]}`).toBeLessThan(0.6);
  });
});
