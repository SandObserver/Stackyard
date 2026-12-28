// @ts-check

const { test, expect } = require('@playwright/test');
const { seedConfig, dismissSetupPrompt } = require('./helpers');

const LONG = (23 * 60 + 59) * 60;
const item = (name, eta) => ({ name, size: 1e9, speed: 1e6, state: 'run', progress: 0.88, eta });

for (const language of ['en', 'de', 'fa', 'zh-Hans']) {
  test(`a long time left is drawn in full in ${language}`, async ({ page, request }) => {
    await seedConfig(request, {
      items: [
        {
          id: 'dl-time',
          type: 'widget',
          label: 'Downloads',
          widgetType: 'downloads',
          widgetSize: 'medium',
          widgetConfig: { service: 'qbittorrent', url: 'http://qb.test:8080' },
        },
      ],
      settings: { language },
    });
    await dismissSetupPrompt(request);
    await page.route('**/api/widget-data/dl-time*', r =>
      r.fulfill({
        json: {
          items: [item('Big.Buck.Bunny.2160p.Remastered.Edition', LONG), item('short.iso', 2700)],
          summary: { kind: 'time', seconds: LONG, moving: 2, speed: 2e6, stalled: 0, failed: 0 },
          finished: [],
          link: '',
        },
      }),
    );
    await page.setViewportSize({ width: 360, height: 170 });
    await page.goto(`/widgets/downloads/index.html?id=dl-time&size=medium&lang=${language}`);
    const times = page.locator('.lab .dt');
    await expect(times).toHaveCount(2);
    const drawn = await times.evaluateAll(nodes =>
      nodes.map(node => {
        const label = node.closest('.lab').getBoundingClientRect();
        const box = node.closest('.box').getBoundingClientRect();
        const text = node.getBoundingClientRect();
        return {
          cut: node.scrollWidth > node.clientWidth,
          inside: text.bottom <= label.bottom && label.bottom <= box.bottom,
          clear: box.top >= document.getElementById('big').getBoundingClientRect().bottom,
        };
      }),
    );
    for (const d of drawn) expect(d).toEqual({ cut: false, inside: true, clear: true });
  });
}
