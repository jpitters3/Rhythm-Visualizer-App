// @ts-check
const { test, expect } = require('./fixtures');
const { compareAccounts, contactBody, FIELD } = require('../supabase/functions/_shared/tekmatix-contact.ts');
const { createTestUser, loginAsTestUser } = require('./utils/auth-helper');

const linked = (id) => [{ id: FIELD.userId, value: id }];

test.describe('Tekmatix sync rules', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'pure logic; one project is enough');
  });

  test('sorts accounts into missing, not linked and Tekmatix-only, matching emails loosely', () => {
    const users = [
      { id: 'u1', email: 'Ana@Example.com', first_name: 'Ana', created_at: '2026-01-01' },
      { id: 'u2', email: 'ben@example.com' },
      { id: 'u3', email: 'cy@example.com' },
    ];
    const contacts = [
      { id: 'c1', email: ' ana@example.com', customFields: linked('u1') },
      { id: 'c2', email: 'ben@example.com', customFields: linked('someone-else') },
      { id: 'c3', email: 'lead@example.com', firstName: 'Lee', tags: ['newsletter'] },
      { id: 'c4', email: 'client@example.com', firstName: 'Cleo', tags: ['Client Group'] },
      { id: 'c5', firstName: 'No', lastName: 'Email' },
    ];
    const { missing, unlinked, unnamed, tekmatixOnly } = compareAccounts(users, contacts);

    expect(missing.map(u => u.userId)).toEqual(['u3']);
    expect(unlinked).toEqual([{ userId: 'u2', email: 'ben@example.com', name: null, firstName: null, lastName: null, signedUpAt: null, contactId: 'c2', tekmatixFirstName: null, tekmatixLastName: null }]);
    expect(unnamed.map(u => u.userId)).toEqual(['u1']); // linked, but Tekmatix has no name for Ana
    expect(tekmatixOnly.map(c => [c.contactId, c.isClient, c.email])).toEqual([
      ['c4', true, 'client@example.com'],
      ['c3', false, 'lead@example.com'],
      ['c5', false, null],
    ]);
  });

  test('linked contacts missing a first or last name are listed for naming', () => {
    const users = [
      { id: 'u1', email: 'alka@example.com', first_name: 'Alka' },
      { id: 'u2', email: 'blank@example.com' },
      { id: 'u3', email: 'done@example.com' },
      { id: 'u4', email: 'other@example.com' },
    ];
    const contacts = [
      { id: 'c1', email: 'alka@example.com', firstName: 'Alka', customFields: linked('u1') },
      { id: 'c2', email: 'blank@example.com', customFields: linked('u2') },
      { id: 'c3', email: 'done@example.com', firstName: 'Dan', lastName: 'One', customFields: linked('u3') },
      { id: 'c4', email: 'other@example.com', customFields: linked('someone-else') }, // unlinked, not unnamed
    ];
    const { unnamed, unlinked } = compareAccounts(users, contacts);
    expect(unnamed.map(u => [u.userId, u.contactId, u.tekmatixFirstName, u.tekmatixLastName]))
      .toEqual([['u1', 'c1', 'Alka', null], ['u2', 'c2', null, null]]);
    expect(unlinked.map(u => u.userId)).toEqual(['u4']);
  });

  test('contact upsert carries the Panafide fields and never blanks Tekmatix data', () => {
    const body = contactBody('loc', {
      id: 'u1', email: 'ana@example.com', first_name: 'Ana', last_name: '',
      role: 'student', subscription_tier: 'player_plus', subscription_status: null,
      handpan_scale: 'D Kurd', created_at: '2026-04-19T10:00:00Z',
    });
    expect(body).toEqual({
      locationId: 'loc',
      email: 'ana@example.com',
      firstName: 'Ana',
      source: 'Panafide',
      customFields: [
        { id: FIELD.userId, field_value: 'u1' },
        { id: FIELD.role, field_value: 'student' },
        { id: FIELD.tier, field_value: 'player_plus' },
        { id: FIELD.scale, field_value: 'D Kurd' },
        { id: FIELD.signedUpAt, field_value: '2026-04-19T10:00:00Z' },
      ],
    });
  });
});

