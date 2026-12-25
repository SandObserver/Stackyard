// @ts-check
/* Each spec asserts what was persisted, read back from the API, not only what
   the page redrew. */

const { test, expect } = require('@playwright/test');
const {
  seedConfig,
  readConfig,
  expectItem,
  saveEditor,
  app,
  openDashboardList,
  setInlineRow,
  rowNames,
  rowByName,
} = require('./helpers');

test.beforeEach(async ({ request }) => {
  await seedConfig(request, { items: [app('alpha', 'Alpha'), app('bravo', 'Bravo')] });
});

test('the seeded apps are listed', async ({ page }) => {
  await openDashboardList(page);
  const names = await rowNames(page);
  expect(names).toContain('Alpha');
  expect(names).toContain('Bravo');
});

test('adding an app saves it and shows it in the list', async ({ page, request }) => {
  await openDashboardList(page);
  await page.locator('#btn-add').click();

  await setInlineRow(page, 'ie-name', 'f-lbl', 'Charlie');
  await setInlineRow(page, 'ie-url', 'f-href', 'http://charlie.invalid:8080');
  await saveEditor(page);

  await expect(rowByName(page, 'Charlie')).toBeVisible();

  const cfg = await readConfig(request);
  const saved = expectItem(cfg, i => i.label === 'Charlie', 'the app');
  expect(saved.type).toBe('app');
  expect(saved.href).toBe('http://charlie.invalid:8080');
});

test('a multi-select picker stays open for a second pick', async ({ page }) => {
  await openDashboardList(page);
  await page.locator('#btn-add').click();
  await page.locator('.tile-opt[data-ctype="folder"]').click();
  await page.locator('#folder-apps-row .row-dd-btn').click();
  const list = page.locator('ul.row-dd-list.checklist');
  await list.locator('li[role="option"]').nth(0).click();
  await list.locator('li[role="option"]').nth(1).click();
  await expect(list).toBeVisible();
  await expect(list.locator('li[aria-selected="true"]')).toHaveCount(2);
});

test.describe('a multi-select picker on a phone', () => {
  test.use({ viewport: { width: 393, height: 695 }, hasTouch: true, isMobile: true });

  test('opens as its own screen, and Back returns to the editor with the picks', async ({ page }) => {
    await page.goto('/admin/');
    await page.locator('.mtab[data-sec="dashboard"]').click();
    await page.locator('#btn-add').click();
    await page.locator('.tile-opt[data-ctype="folder"]').click();
    await page.locator('#folder-apps-row .row-dd-btn').click();
    const screen = page.getByRole('dialog', { name: 'Add Apps' });
    await expect(screen).toBeVisible();
    await screen.locator('li[role="option"]').nth(0).click();
    await screen.locator('li[role="option"]').nth(1).click();
    await expect(screen.locator('li[aria-selected="true"]')).toHaveCount(2);
    await screen.getByRole('button', { name: /^Back to/ }).click();
    await expect(screen).toHaveCount(0);
    await expect(page.locator('#folder-apps-row .row-dd-btn')).toContainText('2 selected');
    await expect(page.locator('[inert]')).toHaveCount(0);
  });
});

test('editing an app keeps its id and changes only what was edited', async ({ page, request }) => {
  await openDashboardList(page);
  await rowByName(page, 'Alpha').getByRole('button', { name: /edit/i }).click();

  await setInlineRow(page, 'ie-name', 'f-lbl', 'Alpha renamed');
  await saveEditor(page);

  await expect(rowByName(page, 'Alpha renamed')).toBeVisible();

  const cfg = await readConfig(request);
  const saved = expectItem(cfg, i => i.id === 'alpha', 'the edited item, by its original id,');
  expect(saved.label).toBe('Alpha renamed');
  expect(saved.href).toBe('http://example.invalid/alpha');
  expect(cfg.items.filter(i => i.id === 'alpha')).toHaveLength(1);
});

