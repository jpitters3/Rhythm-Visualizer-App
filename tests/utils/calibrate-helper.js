// Opens Calibrate on a fresh test user's handpan. Returns { user, hp }; the
// caller deletes the user (which removes the handpan) when done.
const { expect } = require('@playwright/test');
const { createTestUser, loginAsTestUser, supabaseAdmin } = require('./auth-helper');
const { gotoStudio, appModuleUrl } = require('../helpers');

async function seedHandpan(user, testInfo, noteMap, name = 'Calibrate Test D Kurd') {
  const { data, error } = await supabaseAdmin.from('user_handpans').insert({
    user_id: user.user.id, name, builder: 'Test', scale_name: 'D Kurd',
    top_image_url: new URL('/assets/images/handpan-for-groovepan.png', testInfo.project.use.baseURL).href,
    note_map: noteMap, is_active: false,
  }).select().single();
  if (error) throw error;
  return data;
}

// Open Calibrate on `hp` in a page that's already logged in
async function enterCalibrate(page, hp, options = {}) {
  const url = await appModuleUrl(page, '/js/features/calibration/calibration.js');
  await page.evaluate(async ({ url, hp, options }) => {
    const { enterCalibrationMode } = await import(url);
    enterCalibrationMode(hp, () => {}, options);
  }, { url, hp, options });
  await expect(page.locator('#calibrationOverlay')).toBeVisible();
}

async function openCalibrate(page, testInfo, noteMap, { name } = {}) {
  const user = await createTestUser(true);
  const hp = await seedHandpan(user, testInfo, noteMap, name);
  await gotoStudio(page);
  await loginAsTestUser(page, user);
  await page.evaluate(() => { location.hash = '#studio'; });
  await page.waitForSelector('.measure-row');
  await enterCalibrate(page, hp);
  return { user, hp };
}

// A note as saved
async function savedNote(page, hp, id) {
  await expect(page.locator('#calSaveStatus')).toHaveText('All changes saved', { timeout: 10000 });
  const { data } = await supabaseAdmin.from('user_handpans').select('note_map').eq('id', hp.id).single();
  return id == null ? data.note_map : data.note_map.find(t => t.id === id);
}

module.exports = { openCalibrate, enterCalibrate, seedHandpan, savedNote };
