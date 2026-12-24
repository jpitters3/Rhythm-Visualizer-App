// @ts-check
const { test, expect } = require('./fixtures');
const { gotoStudio, clearGrid, closeMobileControlsIfNeeded } = require('./helpers');

const rows = (page) => page.locator('#measures .measure-row');
// A measure's number column: its handle in Edit mode
const header = (page, m) => rows(page).nth(m).locator('.measure-num');
const pop = (page) => page.locator('.measure-pop');

async function ensureMeasures(page, n) {
  while (await rows(page).count() < n) await page.click('.addMeasureBtn:visible');
}

async function setNote(page, index, note) {
  await page.evaluate(([i, n]) => {
    window.dispatchEvent(new CustomEvent('notegrid:setNote', { detail: { index: i, note: n } }));
  }, [index, note]);
  // Signed out, the first note brings up a one-time "create an account" notice
  const notice = page.locator('#confirmModal.open', { hasText: "isn't lost" });
  if (await notice.waitFor({ timeout: 1500 }).then(() => true, () => false)) {
    // gotoStudio()'s locator handler also closes this notice (it shows "Sign Up /
    // Sign In") and can win the race, leaving no button to click.
    await page.locator('#confirmCancelBtn').click({ timeout: 2000 }).catch(() => {});
    await expect(notice).toBeHidden();
  }
}

async function stepsPerMeasure(page) {
  return rows(page).first().locator('.cell').count();
}

// Synthetic touch pointer events: Playwright has no long-press gesture
async function touch(page, locator, holdMs) {
  const box = await locator.boundingBox();
  const x = box.x + Math.min(20, box.width / 2);
  const y = box.y + box.height / 2;
  await locator.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 7, isPrimary: true, button: 0, clientX: x, clientY: y, bubbles: true });
  await page.waitForTimeout(holdMs);
  await locator.dispatchEvent('pointerup', { pointerType: 'touch', pointerId: 7, isPrimary: true, button: 0, clientX: x, clientY: y, bubbles: true });
}

