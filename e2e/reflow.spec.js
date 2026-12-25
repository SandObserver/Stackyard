// @ts-check

const { test, expect } = require('@playwright/test');
const { seedConfig, dismissSetupPrompt, app, openDashboardList, animationsDone, rowByName } = require('./helpers');

const MANY = Array.from({ length: 40 }, (_, i) => app(`a${i}`, `App ${i}`));

/** @param {import('@playwright/test').Locator} locator */
async function box(locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('element has no box');
  return b;
}

test('the empty dashboard welcome fits at 400% zoom', async ({ page, request }) => {
  await seedConfig(request, { items: [] });
  await dismissSetupPrompt(request);
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto('/');
  const hint = page.locator('.empty-state-hint');
  await hint.waitFor({ state: 'visible' });
  const b = await box(hint);
  expect(b.y, 'the import link starts on screen').toBeGreaterThanOrEqual(0);
  expect(b.y + b.height, 'the import link ends on screen').toBeLessThanOrEqual(256);
  const title = await box(page.locator('.empty-state-title'));
  expect(title.y, 'the heading starts on screen').toBeGreaterThanOrEqual(0);
});

test('the empty dashboard welcome scrolls when it does not fit', async ({ page, request }) => {
  await seedConfig(request, { items: [] });
  await dismissSetupPrompt(request);
  await page.setViewportSize({ width: 320, height: 120 });
  await page.goto('/');
  const title = page.locator('.empty-state-title');
  await title.waitFor({ state: 'visible' });
  const t = await box(title);
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2);
  await page.mouse.wheel(0, 400);
  await expect
    .poll(() => page.evaluate(() => document.querySelector('.empty-state')?.scrollTop ?? 0))
    .toBeGreaterThan(0);
  const hint = page.locator('.empty-state-hint');
  await expect
    .poll(
      async () => {
        const b = await box(hint);
        return b.y + b.height;
      },
      { message: 'the import link scrolls into view' },
    )
    .toBeLessThanOrEqual(121);
});