test('an icon refused by a front proxy with an HTML 413 says so', async ({ page }) => {
  await page.route('**/api/icons/upload', route =>
    route.fulfill({
      status: 413,
      contentType: 'text/html',
      body: '<html><body>413 Request Entity Too Large</body></html>',
    }),
  );
  await openDashboardList(page);
  await rowByName(page, 'Alpha').getByRole('button', { name: /edit/i }).click();
  await page.locator('#ip-upload').setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(8) });
  await expect(page.locator('#toast')).toHaveClass(/\berr\b/);
  await expect(page.locator('#toast')).toHaveText(
    'Could not upload the file. That image is too large for the server to accept.',
  );
});

test('an import file whose aliases expand past the entry budget is refused', async ({ page, request }) => {
  let yaml = 'sections:\n  - name: S\n    items:\n      - &a0\n        title: A\n        url: http://a.invalid\n';
  for (let i = 1; i <= 16; i++)
    yaml += `      - &a${i}\n        title: A${i}\n        url: http://a${i}.invalid\n        subItems: [*a${i - 1}, *a${i - 1}]\n`;
  await openDashboardList(page);
  await page
    .locator('#imp-foreign')
    .setInputFiles({ name: 'conf.yml', mimeType: 'application/yaml', buffer: Buffer.from(yaml) });
  await expect(page.locator('#toast')).toHaveClass(/\berr\b/);
  await expect(page.locator('#toast')).toHaveText(
    'Could not import. \u2068conf.yml\u2069 has too many entries to import.',
  );
  const hrefs = (await readConfig(request)).items.map(i => i.href || '');
  expect(hrefs.filter(h => h.includes('.invalid') && !h.includes('example'))).toEqual([]);
});

test('a file that cannot be imported is listed as skipped, and the other files still import', async ({ page }) => {
  await openDashboardList(page);
  await page.locator('#imp-foreign').setInputFiles([
    {
      name: 'services.yaml',
      mimeType: 'application/yaml',
      buffer: Buffer.from('- Media:\n    - Plex:\n        href: http://plex.invalid\n'),
    },
    { name: 'notes.yaml', mimeType: 'application/yaml', buffer: Buffer.from('hello: world\n') },
  ]);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { level: 3, name: 'Apps to add (1)' })).toBeVisible();
  await expect(dialog.getByRole('heading', { level: 3, name: 'Not imported (1)' })).toBeVisible();
  await expect(dialog.getByText('not a gethomepage or Dashy config')).toBeVisible();
  await expect(dialog.getByText('notes.yaml')).toBeVisible();
});

test('a saved change survives a reload', async ({ page }) => {
  await openDashboardList(page);
  await page.locator('#btn-add').click();
  await setInlineRow(page, 'ie-name', 'f-lbl', 'Delta');
  await setInlineRow(page, 'ie-url', 'f-href', 'http://delta.invalid');
  await saveEditor(page);
  await expect(rowByName(page, 'Delta')).toBeVisible();

  await page.reload();
  await page.locator('#btn-add').waitFor({ state: 'visible' });
  await expect(rowByName(page, 'Delta')).toBeVisible();
});

/* Widget settings rows are built from the manifest, not the template. A row
   whose input never becomes visible cannot be typed into at all. */
