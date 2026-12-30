const { test, expect } = require('./fixtures');
require('dotenv').config();
const { createTestUser, deleteTestUser, loginAsTestUser } = require('./utils/auth-helper');
// Silent Beat in handpan mode. Chromium's fake mic plays a D3 struck every
// 1.5 s, looped (tests/utils/synth-audio.js).
const { recording, fakeMic } = require('./utils/synth-audio');

test.use({ launchOptions: fakeMic(recording('strikes'), { loop: true }) });
test.beforeEach(({ browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can play a file as the mic');
});

/** @type {Awaited<ReturnType<typeof createTestUser>>} */
let u;
test.beforeEach(async ({ page }) => {
  u = await createTestUser(false);
  await page.addInitScript(() => localStorage.setItem('silentBeatHowToSeen', 'true'));
  await loginAsTestUser(page, u);
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.location.hash = '#games'; });
  await page.click('.hg-tile[data-domain="rhythm"]');
  await page.click('.hg-tile[data-game="silent-beat"]');
  await expect(page.locator('.sb-container')).toBeVisible();
});
test.afterEach(async () => { if (u) await deleteTestUser(u.user.id); });

async function confirmSteps(page, count) {
  for (let i = 0; i < count; i++) await page.click('[data-action="confirm-step"]');
}

async function startManual(page) {
  await page.click('[data-setup="manual"]');
  await confirmSteps(page, 7); // rhythm, metro, mute, input (handpan), tempo, counts, save
  await page.click('[data-action="save-prefs"][data-save="no"]');
}

test('Silent Beat: handpan strikes are heard, once each, and leave the Studio grid alone', async ({ page }) => {
  test.setTimeout(90000);
  const gridCells = () => page.evaluate(() => [...document.querySelectorAll('#measures .cell')].map(c => c.className + c.textContent));
  const before = await gridCells();
  await startManual(page); // 80 BPM, two silent 8-beat measures = 12 s

  await expect(page.locator('.sb-summary')).toBeVisible({ timeout: 50000 });
  await expect(page.locator('[data-role="summary-chips"] .sb-chip').first()).toHaveClass(/sb-chip-done/);
  // 12 s (plus half a beat) of a strike every 1.5 s: 8 or 9, never doubled.
  const dots = await page.locator('.sb-drift-dot').count();
  expect(dots).toBeGreaterThanOrEqual(8);
  expect(dots).toBeLessThanOrEqual(9);
  expect(await gridCells()).toEqual(before);
});

test('Silent Beat: leaving while the mic prompt is up closes the mic once it is granted', async ({ page }) => {
  await page.evaluate(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      document.body.dataset.micPrompt = 'open';
      await new Promise(resolve => document.addEventListener('grant-mic', resolve, { once: true }));
      const stream = await real(constraints);
      // The app wraps stop() on the track, so look once it has had its turn.
      setTimeout(() => { document.body.dataset.micPrompt = stream.getAudioTracks()[0].readyState; }, 500);
      return stream;
    };
  });
  await startManual(page);
  await expect(page.locator('body')).toHaveAttribute('data-mic-prompt', 'open');
  await page.click('.sb-topbar .hg-back');
  await page.evaluate(() => document.dispatchEvent(new Event('grant-mic')));
  await expect(page.locator('body')).toHaveAttribute('data-mic-prompt', 'ended');
});

test('Silent Beat: each judging style saves and shows its own scores', async ({ page }) => {
  test.setTimeout(120000);
  const rows = [];
  await page.route('**/rest/v1/silent_beat_scores*', async (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      rows.push({ ...req.postDataJSON(), created_at: new Date().toISOString() });
      return route.fulfill({ status: 201, body: '' });
    }
    const style = new URL(req.url()).searchParams.get('style')?.replace('eq.', '');
    return route.fulfill({ json: rows.filter(r => r.style === style) });
  });
  const levelBest = page.locator('.sb-level-card[data-level="1"] .sb-level-best');

  await page.click('[data-setup="challenge"]');
  await confirmSteps(page, 5); // style (whole silence), metro, input (handpan), level 1, save
  await page.click('[data-action="save-prefs"][data-save="no"]');
  for (let i = 0; i < 2; i++) await page.click('[data-action="skip-countdown"]', { timeout: 30000 });
  await expect(page.locator('.sb-summary')).toBeVisible({ timeout: 30000 });
  await expect.poll(() => rows.length).toBe(1);
  expect(rows[0]).toMatchObject({ level: 1, style: 'silence' });

  await page.click('[data-action="cancel-countdown"]');
  await page.click('[data-action="change-settings"]');
  await expect(levelBest).toBeVisible();

  for (let i = 0; i < 3; i++) await page.click('[data-action="step-back"]'); // → style
  await page.click('[data-style="reentry"]');
  await confirmSteps(page, 3); // → level
  await expect(page.locator('.sb-level-card[data-level="1"]')).toBeVisible();
  await expect(levelBest).toHaveCount(0);
});