test('Settings fits at 400% zoom of a landscape window', async ({ page, request }) => {
  await seedConfig(request, { items: [app('one', 'One')] });
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto('/admin/#general');
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await expect(page.locator('.sb')).toBeHidden();
  const section = await box(page.locator('#sec-general'));
  expect(section.width, 'the section has the width of the window').toBeGreaterThanOrEqual(288);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide, 'the page does not scroll sideways').toBeLessThanOrEqual(320);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  for (const language of ['fr', 'es']) {
    test(`the list filter chips wrap at 320px in ${language}`, async ({ page, request }) => {
      await seedConfig(request, { items: MANY, settings: { language } });
      await dismissSetupPrompt(request);
      await page.setViewportSize({ width: 320, height: 700 });
      await page.goto('/admin/#dashboard');
      await page.locator('#al-filter:not(.d-none)').waitFor({ state: 'attached' });
      const chips = page.locator('.al-chips .chip');
      await chips.last().waitFor({ state: 'visible' });
      for (const chip of await chips.all()) {
        const b = await box(chip);
        expect(b.x + b.width, 'a chip ends inside the window').toBeLessThanOrEqual(320);
      }
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide, 'the page does not scroll sideways').toBeLessThanOrEqual(320);
    });
  }

  for (const language of ['fr', 'fa']) {
    test(`the icon colour picker fits at 320px in ${language}`, async ({ page, request }) => {
      await seedConfig(request, { items: [app('one', 'One')], settings: { language } });
      await dismissSetupPrompt(request);
      await page.setViewportSize({ width: 320, height: 700 });
      await page.goto('/admin/#dashboard');
      await page.locator('#al [data-act="edit"]').first().click();
      await page.locator('#icon-col-style-btn').click();
      await page.locator('#icon-col-style-list [data-val="color"]').click();
      const picker = page.locator('#icon-color-slot');
      await picker.locator('.cc-rainbow').click();
      await picker.locator('.hsb-hue').waitFor({ state: 'visible' });
      await animationsDone(page);
      const misfits = await picker.evaluate(slot => {
        const out = [];
        for (const row of slot.querySelectorAll('.row')) {
          const r = row.getBoundingClientRect();
          for (const n of row.querySelectorAll('.cc-swatch, .rl, .hsb-ico, .hsb-range')) {
            const b = n.getBoundingClientRect();
            if (!b.width) continue;
            if (b.left < r.left - 0.5 || b.right > r.right + 0.5) out.push(`${n.className} leaves its row`);
            if (n.classList.contains('rl') && n.scrollWidth > n.clientWidth)
              out.push(`label "${n.textContent}" is cut off`);
          }
          const sw = [...row.querySelectorAll('.cc-swatch')].map(n => n.getBoundingClientRect());
          for (let i = 1; i < sw.length; i++)
            if (Math.abs(sw[i].top - sw[i - 1].top) < 1 && Math.abs(sw[i].left - sw[i - 1].left) < sw[i].width)
              out.push('two swatches overlap');
        }
        return out;
      });
      expect(misfits).toEqual([]);
    });
  }

  for (const language of ['en', 'de', 'es', 'fa', 'fr', 'zh-Hans']) {
    test(`the editor header buttons stay on screen on a phone in ${language}`, async ({ page, request }) => {
      await seedConfig(request, { items: [app('one', 'One')], settings: { language } });
      await dismissSetupPrompt(request);
      await page.setViewportSize({ width: 320, height: 700 });
      await page.goto('/admin/#dashboard');
      await expect(page.locator('html')).toHaveClass(/\bis-mobile\b/);
      await page.locator('#al [data-act="edit"]').first().click();
      await page.locator('#ev-save').waitFor({ state: 'visible' });
      await animationsDone(page);
      for (const width of [320, 360, 375]) {
        await page.setViewportSize({ width, height: 700 });
        const back = await box(page.locator('#ev-back'));
        expect(back.width, 'Back is a round arrow').toBeCloseTo(back.height, 0);
        for (const id of ['#ev-back', '#ev-save']) {
          const b = await box(page.locator(id));
          expect(b.x, `${id} starts inside the margin at ${width}px`).toBeGreaterThanOrEqual(15.5);
          expect(b.x + b.width, `${id} ends inside the margin at ${width}px`).toBeLessThanOrEqual(width - 15.5);
        }
        const del = page.locator('#ev-delete');
        await expect(del).toBeVisible();
        const d = await box(del);
        expect(d.height, `Delete is a full-size row at ${width}px`).toBeGreaterThanOrEqual(44);
        const above = await page.evaluate(() => {
          const last = document.querySelector('#ev-body').lastElementChild.getBoundingClientRect();
          return document.querySelector('#ev-del-grp').getBoundingClientRect().top - last.bottom;
        });
        expect(above, `Delete keeps the section gap at ${width}px`).toBeCloseTo(44, 0);
        expect(d.y, `Delete sits below the form at ${width}px`).toBeGreaterThan(
          (await box(page.locator('#ev-body'))).y,
        );
      }
    });
  }

  test('the small title stays clear of the header buttons when a long name scrolls under the bar', async ({
    page,
    request,
  }) => {
    await seedConfig(request, { items: [app('one', 'A Very Long Application Name')] });
    await dismissSetupPrompt(request);
    await page.setViewportSize({ width: 393, height: 600 });
    await page.goto('/admin/#dashboard/edit/one');
    await expect(page.locator('html')).toHaveClass(/\bis-mobile\b/);
    await page.locator('#ev-save').waitFor({ state: 'visible' });
    await page.locator('#ev-delete').scrollIntoViewIfNeeded();
    const title = page.locator('#dash-edit-view .bar-title');
    await expect(title).toHaveCSS('opacity', '1');
    const t = await box(title);
    const save = await box(page.locator('#ev-save'));
    const back = await box(page.locator('#ev-back'));
    expect(t.x + t.width).toBeLessThanOrEqual(save.x);
    expect(t.x).toBeGreaterThanOrEqual(back.x + back.width);
  });

  for (const language of ['en', 'de', 'es', 'fa', 'fr', 'zh-Hans']) {
    test(`the colour label and its circles share one row at 393px in ${language}`, async ({ page, request }) => {
      await seedConfig(request, { items: [app('one', 'One')], settings: { language } });
      await dismissSetupPrompt(request);
      await page.setViewportSize({ width: 393, height: 852 });
      await page.goto('/admin/#dashboard');
      await expect(page.locator('html')).toHaveClass(/\bis-mobile\b/);
      await page.locator('#al [data-act="edit"]').first().click();
      await page.locator('#icon-col-style-btn').click();
      await page.locator('#icon-col-style-list [data-val="color"]').click();
      const row = page.locator('#icon-color-slot .cc-row');
      await row.waitFor({ state: 'visible' });
      await animationsDone(page);
      const label = await box(row.locator('.rl'));
      const circles = await Promise.all((await row.locator('.cc-swatch').all()).map(box));
      expect(circles).toHaveLength(5);
      for (const c of circles) {
        expect(c.y, 'a circle is below the label').toBeLessThan(label.y + label.height);
        expect(c.y + c.height, 'a circle is above the label').toBeGreaterThan(label.y);
      }
    });
  }
});

