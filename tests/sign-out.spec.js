// @ts-check
// Signing out (js/core/auth.js logout): the page reloads on home, signed out.
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser } = require('./utils/auth-helper');
const { seedPattern } = require('./utils/seed-helper');
const { navigateTo } = require('./helpers');
const { waitForAppReady } = require('./utils/page-helper');

test('signing out lands on home, and the Library no longer shows your phrases', async ({ page }) => {
  test.setTimeout(90000);
  const user = await createTestUser();
  const phrase = `Before Sign Out ${Date.now()}`;
  await seedPattern(user.user.id, phrase);
  try {
    await loginAsTestUser(page, user);
    await navigateTo(page, 'library');
    await expect(page.locator('.library-card', { hasText: phrase })).toBeVisible();

    // The account menu's Sign out (inside the hamburger menu on phones)
    await page.evaluate(() => document.getElementById('authLogoutDropdown')?.click());
    await page.waitForURL(/#home$/);
    await waitForAppReady(page);
    await expect(page.locator('#authBtn')).toContainText('Sign In');

    await navigateTo(page, 'library');
    await expect(page.locator('#libraryGrid')).toContainText('Sign in to view your phrases');
    await expect(page.locator('.library-card', { hasText: phrase })).toHaveCount(0);
  } finally {
    await deleteTestUser(user.user.id);
  }
});
