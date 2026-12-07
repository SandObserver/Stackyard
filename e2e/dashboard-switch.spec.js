// @ts-check
/* The Dashboard Switch hover area, measured in the dashboard frame it ships in. */

const { test, expect } = require('@playwright/test');
const { seedConfig, dismissSetupPrompt } = require('./helpers');

const names = ['Home', 'Media', 'Office', 'Lab', 'Parents'];
const widget = (id, size, count) => ({
  id,
  type: 'widget',
  label: 'Dashboard Switch',
  widgetType: 'dashboard-switch',
  widgetSize: size,
  widgetConfig: { keychains: names.slice(0, count).map((name, i) => ({ name, url: `http://dash${i}.test` })) },
});

for (const [size, count] of /** @type {[string, number][]} */ ([
  ['small', 2],
  ['medium', 5],
])) {
  test(`every point of a ${size} card's key columns belongs to that key`, async ({ page, request }) => {
    const id = `ds-${size}`;
    await seedConfig(request, { items: [widget(id, size, count)] });
    await dismissSetupPrompt(request);
    await page.goto('/');
    const frame = page.frameLocator(`iframe[src*="${id}"]`);
    await expect(frame.locator('.kc')).toHaveCount(count);

    const misses = await frame.locator('#root > svg').evaluate(node => {
      const svg = /** @type {SVGSVGElement} */ (/** @type {unknown} */ (node));
      const m = /** @type {DOMMatrix} */ (svg.getScreenCTM());
      const { width, height } = svg.viewBox.baseVal;
      const pad = width < 200 ? 16 : 18;
      const keys = [...svg.querySelectorAll('.kc')];
      const cell = (width - 2 * pad) / keys.length;
      const out = [];
      keys.forEach((key, i) => {
        for (let y = 4; y < height - 4; y += 4) {
          for (let x = pad + i * cell + 2; x < pad + (i + 1) * cell - 2; x += 4) {
            const p = new DOMPoint(x, y).matrixTransform(m);
            if (document.elementFromPoint(p.x, p.y)?.closest('.kc') !== key) out.push([i, Math.round(x), y]);
          }
        }
      });
      return out;
    });
    expect(misses).toEqual([]);
  });
}