test('the colour sliders share one length', async ({ page, request }) => {
  await seedConfig(request, { items: [app('one', 'One')] });
  await dismissSetupPrompt(request);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openDashboardList(page);
  await page.locator('#al [data-act="edit"]').first().click();
  await page.locator('#icon-col-style-btn').click();
  await page.locator('#icon-col-style-list [data-val="color"]').click();
  await page.locator('#icon-color-slot .cc-rainbow').click();
  const sliders = page.locator('#icon-color-slot .hsb-range');
  await expect(sliders).toHaveCount(3);
  await animationsDone(page);
  const boxes = await Promise.all((await sliders.all()).map(box));
  for (const b of boxes.slice(1)) {
    expect(b.x, 'every slider starts where the first does').toBeCloseTo(boxes[0].x, 0);
    expect(b.width, 'every slider is as long as the first').toBeCloseTo(boxes[0].width, 0);
  }
});

test('the desktop Settings sidebar stays on screen while the list scrolls', async ({ page, request }) => {
  await seedConfig(request, { items: MANY });
  await dismissSetupPrompt(request);
  await page.setViewportSize({ width: 1280, height: 700 });
  await openDashboardList(page);
  await page.locator('#al .drow').nth(30).waitFor({ state: 'attached' });
  await page.evaluate(() => window.scrollTo(0, 1200));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
  const b = await box(page.locator('.nl[data-sec="dashboard"]'));
  expect(b.y, 'the Dashboard link is still on screen').toBeGreaterThanOrEqual(0);
  expect(b.y + b.height).toBeLessThanOrEqual(700);
});

/** Whether a point lands on the element or inside it. */
function hits(page, x, y, selector) {
  return page.evaluate(
    ([px, py, sel]) => {
      const hit = document.elementFromPoint(px, py);
      return !!hit?.closest(sel);
    },
    /** @type {[number, number, string]} */ ([x, y, selector]),
  );
}

/** Open a folder of `count` apps in the phone layout. */
async function openFolder(page, request, count, width) {
  const children = Array.from({ length: count }, (_, i) => app(`f${i}`, `Folder app ${i}`));
  const folder = { id: 'box', type: 'folder', label: 'Box', children: children.map(c => c.id), color: 'dark' };
  await seedConfig(request, { items: [folder, ...children] });
  await dismissSetupPrompt(request);
  await page.setViewportSize({ width, height: 844 });
  await page.goto('/');
  await page.locator('body.is-mob').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: 'Box folder' }).click();
  await page.locator('.folder-dot').first().waitFor({ state: 'visible' });
  await animationsDone(page);
  /* Over a picture a script opens the folder, and animationsDone cannot see it. */
  await expect(async () => {
    const before = await box(page.locator('.folder-dots'));
    await page.waitForTimeout(150);
    expect(await box(page.locator('.folder-dots'))).toEqual(before);
  }).toPass();
}

