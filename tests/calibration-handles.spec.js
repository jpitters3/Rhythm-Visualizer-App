// @ts-check
// Calibrate's on-pan handles (plan/calibrate-redesign.md phase 5): stretch
// across, stretch down and rotate the selected top note, in its own rotated
// frame; the panel's sliders follow, and the change is saved.
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { gotoStudio, appModuleUrl, SOURCE_MODULES_ONLY } = require('./helpers');

const NOTE_MAP = [
  { id: 1, x: 50, y: 50, width: 20, height: 20, rotation: 0, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' },
  { id: 2, x: 30, y: 35, width: 12, height: 12, rotation: 0, note: 'A', octave: 3, assignedNumber: '1', side: 'top' },
  { id: 3, x: 70, y: 35, width: 12, height: 18, rotation: 90, note: 'C', octave: 4, assignedNumber: '2', side: 'top' },
  { id: 4, x: 50, y: 85, width: 12, height: 12, note: 'D', octave: 5, assignedNumber: '3', side: 'bottom' },
];

const centre = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

test.describe('Calibrate: on-pan handles', () => {
  let user, hp;

  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(!['chromium', 'Mobile Chrome', 'Mobile Safari'].includes(testInfo.project.name), 'chromium and two phones are enough');
    test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
    test.setTimeout(120_000);
    user = await createTestUser(true);
    const { data, error } = await supabaseAdmin.from('user_handpans').insert({
      user_id: user.user.id, name: 'Handles Test', builder: 'Test', scale_name: 'Test',
      top_image_url: new URL('/assets/images/handpan-for-groovepan.png', testInfo.project.use.baseURL).href,
      note_map: NOTE_MAP, is_active: false,
    }).select().single();
    if (error) throw error;
    hp = data;
    await gotoStudio(page);
    await loginAsTestUser(page, user);
    await page.evaluate(() => { location.hash = '#studio'; });
    await page.waitForSelector('.measure-row');
    const url = await appModuleUrl(page, '/js/calibration.js');
    await page.evaluate(async ({ url, hp }) => {
      const { enterCalibrationMode } = await import(url);
      enterCalibrationMode(hp, () => {});
    }, { url, hp });
    await expect(page.locator('#calibrationOverlay')).toBeVisible();
    await page.waitForTimeout(300); // the frame settles a frame after the photo loads
  });

  test.afterEach(async () => {
    if (user) await deleteTestUser(user.user.id);
    user = hp = undefined;
  });

  async function drag(page, selector, dx, dy) {
    const from = centre(await page.locator(selector).boundingBox());
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
    await page.mouse.up();
  }

  async function saved(page, id) {
    await expect(page.locator('#calSaveStatus')).toHaveText('All changes saved', { timeout: 10000 });
    const { data } = await supabaseAdmin.from('user_handpans').select('note_map').eq('id', hp.id).single();
    return data.note_map.find(t => t.id === id);
  }

  test('handles show only on the selected top note; bottom notes get none', async ({ page }) => {
    await expect(page.locator('.tf-handle:visible')).toHaveCount(0);
    await page.locator('#tf-2').click();
    await expect(page.locator('#tf-2 .tf-handle:visible')).toHaveCount(3);
    await expect(page.locator('.tf-handle:visible')).toHaveCount(3);
    for (const handle of await page.locator('#tf-2 .tf-handle').all()) {
      const box = await handle.boundingBox();
      expect(box.width, 'hit area').toBeGreaterThanOrEqual(44);
    }
    // A bottom note in the Bottom view is a tonefield without handles
    await page.locator('#calViewSwitch').getByRole('button', { name: 'Bottom' }).click();
    await page.locator('#tf-4').click();
    await expect(page.locator('#tf-4 .tf-handle')).toHaveCount(0);
  });

  test('across stretches width only, down height only; the sliders follow', async ({ page }) => {
    await page.locator('#tf-2').click();
    const layer = await page.locator('#calTonefieldsLayer').boundingBox();
    // Each side moves with the pointer: 30px out on the right is 60px wider
    await drag(page, '#tf-2 .tf-handle-across', 30, 0);
    const expected = 12 + (60 / layer.width) * 100;
    await expect(page.locator('#valSize')).toHaveText(String(Math.round(expected)));
    let tf = await saved(page, 2);
    expect(tf.width).toBeCloseTo(expected, 0);
    expect(tf.height).toBe(12);

    await drag(page, '#tf-2 .tf-handle-down', 0, 20);
    tf = await saved(page, 2);
    expect(tf.height).toBeCloseTo(12 + (40 / layer.height) * 100, 0);
    expect(tf.width).toBeCloseTo(expected, 0);
  });

  test('turned 90°, the across handle still stretches the note across its own width', async ({ page }) => {
    await page.locator('#tf-3').click();
    const layer = await page.locator('#calTonefieldsLayer').boundingBox();
    // Turned 90° clockwise, "across" points down the screen
    const note = centre(await page.locator('#tf-3').boundingBox());
    const handle = centre(await page.locator('#tf-3 .tf-handle-across').boundingBox());
    expect(handle.y - note.y).toBeGreaterThan(10);
    expect(Math.abs(handle.x - note.x)).toBeLessThan(3);
    await drag(page, '#tf-3 .tf-handle-across', 0, 25);
    const tf = await saved(page, 3);
    expect(tf.width).toBeCloseTo(12 + (50 / layer.width) * 100, 0);
    expect(tf.height).toBe(18);
    expect(tf.rotation).toBe(90);
  });

  test('the rotate handle turns the note to face the pointer', async ({ page }) => {
    await page.locator('#tf-2').click();
    const note = centre(await page.locator('#tf-2').boundingBox());
    const handle = page.locator('#tf-2 .tf-handle-rotate');
    const from = centre(await handle.boundingBox());
    expect(from.y).toBeLessThan(note.y); // straight up at 0°
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(note.x + 60, note.y, { steps: 8 }); // to its right
    await page.mouse.up();
    await expect(page.locator('#valRot')).toHaveText('90°');
    const tf = await saved(page, 2);
    expect(tf.rotation).toBe(90);
    expect(tf).toMatchObject({ width: 12, height: 12, x: 30, y: 35 }); // nothing else moved
  });
});