test.describe('Sync with Tekmatix: name review', () => {
  test('guesses names from emails, lets the admin fix them, and sends what was confirmed', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'admin tool; desktop Chromium is enough');
    const person = (userId, email, firstName = null, lastName = null) =>
      ({ userId, email, name: [firstName, lastName].filter(Boolean).join(' ') || null, firstName, lastName, signedUpAt: null });
    const report = {
      missing: [
        person('u1', 'williamslayla@gmail.com'),
        person('u2', 'aman.ari2310@gmail.com'),
        person('u3', 'dubnitzkyavital@gmail.com', 'Avital'),
        person('u4', 'xqzv@gmail.com'),
      ],
      unlinked: [{ ...person('u5', 'ben@example.com'), contactId: 'c5', tekmatixFirstName: 'Benjamin', tekmatixLastName: 'Fox' }],
      tekmatixOnly: [],
      counts: { panafide: 5, tekmatix: 1 },
      canWrite: true,
      checkedAt: new Date().toISOString(),
    };
    const pushes = [];
    // Nothing reaches Tekmatix: the edge function is answered here.
    await page.route('**/functions/v1/tekmatix-sync', async (route) => {
      const body = route.request().postDataJSON();
      if (body.action === 'push') pushes.push(body.people);
      await route.fulfill({ json: body.action === 'push' ? { sent: body.people.length, failed: [] } : report });
    });

    const admin = await createTestUser(true);
    await loginAsTestUser(page, admin);
    await page.evaluate(() => { location.hash = '#clients'; });
    await page.locator('.cl-sync-open').click();
    await page.getByRole('button', { name: 'Send all' }).click();

    const rows = page.locator('.cl-review-row');
    await expect(rows).toHaveCount(4);
    const names = async (i) => [await rows.nth(i).locator('[data-name="firstName"]').inputValue(), await rows.nth(i).locator('[data-name="lastName"]').inputValue()];
    expect(await names(0)).toEqual(['Layla', 'Williams']);
    expect(await names(1)).toEqual(['Aman', 'Ari']);
    expect(await names(2)).toEqual(['Avital', 'Dubnitzky']);
    expect(await names(3)).toEqual(['', '']);
    await expect(rows.nth(0).locator('.cl-review-source')).toHaveText('Guessed from email');
    await expect(rows.nth(3).locator('.cl-review-source')).toHaveText('No guess');

    await rows.nth(3).locator('[data-name="firstName"]').fill('Xena');
    await expect(rows.nth(3).locator('.cl-review-source')).toHaveText('Edited');
    await page.getByRole('button', { name: 'Send 4 accounts' }).click();
    await expect(page.locator('.cl-sync-status')).toContainText('Sent 4 accounts');
    expect(pushes[0]).toEqual([
      { userId: 'u1', firstName: 'Layla', lastName: 'Williams' },
      { userId: 'u2', firstName: 'Aman', lastName: 'Ari' },
      { userId: 'u3', firstName: 'Avital', lastName: 'Dubnitzky' },
      { userId: 'u4', firstName: 'Xena', lastName: '' },
    ]);

    // Contacts already in Tekmatix keep their names there.
    await page.getByRole('button', { name: 'Link all' }).click();
    expect(await names(0)).toEqual(['Benjamin', 'Fox']);
    await expect(rows.nth(0).locator('.cl-review-source')).toHaveText('Already in Tekmatix');
    await page.screenshot({ path: testInfo.outputPath('review.png') });
  });
});

test('ticking accounts keeps the list and dialog where they were scrolled', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'admin tool; desktop Chromium is enough');
  const missing = Array.from({ length: 20 }, (_, i) =>
    ({ userId: `u${i}`, email: `person${i}@example.com`, name: null, firstName: null, lastName: null, signedUpAt: null }));
  const tekmatixOnly = Array.from({ length: 20 }, (_, i) =>
    ({ contactId: `c${i}`, name: `Contact ${i}`, email: `c${i}@example.com`, isClient: i % 2 === 0, tags: [] }));
  await page.route('**/functions/v1/tekmatix-sync', route => route.fulfill({ json: {
    missing, unlinked: [], tekmatixOnly, counts: { panafide: 20, tekmatix: 20 }, canWrite: true, checkedAt: new Date().toISOString(),
  } }));

  const admin = await createTestUser(true);
  await loginAsTestUser(page, admin);
  await page.evaluate(() => { location.hash = '#clients'; });
  await page.locator('.cl-sync-open').click();

  const list = page.locator('.cl-sync-list').first();
  await expect(list.locator('li')).toHaveCount(20);
  await list.evaluate(el => { el.scrollTop = 400; });
  await page.locator('.cl-sync').evaluate(el => { el.scrollTop = 120; });
  const before = { list: await list.evaluate(el => el.scrollTop), dialog: await page.locator('.cl-sync').evaluate(el => el.scrollTop) };
  expect(before.list).toBeGreaterThan(0);

  await list.locator('input[value="u12"]').check();
  await list.locator('input[value="u13"]').check();
  await expect(page.locator('[data-sync="push-chosen"]')).toHaveText('Send selected (2)');
  expect(await list.evaluate(el => el.scrollTop)).toBe(before.list);
  expect(await page.locator('.cl-sync').evaluate(el => el.scrollTop)).toBe(before.dialog);

  // A full redraw (Clients-only filter) keeps the scroll too.
  await page.locator('[data-sync-filter]').uncheck();
  expect(await list.evaluate(el => el.scrollTop)).toBe(before.list);
  await expect(list.locator('input[value="u12"]')).toBeChecked();
});

