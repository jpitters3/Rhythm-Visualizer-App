// @ts-check
// Calibrate: record or replace the selected tonefield's own sound
// (js/calibration-sound.js). The mic is Chromium's fake one playing an A3
// struck every 1.5 s, looped (tests/utils/synth-audio.js). Mobile Chrome runs
// it in the phone sheet's peek.
const { test, expect } = require('./fixtures');
const { recording, fakeMic } = require('./utils/synth-audio');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { gotoStudio, appModuleUrl, SOURCE_MODULES_ONLY } = require('./helpers');

const NOTE_MAP = [
  { id: 1, x: 50, y: 50, width: 20, height: 20, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' },
  { id: 2, x: 70, y: 30, width: 12, height: 12, note: 'A', octave: 3, assignedNumber: '1', side: 'top' },
];

test.describe('Calibrate: a tonefield\'s own sound', () => {
  let user, handpan, browser, page;

  test.beforeEach(async ({ playwright }, testInfo) => {
    test.skip(!['chromium', 'Mobile Chrome'].includes(testInfo.project.name), 'fake mic recordings are Chromium-only');
    test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
    test.setTimeout(120_000);
    user = await createTestUser(true);
    const { data, error } = await supabaseAdmin.from('user_handpans').insert({
      user_id: user.user.id, name: 'Sound Test D Kurd', builder: 'Test', scale_name: 'D Kurd',
      top_image_url: new URL('/assets/images/handpan-for-groovepan.png', testInfo.project.use.baseURL).href,
      note_map: NOTE_MAP, is_active: false,
    }).select().single();
    if (error) throw error;
    handpan = data;

    browser = await playwright.chromium.launch(fakeMic(recording('strikes', { name: 'A3' }), { loop: true }));
    // Its own browser (for the fake mic), so it takes the project's phone settings itself
    const { baseURL, viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = testInfo.project.use;
    const context = await browser.newContext({ baseURL, viewport, deviceScaleFactor, isMobile, hasTouch, userAgent, permissions: ['microphone'] });
    page = await context.newPage();
    await gotoStudio(page);
    await loginAsTestUser(page, user);
    await page.evaluate(() => { location.hash = '#studio'; });
    await page.waitForSelector('.measure-row');
    const url = await appModuleUrl(page, '/js/calibration.js');
    await page.evaluate(async ({ url, hp }) => {
      const { enterCalibrationMode } = await import(url);
      enterCalibrationMode(hp, () => {});
    }, { url, hp: handpan });
    await expect(page.locator('#calibrationOverlay')).toBeVisible();
  });

  test.afterEach(async () => {
    await browser?.close();
    if (!user) return;
    const { data } = await supabaseAdmin.from('user_handpans').select('note_map').eq('id', handpan.id).single();
    const audio = (data?.note_map ?? []).map(t => t.audio_url).filter(Boolean);
    await deleteTestUser(user.user.id);
    for (const p of audio) {
      await supabaseAdmin.from('sound_samples').delete().eq('storage_path', p);
      await supabaseAdmin.storage.from('handpan-audio').remove([p]);
    }
    user = handpan = browser = page = undefined;
  });

  const sound = () => page.locator('#calSoundRow');

  async function recordAndSave(name) {
    await sound().getByRole('button', { name: /Record your own/ }).click();
    await expect(sound().locator('.cal-sound-status')).toContainText(`Recording ${name}`, { timeout: 15000 });
    await expect(sound().locator('.cal-sound-status')).toHaveText(`${name} recorded.`, { timeout: 20000 });
    await sound().getByRole('button', { name: 'Save' }).click();
    await expect(sound().locator('.cal-sound-message')).toHaveText(`Saved. ${name} plays your own pan now.`, { timeout: 20000 });
    await expect(sound().locator('.cal-sound-status')).toHaveText('Your own recording');
  }

  test('records a note\'s sound, saves it to the note and the sound library', async () => {
    await page.locator('#tf-2').click();
    await expect(sound()).toBeVisible();
    await expect(sound().locator('.cal-sound-status')).toHaveText('Built-in sample');
    await recordAndSave('A3');

    const { data } = await supabaseAdmin.from('user_handpans').select('note_map').eq('id', handpan.id).single();
    const tf = data.note_map.find(t => t.id === 2);
    expect(tf.audio_url).toMatch(/^A3_dkurd_[0-9a-f]{8}_\d{5}\.wav$/);
    const { data: row } = await supabaseAdmin.from('sound_samples').select('note, octave, sha256').eq('storage_path', tf.audio_url).single();
    expect(row).toMatchObject({ note: 'A', octave: 3 });
    expect(row.sha256).toMatch(/^[0-9a-f]{64}$/);
    await expect(sound().getByRole('button', { name: 'Listen' })).toBeVisible();

    // Another note: no sound of its own; the Ding wasn't touched
    await page.locator('#tf-1').click();
    await expect(sound().locator('.cal-sound-status')).toHaveText('Built-in sample');
    expect(data.note_map.find(t => t.id === 1).audio_url).toBeUndefined();
  });

  test('the note strip: Record → Save → Next walks the pan, mic icons mark saved notes', async () => {
    const strip = page.locator('#calNoteStrip');
    const chips = strip.locator('.cal-chip');
    await expect(chips).toHaveText(['DingD3', '1A3']);
    await expect(page.locator('#calRecordedCount')).toHaveText('0 of 2 recorded');
    await expect(strip.locator('.cal-chip-mic')).toHaveCount(0);

    await chips.first().click();
    await expect(chips.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#calNoteName')).toHaveText('D3');
    await recordAndSave('D3');
    await expect(chips.first().locator('.cal-chip-mic')).toHaveCount(1);
    await expect(chips.first()).toHaveAttribute('aria-label', 'Ding · top, D3, your own recording');
    await expect(page.locator('#calRecordedCount')).toHaveText('1 of 2 recorded');

    const next = page.locator('#calNextNote');
    await next.click();
    await expect(chips.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(chips.first()).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#calNoteName')).toHaveText('A3');
    await expect(sound().locator('.cal-sound-status')).toHaveText('Built-in sample');

    // Moving on mid-take drops the take; Next wraps round to the Ding
    await sound().getByRole('button', { name: /Record your own/ }).click();
    await expect(sound().locator('.cal-sound-status')).toContainText('A3', { timeout: 15000 });
    await next.click();
    await expect(page.locator('#calNoteName')).toHaveText('D3');
    await expect(sound().locator('.cal-sound-status')).toHaveText('Your own recording');
    await expect(chips.nth(1).locator('.cal-chip-mic')).toHaveCount(0);
  });

  test('a note added moments ago can get a sound before its autosave', async () => {
    const before = await page.locator('#calTonefieldsLayer .tonefield').count();
    await page.locator('#headerAddTonefieldBtn').click();
    await page.getByRole('menuitem', { name: /Top note/ }).click();
    await expect(page.locator('#calTonefieldsLayer .tonefield')).toHaveCount(before + 1);
    await expect(sound()).toBeVisible();
    const name = await page.locator('#calNoteName').textContent();
    await recordAndSave(name);

    const { data } = await supabaseAdmin.from('user_handpans').select('note_map').eq('id', handpan.id).single();
    expect(data.note_map).toHaveLength(3);
    expect(data.note_map.filter(t => t.audio_url)).toHaveLength(1);
  });
});
