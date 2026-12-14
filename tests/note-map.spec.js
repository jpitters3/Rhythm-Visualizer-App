// @ts-check
// Calibrate and Adjust Tonefields save from their own copy of a handpan's
// notes; neither may undo what was saved elsewhere since (js/features/handpan/note-map.js),
// above all a recorded sound (Chord Listen, another device).
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { appModuleUrl, SOURCE_MODULES_ONLY } = require('./helpers');

const NAME = 'Note Map Test D Kurd';
const NOTE_MAP = [
  { id: 1, x: 50, y: 50, width: 20, height: 20, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' },
  { id: 2, x: 70, y: 30, width: 12, height: 12, note: 'A', octave: 3, assignedNumber: '1', side: 'top' },
];
const SOUND = 'A3_notemaptest_elsewhere.wav'; // a path only; nothing plays it here

test.describe('Saving tonefields keeps edits made elsewhere', () => {
  let user, handpan;

  const saved = async () => (await supabaseAdmin.from('user_handpans').select('note_map').eq('id', handpan.id).single()).data.note_map;
  // What another screen or device saves meanwhile
  const editElsewhere = (change) => supabaseAdmin.from('user_handpans')
    .update({ note_map: NOTE_MAP.map(tf => (tf.id === 2 ? { ...tf, ...change } : tf)) }).eq('id', handpan.id);

  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'save logic; one project is enough');
    user = await createTestUser(true);
    const { data, error } = await supabaseAdmin.from('user_handpans').insert({
      user_id: user.user.id, name: NAME, builder: 'Test', scale_name: 'D Kurd',
      top_image_url: new URL('/assets/images/handpan-for-groovepan.png', testInfo.project.use.baseURL).href,
      note_map: NOTE_MAP, is_active: false,
    }).select().single();
    if (error) throw error;
    handpan = data;
    await loginAsTestUser(page, user);
    await page.evaluate(() => { location.hash = '#studio'; });
    await page.waitForSelector('.measure-row');
  });

  test.afterEach(async () => {
    if (user) await deleteTestUser(user.user.id);
    user = handpan = undefined;
  });

  test('Calibrate keeps a sound recorded after it opened', async ({ page }) => {
    test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
    const url = await appModuleUrl(page, '/js/features/calibration/calibration.js');
    await page.evaluate(async ({ url, hp }) => {
      const { enterCalibrationMode } = await import(url);
      enterCalibrationMode(hp, () => {});
    }, { url, hp: handpan });
    await expect(page.locator('#calibrationOverlay')).toBeVisible();

    await editElsewhere({ audio_url: SOUND });
    await page.locator('#tf-2').click();
    await page.getByRole('button', { name: 'A semitone higher' }).click(); // A3 → A#3
    await page.getByRole('button', { name: 'A semitone higher' }).click(); // → B3
    await expect(page.locator('#calSaveStatus')).toHaveText('All changes saved', { timeout: 10000 });

    const tf = (await saved()).find(t => t.id === 2);
    expect(tf).toMatchObject({ note: 'B', audio_url: SOUND });
  });

  test('Adjust Tonefields saves only the positions it moved', async ({ page }) => {
    await page.evaluate(() => document.getElementById('myScalesBtn')?.click());
    const card = page.locator('#myScalesModal .hp-card', { hasText: NAME });
    await card.getByRole('button', { name: 'Use', exact: true }).click();
    const dot = page.locator('#handpanOverlay .hp-dot[data-note="1"]');
    await expect.poll(() => dot.evaluate(d => d.style.left), { timeout: 15000 }).toBe('70%');

    await editElsewhere({ width: 15, height: 15, audio_url: SOUND });

    const tab = page.locator('.tab-btn[data-tab="handpanSettingsDrawer"]');
    if (await tab.isVisible()) await tab.click();
    else await page.locator('#scalePillBtn').click();
    await page.locator('#calBtn').click();
    await expect(page.locator('body')).toHaveClass(/calibrating/);

    const box = await dot.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 30, box.y + box.height / 2 + 20, { steps: 5 });
    await page.mouse.up();
    await page.locator('.hp-adjust-bar').getByRole('button', { name: 'Done' }).click();

    await expect.poll(async () => (await saved()).find(t => t.id === 2).x, { timeout: 10000 }).not.toBe(70);
    const tf = (await saved()).find(t => t.id === 2);
    expect(tf).toMatchObject({ width: 15, height: 15, audio_url: SOUND, note: 'A' });
    expect(tf.x).toBeLessThan(70);
    expect((await saved()).find(t => t.id === 1)).toEqual(NOTE_MAP[0]); // untouched
  });
});
