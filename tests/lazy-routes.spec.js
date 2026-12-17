// @ts-check
// Screens whose code loads on their first visit (LAZY_ROUTES in js/core/router.js).
const { test, expect } = require('./fixtures');
const { waitForAppReady } = require('./utils/page-helper');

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
