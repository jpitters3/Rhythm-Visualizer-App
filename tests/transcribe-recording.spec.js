// @ts-check
// Transcribe → Open a recording (js/features/listen/listen-recording.js): a real D Kurd take
// (tests/fixtures/audio/dkurd-groove.*) onto the t-grid, linked to its player, then to the Studio.
const path = require('path');
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { gotoStudio } = require('./helpers');

const FIXTURE = path.join(__dirname, 'fixtures/audio/dkurd-groove');
const key = require(`${FIXTURE}.json`);
const D_KURD = { D: 'D3', 1: 'A3', 2: 'Bb3', 3: 'C4', 4: 'D4', 5: 'E4', 6: 'F4', 7: 'G4', 8: 'A4', S: 'Slap', '-': '' };

// Chord listen is admin-only until it ships
/** @type {Awaited<ReturnType<typeof createTestUser>>} */
let admin;
test.beforeAll(async () => {
  admin = await createTestUser(true);
  const { error } = await supabaseAdmin.from('profiles').update({ handpan_scale: 'D Kurd' }).eq('user_id', admin.user.id);
  if (error) throw error;
});
test.afterAll(async () => { if (admin) await deleteTestUser(admin.user.id); });
test.describe.configure({ timeout: 90_000 });

/** @param {import('@playwright/test').Page} page */
async function openRecording(page) {
  await gotoStudio(page); // with the tours skipped
  await loginAsTestUser(page, admin);
  await page.goto('/#listen', { waitUntil: 'networkidle' }); // the scale (D Kurd) has arrived
  await page.locator('[data-m="transcribe"]').click();
  await page.locator('.cl-tx-file').setInputFiles(`${FIXTURE}.wav`);
  await expect(page.locator('.cl-tx-phrase .cl-tx-bar')).toHaveCount(8, { timeout: 20000 });
}

/** @param {import('@playwright/test').Page} page */
const playingCell = page => page.locator('.cl-tx-phrase .cl-tx-cell').evaluateAll(cs => cs.findIndex(c => c.classList.contains('playing')));

test('a recording lands on the t-grid bar by bar, slaps included', { tag: '@core' }, async ({ page }) => {
  await openRecording(page);
  const bars = await page.locator('.cl-tx-phrase .cl-tx-cells').evaluateAll(rows =>
    rows.map(r => [...r.querySelectorAll('.cl-tx-cell')].map(c => c.textContent)));
  expect(bars).toEqual(key.bars.map(b => b.split(' ').map(t => D_KURD[t])));
  await expect(page.locator('.cl-tx-summary')).toContainText('60 strikes at 120 BPM');
  await expect(page.locator('.cl-tx-cell.to-check').first()).toHaveAttribute('title', /Check by ear/);
});

test('the player and the t-grid are linked both ways', async ({ page }) => {
  await openRecording(page);
  const player = page.locator('.cl-tx-media audio');
  await expect(player).toBeVisible();

  // A cell moves the player to its strike
  await page.locator('.cl-tx-phrase .cl-tx-cell').nth(16).click(); // bar 3, beat 1
  await expect.poll(() => player.evaluate(a => /** @type {HTMLAudioElement} */ (a).currentTime)).toBeCloseTo(key.strikes[15].time / 1000 - 0.05, 1);
  await expect.poll(() => playingCell(page)).toBe(16);

  // Moving the player (paused) moves the playhead: bar 5, beat 1
  await player.evaluate((a, t) => { /** @type {HTMLAudioElement} */ (a).currentTime = t; }, key.strikes[30].time / 1000);
  await expect.poll(() => playingCell(page)).toBe(32);

  // Playing: the playhead moves on
  await player.evaluate(a => /** @type {HTMLAudioElement} */ (a).play());
  await expect.poll(() => playingCell(page), { timeout: 4000 }).toBeGreaterThan(33);
  await player.evaluate(a => /** @type {HTMLAudioElement} */ (a).pause());
});

test('Send to Studio: 8 bars of 8ths at 120 BPM', async ({ page }) => {
  await openRecording(page);
  await page.locator('.cl-tx-send').click();
  await expect(page).toHaveURL(/#studio/);
  // 8 bars × 8 steps (phones wrap each bar onto two rows)
  await expect(page.locator('#measures .cell')).toHaveCount(64);
  const first = await page.locator('#measures .cell .inner').allTextContents();
  expect(first.slice(0, 8).map(t => t.trim())).toEqual(['D', '1', '3', '4', 'S', '3', '5', 'D']);
});
