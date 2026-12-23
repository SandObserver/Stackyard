// @ts-check
const { test, expect } = require('@playwright/test');
const { seedConfig, dismissSetupPrompt, app, animationsDone } = require('./helpers');

test.use({ reducedMotion: 'no-preference' });

test('a closing folder fades late on an ease-out curve and holds its frames', async ({ page, request }) => {
  await dismissSetupPrompt(request);
  await page.route('**/api/badges', route => route.fulfill({ json: {} }));
  await page.route('**/api/health', route => route.fulfill({ json: {} }));
  await seedConfig(request, {
    items: [{ id: 'box', type: 'folder', label: 'Box', children: ['f1'] }, app('f1', 'F1')],
    settings: { background: { type: 'color', color: '#000000' } },
  });
  await page.goto('/');
  await page.locator('#pages button.icon[data-tile-name*="Box"]').click();
  const overlay = page.locator('dialog.folder-overlay');
  await expect(overlay).toBeVisible();
  await animationsDone(page);
  await expect(page.locator('html'), 'the scripted glass runs no Web Animations').not.toHaveAttribute(
    'data-glass-live',
    /.*/,
  );

  await overlay.evaluate(dialog =>
    dialog.addEventListener(
      'close',
      () => {
        const panel = /** @type {HTMLElement} */ (dialog.querySelector('.folder-outer'));
        /** @type {any} */ (window).closing = panel.getAnimations().map(a => {
          const effect = /** @type {KeyframeEffect} */ (a.effect);
          const t = effect.getTiming();
          return {
            prop: 'opacity' in effect.getKeyframes()[0] ? 'opacity' : 'transform',
            duration: t.duration,
            delay: t.delay,
            easing: t.easing,
            fill: t.fill,
          };
        });
        /** @type {any} */ (window).opacityAtClose = getComputedStyle(panel).opacity;
      },
      { once: true },
    ),
  );
  await page.keyboard.press('Escape');
  const closing = await (await page.waitForFunction(() => /** @type {any} */ (window).closing)).jsonValue();

  const fade = closing.find(a => a.prop === 'opacity');
  expect(fade, `animations at close: ${JSON.stringify(closing)}`).toBeTruthy();
  expect(fade.duration).toBe(160);
  expect(fade.delay).toBe(90);
  expect(fade.easing.replace(/\s/g, '').replace(/0\./g, '.')).toBe('cubic-bezier(.23,1,.32,1)');
  expect(fade.fill, 'the panel shows through during the delay').toBe('both');
  for (const a of closing) expect(a.fill, `${a.prop} does not hold its last frame`).toBe('both');
  expect(await page.evaluate(() => /** @type {any} */ (window).opacityAtClose)).toBe('1');
  await expect(overlay).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 393, height: 852 }, hasTouch: true });

  for (const live of [false, true])
    test(`the blur, panel and title start from their first frame after a slow one, ${live ? 'with the GPU glass' : 'with the CSS glass'}`, async ({
      page,
      request,
    }) => {
      await dismissSetupPrompt(request);
      await page.route('**/api/badges', route => route.fulfill({ json: {} }));
      await page.route('**/api/health', route => route.fulfill({ json: {} }));
      await seedConfig(request, {
        items: [{ id: 'box', type: 'folder', label: 'Box', children: ['f1'] }, app('f1', 'F1')],
        settings: {
          background: live
            ? { type: 'url', url: '/default-wallpaper-dark.avif', brightness: 1, fit: 'fill' }
            : { type: 'color', color: '#000000' },
        },
      });
      await page.goto('/');
      if (live) {
        const gpu = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
        test.skip(!gpu, 'Without WebGL2 the folder keeps its CSS glass.');
        await expect(page.locator('html')).toHaveAttribute('data-glass-live', '');
      }
      const tile = page.locator('#pages button[aria-label*="Box"], #pages button[data-tile-name*="Box"]').first();
      await expect(tile).toBeVisible();
      await animationsDone(page);

      const seen = await tile.evaluate(async button => {
        const frame = () => new Promise(requestAnimationFrame);
        const busy = (/** @type {number} */ ms) => {
          const end = performance.now() + ms;
          while (performance.now() < end);
        };
        const look = () => {
          const ov = /** @type {HTMLElement} */ (document.querySelector('.folder-overlay-mobile'));
          const title = /** @type {HTMLElement} */ (ov.querySelector('.folder-title-mobile'));
          const panel = /** @type {HTMLElement} */ (ov.querySelector('.dyn-box-mob'));
          return {
            blur: Number.parseFloat(/blur\(([\d.]+)/.exec(getComputedStyle(ov, '::before').backdropFilter)?.[1] ?? '0'),
            scale: new DOMMatrixReadOnly(getComputedStyle(panel).transform).a,
            title: Number(getComputedStyle(title).opacity),
            titleMoves: getComputedStyle(title).transform,
            scrim: ov
              .getAnimations({ subtree: true })
              .filter(a => /** @type {KeyframeEffect} */ (a.effect).pseudoElement === '::before')
              .map(a => a.playState),
          };
        };
        button.click();
        const begin = look();
        busy(120);
        await frame();
        const opening = look();
        const clocks = new Set();
        let open = look();
        while (open.scale !== 1 || open.title !== 1 || open.scrim.length) {
          if (open.blur > 0) for (const state of open.scrim) clocks.add(state);
          await frame();
          open = look();
        }

        const ov = /** @type {HTMLDialogElement} */ (document.querySelector('.folder-overlay-mobile'));
        const closed = new Promise(done => ov.addEventListener('close', done, { once: true }));
        ov.close();
        await closed;
        busy(120);
        await frame();
        return { begin, opening, open, closing: look(), clocks: [...clocks] };
      });

      expect(seen.open.blur).toBeGreaterThan(5);
      expect(seen.open.scale).toBe(1);
      if (live) expect(seen.clocks, 'the blur runs on another clock than the panel').not.toContain('running');
      expect(seen.open.title).toBe(1);
      expect(seen.opening.blur, 'the opening blur skipped its start').toBeLessThan(seen.open.blur * 0.05);
      expect(seen.opening.scale, 'the panel skipped its start').toBeCloseTo(seen.begin.scale, 2);
      expect(seen.opening.title).toBe(0);
      expect(seen.closing.blur, 'the closing blur skipped its start').toBeGreaterThan(seen.open.blur * 0.95);
      expect(seen.closing.scale).toBeCloseTo(1, 2);
      expect(seen.closing.title).toBeGreaterThan(0.95);
      for (const at of [seen.opening, seen.closing])
        expect(['none', 'matrix(1, 0, 0, 1, 0, 0)'], 'the title moves with the panel').toContain(at.titleMoves);
      await expect(page.locator('dialog.folder-overlay-mobile')).toHaveCount(0);

      await page.waitForTimeout(600);
      const left = await tile.evaluate(async button => {
        button.click();
        const ov = /** @type {HTMLDialogElement} */ (document.querySelector('.folder-overlay-mobile'));
        const closed = new Promise(done => ov.addEventListener('close', done, { once: true }));
        ov.close();
        await closed;
        return ov.isConnected;
      });
      expect(left, 'a folder closed before it shows flashes its blur').toBe(false);
    });
});
