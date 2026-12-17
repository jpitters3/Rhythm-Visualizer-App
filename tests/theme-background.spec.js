// @ts-check
const { test, expect } = require('./fixtures');
const { gotoStudio } = require('./helpers');
const { waitForAppReady } = require('./utils/page-helper');

// iOS Safari fills any part of the page it hasn't painted yet with the page's
// background colour. With only a gradient set, that was white, even in dark
// mode, so the body needs a solid colour under its gradient (css/theme.css).

/** @param {import('@playwright/test').Page} page */
const backgrounds = (page) => page.evaluate(() => ({
  body: getComputedStyle(document.body).backgroundColor,
  // Transparent, so the body's background paints the whole page, behind dark mode's stars
  html: getComputedStyle(document.documentElement).backgroundColor,
}));

test('dark mode has a solid dark colour under its gradient', async ({ page }) => {
  await gotoStudio(page);
  await waitForAppReady(page);
  await expect(page.locator('body')).toHaveClass(/\bdark\b/);
  expect(await backgrounds(page)).toEqual({ body: 'rgb(15, 18, 32)', html: 'rgba(0, 0, 0, 0)' });
});

test('light mode has a solid light colour under its gradient', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('theme', 'light'));
  await gotoStudio(page);
  await waitForAppReady(page);
  await expect(page.locator('body')).not.toHaveClass(/\bdark\b/);
  expect(await backgrounds(page)).toEqual({ body: 'rgb(242, 238, 247)', html: 'rgba(0, 0, 0, 0)' });
});
