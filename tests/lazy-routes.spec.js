// @ts-check
// Screens whose code loads on their first visit (LAZY_ROUTES in js/core/router.js).
const { test, expect } = require('./fixtures');
const { waitForAppReady } = require('./utils/page-helper');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');

test('a cold load straight onto a lazy screen sets it up', async ({ page }) => {
  await page.goto('/#release-notes');
  await waitForAppReady(page);
  await expect(page.locator('body')).toHaveClass(/route-release-notes/);
  await expect(page.locator('#view-release-notes .rn-week').first()).toBeVisible();
});

test('a screen whose code fails to load says so; Reload then loads it', async ({ page }) => {
  // Dev serves release-notes.js, a build release-notes-<hash>.js
  const code = '**/release-notes*.js';
  await page.route(code, route => route.abort());
  await page.goto('/#studio');
  await waitForAppReady(page);

  await page.evaluate(() => { location.hash = '#release-notes'; });
  await expect(page.locator('#confirmModal')).toContainText('This page could not load');
  await expect(page.locator('#view-release-notes .rn-week')).toHaveCount(0);

  // A failed module load stays failed until the page reloads
  await page.unroute(code);
  await Promise.all([page.waitForEvent('load'), page.click('#confirmOkBtn')]);
  await waitForAppReady(page);
  await expect(page.locator('#view-release-notes .rn-week').first()).toBeVisible();
});

test('the Method screen borrows the handpan and gives it back on leaving', async ({ page }) => {
  await page.goto('/#method');
  await waitForAppReady(page);
  await expect(page.locator('#methodHandpanSlot #handpanWrap')).toHaveCount(1);
  await expect(page.locator('#view-method .method-rhythm-card, #view-method .method-carousel-loading').first()).toBeVisible();

  await page.evaluate(() => { location.hash = '#studio'; });
  await waitForAppReady(page);
  await expect(page.locator('#methodHandpanSlot #handpanWrap')).toHaveCount(0);
});

test('Practice: an exercise opens Flash Cards, whose code loads on first open', async ({ page }) => {
  const user = await createTestUser(false); // the cards are for signed-in players
  try {
    await loginAsTestUser(page, user);
    await page.goto('/#practice');
    await waitForAppReady(page);
    await page.locator('.exercise-card', { hasText: 'Technique Flash Cards' }).click();
    await page.locator('#exModalFlashBtn').click();
    await expect(page.locator('#flashCardOverlay')).toHaveClass(/open/);
    await expect(page.locator('#fcCardName')).not.toBeEmpty();
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('an exercise in the practice plan opens before the Practice screen has loaded', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'one browser is enough for the click-through');
  const user = await createTestUser(false);
  try {
    const { data: ex } = await supabaseAdmin.from('exercises').select('id, name').eq('name', 'Single-Stroke').single();
    await supabaseAdmin.from('practice_items').insert({ user_id: user.user.id, item_type: 'exercise', reference_id: ex.id, title: ex.name });
    await loginAsTestUser(page, user);
    await page.goto('/#studio');
    await page.reload(); // fresh: the Practice screen's code isn't loaded
    await waitForAppReady(page);
    await page.locator('#toggleExercisesBtn').click();
    await page.locator('.practice-item-content', { hasText: ex.name }).click();
    await expect(page.locator('#exerciseModal')).toHaveAttribute('open', '');
    await expect(page.locator('#exerciseModalTitle')).toHaveText(ex.name);
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('admin tools load for admins only, on signing in', async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'admin tools are desktop-first; one browser is enough');
  const adminCode = /\/(features\/admin\/admin\.js|assets\/admin-[\w-]+\.js)/; // dev / build
  /** @param {import('@playwright/test').Page} p */
  const watch = (p) => {
    /** @type {string[]} */
    const urls = [];
    p.on('request', r => { if (adminCode.test(r.url())) urls.push(r.url()); });
    return urls;
  };

  const player = await createTestUser(false);
  const admin = await createTestUser(true);
  const adminPage = await browser.newPage();
  try {
    const playerRequests = watch(page);
    await loginAsTestUser(page, player); // signs in after the page has loaded
    expect(playerRequests).toEqual([]);

    const adminRequests = watch(adminPage);
    await loginAsTestUser(adminPage, admin);
    await expect(adminPage.locator('#adminSection')).not.toHaveCSS('display', 'none');
    expect(adminRequests.length).toBeGreaterThan(0);
  } finally {
    await adminPage.close();
    for (const u of [player, admin]) await deleteTestUser(u.user.id);
  }
});