test('a widget text field and secret field accept typing and save', async ({ page, request }) => {
  await seedConfig(request, {
    items: [
      {
        id: 'dns',
        type: 'widget',
        widgetType: 'dns',
        label: 'DNS',
        widgetSize: 'small',
        widgetConfig: { provider: 'adguard', dnsUrl: 'http://dns.invalid' },
      },
    ],
  });
  await openDashboardList(page);
  await rowByName(page, 'DNS').getByRole('button', { name: /^Edit/ }).first().click();

  const fieldRow = label =>
    page.locator('#ev-body .ie-row').filter({ has: page.locator('.rl', { hasText: new RegExp(`^${label}`) }) });

  const link = fieldRow('Link URL');
  await link.locator('.pe').click();
  await expect(link.locator('.row-inp')).toBeVisible();
  await page.keyboard.type('http://dns-admin.invalid');
  await page.keyboard.press('Enter');
  await expect(link.locator('.rv')).toHaveText('http://dns-admin.invalid');

  const pass = fieldRow('Password');
  await pass.locator('.pe').click();
  await expect(pass.locator('.row-inp')).toBeVisible();
  await page.keyboard.type('s3cret');
  await page.keyboard.press('Enter');

  await saveEditor(page);
  const saved = expectItem(await readConfig(request), i => i.id === 'dns', 'the DNS widget');
  expect(saved.widgetConfig.dnsHref).toBe('http://dns-admin.invalid');
  expect(saved.widgetConfig.dnsPass ?? saved.widgetConfig.dnsPassSet).toBeTruthy();
});

test('removing a group row keeps the stored secret of the row that stays', async ({ page, request }) => {
  const service = (name, url, token) => ({ type: 'netbird', name, url, token });
  await seedConfig(request, {
    items: [
      {
        id: 'net',
        type: 'widget',
        widgetType: 'connections',
        label: 'Net',
        widgetSize: 'medium',
        widgetConfig: {
          services: [service('A', 'http://a.invalid', 'token-a'), service('B', 'http://b.invalid', 'token-b')],
        },
      },
    ],
  });
  await openDashboardList(page);
  await rowByName(page, 'Net').getByRole('button', { name: /^Edit/ }).first().click();
  await page.locator('#ev-body .grp-hdr-rm').first().click();

  const tokenRow = page.locator('#ev-body .ie-row').filter({ has: page.locator('.rl', { hasText: /^Access Token$/ }) });
  await expect(tokenRow).toHaveCount(1);
  await expect(tokenRow.locator('.rv')).toHaveText('Configured');

  const response = await saveEditor(page);
  expect((await response.json()).withheld).toBeUndefined();
  const saved = expectItem(await readConfig(request), i => i.id === 'net', 'the Connections widget');
  expect(saved.widgetConfig.services).toHaveLength(1);
  expect(saved.widgetConfig.services[0]).toMatchObject({ name: 'B', url: 'http://b.invalid', tokenSet: true });
  expect(saved.widgetConfig.services[0]).not.toHaveProperty('savedRow');
});

test("a saved widget's place search sends its id and shows the server's advice", async ({ page, request }) => {
  await seedConfig(request, {
    items: [
      {
        id: 'wx',
        type: 'widget',
        widgetType: 'weather',
        label: 'Weather',
        widgetSize: 'small',
        widgetConfig: { provider: 'openweather', owKey: 'stored-key', city: 'Berlin, Germany' },
      },
    ],
  });
  const sent = [];
  await page.route('**/api/widget-options/**', route => {
    sent.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 502, json: { error: 'x', kind: 'invalid', code: 'invalid.retype' } });
  });
  await openDashboardList(page);
  await rowByName(page, 'Weather').getByRole('button', { name: /^Edit/ }).first().click();
  await page
    .locator('#ev-body')
    .getByRole('button', { name: /^Location/ })
    .click();
  await page.getByRole('combobox', { name: 'Location' }).fill('Berlin');
  await expect.poll(() => sent).toEqual(['/api/widget-options/wx']);
  await expect(page.locator('#ev-body [role="status"]')).toContainText('the stored credential was not used');
});

test('a place search whose list was cut short says so', async ({ page, request }) => {
  await seedConfig(request, {
    items: [
      {
        id: 'wx',
        type: 'widget',
        widgetType: 'weather',
        label: 'Weather',
        widgetSize: 'small',
        widgetConfig: { provider: 'openweather', owKey: 'stored-key', city: 'Berlin, Germany' },
      },
    ],
  });
  await page.route('**/api/widget-options/**', route =>
    route.fulfill({
      json: {
        options: [
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ],
        truncated: true,
      },
    }),
  );
  await openDashboardList(page);
  await rowByName(page, 'Weather').getByRole('button', { name: /^Edit/ }).first().click();
  await page
    .locator('#ev-body')
    .getByRole('button', { name: /^Location/ })
    .click();
  await page.getByRole('combobox', { name: 'Location' }).fill('Berlin');
  const status = page.locator('#ev-body .srch-status', {
    hasText: 'Showing the first 2 options. The server has more.',
  });
  await expect(status).toHaveClass(/\bwarn\b/);
  await expect(page.getByRole('listbox', { name: 'Location' }).getByRole('option')).toHaveCount(2);
});

