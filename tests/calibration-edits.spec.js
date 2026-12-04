// @ts-check
// Calibrate edge cases from the phase 6 audit (plan/calibrate-redesign.md):
// a cancelled touch on a rim puck, pitch guessing after switching handpans,
// deleting the selected note, keyboard turning, and the log-scale Shape slider.
const { test, expect } = require('./fixtures');
const { deleteTestUser } = require('./utils/auth-helper');
const { SOURCE_MODULES_ONLY } = require('./helpers');
const { openCalibrate, enterCalibrate, seedHandpan, savedNote } = require('./utils/calibrate-helper');

const NOTE_MAP = [
  { id: 1, x: 50, y: 50, width: 20, height: 20, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' },
  { id: 2, x: 30, y: 35, width: 12, height: 12, note: 'A', octave: 3, assignedNumber: '1', side: 'top' },
  { id: 3, x: 70, y: 35, width: 12, height: 12, note: 'F', octave: 4, assignedNumber: '2', side: 'top' },
  { id: 4, x: 50, y: 85, width: 12, height: 12, note: 'C', octave: 5, assignedNumber: '3', side: 'bottom' },
];

// The angle a puck is drawn at, as stored (x mirrored)
const drawnAngle = (t) => Math.atan2(t.y - 50, 50 - t.x) * 180 / Math.PI;

test.describe('Calibrate: edits', () => {
  let user, hp;

  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(!['chromium', 'Mobile Chrome', 'Mobile Safari'].includes(testInfo.project.name), 'chromium and two phones are enough');
    test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
    test.setTimeout(120_000);
    ({ user, hp } = await openCalibrate(page, testInfo, NOTE_MAP, { name: 'Edits Test' }));
    await page.waitForTimeout(300); // the frame settles a frame after the photo loads
  });

  test.afterEach(async () => {
    if (user) await deleteTestUser(user.user.id);
    user = hp = undefined;
  });

  // ≤900px: the sheet's handle opens pitch, shape and Delete
  async function openMore(page) {
    const handle = page.locator('#calSheetHandle');
    if (await handle.isVisible() && (await handle.getAttribute('aria-expanded')) !== 'true') await handle.click();
  }

  test('a cancelled touch ends a puck drag: the puck no longer follows the pointer', async ({ page }) => {
    // Its angle around the pan (selecting it opens the phone sheet, which shrinks the pan)
    const angle = async () => {
      const l = await page.locator('.cal-arc-label[data-id="4"]').boundingBox();
      const p = await page.locator('#calHandpanImage').boundingBox();
      return Math.atan2(l.y + l.height / 2 - (p.y + p.height / 2), l.x + l.width / 2 - (p.x + p.width / 2)) * 180 / Math.PI;
    };
    const before = await angle();
    const label = await page.locator('.cal-arc-label[data-id="4"]').boundingBox();
    await page.evaluate(({ x, y }) => {
      const el = document.querySelector('.cal-arc-label[data-id="4"]');
      const opts = { pointerId: 7, bubbles: true, isPrimary: true, pointerType: 'touch' };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...opts, clientX: x, clientY: y }));
      el.dispatchEvent(new PointerEvent('pointercancel', opts)); // e.g. a system swipe
    }, { x: label.x + label.width / 2, y: label.y + label.height / 2 });
    await expect(page.locator('#calNoteName')).toHaveText('C5');
    await page.waitForTimeout(300); // the sheet has opened
    // The finger, later, at the top of the pan: the puck stays put
    const top = await page.locator('#calHandpanImage').boundingBox();
    await page.evaluate(({ x, y }) => {
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, bubbles: true, pointerType: 'touch', clientX: x, clientY: y }));
    }, { x: top.x + top.width / 2, y: top.y });
    await page.waitForTimeout(200);
    expect(Math.abs((await angle()) - before)).toBeLessThan(2);
  });

  test('arrow keys turn the focused puck around the rim: 5° a press, 1° with Shift', async ({ page }) => {
    const start = drawnAngle(NOTE_MAP[3]);
    await page.locator('.cal-arc-label[data-id="4"]').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.cal-arc-label[data-id="4"]')).toBeFocused(); // redrawn, focus kept
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(page.locator('#calNoteName')).toHaveText('C5');
    const tf = await savedNote(page, hp, 4);
    expect(drawnAngle(tf) - start).toBeCloseTo(9, 1);
    expect(Math.hypot(tf.x - 50, tf.y - 50)).toBeCloseTo(35, 1); // same distance from the centre
  });

  test('a new note\'s pitch follows the handpan open, not the last one', async ({ page }, testInfo) => {
    const add = async () => {
      await page.locator('#headerAddTonefieldBtn').click();
      await page.getByRole('menuitem', { name: /Top note/ }).click();
    };
    await add();
    await expect(page.locator('#calNoteName')).toHaveText('G4'); // F4 + 2
    await add();
    await expect(page.locator('#calNoteName')).toHaveText('A4');

    // Another handpan, highest A3: B3 next, not B4
    const other = await seedHandpan(user, testInfo, NOTE_MAP.slice(0, 2), 'Second Pan');
    await savedNote(page, hp); // the first pan's saves are done
    await enterCalibrate(page, other);
    await expect(page.locator('#calHandpanName')).toHaveText('Second Pan');
    await add();
    await expect(page.locator('#calNoteName')).toHaveText('B3');
    await expect(page.locator('#calNoteMeta')).toHaveText('Note 2 · top');
  });

  test('deleting the selected note clears it from the strip and the panel', async ({ page }) => {
    await expect(page.locator('#calNoteStrip .cal-chip')).toHaveCount(4);
    await page.locator('#calNoteStrip .cal-chip[data-id="3"]').click();
    await expect(page.locator('#tf-3')).toHaveClass(/selected/);
    await openMore(page);
    await page.locator('#deleteTonefieldBtn').click();
    await expect(page.locator('#calNoteStrip .cal-chip')).toHaveCount(3);
    await expect(page.locator('#calNoteStrip .cal-chip[aria-pressed="true"]')).toHaveCount(0);
    await expect(page.locator('#calNoteProps')).toBeHidden();
    await expect(page.locator('#tf-3')).toHaveCount(0);
    expect((await savedNote(page, hp)).map(t => t.id)).toEqual([1, 2, 4]);
  });

  test('the Shape slider is log scale: the middle is round, and Size keeps the shape', async ({ page }) => {
    await page.locator('#tf-2').click();
    await openMore(page);
    const shape = page.locator('#calShapeInput');
    await expect(shape).toHaveValue('0');
    await expect(page.locator('#valShape')).toHaveText('1.00');
    await shape.fill('1'); // twice as tall as wide
    await expect(page.locator('#valShape')).toHaveText('2.00');
    let tf = await savedNote(page, hp, 2);
    expect(tf).toMatchObject({ width: 12, height: 24 });
    await page.locator('#calSizeInput').fill('20');
    tf = await savedNote(page, hp, 2);
    expect(tf).toMatchObject({ width: 20, height: 40 });
    await expect(page.locator('#valShape')).toHaveText('2.00');
  });
});
