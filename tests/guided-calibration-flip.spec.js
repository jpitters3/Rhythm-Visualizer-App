// @ts-check
// Setup's Flip button, next to Close: from the first note after the Ding, flip
// the pan before or after a note is heard, and the tap places it on that side.
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { gotoStudio, appModuleUrl, SOURCE_MODULES_ONLY } = require('./helpers');

const PHOTO = '/assets/images/handpan-for-groovepan.png';

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'needs the fake mic (Chromium-only)');
  test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
  test.setTimeout(90_000);
});

test('Flip places a heard note on the bottom, and back on the top', async ({ page, context }, testInfo) => {
  await context.grantPermissions(['microphone']);
  const user = await createTestUser();
  try {
    // A Ding already placed, so setup resumes at "Play another note"
    const { data: handpan, error } = await supabaseAdmin.from('user_handpans').insert({
      user_id: user.user.id, name: 'Flip Test', builder: 'Test', scale_name: 'D Kurd',
      top_image_url: new URL(PHOTO, testInfo.project.use.baseURL).href, is_active: false,
      note_map: [{ id: 1, x: 50, y: 50, width: 11, height: 11, rotation: 0, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' }],
    }).select().single();
    if (error) throw error;

    await gotoStudio(page);
    await loginAsTestUser(page, user);
    const url = await appModuleUrl(page, '/js/features/calibration/guided-calibration.js');
    await page.evaluate(async ({ url, hp }) => {
      const { startGuidedCalibration } = await import(url);
      startGuidedCalibration(hp, () => {}, () => {});
    }, { url, hp: handpan });

    const status = page.locator('#guidedCalStatus');
    const flip = page.locator('#guidedCalFlipBtn');
    const canvas = page.locator('#guidedCalCanvasContainer');

    await page.locator('#gcalModeSystemBtn').click();
    await page.locator('#gcalStartBtn').click();

    async function enterNote(note, octave) {
      await page.locator('#gcalManualToggle').click();
      await page.locator('#gcalManualNote').selectOption(note);
      await page.locator('#gcalManualOctave').selectOption(String(octave));
      await page.locator('#gcalManualUseBtn').click();
      await expect(canvas).toHaveClass(/gcal-tappable/);
    }
    async function tapAt(fx, fy) {
      const box = await canvas.boundingBox();
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    }

    // Heard A3: flip to the bottom (no bottom photo, so the rim), then tap
    await expect(status).toContainText('Play another note');
    await enterNote('A', 3);
    await expect(flip).toHaveText('Flip to bottom');
    await flip.click();
    await expect(flip).toHaveText('Flip to top');
    await expect(status).toContainText('the bottom of your handpan');
    await expect(status).toContainText('tap the rim');
    await tapAt(0.1, 0.5);
    await expect(status).toContainText('A3 (bottom) placed!', { timeout: 15000 });

    // Next note: still on the bottom; flip back before it's heard, then place it on top
    await expect(status).toContainText('Play a bottom note', { timeout: 5000 });
    await expect(flip).toHaveText('Flip to top');
    await flip.click();
    await expect(status).toContainText('Play another note');
    await enterNote('C', 4);
    await expect(flip).toHaveText('Flip to bottom');
    await tapAt(0.5, 0.25);
    await expect(status).toContainText('C4 placed!', { timeout: 15000 });

    const { data: row } = await supabaseAdmin.from('user_handpans').select('note_map').eq('id', handpan.id).single();
    const byName = Object.fromEntries(row.note_map.map(t => [`${t.note}${t.octave}`, t]));
    expect(byName.D3).toMatchObject({ assignedNumber: 'Ding', side: 'top' });
    expect(byName.A3.side).toBe('bottom');
    expect(byName.C4.side).toBe('top');
    // Top notes are numbered before bottom ones
    expect(byName.C4.assignedNumber).toBe('1');
    expect(byName.A3.assignedNumber).toBe('2');
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('Flip stays hidden until the Ding is placed (the Ding is always on top)', async ({ page, context }, testInfo) => {
  await context.grantPermissions(['microphone']);
  const user = await createTestUser();
  try {
    const { data: handpan, error } = await supabaseAdmin.from('user_handpans').insert({
      user_id: user.user.id, name: 'Flip Ding Test', builder: 'Test', scale_name: 'D Kurd',
      top_image_url: new URL(PHOTO, testInfo.project.use.baseURL).href, is_active: false, note_map: [],
    }).select().single();
    if (error) throw error;

    await gotoStudio(page);
    await loginAsTestUser(page, user);
    const url = await appModuleUrl(page, '/js/features/calibration/guided-calibration.js');
    await page.evaluate(async ({ url, hp }) => {
      const { startGuidedCalibration } = await import(url);
      startGuidedCalibration(hp, () => {}, () => {});
    }, { url, hp: handpan });

    const flip = page.locator('#guidedCalFlipBtn');
    await page.locator('#gcalModeSystemBtn').click();
    await page.locator('#gcalStartBtn').click();
    await expect(page.locator('#guidedCalStatus')).toContainText('Play your Ding');
    await expect(flip).toBeHidden();

    await page.locator('#gcalManualToggle').click();
    await page.locator('#gcalManualNote').selectOption('D');
    await page.locator('#gcalManualUseBtn').click();
    await expect(flip).toBeHidden();
    const box = await page.locator('#guidedCalCanvasContainer').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('#guidedCalStatus')).toContainText('Play another note', { timeout: 15000 });
    await expect(flip).toBeVisible();
  } finally {
    await deleteTestUser(user.user.id);
  }
});