test("a saved app's Live Activity Fetch sends its id with the stored header row", async ({ page, request }) => {
  await seedConfig(request, {
    items: [
      {
        ...app('svc', 'Service'),
        monitoring: {
          activity: {
            enabled: true,
            url: 'http://svc.invalid/api',
            interval: 30,
            headers: [{ key: 'X-Api-Key', value: 'stored-secret', secret: true }],
          },
        },
      },
    ],
  });
  const bodies = [];
  await page.route('**/api/badge-proxy', route => {
    bodies.push(route.request().postDataJSON());
    return route.fulfill({ json: { numbers: [] } });
  });
  await openDashboardList(page);
  await rowByName(page, 'Service').getByRole('button', { name: /^Edit/ }).first().click();
  await page.locator('#bfetch').click();
  await expect.poll(() => bodies.map(b => b.itemId)).toEqual(['svc']);
  expect(bodies[0].headers).toEqual([{ key: 'X-Api-Key', secret: true, valueSet: true }]);
});

test('adding a widget stores its type', async ({ page, request }) => {
  await openDashboardList(page);
  await page.locator('#btn-add').click();

  /* Selected by data-ctype. The accessible name is untranslated, so matching on
     it breaks the moment that changes. */
  await page.locator('.tile-opt[data-ctype="widget"]').click();
  /* The type picker is the shared listbox: a button that opens a list mounted on
     <body>, not a native select. */
  const typeButton = page.locator('#f-wtype-btn');
  await typeButton.waitFor({ state: 'visible' });
  await typeButton.click();
  await page.locator('#f-wtype-list li[data-val="clock"]').click();
  await saveEditor(page);

  const cfg = await readConfig(request);
  const widget = expectItem(cfg, i => i.type === 'widget', 'the widget');
  expect(widget.widgetType).toBe('clock');
});

test('switching the type keeps the type tiles and moves the selection', async ({ page }) => {
  await openDashboardList(page);
  await page.locator('#btn-add').click();
  const folder = page.locator('#ev-body .tile-opt[data-ctype="folder"]');
  await folder.evaluate(el => {
    el.dataset.kept = '1';
  });
  await folder.click();
  await expect(folder.locator('input')).toBeChecked();
  await expect(folder).toHaveAttribute('data-kept', '1');
  await expect(page.locator('#ev-body .tile-opt[data-ctype="app"] input')).not.toBeChecked();
  await expect(page.locator('#ev-body > .add-new-card')).toHaveCount(1);
});

