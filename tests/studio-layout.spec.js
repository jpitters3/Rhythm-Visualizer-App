// @ts-check
// The Studio's measures (js/engine/notegrid.js): one counts strip stuck to the top,
// a number column per measure, no space between measures; Read by default.
const { test, expect } = require('./fixtures');
const { gotoStudio, closeMobileControlsIfNeeded } = require('./helpers');

test.describe('Read mode, as the Studio opens', () => {
  test.use({ studioMode: 'read' });

  test('a tap on a cell does nothing: no selection, no edit menu', async ({ page }) => {
    await gotoStudio(page);
    await closeMobileControlsIfNeeded(page);
    const cell = page.locator('#measures .cell').nth(2); // not the caret's cell from load
    await cell.click();
    await expect(cell).not.toHaveClass(/selected|range/);
    await expect(page.locator('#selectionMenuColumn')).toBeHidden();
  });

  test('keys and handpan taps write nothing', async ({ page }) => {
    await gotoStudio(page);
    await closeMobileControlsIfNeeded(page);
    await page.locator('body').press('1');
    await page.locator('body').press('d');
    await page.locator('.hp-dot[data-note="2"]').click({ force: true });
    await page.waitForTimeout(300);
    await expect(page.locator('#measures .cell .inner').filter({ hasText: /\S/ })).toHaveCount(0);
  });

  test('one counts strip, a number per measure, no gaps; Read mode by default', { tag: '@core' }, async ({ page }) => {
    await gotoStudio(page);
    await closeMobileControlsIfNeeded(page);
    while (await page.locator('#measures .measure-row').count() < 3) await page.click('.addMeasureBtn:visible');
    const rows = page.locator('#measures .measure-row');

    await expect(page.locator('body')).not.toHaveClass(/studio-edit/);
    await expect(page.locator('[data-studio-mode="read"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#measures .measure-counts')).toHaveCount(1);
    await expect(page.locator('#measures .measure-counts .labels > div').first()).toHaveText('1');
    await expect(rows.nth(1).locator('.measure-num')).toHaveText('2');
    await expect(rows.nth(1).locator('.measure-grip')).toBeHidden();

    // A measure on one line has no counts of its own
    const wraps = await rows.first().locator('.grid').count() > 1;
    if (!wraps) await expect(rows.first().locator('.labels')).toHaveCount(0);

    // Measures touch: no space between them
    // Polled: a just-added measure may still be settling on a busy machine
    await expect.poll(async () => {
      const a = await rows.nth(0).boundingBox();
      const b = await rows.nth(1).boundingBox();
      return Math.abs((a?.y ?? 0) + (a?.height ?? 0) - (b?.y ?? 0));
    }).toBeLessThanOrEqual(1);

    // The strip stays at the top as the measures scroll under it
    const counts = page.locator('#measures .measure-counts');
    const top = (await counts.boundingBox())?.y;
    await page.locator('#measures').evaluate(m => { m.style.scrollBehavior = 'auto'; m.scrollTop = 60; });
    if (await page.locator('#measures').evaluate(m => m.scrollTop > 0)) {
      expect((await counts.boundingBox())?.y).toBe(top);
    }
  });
});

test('Edit: the cell edit menu shows only once a cell is selected, stuck to the foot of the grid', async ({ page, isMobile }) => {
  test.skip(isMobile, 'A tap only moves the caret on touch; the menu comes from a long-press');
  await gotoStudio(page);
  await closeMobileControlsIfNeeded(page);
  while (await page.locator('#measures .measure-row').count() < 8) await page.click('.addMeasureBtn:visible');
  const menu = page.locator('#selectionMenuColumn');
  await expect(menu).toBeHidden();
  await expect(page.locator('#selDeleteMeasureBtn')).toHaveCount(0);

  await page.locator('#measures .measure-row').first().locator('.cell').first().click();
  await expect(menu).toBeVisible();
  await expect(page.locator('#measures > #selectionMenuColumn')).toHaveCount(1);
  const grid = await page.locator('#measures').boundingBox();
  const box = await menu.boundingBox();
  expect(Math.abs((grid?.y ?? 0) + (grid?.height ?? 0) - ((box?.y ?? 0) + (box?.height ?? 0)))).toBeLessThanOrEqual(2);

  // Survives a re-render (adding a measure rebuilds the grid)
  await page.click('#selInsertBelowBtn');
  await expect(page.locator('#measures > #selectionMenuColumn')).toHaveCount(1);

  await page.click('#selCancelBtn');
  await expect(menu).toBeHidden();
});

test('playing from the top: the first measure stays clear of the counts strip', async ({ page }) => {
  await gotoStudio(page);
  await closeMobileControlsIfNeeded(page);
  while (await page.locator('#measures .measure-row').count() < 8) await page.click('.addMeasureBtn:visible');
  const measures = page.locator('#measures');
  await measures.evaluate(m => { m.style.scrollBehavior = 'auto'; m.scrollTop = 0; });
  await page.locator('#measures .cell').first().click();
  await page.keyboard.press('Space');
  await page.waitForTimeout(600);
  const counts = await page.locator('#measures .measure-counts').boundingBox();
  const first = await page.locator('#measures .measure-row').first().boundingBox();
  await page.keyboard.press('Space');
  expect(first?.y ?? 0).toBeGreaterThanOrEqual((counts?.y ?? 0) + (counts?.height ?? 0) - 1);
});

test('phones: one pencil toggles Edit in place of Read | Edit', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phone layout');
  await gotoStudio(page);
  const pencil = page.locator('[data-studio-toggle]');
  await expect(page.locator('.studio-mode')).toBeHidden();
  await expect(pencil).toHaveAttribute('aria-pressed', 'true'); // the fixture opens in Edit
  await pencil.click();
  await expect(pencil).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('body')).not.toHaveClass(/studio-edit/);
  await pencil.click();
  await expect(page.locator('body')).toHaveClass(/studio-edit/);
});

