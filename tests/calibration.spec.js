// @ts-check
// Calibrate's main editing flow, from My Handpans: select, change pitch, drag,
// add, Done, and it's all saved. Runs on desktop and phones (≤900px the note
// settings are a sheet: its handle opens the pitch stepper).
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');

const NOTE_MAP = [
  { id: 1, note: 'D', octave: 3, x: 50, y: 50, width: 20, height: 20, assignedNumber: 'Ding', side: 'top' },
  { id: 2, note: 'A', octave: 3, x: 25, y: 30, width: 12, height: 12, assignedNumber: '1', side: 'top' },
];

test.describe('Calibration Feature', () => {
  let testUser;
  let testHandpanId;

  test.beforeEach(async ({ page }, testInfo) => {
    testUser = await createTestUser(true); // admin: past the custom-scales gate
    const { data: hp, error } = await supabaseAdmin.from('user_handpans').insert({
      user_id: testUser.user.id,
      name: 'Test Handpan For Calibration',
      builder: 'Test Builder',
      scale_name: 'D Minor',
      top_image_url: new URL('/assets/images/handpan-for-groovepan.png', testInfo.project.use.baseURL).href,
      note_map: NOTE_MAP,
      is_active: true,
    }).select().single();
    if (error) throw new Error(`Failed to seed handpan: ${error.message}`);
    testHandpanId = hp.id;
    await loginAsTestUser(page, testUser);
  });

  test.afterEach(async () => {
    if (testUser) await deleteTestUser(testUser.user.id); // cascades to the handpan
    testUser = testHandpanId = undefined;
  });

  test('Verify Calibration UI and Persistence', async ({ page }) => {
    test.slow();
    await page.evaluate(() => { location.hash = '#studio'; });
    await page.waitForSelector('.measure-row');

    // My Handpans → Calibrate
    await page.evaluate(() => document.getElementById('myScalesBtn')?.click());
    await expect(page.locator('#myScalesModal')).toHaveClass(/open/);
    const scaleItem = page.locator('.scale-list-item').filter({ hasText: 'Test Handpan For Calibration' });
    await expect(scaleItem).toBeVisible({ timeout: 15000 });
    await scaleItem.getByRole('button', { name: 'Calibrate' }).click();

    const overlay = page.locator('#calibrationOverlay');
    await expect(overlay).toBeVisible();
    await expect(page.locator('#calHandpanName')).toHaveText('Test Handpan For Calibration');
    await expect(page.locator('.tonefield')).toHaveCount(2);

    // Select the Ding; D → E with the stepper (in the sheet on phones)
    const tf1 = page.locator('#tf-1');
    await tf1.click();
    await expect(tf1).toHaveClass(/selected/);
    await expect(page.locator('#calPropertiesPanel')).toBeVisible();
    const up = page.getByRole('button', { name: 'A semitone higher' });
    if (!(await up.isVisible())) await page.locator('#calSheetHandle').click();
    await up.click();
    await up.click();
    await expect(page.locator('#calNoteName')).toHaveText('E3');
    await expect(page.locator('#calSaveStatus')).toHaveText('All changes saved', { timeout: 10000 });

    // Drag it: it moves, and the move is saved
    const before = await tf1.boundingBox();
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
    await page.mouse.down();
    await page.mouse.move(before.x + before.width / 2 + 30, before.y + before.height / 2 + 30, { steps: 5 });
    await page.mouse.up();
    const after = await tf1.boundingBox();
    expect(after.x).toBeGreaterThan(before.x + 10);
    expect(after.y).toBeGreaterThan(before.y + 10);
    await expect(page.locator('#calSaveStatus')).toHaveText('All changes saved', { timeout: 10000 });

    // Add a top note: it appears selected
    await page.locator('#headerAddTonefieldBtn').click();
    await page.getByRole('menuitem', { name: /Top note/ }).click();
    await expect(page.locator('.tonefield')).toHaveCount(3);
    await expect(page.locator('.tonefield.selected')).toHaveCount(1);
    await expect(page.locator('#tf-1')).not.toHaveClass(/selected/);

    // Done saves anything pending and returns to My Handpans
    await page.locator('#calDoneBtn').click();
    await expect(overlay).toBeHidden();
    await expect(page.locator('#myScalesModal')).toHaveClass(/open/);

    const { data } = await supabaseAdmin.from('user_handpans').select('note_map').eq('id', testHandpanId).single();
    expect(data.note_map).toHaveLength(3);
    const ding = data.note_map.find(t => t.id === 1);
    expect(ding).toMatchObject({ note: 'E', octave: 3 });
    expect(ding.x).toBeGreaterThan(50);
    expect(ding.y).toBeGreaterThan(50);
  });
});