test('switching section on a phone starts the new section at the top', async ({ page, request }) => {
  /* Enough items that the Dashboard section scrolls well past one screen. */
  await seedConfig(request, {
    items: Array.from({ length: 16 }, (_, i) => app(`item${i}`, `Item ${i}`)),
  });

  /* The phone layout hides the sidebar the shared helper clicks. */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/');
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await page.locator('.mtab[data-sec="dashboard"]').click();
  await page.locator('#btn-add').waitFor({ state: 'visible' });

  await page.evaluate(() => window.scrollTo(0, 600));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  await page.locator('.mtab[data-sec="general"]').click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  await page.evaluate(() => window.scrollTo(0, 300));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.locator('.mtab[data-sec="dashboard"]').click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('a save refuses to overwrite a change made in another tab', async ({ page, request }) => {
  await openDashboardList(page);
  const elsewhere = await readConfig(request);
  await seedConfig(request, { items: [...elsewhere.items, app('charlie', 'Charlie')] });

  await rowByName(page, 'Alpha').getByRole('button', { name: /edit/i }).click();
  await setInlineRow(page, 'ie-name', 'f-lbl', 'Alpha renamed');
  await page.locator('#ev-save').click();
  await expect(page.locator('#toast-msg')).toHaveText(
    'The dashboard was changed elsewhere. Reload the page and try again.',
  );
  await expect(page.locator('#toast .toast-act')).toHaveText('Reload');
  await page.locator('#toast .toast-x').click();
  await expect(page.locator('#toast .toast-act')).toBeHidden();

  const cfg = await readConfig(request);
  expectItem(cfg, i => i.id === 'charlie', 'the item added in the other tab');
  expect(expectItem(cfg, i => i.id === 'alpha', 'the item edited here').label).toBe('Alpha');
});

test('two saves in a row from one page both land', async ({ page, request }) => {
  await openDashboardList(page);
  for (const [name, renamed] of [
    ['Alpha', 'Alpha 2'],
    ['Bravo', 'Bravo 2'],
  ]) {
    await rowByName(page, name).getByRole('button', { name: /edit/i }).click();
    await setInlineRow(page, 'ie-name', 'f-lbl', renamed);
    await saveEditor(page);
    await expect(rowByName(page, renamed)).toBeVisible();
  }
  const labels = (await readConfig(request)).items.map(i => i.label);
  expect(labels).toEqual(expect.arrayContaining(['Alpha 2', 'Bravo 2']));
});

test('pressing Save twice on a new app adds it once', async ({ page, request }) => {
  await openDashboardList(page);
  await page.locator('#btn-add').click();
  await setInlineRow(page, 'ie-name', 'f-lbl', 'Echo');
  await setInlineRow(page, 'ie-url', 'f-href', 'http://echo.invalid');
  await page.route('**/api/config', async route => {
    if (route.request().method() === 'POST') await new Promise(r => setTimeout(r, 300));
    await route.continue();
  });
  let writes = 0;
  page.on('request', r => {
    if (r.url().includes('/api/config') && r.method() === 'POST') writes++;
  });
  await page.locator('#ev-save').dblclick();
  await expect(rowByName(page, 'Echo')).toBeVisible();
  await page.waitForTimeout(1000);
  expect(writes).toBe(1);
  expect((await readConfig(request)).items.filter(i => i.label === 'Echo')).toHaveLength(1);
});

/** @param {import('@playwright/test').Page} page */
const failConfigLoad = page =>
  page.route('**/api/config', route =>
    route.request().method() === 'GET' ? route.fulfill({ status: 500, json: { error: 'x' } }) : route.continue(),
  );

test('a failed config load shows the message and Try Again in every section, and hides the controls', async ({
  page,
}) => {
  await failConfigLoad(page);
  await page.goto('/admin/');
  for (const sec of ['general', 'display', 'dashboard', 'about']) {
    await page.locator(`.nl[data-sec="${sec}"]`).click();
    const section = page.locator(`#sec-${sec}`);
    await expect(section.locator('.load-fail').filter({ visible: true })).toContainText(
      'Could not load your settings.',
    );
    await expect(section.getByRole('button', { name: 'Try Again' })).toBeVisible();
    await expect(section.locator('.sec-title').first()).toBeVisible();
    await expect(section.locator('.sec-hdr-actions').first()).toBeHidden();
  }
  await expect(page.locator('#sec-general .grp').first()).toBeHidden();
});

test.describe('a failed config load on a phone', () => {
  test.use({ viewport: { width: 393, height: 695 }, hasTouch: true, isMobile: true });

  test('keeps the tab bar, so every section stays reachable', async ({ page }) => {
    await failConfigLoad(page);
    await page.goto('/admin/');
    await expect(page.locator('.mtabbar')).toBeVisible();
    await page.locator('.mtabbar [data-sec="dashboard"]').click();
    await expect(page.locator('#sec-dashboard').getByRole('button', { name: 'Try Again' })).toBeVisible();
  });
});

test('two quick switch changes in Settings both save', async ({ page, request }) => {
  await page.route('**/api/config', async route => {
    if (route.request().method() === 'POST') await new Promise(r => setTimeout(r, 400));
    return route.fallback();
  });
  await page.goto('/admin/');
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await page.locator('.nl[data-sec="display"]').click();
  const awake = page.locator('#set-awake');
  const typeSearch = page.locator('#set-type-search');
  await awake.focus();
  await page.keyboard.press('Space');
  await typeSearch.focus();
  await page.keyboard.press('Space');
  await expect
    .poll(async () => {
      const { settings } = await readConfig(request);
      return [settings.keepAwake, settings.typeToSearch];
    })
    .toEqual([true, false]);
  await expect(awake).toBeChecked();
  await expect(typeSearch).not.toBeChecked();
});

test('the App Names menu shows the saved choice and saves a new one', async ({ page, request }) => {
  await seedConfig(request, {
    items: [app('alpha', 'Alpha')],
    settings: { showLabels: { desktop: false, ios: true } },
  });
  await page.goto('/admin/');
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await page.locator('.nl[data-sec="display"]').click();
  const btn = page.locator('#labels-btn');
  await expect(btn).toHaveAccessibleName('Show App Names Phones Only');
  await btn.click();
  await page.locator('#labels-list li[data-val="never"]').click();
  await expect
    .poll(async () => (await readConfig(request)).settings.showLabels)
    .toEqual({ desktop: false, ios: false });
  await expect(btn).toHaveAccessibleName('Show App Names Never');
});

test('a failed App Names save puts the previous choice back', async ({ page }) => {
  await page.route('**/api/config', route =>
    route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { error: 'x' } }) : route.fallback(),
  );
  await page.goto('/admin/');
  await page.locator('body.authed').waitFor({ state: 'attached' });
  await page.locator('.nl[data-sec="display"]').click();
  const btn = page.locator('#labels-btn');
  await btn.click();
  await page.locator('#labels-list li[data-val="always"]').click();
  await expect(page.locator('#toast')).toHaveClass(/\berr\b/);
  await expect(btn).toHaveAccessibleName('Show App Names Desktop Only');
});

