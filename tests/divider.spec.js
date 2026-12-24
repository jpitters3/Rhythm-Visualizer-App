// @ts-check
const { test, expect } = require('./fixtures');
const { gotoStudio } = require('./helpers');

// Mobile divider between notation and handpan (js/ui/panel-resize.js).
test.describe('Panel divider', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('Mobile'), 'The divider is mobile-only');
    // A full-height phone: on shorter ones the pan already sits at its minimum
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoStudio(page);
    await page.waitForSelector('.measure-row');
  });

  test('hint, keyboard ends, snapping and persistence', { tag: '@core' }, async ({ page }) => {
    const handle = page.locator('#panelResizeHandle');
    const hint = handle.locator('.panel-resize-hint');
    await expect(hint).toBeVisible();

    // Keyboard: End = smallest pan, Home = largest
    await handle.focus();
    await page.keyboard.press('End');
    await expect(handle).toHaveAttribute('aria-valuenow', '0');
    await expect(handle).toHaveAttribute('aria-valuetext', 'Notation larger');
    await expect(hint).toBeHidden();
    // Smallest: the scale/labels row steps aside for the grid
    await expect(page.locator('.hp-top-row')).toBeHidden();
    await page.keyboard.press('Home');
    await expect(handle).toHaveAttribute('aria-valuenow', '100');
    await expect(page.locator('.hp-top-row')).toBeVisible();

    // Drag to just short of halfway: it settles on the balanced point
    const panelH = async () => page.locator('.handpan-panel').evaluate(el => el.getBoundingClientRect().height);
    const maxH = await panelH();
    await page.keyboard.press('End');
    const minH = await panelH();
    const box = await handle.boundingBox();
    if (!box) throw new Error('no divider');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const towardMiddle = (maxH - minH) / 2 - 12; // panel grows as the divider moves up
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - towardMiddle / 2, { steps: 4 });
    await page.mouse.move(x, y - towardMiddle, { steps: 4 });
    await page.mouse.up();
    await expect(handle).toHaveAttribute('aria-valuenow', '50');
    await expect(handle).toHaveAttribute('aria-valuetext', 'Balanced');

    // The chosen size and the dismissed hint survive a reload
    await page.reload();
    await page.waitForSelector('.measure-row');
    await expect(handle).toHaveAttribute('aria-valuenow', '50');
    await expect(hint).toBeHidden();
  });

  test('dragging shrinks the pan smoothly as the scale row fades: no jump either way', async ({ page }) => {
    const handle = page.locator('#panelResizeHandle');
    const box = await handle.boundingBox();
    if (!box) throw new Error('no divider');
    const x = box.x + box.width / 2;
    const sample = () => page.evaluate(() => ({
      pan: document.getElementById('handpanWrap')?.getBoundingClientRect().width ?? 0,
      row: (() => {
        const cs = getComputedStyle(/** @type {Element} */ (document.querySelector('.hp-top-row')));
        return cs.display === 'none' ? 0 : Number(cs.opacity);
      })(),
    }));
    /** @param {number} from @param {number} to */
    const sweep = async (from, to) => {
      const out = [];
      const dir = Math.sign(to - from);
      for (let y = from; dir * (to - y) >= 0; y += dir * 6) {
        await page.mouse.move(x, y);
        out.push(await sample());
      }
      return out;
    };
    const top = box.y + box.height / 2;
    await page.mouse.move(x, top);
    await page.mouse.down();
    const down = await sweep(top, 840);
    const up = await sweep(840, top);
    await page.mouse.up();

    const steps = (list) => list.slice(1).map((s, i) => s.pan - list[i].pan);
    expect(Math.max(...steps(down)), 'the pan never grows while dragging down').toBeLessThanOrEqual(0.5);
    expect(Math.min(...steps(up)), 'the pan never shrinks while dragging up').toBeGreaterThanOrEqual(-0.5);
    // No sudden step anywhere: at most what one 6px move can give
    expect(Math.max(...steps(down).map(Math.abs), ...steps(up).map(Math.abs))).toBeLessThan(12);
    // The row fades through in-between steps rather than vanishing
    expect(down.some(s => s.row > 0.05 && s.row < 0.95)).toBe(true);
    expect(down[down.length - 1].row).toBe(0);
    expect(up[up.length - 1].row).toBe(1);
  });

  test.describe('Read and Edit', () => {
    test.use({ studioMode: 'read' });

    test('Read has no ghost row, so the pan is bigger; Edit brings it back and the pan makes room', async ({ page }) => {
      const panel = page.locator('.handpan-panel');
      const ghostRow = page.locator('#ghostNoteSection');
      const pan = async () => (await page.locator('#handpanWrap').boundingBox())?.width ?? 0;
      const panelH = async () => (await panel.boundingBox())?.height ?? 0;
      await expect(panel).toHaveClass(/hp-ghost-hidden/);
      await expect(page.locator('.ghost-pill')).toBeHidden();
      expect((await ghostRow.boundingBox())?.height).toBe(0);
      // The corner buttons stay, in the panel's bottom corners
      await expect(page.locator('#mobileControlsBtn')).toBeVisible();
      await expect(page.locator('#aiFabMobile')).toBeVisible();
      const readPan = await pan();
      const readPanel = await panelH();

      await page.locator('[data-studio-toggle]').click();
      await expect(panel).toHaveClass(/hp-morph/); // animating
      await expect(panel).not.toHaveClass(/hp-morph/);
      await expect(page.locator('.ghost-pill')).toBeVisible();
      expect((await ghostRow.boundingBox())?.height).toBeGreaterThan(30);
      // Room for the row: the pan shrinks, or (already full width) the panel grows into the grid
      expect(await pan() < readPan - 1 || await panelH() > readPanel + 30).toBe(true);
      // The ghost row sits inside the panel, above the transport bar
      const row = await ghostRow.boundingBox();
      const bar = await page.locator('.controls-transport').boundingBox();
      if (!row || !bar) throw new Error('no ghost row or transport bar');
      expect(row.y + row.height).toBeLessThanOrEqual(bar.y + 1);

      await page.locator('[data-studio-toggle]').click();
      await expect(panel).not.toHaveClass(/hp-morph/);
      await expect.poll(pan).toBeGreaterThan(readPan - 1);
    });
  });
});