test('fixes names on synced contacts, keeping what Tekmatix already has', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'admin tool; desktop Chromium is enough');
  const unnamed = [
    { userId: 'u1', email: 'alka.sharma@example.com', name: 'Alka', firstName: 'Alka', lastName: null, signedUpAt: null,
      contactId: 'c1', tekmatixFirstName: 'Alka', tekmatixLastName: null },
    { userId: 'u2', email: 'todd.jones@example.com', name: null, firstName: null, lastName: null, signedUpAt: null,
      contactId: 'c2', tekmatixFirstName: null, tekmatixLastName: null },
  ];
  const pushes = [];
  await page.route('**/functions/v1/tekmatix-sync', async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === 'push') pushes.push(body.people);
    await route.fulfill({ json: body.action === 'push' ? { sent: body.people.length, failed: [] } : {
      missing: [], unlinked: [], unnamed, tekmatixOnly: [], counts: { panafide: 2, tekmatix: 2 }, canWrite: true, checkedAt: new Date().toISOString(),
    } });
  });

  const admin = await createTestUser(true);
  await loginAsTestUser(page, admin);
  await page.evaluate(() => { location.hash = '#clients'; });
  await page.locator('.cl-sync-open').click();
  await expect(page.locator('.cl-sync-section', { hasText: 'Synced, missing names' }).locator('.cl-sync-count')).toHaveText('2');
  await page.getByRole('button', { name: 'Fix names' }).click();

  const rows = page.locator('.cl-review-row');
  const value = (i, field) => rows.nth(i).locator(`[data-name="${field}"]`).inputValue();
  expect([await value(0, 'firstName'), await value(0, 'lastName')]).toEqual(['Alka', 'Sharma']);
  await expect(rows.nth(0).locator('.cl-review-source')).toHaveText('Tekmatix + filled in');
  expect([await value(1, 'firstName'), await value(1, 'lastName')]).toEqual(['Todd', 'Jones']);
  await expect(rows.nth(1).locator('.cl-review-source')).toHaveText('Guessed from email');

  await page.getByRole('button', { name: 'Update 2 accounts' }).click();
  await expect(page.locator('.cl-sync-status')).toContainText('Updated names for 2 contacts in Tekmatix.');
  expect(pushes[0]).toEqual([
    { userId: 'u1', firstName: 'Alka', lastName: 'Sharma' },
    { userId: 'u2', firstName: 'Todd', lastName: 'Jones' },
  ]);
});

test('the Sync dialog stays open when the client list finishes loading behind it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'admin tool; desktop Chromium is enough');
  const missing = Array.from({ length: 12 }, (_, i) =>
    ({ userId: `u${i}`, email: `person${i}@example.com`, name: null, firstName: null, lastName: null, signedUpAt: null }));
  await page.route('**/functions/v1/tekmatix-sync', route => route.fulfill({ json: {
    missing, unlinked: [], unnamed: [], tekmatixOnly: [], counts: { panafide: 12, tekmatix: 0 }, canWrite: true, checkedAt: new Date().toISOString(),
  } }));
  let releaseClients;
  const clientsHeld = new Promise(resolve => { releaseClients = resolve; });
  await page.route('**/functions/v1/tekmatix-clients', async route => {
    await clientsHeld;
    await route.fulfill({ json: { clients: [], fetchedAt: new Date().toISOString() } });
  });

  const admin = await createTestUser(true);
  await loginAsTestUser(page, admin);
  await page.evaluate(() => { location.hash = '#clients'; });
  await page.locator('.cl-sync-open').click();
  await expect(page.locator('#clSync-missing')).toBeVisible();
  const scrolled = await page.locator('.cl-sync').evaluate(el => { el.scrollTop = 100; return el.scrollTop; });
  expect(scrolled).toBeGreaterThan(0);

  releaseClients();
  await expect(page.locator('.cl-refresh:not(.cl-sync-open)')).toHaveText('↻ Refresh'); // list finished loading
  await expect(page.locator('.cl-sync')).toHaveJSProperty('open', true);
  expect(await page.locator('.cl-sync').evaluate(el => el.scrollTop)).toBe(scrolled);
  await page.locator('[data-jump="missing"]').click(); // still wired up after the page re-rendered
  await expect(page.locator('.cl-sync')).toHaveJSProperty('open', true);
});
