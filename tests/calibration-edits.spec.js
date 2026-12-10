// @ts-check
// Calibrate edge cases from the phase 6 audit (plan/calibrate-redesign.md):
// a cancelled touch on a rim puck, pitch guessing after switching handpans,
// deleting the selected note, keyboard turning, and the log-scale Shape slider.
const { test, expect } = require('./fixtures');
const { deleteTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { SOURCE_MODULES_ONLY } = require('./helpers');
const { openCalibrate, enterCalibrate, seedHandpan, savedNote } = require('./utils/calibrate-helper');

const NOTE_MAP = [
  { id: 1, x: 50, y: 50, width: 20, height: 20, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' },
  { id: 2, x: 30, y: 35, width: 12, height: 12, note: 'A', octave: 3, assignedNumber: '1', side: 'top' },
  { id: 3, x: 70, y: 35, width: 12, height: 12, note: 'F', octave: 4, assignedNumber: '2', side: 'top' },
  { id: 4, x: 50, y: 85, width: 12, height: 12, note: 'C', octave: 5, assignedNumber: '3', side: 'bottom' },
  // A bottom note placed as a top one, outside the rim (seen on a real pan)
  { id: 5, x: 95, y: 50, width: 10, height: 10, note: 'D', octave: 5, assignedNumber: '4', side: 'top', audio_url: 'kept.wav' },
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
      let result;
      await expect(async () => { // the rim may be mid-redraw
        const l = await page.locator('.cal-arc-label[data-id="4"]').boundingBox();
        const p = await page.locator('#calHandpanImage').boundingBox();
        expect(l && p).toBeTruthy();
        result = Math.atan2(l.y + l.height / 2 - (p.y + p.height / 2), l.x + l.width / 2 - (p.x + p.width / 2)) * 180 / Math.PI;
      }).toPass({ timeout: 5000 });
      return result;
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
    await expect(page.locator('#calNoteName')).toHaveText('E5'); // the highest top note (D5) + 2
    await add();
    await expect(page.locator('#calNoteName')).toHaveText('F#5');

    // Another handpan, highest A3: B3 next, not B4
    const other = await seedHandpan(user, testInfo, NOTE_MAP.slice(0, 2), 'Second Pan');
    await savedNote(page, hp); // the first pan's saves are done
    await enterCalibrate(page, other);
    await expect(page.locator('#calHandpanName')).toHaveText('Second Pan');
    await add();
    await expect(page.locator('#calNoteName')).toHaveText('B3');
    await expect(page.locator('#calNoteMeta')).toHaveText('Note 2 · top');
  });

  test('deleting the selected note (in its header, after a confirm) clears it from the strip and the panel', async ({ page }) => {
    await expect(page.locator('#calNoteStrip .cal-chip')).toHaveCount(5);
    await page.locator('#calNoteStrip .cal-chip[data-id="3"]').click();
    await expect(page.locator('#tf-3')).toHaveClass(/selected/);
    const del = page.getByRole('button', { name: 'Delete note' });
    await expect(del).toBeInViewport(); // no sheet to open, nothing to scroll

    await del.click();
    await expect(page.locator('#confirmMessage')).toHaveText('Delete Note 2 · top, F4?');
    await page.locator('#confirmCancelBtn').click();
    await expect(page.locator('#tf-3')).toHaveClass(/selected/);

    await del.click();
    await page.locator('#confirmOkBtn').click();
    await expect(page.locator('#calNoteStrip .cal-chip')).toHaveCount(4);
    await expect(page.locator('#calNoteStrip .cal-chip[aria-pressed="true"]')).toHaveCount(0);
    await expect(page.locator('#calNoteProps')).toBeHidden();
    await expect(page.locator('#tf-3')).toHaveCount(0);
    expect((await savedNote(page, hp)).map(t => t.id)).toEqual([1, 2, 4, 5]);
  });

  // Phones: the sheet opens on touch and moves the pan, so the tap's click
  // lands elsewhere; that mustn't count as tapping away
  test('tapping any note keeps it selected, even when the sheet moves the pan', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.use.hasTouch, 'touch only');
    const targets = [
      ...[1, 2, 3, 5].map(id => [id, page.locator(`#tf-${id}`)]),
      [4, page.locator('.cal-arc-label[data-id="4"]')],
    ];
    for (const [id, target] of targets) {
      await target.tap();
      await page.waitForTimeout(300);
      await expect(page.locator(`#calNoteStrip .cal-chip[data-id="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#calNoteProps')).toBeVisible();
      const stage = await page.locator('#calStage').boundingBox();
      await page.touchscreen.tap(stage.x + 8, stage.y + 8); // empty corner: still taps away
      await expect(page.locator('#calNoteProps')).toBeHidden();
    }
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

  test('Flip moves a note between top and bottom, keeping its angle, pitch, number and sound', async ({ page }) => {
    // Top → Bottom: the stray top note becomes a puck on the right of the rim.
    // Flip is in the note's header, so phones don't need to open the sheet.
    await page.locator('#tf-5').click();
    const flip = page.locator('#calFlipNote');
    await expect(flip).toHaveAccessibleName('Flip to bottom');
    await flip.click();
    await expect(flip).toHaveAccessibleName('Flip to top');
    await expect(page.locator('#tf-5')).toHaveCount(0);
    const puck = page.locator('.cal-arc-label[data-id="5"]');
    await expect(puck).toHaveClass(/selected/);
    await expect(page.locator('#calNoteMeta')).toHaveText('Note 4 · bottom');
    const photo = await page.locator('#calHandpanImage').boundingBox();
    const p = await puck.boundingBox();
    expect(p.x + p.width / 2).toBeGreaterThan(photo.x + photo.width * 0.9); // still on the right
    let tf = await savedNote(page, hp, 5);
    expect(tf).toMatchObject({ side: 'bottom', note: 'D', octave: 5, assignedNumber: '4', audio_url: 'kept.wav' });
    expect(tf.x).toBeCloseTo(15, 5); // 35 from the centre, mirrored as bottom notes are stored
    expect(tf.y).toBeCloseTo(50, 5);
    await expect(page.locator('#calNoteStrip .cal-chip[data-id="5"]')).toHaveAttribute('aria-label', /bottom, D5, your own recording/);

    // Bottom → Top from the Bottom view: back on the photo, and the view follows it to Pan
    await page.locator('#calViewSwitch').getByRole('button', { name: 'Bottom' }).click();
    await page.locator('#tf-5').click();
    await flip.click();
    await expect(page.locator('#calViewSwitch').getByRole('button', { name: 'Pan' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#tf-5')).toHaveClass(/selected/);
    tf = await savedNote(page, hp, 5);
    expect(tf).toMatchObject({ side: 'top', audio_url: 'kept.wav' });
    expect(tf.x).toBeCloseTo(85, 5);
    expect(tf.y).toBeCloseTo(50, 5);
  });

  test('with a bottom photo, Flip to bottom opens the Bottom view to drag the note onto its tonefield', async ({ page }) => {
    const withBottom = { ...hp, bottom_image_url: hp.top_image_url };
    await supabaseAdmin.from('user_handpans').update({ bottom_image_url: withBottom.bottom_image_url }).eq('id', hp.id);
    await enterCalibrate(page, withBottom);
    await page.waitForTimeout(300);

    await page.locator('#tf-5').click();
    await page.locator('#calFlipNote').click();
    await expect(page.locator('#calViewSwitch').getByRole('button', { name: 'Bottom' })).toHaveAttribute('aria-pressed', 'true');
    const note = page.locator('#tf-5');
    await expect(note).toHaveClass(/selected/); // on the bottom photo, ready to drag
    await expect(page.locator('#calNoteMeta')).toHaveText('Note 4 · bottom');
    expect(await savedNote(page, hp, 5)).toMatchObject({ side: 'bottom', assignedNumber: '4', audio_url: 'kept.wav' });
  });

  test('a failed save is retried; after the retries it says so, and the next edit saves', async ({ page }) => {
    let failures = 1;
    await page.route('**/rest/v1/user_handpans**', (route) => {
      if (route.request().method() === 'PATCH' && failures > 0) {
        failures--;
        return route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"unavailable"}' });
      }
      return route.continue();
    });
    await page.locator('#tf-2').click();
    await openMore(page);
    const up = page.getByRole('button', { name: 'A semitone higher' });
    await up.click(); // A3 → A#3
    await expect(page.locator('#calSaveStatus')).toHaveText('Retrying...', { timeout: 10000 });
    expect((await savedNote(page, hp, 2)).note).toBe('A#');

    // Down for longer than the retries
    failures = 99;
    await up.click(); // → B3
    await expect(page.locator('#calSaveStatus')).toHaveText('Error saving', { timeout: 15000 });
    failures = 0;
    await up.click(); // → C4, and B3's change goes with it
    const tf = await savedNote(page, hp, 2);
    expect(tf).toMatchObject({ note: 'C', octave: 4 });
  });

  test('after setup, Calibrate opens on the first note without its own sound', async ({ page }, testInfo) => {
    // The Ding has its sound: note 1 is next
    const recordedDing = NOTE_MAP.slice(0, 3).map(tf => (tf.id === 1 ? { ...tf, audio_url: 'ding.wav' } : tf));
    const pan = await seedHandpan(user, testInfo, recordedDing, 'Fresh Pan');
    await enterCalibrate(page, pan, { selectUnrecorded: true });
    await expect(page.locator('#calHandpanName')).toHaveText('Fresh Pan');
    await expect(page.locator('#tf-2')).toHaveClass(/selected/);
    await expect(page.locator('#calNoteName')).toHaveText('A3');
    await expect(page.locator('#calSoundRow').getByRole('button', { name: /Record your own/ })).toBeVisible();

    // Every note recorded: nothing to pick
    const allDone = NOTE_MAP.slice(0, 2).map(tf => ({ ...tf, audio_url: `${tf.id}.wav` }));
    await enterCalibrate(page, await seedHandpan(user, testInfo, allDone, 'Done Pan'), { selectUnrecorded: true });
    await expect(page.locator('#calHandpanName')).toHaveText('Done Pan');
    await expect(page.locator('#calNoteProps')).toBeHidden();
  });
});
