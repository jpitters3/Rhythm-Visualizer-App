// @ts-check
// A newer Panafide: the refresh banner, Release notes on the first load of a new
// build, and the "New" mark until they're read (js/features/app-update/app-update.js).
// The dev server runs as build "dev", so the tests hand the module other builds.
const { test, expect } = require('./fixtures');
const { gotoStudio, appModuleUrl, SOURCE_MODULES_ONLY } = require('./helpers');

const MODULE = '/js/features/app-update/app-update.js';
const LAST_BUILD = 'gp_lastBuild';
const SEEN = 'gp_releaseNotesSeen';

test.describe('A new version of Panafide', () => {
  test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');

  test.beforeEach(async ({ page }) => {
    await gotoStudio(page);
  });

  test('a newer build offers a refresh, once, and Refresh reloads', async ({ page }) => {
    let calls = 0;
    await page.route('**/version.json*', (route) => {
      calls++;
      return route.fulfill({ json: { build: 'b-new', notes: '2099-01-05' } });
    });
    const url = await appModuleUrl(page, MODULE);
    await page.evaluate(async (url) => (await import(url)).checkForUpdate('b-old'), url);
    expect(calls).toBe(1);
    const banner = page.locator('.app-update-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('A new version of Panafide is ready.');
    await expect(banner.getByRole('button', { name: 'Refresh' })).toBeVisible();
    await expect.poll(async () => (await banner.boundingBox())?.y).toBe(0); // across the top, once slid in

    await Promise.all([
      page.waitForEvent('load'),
      banner.getByRole('button', { name: 'Refresh' }).click(),
    ]);
  });

  test('Dismiss puts the banner away', async ({ page }) => {
    await page.route('**/version.json*', route => route.fulfill({ json: { build: 'b-new', notes: '' } }));
    const url = await appModuleUrl(page, MODULE);
    await page.evaluate(async (url) => (await import(url)).checkForUpdate('b-old'), url);
    const banner = page.locator('.app-update-banner');
    await banner.getByRole('button', { name: 'Dismiss' }).click();
    await expect(banner).toHaveCount(0);
  });

  test('the same build offers nothing', async ({ page }) => {
    await page.route('**/version.json*', route => route.fulfill({ json: { build: 'b-same', notes: '' } }));
    const url = await appModuleUrl(page, MODULE);
    await page.evaluate(async (url) => (await import(url)).checkForUpdate('b-same'), url);
    await page.waitForTimeout(300);
    await expect(page.locator('.app-update-banner')).toHaveCount(0);
  });

  test('the first load of a new build opens Release notes only when they hold an unseen week', async ({ page }) => {
    const url = await appModuleUrl(page, MODULE);
    const results = await page.evaluate(async ({ url, LAST_BUILD, SEEN }) => {
      const { routeAfterUpdate } = await import(url);
      const run = (last, seen, build, notes) => {
        history.replaceState(null, '', '#studio');
        localStorage.setItem(LAST_BUILD, last);
        localStorage.setItem(SEEN, seen);
        return [routeAfterUpdate(build, notes), location.hash];
      };
      return {
        unseen: run('b1', '2026-01-05', 'b2', '2026-02-02'),
        alreadySeen: run('b1', '2026-02-02', 'b2', '2026-02-02'),
        sameBuild: run('b2', '2026-01-05', 'b2', '2026-02-02'),
        lastBuildNow: localStorage.getItem(LAST_BUILD),
      };
    }, { url, LAST_BUILD, SEEN });
    expect(results.unseen).toEqual([true, '#release-notes']);
    expect(results.alreadySeen).toEqual([false, '#studio']);
    expect(results.sameBuild).toEqual([false, '#studio']);
    expect(results.lastBuildNow).toBe('b2');
  });

  test('a first visit has nothing to catch up on: no redirect, notes count as seen', async ({ page }) => {
    const url = await appModuleUrl(page, MODULE);
    const [moved, seen] = await page.evaluate(async ({ url, LAST_BUILD, SEEN }) => {
      const { routeAfterUpdate } = await import(url);
      history.replaceState(null, '', '#studio');
      localStorage.removeItem(LAST_BUILD);
      localStorage.removeItem(SEEN);
      return [routeAfterUpdate('b1', '2026-02-02'), localStorage.getItem(SEEN)];
    }, { url, LAST_BUILD, SEEN });
    expect(moved).toBe(false);
    expect(seen).toBe('2026-02-02');
  });

  test('unseen notes are marked New until Release notes opens', async ({ page }) => {
    await page.evaluate((SEEN) => localStorage.setItem(SEEN, '2000-01-03'), SEEN);
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/release-notes-new/);

    await page.evaluate(() => { location.hash = '#release-notes'; });
    await expect(page.locator('#view-release-notes')).toBeVisible();
    await expect(page.locator('body')).not.toHaveClass(/release-notes-new/);
    expect(await page.evaluate((SEEN) => localStorage.getItem(SEEN), SEEN)).not.toBe('2000-01-03');
  });
});
