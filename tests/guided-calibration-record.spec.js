// @ts-check
// Setup's "Record my own handpan sounds": a note is heard, recorded for 8 s,
// reviewed, placed, and saved as the handpan's own sound. The mic is
// Chromium's fake one playing a D3 struck every 1.5 s, looped (tests/utils/synth-audio.js).
const { test, expect } = require('./fixtures');
const { recording, fakeMic } = require('./utils/synth-audio');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { gotoStudio, appModuleUrl, SOURCE_MODULES_ONLY } = require('./helpers');

const PHOTO = '/assets/images/handpan-for-groovepan.png';

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'fake mic recordings are Chromium-only');
  test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
  test.setTimeout(120_000);
});

test('setup records the Ding\'s own sound and saves it with the note', async ({ playwright }, testInfo) => {
  await recordDing(playwright, testInfo, async (page) => {
    await page.locator('#gcalReadyBtn').click();
    await expect(page.locator('.gcal-record-note')).toHaveText('D3', { timeout: 15000 });
  });
});

test('when the note isn\'t detected, setup finds the pitch first, then records', async ({ playwright }, testInfo) => {
  await recordDing(playwright, testInfo, async (page) => {
    await page.locator('#gcalReadyBtn').click();
    await page.locator('#gcalRetryBtn').click();
    await expect(page.locator('#guidedCalStatus')).toContainText('Got it — D3', { timeout: 15000 });
    await page.locator('#gcalReadyBtn').click();
    await expect(page.locator('.gcal-record-note')).toHaveText('D3');
  });
});

// Through setup in record mode up to the Ding; `record(page)` gets it recording
async function recordDing(playwright, testInfo, record) {
  const user = await createTestUser(true);
  const { data: handpan, error } = await supabaseAdmin.from('user_handpans').insert({
    user_id: user.user.id, name: 'Record Test D Kurd', builder: 'Test', scale_name: 'D Kurd',
    top_image_url: new URL(PHOTO, testInfo.project.use.baseURL).href, note_map: [], is_active: false,
  }).select().single();
  if (error) throw error;

  const { baseURL } = testInfo.project.use;
  const browser = await playwright.chromium.launch(fakeMic(recording('strikes', { name: 'D3' }), { loop: true }));
  let audioPath = null;
  try {
    const context = await browser.newContext({ baseURL, permissions: ['microphone'] });
    const page = await context.newPage();
    await gotoStudio(page);
    await loginAsTestUser(page, user);
    await page.evaluate(() => { location.hash = '#studio'; });
    await page.waitForSelector('.measure-row');
    const url = await appModuleUrl(page, '/js/features/calibration/guided-calibration.js');
    await page.evaluate(async ({ url, hp }) => {
      const { startGuidedCalibration } = await import(url);
      startGuidedCalibration(hp, () => {}, () => {});
    }, { url, hp: handpan });

    const status = page.locator('#guidedCalStatus');
    await page.locator('#gcalModeRecordBtn').click();
    for (let i = 0; i < 3; i++) await page.locator('#gcalTipNextBtn').click();
    await page.locator('#gcalStartBtn').click();
    await record(page);

    // The 8-second take, then the review
    await expect(status).toContainText('Sounds right?', { timeout: 20000 });
    await expect(status).toContainText('D3');
    const clip = page.locator('.gcal-audio-preview');
    await expect.poll(() => clip.evaluate(a => a.duration), { timeout: 10000 }).toBeGreaterThan(5);

    await page.locator('#gcalConfirmRecordBtn').click();
    const canvas = page.locator('#guidedCalCanvasContainer');
    await expect(canvas).toHaveClass(/gcal-tappable/);
    const box = await canvas.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(status).toContainText('Ding placed!', { timeout: 20000 });

    const { data: row } = await supabaseAdmin.from('user_handpans').select('note_map').eq('id', handpan.id).single();
    const ding = row.note_map.find(t => t.assignedNumber === 'Ding');
    expect(ding).toMatchObject({ note: 'D', octave: 3 });
    audioPath = ding.audio_url;
    expect(audioPath).toMatch(/^D3_dkurd_[0-9a-f]{8}_\d{5}\.wav$/);
    const { data: sound } = await supabaseAdmin.from('sound_samples').select('note, octave, sha256').eq('storage_path', audioPath).single();
    expect(sound).toMatchObject({ note: 'D', octave: 3 });
    expect(sound.sha256).toMatch(/^[0-9a-f]{64}$/);
  } finally {
    await browser.close();
    await deleteTestUser(user.user.id);
    if (audioPath) {
      await supabaseAdmin.from('sound_samples').delete().eq('storage_path', audioPath);
      await supabaseAdmin.storage.from('handpan-audio').remove([audioPath]);
    }
  }
}