test('the menu stays put when the version arrives', async ({ page }) => {
  let release = () => {};
  const held = new Promise(r => {
    release = r;
  });
  await page.route('**/api/version', async route => {
    await held;
    return route.fallback();
  });
  await page.goto('/admin/');
  const first = page.locator('.nl').first();
  await first.waitFor({ state: 'visible' });
  const before = await first.boundingBox();
  release();
  await expect(page.locator('#sidebar-version')).not.toBeEmpty();
  expect(await first.boundingBox()).toEqual(before);
});

test('a long name is cut to 64 characters on save, emoji counted as one each', async ({ page, request }) => {
  await openDashboardList(page);
  await page.locator('#btn-add').click();
  await page.locator('#ie-name .rv').click();
  await page.locator('#f-lbl').waitFor({ state: 'visible' });
  await page.keyboard.type('\u{1F3AC}'.repeat(40));
  await page.locator('#f-lbl').press('Enter');
  await setInlineRow(page, 'ie-url', 'f-href', 'http://film.invalid');
  await saveEditor(page);
  const film = (await readConfig(request)).items.find(i => i.href === 'http://film.invalid');
  expect(film.label).toBe('\u{1F3AC}'.repeat(40));

  await page.locator('#btn-add').click();
  await setInlineRow(page, 'ie-name', 'f-lbl', 'N'.repeat(70));
  await setInlineRow(page, 'ie-url', 'f-href', 'http://long.invalid');
  await saveEditor(page);
  await expect.poll(() => rowNames(page)).toContain('N'.repeat(64));
  const long = (await readConfig(request)).items.find(i => i.href === 'http://long.invalid');
  expect(long.label).toBe('N'.repeat(64));
});