test.describe('Measure sections', () => {
  test.beforeEach(async ({ page }) => {
    await gotoStudio(page);
    await page.waitForSelector('.measure-row');
    await clearGrid(page, 'A');
    await closeMobileControlsIfNeeded(page);
    await ensureMeasures(page, 3); // the fixture opens the Studio in Edit
  });

  test('Click a measure to colour it; undo removes the colour', { tag: '@core' }, async ({ page }) => {
    await header(page, 1).click();
    await expect(pop(page)).toBeVisible();
    await expect(rows(page).nth(1)).toHaveClass(/measure-selected/);

    await pop(page).locator('.measure-swatch[data-color="blue"]').click();
    await expect(rows(page).nth(1)).toHaveAttribute('data-color', 'blue');
    await expect(rows(page).nth(0)).not.toHaveAttribute('data-color', /.+/);

    await page.keyboard.press('Escape');
    await expect(pop(page)).toBeHidden();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(rows(page).nth(1)).not.toHaveAttribute('data-color', /.+/);
  });

  // Mouse and keyboard only. Skipped here, before beforeEach, so phones
  // don't run setup for tests they'd skip (WebKit sometimes froze in it).
  test.describe('with mouse and keyboard', () => {
    test.skip(({ isMobile }) => isMobile, 'Desktop input only');

    test('Shift-click colours and names a range; the name shows once', { tag: '@core' }, async ({ page }) => {
      // Keyboard modifiers are desktop-only
      await header(page, 0).click();
      await header(page, 2).click({ modifiers: ['Shift'] });
      await expect(pop(page).locator('.measure-pop-title')).toHaveText('3 measures');

      await pop(page).locator('.measure-swatch[data-color="green"]').click();
      await pop(page).locator('.measure-pop-name').fill('Chorus');
      await pop(page).locator('.measure-pop-name').press('Enter');

      for (let m = 0; m < 3; m++) await expect(rows(page).nth(m)).toHaveAttribute('data-color', 'green');
      await expect(page.locator('#measures .measure-section-name')).toHaveCount(1);
      await expect(rows(page).nth(0).locator('.measure-section-name')).toHaveText('Chorus');
    });

    test('The name field is ready to type into; Enter keeps it and closes', { tag: '@core' }, async ({ page }) => {
      // Touch skips autofocus so the keyboard does not pop up
      await header(page, 0).click();
      await pop(page).locator('.measure-swatch[data-color="blue"]').click();
      await page.keyboard.type('Intro');
      await page.keyboard.press('Enter');
      await expect(pop(page)).toBeHidden();
      await expect(rows(page).nth(0).locator('.measure-section-name')).toHaveText('Intro');
      await expect(rows(page).nth(0)).toHaveAttribute('data-color', 'blue');

      // Reopening selects the existing name, so typing replaces it
      await header(page, 0).click();
      await page.keyboard.type('Verse');
      await page.keyboard.press('Enter');
      await expect(rows(page).nth(0).locator('.measure-section-name')).toHaveText('Verse');
    });

    test('Ctrl/Cmd-click toggles single measures into the selection', async ({ page }) => {
      // Keyboard modifiers are desktop-only
      await header(page, 0).click();
      await header(page, 2).click({ modifiers: ['ControlOrMeta'] });
      await expect(pop(page).locator('.measure-pop-title')).toHaveText('2 measures');
      await pop(page).locator('.measure-swatch[data-color="red"]').click();
      await expect(rows(page).nth(0)).toHaveAttribute('data-color', 'red');
      await expect(rows(page).nth(1)).not.toHaveAttribute('data-color', /.+/);
      await expect(rows(page).nth(2)).toHaveAttribute('data-color', 'red');
    });

    test('Drag a measure above another to reorder it', { tag: '@core' }, async ({ page }) => {
      // Mouse drag; touch is covered by the long-press test
      const s = await stepsPerMeasure(page);
      await setNote(page, s, '3'); // first step of measure 2

      await header(page, 1).click();
      await pop(page).locator('.measure-swatch[data-color="purple"]').click();
      await page.keyboard.press('Escape');

      const from = await header(page, 1).boundingBox();
      const to = await rows(page).nth(0).boundingBox();
      const fx = from.x + from.width / 2;
      await page.mouse.move(fx, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(fx, from.y - 20, { steps: 4 });
      await expect(page.locator('#measures')).toHaveClass(/measures-reordering/);
      await page.mouse.move(fx, to.y + 8, { steps: 10 });
      await page.mouse.up();

      await expect(page.locator('#measures')).not.toHaveClass(/measures-reordering/);
      await expect(rows(page).nth(0)).toHaveAttribute('data-color', 'purple');
      await expect(rows(page).nth(0).locator('.cell').first().locator('.inner')).toHaveText('3');
      await expect(rows(page).nth(1)).not.toHaveAttribute('data-color', /.+/);
      await expect(page.locator('.measure-drag-ghost')).toHaveCount(0);

      // One undo puts it back
      await page.keyboard.press('ControlOrMeta+z');
      await expect(rows(page).nth(1)).toHaveAttribute('data-color', 'purple');
    });

    test('A short drag over the next card is enough to swap with it', { tag: '@core' }, async ({ page }) => {
      // Mouse drag
      await setNote(page, 0, '4'); // measure 1 is the one we drag
      // Adding measures scrolled the grid down; bring measure 1 out from under the toolbar
      await rows(page).nth(0).evaluate(el => el.scrollIntoView({ block: 'center' }));
      await expect(async () => {
        const a = await rows(page).nth(0).boundingBox();
        await page.waitForTimeout(100);
        const b = await rows(page).nth(0).boundingBox();
        expect(b.y).toBe(a.y); // smooth scrolling has settled
      }).toPass();

      const card = await rows(page).nth(0).boundingBox();
      const grip = await header(page, 0).boundingBox();
      const x = grip.x + grip.width / 2;
      const y = grip.y + grip.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + card.height * 0.3, { steps: 8 });
      // The neighbour has already moved up into the old slot, before dropping
      await expect(page.locator('#measures .measure-row').nth(1)).toHaveClass(/measure-drag-slot/);
      await page.mouse.up();

      await expect(rows(page).nth(1).locator('.cell').first().locator('.inner')).toHaveText('4');
      await expect(rows(page).nth(0).locator('.cell').nth(0).locator('.inner')).toHaveText('');
    });

    test('Multi-select: checked measures apart drag together from anywhere on them, and land in order', async ({ page }) => {
      await ensureMeasures(page, 4);
      const s = await stepsPerMeasure(page);
      await setNote(page, 0, '1');
      await setNote(page, s, '2');
      await setNote(page, 2 * s, '3');
      await rows(page).nth(0).evaluate(el => el.scrollIntoView({ block: 'start' }));

      // Hold measure 1's number, then check measure 3
      const n0 = await header(page, 0).boundingBox();
      await page.mouse.move(n0.x + n0.width / 2, n0.y + n0.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(700);
      await page.mouse.up();
      await expect(page.locator('body')).toHaveClass(/measure-multi/);
      await header(page, 2).click();
      await expect(pop(page).locator('.measure-pop-title')).toHaveText('2 selected');

      // Drag by a cell of measure 3, past the last measure
      const cell = await rows(page).nth(2).locator('.cell').nth(3).boundingBox();
      const last = await rows(page).nth(3).boundingBox();
      const x = cell.x + cell.width / 2;
      await page.mouse.move(x, cell.y + cell.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, cell.y + 30, { steps: 4 });
      await expect(page.locator('#measures')).toHaveClass(/measures-reordering/);
      await expect(page.locator('#measures .measure-drag-slot')).toHaveCount(2);
      await page.mouse.move(x, last.y + last.height - 4, { steps: 12 });
      await page.mouse.up();

      await expect(page.locator('#measures')).not.toHaveClass(/measures-reordering/); // dropped, not mid-drag
      // 2, 4, then 1 and 3 side by side
      const first = (m) => rows(page).nth(m).locator('.cell').first().locator('.inner');
      await expect(first(0)).toHaveText('2');
      await expect(first(2)).toHaveText('1');
      await expect(first(3)).toHaveText('3');
      await page.keyboard.press('ControlOrMeta+z');
      await expect(first(0)).toHaveText('1');
      await expect(first(2)).toHaveText('3');
    });

    test('Colours stay with their measure when an earlier measure is deleted', { tag: '@core' }, async ({ page }) => {
      // Uses desktop click to open the picker
      await header(page, 2).click();
      await pop(page).locator('.measure-swatch[data-color="red"]').click();
      await page.keyboard.press('Escape');

      await rows(page).nth(0).locator('.cell').first().click();
      await page.click('.delMeasureBtn:visible');
      await page.locator('#confirmModal.open').waitFor({ timeout: 5000 });
      await page.click('#confirmOkBtn');

      await expect(rows(page).nth(1)).toHaveAttribute('data-color', 'red');
      await expect(rows(page).nth(0)).not.toHaveAttribute('data-color', /.+/);
    });

  });

  test('Touch: a tap on the number opens the picker; a tap on another number moves to it', { tag: '@core' }, async ({ page }) => {
    await touch(page, header(page, 0), 60);
    await expect(pop(page)).toBeVisible();
    await expect(rows(page).nth(0)).toHaveClass(/measure-selected/);

    await touch(page, header(page, 2), 60);
    await expect(pop(page).locator('.measure-pop-title')).toHaveText('Measure 3');
    await expect(rows(page).nth(0)).not.toHaveClass(/measure-selected/);
    await expect(rows(page).nth(2)).toHaveClass(/measure-selected/);

    // A name typed on touch is kept when the picker is closed
    await pop(page).locator('.measure-pop-name').fill('Verse');
    await pop(page).locator('.measure-pop-close').click();
    await expect(pop(page)).toBeHidden();
    await expect(rows(page).nth(2).locator('.measure-section-name')).toHaveText('Verse');
  });

  test('Hold a number to select several with checkboxes; colour and delete them together', { tag: '@core' }, async ({ page }) => {
    await ensureMeasures(page, 4);
    await touch(page, header(page, 0), 700);
    await expect(page.locator('body')).toHaveClass(/measure-multi/);
    await expect(pop(page).locator('.measure-pop-title')).toHaveText('1 selected');
    await expect(header(page, 0).locator('.measure-check')).toHaveAttribute('aria-checked', 'true');
    await expect(header(page, 1).locator('.measure-check')).toBeVisible();

    // Anywhere on a measure (a cell here) adds it; again removes it
    await touch(page, rows(page).nth(2).locator('.cell').first(), 50);
    await touch(page, rows(page).nth(3).locator('.cell').first(), 50);
    await touch(page, rows(page).nth(3).locator('.cell').first(), 50);
    await expect(pop(page).locator('.measure-pop-title')).toHaveText('2 selected');
    await expect(header(page, 2).locator('.measure-check')).toHaveAttribute('aria-checked', 'true');

    await pop(page).locator('.measure-swatch[data-color="orange"]').click();
    await expect(rows(page).nth(0)).toHaveAttribute('data-color', 'orange');
    await expect(rows(page).nth(1)).not.toHaveAttribute('data-color', /.+/);
    await expect(rows(page).nth(2)).toHaveAttribute('data-color', 'orange');

    await pop(page).locator('.measure-pop-delete').click();
    await page.locator('#confirmModal.open').waitFor({ timeout: 5000 });
    await page.click('#confirmOkBtn');
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(0)).not.toHaveAttribute('data-color', /.+/);
    await expect(pop(page)).toBeHidden();
    await expect(page.locator('body')).not.toHaveClass(/measure-multi/);
  });

  test('Delete in the picker removes that measure', async ({ page }) => {
    await header(page, 1).click();
    await expect(pop(page).locator('.measure-pop-delete')).toHaveText('Delete measure');
    await pop(page).locator('.measure-pop-delete').click();
    await page.locator('#confirmModal.open').waitFor({ timeout: 5000 });
    await page.click('#confirmOkBtn');
    await expect(rows(page)).toHaveCount(2);
  });

  test('Touch: a tap on a measure\'s cells (not its number) opens nothing', async ({ page }) => {
    await touch(page, rows(page).nth(1).locator('.measure-body'), 60);
    await expect(pop(page)).toBeHidden();
  });

  test('Read mode: no handles, no section names, and the number column picks nothing up', async ({ page }) => {
    await header(page, 0).click();
    await pop(page).locator('.measure-pop-name').fill('Verse');
    await pop(page).locator('.measure-pop-name').press('Enter');
    await page.keyboard.press('Escape');
    await expect(rows(page).nth(0).locator('.measure-section-name')).toBeVisible();
    await expect(rows(page).nth(0).locator('.measure-grip')).toBeVisible();

    // Read | Edit on desktop, the pencil on phones
    await page.locator('[data-studio-mode="read"]:visible, [data-studio-toggle]:visible').click();
    await expect(page.locator('body')).not.toHaveClass(/studio-edit/);
    await expect(rows(page).nth(0).locator('.measure-section-name')).toBeHidden();
    await expect(rows(page).nth(0).locator('.measure-grip')).toBeHidden();
    await expect(header(page, 0)).toHaveText('1');
    await header(page, 0).click();
    await expect(pop(page)).toBeHidden();
  });
});
