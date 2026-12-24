// @ts-check
// Release notes (js/features/release-notes/release-notes.js): opened from the account menu; a switch
// picks the short summary or the detailed notes by feature, remembered here.
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser } = require('./utils/auth-helper');
const { openNavIfNeeded } = require('./helpers');

test.describe('Release notes', () => {
  let user;

  test.beforeEach(async ({ page }) => {
    user = await createTestUser(false);
    await loginAsTestUser(page, user);
  });

  test.afterEach(async () => {
    if (user) await deleteTestUser(user.user.id);
    user = undefined;
  });

  test('opens from the account menu; Detailed switches the notes and is remembered', async ({ page }) => {
    // The menu only opens once sign-in has finished: retry the click until it does
    await expect(async () => {
      await openNavIfNeeded(page);
      await page.locator('#accountBtn').click({ force: true });
      await expect(page.locator('#accountDropdownMenu')).toHaveClass(/show/, { timeout: 2000 });
    }).toPass({ timeout: 20000 });
    await page.getByRole('button', { name: 'Release notes' }).click();
    await expect(page.locator('body')).toHaveClass(/route-release-notes/);
    await expect(page.locator('#accountDropdownMenu')).not.toHaveClass(/show/);

    const view = page.locator('#view-release-notes');
    const detailed = view.getByRole('switch', { name: 'Detailed' });
    const weeks = view.locator('.rn-week');

    // Summary: short lines per week, no feature headings
    await expect(weeks.first()).toBeVisible(); // drawn once the screen's code has loaded
    await expect(detailed).toHaveAttribute('aria-checked', 'false');
    expect(await weeks.count()).toBeGreaterThan(1);
    await expect(view.locator('.rn-feature')).toHaveCount(0);
    await expect(weeks.first().locator('li').first()).toBeVisible();

    // Newest week first
    const dates = await view.locator('.rn-week time').evaluateAll(els => els.map(el => el.getAttribute('datetime')));
    expect(dates).toEqual([...dates].sort().reverse());

    // Screenshots load: thumbnails under the week (Summary), full size under each feature (Detailed)
    const loaded = (imgs) => imgs.evaluateAll(els => Promise.all(els.map(img => {
      img.loading = 'eager';
      return img.decode().then(() => img.naturalWidth > 0, () => false);
    })));
    const thumbs = weeks.first().locator('.rn-thumb img');
    await expect(thumbs.first()).toBeVisible();
    expect(await loaded(thumbs)).not.toContain(false);

    // Detailed: grouped by feature, more lines than the summary
    const summaryLines = await view.locator('li').count();
    await detailed.click();
    await expect(detailed).toHaveAttribute('aria-checked', 'true');
    await expect(weeks.first().locator('.rn-feature h4').first()).toBeVisible();
    expect(await view.locator('li').count()).toBeGreaterThan(summaryLines);
    const shotImgs = weeks.first().locator('.rn-shot img');
    await expect(shotImgs.first()).toBeVisible();
    expect(await loaded(shotImgs)).not.toContain(false);

    // Remembered on this device
    await page.reload();
    await expect(view.getByRole('switch', { name: 'Detailed' })).toHaveAttribute('aria-checked', 'true');
    await expect(view.locator('.rn-feature').first()).toBeVisible();
  });

  test('a screenshot opens in a viewer over the page, which steps through its week', async ({ page, context }) => {
    await page.evaluate(() => { location.hash = '#release-notes'; });
    const view = page.locator('#view-release-notes');
    const thumbs = view.locator('.rn-week').first().locator('.rn-thumb a');
    await expect(thumbs.first()).toBeVisible();
    const total = await thumbs.count();
    expect(total).toBeGreaterThan(1);

    await thumbs.first().click();
    const viewer = page.locator('#rnViewer');
    const img = viewer.locator('img');
    await expect(viewer).toBeVisible();
    expect(context.pages()).toHaveLength(1); // no new tab
    await expect(viewer.locator('.rn-viewer-count')).toHaveText(`1 of ${total}`);
    await expect(viewer.locator('.rn-viewer-prev')).toBeDisabled();
    const first = await img.getAttribute('src');

    await viewer.getByRole('button', { name: 'Next screenshot' }).click();
    await expect(viewer.locator('.rn-viewer-count')).toHaveText(`2 of ${total}`);
    expect(await img.getAttribute('src')).not.toBe(first);
    await page.keyboard.press('ArrowLeft');
    await expect(viewer.locator('.rn-viewer-count')).toHaveText(`1 of ${total}`);
    await expect(viewer.locator('.rn-viewer-caption')).not.toBeEmpty();

    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();
    await thumbs.nth(1).click();
    await expect(viewer.locator('.rn-viewer-count')).toHaveText(`2 of ${total}`);
    await viewer.getByRole('button', { name: 'Close' }).click();
    await expect(viewer).toBeHidden();
  });
});