for (const width of [320, 390]) {
  test(`the folder page dots are one 24px page control at ${width}px`, async ({ page, request }) => {
    await openFolder(page, request, 12, width);
    const dots = page.locator('.folder-dot');
    await expect(dots).toHaveCount(2);
    const row = await box(page.locator('.folder-dots'));
    expect(row.height, 'the row is at least 24px tall').toBeGreaterThanOrEqual(24);
    const [a, b] = [await box(dots.nth(0)), await box(dots.nth(1))];
    const rowY = row.y + row.height / 2;
    for (const [x, on] of [
      [b.x + b.width / 2 + 12, 1],
      [a.x + a.width / 2 - 12, 0],
    ]) {
      expect(await hits(page, x, rowY, '.folder-dots'), `a tap at ${x},${rowY}`).toBe(true);
      await page.mouse.click(x, rowY);
      await expect(dots.nth(on)).toHaveClass(/\bon\b/);
    }
    await expect(page.getByRole('slider', { name: 'Page' })).toHaveAttribute('aria-valuetext', 'Page 1 of 2');
    await animationsDone(page);
    for (const icon of await page.locator('.dyn-page-grid').first().locator('.dyn-fold-anchor').all()) {
      const r = await box(icon);
      const [x, y] = [r.x + r.width / 2, r.y + r.height - 1];
      expect(await hits(page, x, y, '.dyn-fold-anchor'), `the bottom edge of an app at ${x},${y}`).toBe(true);
    }
  });
}

test('every folder page dot stays inside the folder', async ({ page, request }) => {
  await openFolder(page, request, 126, 320);
  const dots = page.locator('.folder-dot');
  await expect(dots).toHaveCount(14);
  const row = await box(page.locator('.folder-dots'));
  const [first, last] = [await box(dots.first()), await box(dots.last())];
  expect(first.x).toBeGreaterThanOrEqual(Math.max(0, row.x));
  expect(last.x + last.width).toBeLessThanOrEqual(Math.min(320, row.x + row.width));
});

test('a badge that opens a popover is a 24px target', async ({ page, request }) => {
  await page.route('**/api/badges', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }),
  );
  await page.route('**/api/health', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ subject: { unhealthy: true } }),
    }),
  );
  const item = {
    ...app('subject', 'Subject'),
    monitoring: { healthcheck: { enabled: true, pingUrl: 'http://example.invalid/ping' } },
  };
  await seedConfig(request, { items: [item] });
  await dismissSetupPrompt(request);
  await page.goto('/');
  const badge = page.locator('.badge.has-pop').first();
  await expect(badge).toBeVisible();
  await animationsDone(page);
  const b = await box(badge);
  expect(b.height, 'the drawn badge is under 24px, or this test proves nothing').toBeLessThan(24);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  for (const [dx, dy] of [
    [0, -11.5],
    [0, 11.5],
  ]) {
    expect(await hits(page, cx + dx, cy + dy, '.badge'), `a click ${dx},${dy} from the centre`).toBe(true);
  }
});

test('at 200% zoom the edit title sits below Back and keeps whole words', async ({ page, request }) => {
  await seedConfig(request, { items: [{ id: 'sys', type: 'widget', widgetType: 'system-summary', label: 'System' }] });
  await dismissSetupPrompt(request);
  await page.setViewportSize({ width: 640, height: 400 });
  await openDashboardList(page);
  await rowByName(page, 'System').getByRole('button', { name: /^Edit/ }).click();
  const title = page.locator('#ev-title');
  await expect(title).toHaveText(/^Edit\W*System\W*$/);
  const back = await box(page.locator('#ev-back'));
  const t = await box(title);
  expect(t.y, 'the title shares a row with Back').toBeGreaterThanOrEqual(back.y + back.height - 1);
  const lines = await title.evaluate(el =>
    Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
  );
  expect(lines, 'the title breaks inside a word').toBe(1);
});

test('at full width the edit title stays between Back and the actions', async ({ page, request }) => {
  await seedConfig(request, { items: [{ id: 'sys', type: 'widget', widgetType: 'system-summary', label: 'System' }] });
  await dismissSetupPrompt(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openDashboardList(page);
  await rowByName(page, 'System').getByRole('button', { name: /^Edit/ }).click();
  const back = await box(page.locator('#ev-back'));
  const t = await box(page.locator('#ev-title'));
  expect(Math.abs(t.y + t.height / 2 - (back.y + back.height / 2))).toBeLessThan(20);
});
