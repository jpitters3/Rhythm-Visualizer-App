const { test, expect } = require('./fixtures');
require('dotenv').config();
const { createTestUser, deleteTestUser, loginAsTestUser } = require('./utils/auth-helper');

// Silent Beat (js/features/games/SilentBeatGame.svelte): each round a rhythm
// plays, drops to silence while the beat keeps running, and comes back; the
// last silent measure of each silence is scored against the beat — from the
// mic in handpan mode, or from spacebar/screen taps in device mode.
// Manual mode: one round, every setting chosen. Challenge mode: 3 rounds per
// level with a different rhythm each, and each level rolls a random
// difficulty bump (slower BPM, shorter rhythm, or longer silences).

async function openGame(page) {
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.location.hash = '#games'; });
  await page.waitForSelector('.hg-tile', { timeout: 10000 });
  await page.click('.hg-tile[data-domain="rhythm"]');
  await page.click('.hg-tile[data-game="silent-beat"]');
  await expect(page.locator('.sb-container')).toBeVisible();
  // How to play opens by itself the first time.
  await expect(page.locator('.sb-howto')).toBeVisible();
  await page.click('[data-action="howto-close"]');
  await expect(page.locator('.sb-howto')).toBeHidden();
}

async function confirm(page) {
  await page.click('[data-action="confirm-step"]');
}

// Manual wizard: mode → rhythm → metro → mute → input → tempo → counts → save.
async function walkManualToPlay(page, { rhythm = 'none', silentDelta = 0 } = {}) {
  await page.click('.sb-metro-card[data-setup="manual"]');
  await confirm(page); // → rhythm
  if (rhythm !== 'none') {
    await page.click(`.sb-rhythm-card[data-rhythm="${rhythm}"]`);
  }
  await confirm(page); // → metro
  await confirm(page); // → mute
  await confirm(page); // → input
  await page.click('.sb-metro-card[data-input="device"]');
  await confirm(page); // → tempo
  await confirm(page); // → counts
  for (let i = 0; i < silentDelta; i++) await page.click('[data-action="silent"][data-delta="-1"]');
  await confirm(page); // → save
  await page.click('[data-action="save-prefs"][data-save="no"]');
}

test('Silent Beat: manual wizard walks mode → rhythm → metro → silence → input → tempo → counts → save', async ({ page }) => {
  test.setTimeout(60000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const u = await createTestUser(false);

  try {
    await loginAsTestUser(page, u);
    await openGame(page);

    // Step 1 — mode comes first: manual vs challenge.
    await expect(page.locator('.sb-metro-card[data-setup]')).toHaveCount(2);
    await expect(page.locator('.sb-metro-card[data-setup="manual"]')).toContainText('Manual');
    await expect(page.locator('.sb-metro-card[data-setup="challenge"]')).toContainText('Challenge');
    await page.click('.sb-metro-card[data-setup="manual"]');
    await confirm(page);

    // Step 2 — rhythm: none + the 12 library rhythms as cards.
    await expect(page.locator('.sb-rhythm-card')).toHaveCount(13);
    await expect(page.locator('.sb-rhythm-card[data-rhythm="none"]')).toContainText('None — metronome only');
    await page.click('.sb-rhythm-card[data-rhythm="Tresillo"]');
    await expect(page.locator('.sb-rhythm-card[data-rhythm="Tresillo"]')).toHaveClass(/sb-selected/);
    await expect(page.locator('.sb-rhythm-card[data-rhythm="Tresillo"]')).toHaveClass(/sb-previewing/);
    await confirm(page);

    // Step 3 — metronome: beep or shaker.
    await expect(page.locator('.sb-metro-card')).toHaveCount(2);
    await expect(page.locator('.sb-metro-card[data-sound="Click"]')).toContainText('Beep');
    await page.click('.sb-metro-card[data-sound="Shaker"]');
    await confirm(page);

    // Step 4 — silence: total silence is the default.
    await expect(page.locator('.sb-metro-card[data-mute="true"]')).toHaveClass(/sb-selected/);
    await confirm(page);

    // Step 5 — input: handpan vs device.
    await expect(page.locator('.sb-metro-card[data-input="handpan"]')).toHaveClass(/sb-selected/);
    await page.click('.sb-metro-card[data-input="device"]');
    await expect(page.locator('.sb-metro-card[data-input="device"]')).toHaveClass(/sb-selected/);
    await confirm(page);

    // Step 6 — tempo.
    await expect(page.locator('[data-value="tempo"]')).toHaveText('80');
    await expect(page.locator('[data-action="tap-tempo"]')).toBeVisible();
    await confirm(page);

    // Step 7 — counts: manual is one round, so no rounds stepper.
    await expect(page.locator('[data-value="audible"]')).toHaveText('2');
    await expect(page.locator('[data-value="silent"]')).toHaveText('2');
    await expect(page.locator('[data-value="silences"]')).toHaveText('1');
    await expect(page.locator('[data-value="rounds"]')).toHaveCount(0);
    await confirm(page);

    // Step 8 — save question, then the game starts.
    await page.click('[data-action="save-prefs"][data-save="no"]');
    await expect(page.locator('.sb-play')).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await deleteTestUser(u.user.id);
  }
});

test('Silent Beat: tap tempo, stepper bounds, back navigation, and challenge levels', async ({ page }) => {
  test.setTimeout(90000);
  const u = await createTestUser(false);

  try {
    await page.addInitScript(() => localStorage.setItem('silentBeatBpm', '240'));
    await loginAsTestUser(page, u);
    await openGame(page);

    // Manual mode → tempo step.
    await page.click('.sb-metro-card[data-setup="manual"]');
    for (let i = 0; i < 5; i++) await confirm(page); // rhythm, metro, mute, input → tempo
    await expect(page.locator('[data-value="tempo"]')).toHaveText('240');
    await expect(page.locator('[data-action="tempo"][data-delta="1"]')).toBeDisabled();
    await page.click('[data-action="tempo"][data-delta="-1"]');
    await expect(page.locator('[data-value="tempo"]')).toHaveText('239');
    await page.click('[data-action="tempo"][data-delta="1"]');
    await expect(page.locator('[data-value="tempo"]')).toHaveText('240');

    // Tap tempo: 4 taps roughly 300ms apart ≈ 200 BPM.
    const tapBtn = page.locator('[data-action="tap-tempo"]');
    for (let i = 0; i < 4; i++) {
      await tapBtn.click();
      await page.waitForTimeout(300);
    }
    const tapped = Number(await page.locator('[data-value="tempo"]').textContent());
    expect(tapped).toBeGreaterThan(150);
    expect(tapped).toBeLessThan(241);

    // Back goes to the previous step, not the start.
    await page.click('[data-action="step-back"]');
    await expect(page.locator('[data-action="pick-input"]')).toHaveCount(2);
    await confirm(page); // forward again → tempo

    // Walk back to the first step and switch to challenge.
    await page.click('[data-action="step-back"]'); // → input
    await page.click('[data-action="step-back"]'); // → mute
    await page.click('[data-action="step-back"]'); // → metro
    await page.click('[data-action="step-back"]'); // → rhythm
    await page.click('[data-action="step-back"]'); // → mode
    await page.click('.sb-metro-card[data-setup="challenge"]');
    await confirm(page); // → style
    await page.click('[data-action="pick-style"][data-style="silence"]');
    await confirm(page); // → metro

    // Challenge: metro → input → level picker (no tempo/counts steps).
    await confirm(page); // metro → input
    await confirm(page); // input → level
    await expect(page.locator('[data-value="tempo"]')).toHaveCount(0);
    const levelCards = page.locator('.sb-level-card');
    await expect(levelCards).toHaveCount(12);
    // Level 1 is the fixed spec: BPM range 90–140, 1 silence per round.
    await expect(page.locator('.sb-level-card[data-level="1"] .sb-level-spec')).toHaveText('90–140 BPM · 1 silence per round');
    // Stats live behind a toggle on each card, not inline.
    await expect(page.locator('[data-action="level-stats"]')).toHaveCount(12);
    await page.click('[data-action="level-stats"][data-level="1"]');
    await expect(page.locator('[data-role="level-stats"]')).toContainText('Not played yet');
    await page.click('[data-action="level-stats"][data-level="1"]'); // collapse
    await page.click('.sb-level-card[data-level="3"]');
    await expect(page.locator('.sb-level-card[data-level="3"]')).toHaveClass(/sb-selected/);
    await confirm(page); // → save

    // Save & play persists the setup; the run is a 3-round level.
    await page.click('[data-action="save-prefs"][data-save="yes"]');
    await expect(page.locator('.sb-play')).toBeVisible();
    await expect(page.locator('[data-role="sub"]')).toContainText('Level 3');
    await expect(page.locator('[data-role="sub"]')).toContainText('Round 1 of 3');
    const stored = await page.evaluate(() => ({
      challenge: localStorage.getItem('silentBeatChallenge'),
      mode: localStorage.getItem('silentBeatInputMode'),
    }));
    expect(stored.challenge).toBe('true');
    expect(stored.mode).toBe('"handpan"');

    // Stopped game: Back to setup returns to the level picker, not the start.
    await page.click('[data-action="stop"]');
    await expect(page.locator('[data-role="phase"]')).toContainText('Stopped');
    await page.click('[data-action="stop"]');
    await expect(page.locator('[data-action="pick-level"]')).toHaveCount(12);
  } finally {
    await deleteTestUser(u.user.id);
  }
});

test('Silent Beat: device taps are scored and plotted on the drift timeline', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const u = await createTestUser(false);

  try {
    await loginAsTestUser(page, u);
    await openGame(page);
    await walkManualToPlay(page, { silentDelta: 1 }); // 80 BPM, one silent measure, device mode

    await expect(page.locator('[data-role="phase"]')).toContainText('Silent', { timeout: 20000 });
    await expect(page.locator('[data-role="tap-hint"]')).toContainText('SPACE');
    // Tap on the beat (750ms at 80 BPM) through the silence. Headless audio
    // jank makes any single tap's direction unreliable, but on-beat taps
    // must be recorded and at least one scored.
    for (let i = 0; i < 7; i++) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(750);
    }

    await expect(page.locator('.sb-summary')).toBeVisible({ timeout: 30000 });
    await expect(page.locator('[data-role="summary-chips"] .sb-chip').first()).toHaveClass(/sb-chip-done/);
    // The drift timeline plots each tap against the pulse ticks.
    await expect(page.locator('[data-role="drift"]')).toBeVisible();
    await expect(page.locator('.sb-drift-dot').first()).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await deleteTestUser(u.user.id);
  }
});

test('Silent Beat: two-measure rhythms keep silences (and audibles) in pairs', async ({ page }) => {
  test.setTimeout(60000);
  const u = await createTestUser(false);

  try {
    await loginAsTestUser(page, u);
    await openGame(page);

    await page.click('.sb-metro-card[data-setup="manual"]');
    await confirm(page); // → rhythm
    // Son clave is a two-measure rhythm.
    await page.click('.sb-rhythm-card[data-rhythm="Son clave"]');
    await confirm(page); // → metro
    await confirm(page); // → mute
    await confirm(page); // → input
    await page.click('.sb-metro-card[data-input="device"]');
    await confirm(page); // → tempo
    await confirm(page); // → counts
    // Stepper moves two measures at a time, floor of 2.
    await expect(page.locator('[data-value="silent"]')).toHaveText('2');
    await page.click('[data-action="silent"][data-delta="1"]');
    await expect(page.locator('[data-value="silent"]')).toHaveText('4');
    await page.click('[data-action="silent"][data-delta="-1"]');
    await expect(page.locator('[data-value="silent"]')).toHaveText('2');
    await expect(page.locator('[data-action="silent"][data-delta="-1"]')).toBeDisabled();
    // Audible is also pair-locked: floor of 2, already disabled there.
    await expect(page.locator('[data-value="audible"]')).toHaveText('2');
    await expect(page.locator('[data-action="audible"][data-delta="-1"]')).toBeDisabled();
    // Switching to a one-measure rhythm restores single-measure stepping.
    await page.click('[data-action="step-back"]'); // → tempo
    await page.click('[data-action="step-back"]'); // → input
    await page.click('[data-action="step-back"]'); // → mute
    await page.click('[data-action="step-back"]'); // → metro
    await page.click('[data-action="step-back"]'); // → rhythm
    await page.click('.sb-rhythm-card[data-rhythm="Tresillo"]');
    await confirm(page); // → metro
    await confirm(page); // → mute
    await confirm(page); // → input
    await page.click('.sb-metro-card[data-input="device"]');
    await confirm(page); // → tempo
    await confirm(page); // → counts
    await page.click('[data-action="silent"][data-delta="-1"]');
    await expect(page.locator('[data-value="silent"]')).toHaveText('1');
  } finally {
    await deleteTestUser(u.user.id);
  }
});

test('Silent Beat: re-entry is a challenge style — levels advance, run is marked', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const u = await createTestUser(false);

  try {
    await loginAsTestUser(page, u);
    await openGame(page);

    // Challenge → style step offers whole-silence vs re-entry judging.
    await page.click('.sb-metro-card[data-setup="challenge"]');
    await confirm(page); // → style
    await expect(page.locator('[data-action="pick-style"]')).toHaveCount(2);
    await page.click('[data-action="pick-style"][data-style="reentry"]');
    await expect(page.locator('[data-action="pick-style"][data-style="reentry"]')).toHaveClass(/sb-selected/);
    // From there the challenge flow sets everything up: metro → input → level.
    await confirm(page); // → metro
    await confirm(page); // → input
    await page.click('.sb-metro-card[data-input="device"]');
    await confirm(page); // → level
    await page.click('.sb-level-card[data-level="1"]');
    await confirm(page); // → save
    await page.click('[data-action="save-prefs"][data-save="yes"]');

    await expect(page.locator('.sb-play')).toBeVisible();
    await expect(page.locator('[data-role="sub"]')).toContainText('Level 1');
    await expect(page.locator('[data-role="sub"]')).toContainText('🎯');
    // No live dots in re-entry mode — the reveal is the result.
    await expect(page.locator('[data-role="drift-live"]')).toHaveCount(0);
    await expect(page.locator('[data-role="phase"]')).toContainText('Listen', { timeout: 10000 });

    const stored = await page.evaluate(() => localStorage.getItem('silentBeatReentry'));
    expect(stored).toBe('true');

    // Play round 1 through: tap along and keep tapping across the comeback.
    // At Level 1 (100 BPM) the re-entry zone is ±300ms around the beat where
    // the sound returns; a dense tap stream around 'Sound back!' must produce
    // a judged tap — the re-entry wall timestamp must actually be recorded.
    await expect(page.locator('[data-role="phase"]')).toContainText('Silent', { timeout: 30000 });
    for (let i = 0; i < 24; i++) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(250);
      if (await page.locator('[data-role="phase"]').textContent().then(t => t?.includes('Sound back'))) break;
    }
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(200);
    }
    // Round 1 ends ~5s after the comeback; its chip must show a judged tap.
    await expect(page.locator('[data-role="countdown"]')).toBeVisible({ timeout: 30000 });
    await expect(page.locator('[data-role="round-chips"] .sb-chip').first()).toHaveClass(/sb-chip-done/);
    await expect(page.locator('[data-role="round-chips"] .sb-chip').first()).not.toContainText('no tap heard');

    expect(errors).toEqual([]);
  } finally {
    await deleteTestUser(u.user.id);
  }
});

test('Silent Beat: round and level countdowns, 1 replay per level, and saved score history', async ({ page }) => {
  test.setTimeout(360000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const u = await createTestUser(false);

  // Tap through each silence so every round scores.
  async function playRoundWithTaps() {
    await expect(page.locator('[data-role="phase"]')).toContainText('Silent', { timeout: 45000 });
    for (let i = 0; i < 18; i++) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(300);
    }
  }

  try {
    await loginAsTestUser(page, u);
    await openGame(page);

    await page.click('.sb-metro-card[data-setup="challenge"]');
    await confirm(page); // → style
    await page.click('[data-action="pick-style"][data-style="silence"]');
    await confirm(page); // → metro
    await confirm(page); // → input
    await page.click('.sb-metro-card[data-input="device"]');
    await confirm(page); // → level
    await page.click('.sb-level-card[data-level="1"]');
    await confirm(page); // → save
    await page.click('[data-action="save-prefs"][data-save="no"]');

    await expect(page.locator('.sb-play')).toBeVisible();

    // Round 1, then spend the level's single replay on it.
    await playRoundWithTaps();
    await expect(page.locator('[data-role="countdown"]')).toBeVisible({ timeout: 30000 });
    await page.click('[data-action="replay-round"]');
    await expect(page.locator('[data-role="sub"]')).toContainText('Round 1 of 3');

    // When the replayed round ends, replay is spent: visible but disabled.
    await playRoundWithTaps();
    await expect(page.locator('[data-role="countdown"]')).toBeVisible({ timeout: 30000 });
    await expect(page.locator('[data-action="replay-round"]').first()).toBeDisabled();
    await page.click('[data-action="skip-countdown"]');
    await expect(page.locator('[data-role="sub"]')).toContainText('Round 2 of 3');

    // Rounds 2 and 3, skipping the countdowns.
    await playRoundWithTaps();
    await expect(page.locator('[data-role="countdown"]')).toBeVisible({ timeout: 30000 });
    await page.click('[data-action="skip-countdown"]');
    await expect(page.locator('[data-role="sub"]')).toContainText('Round 3 of 3');
    await playRoundWithTaps();
    await expect(page.locator('.sb-summary')).toBeVisible({ timeout: 45000 });
    await expect(page.locator('[data-role="summary-line"]')).toContainText('Level 1 complete');

    // The level score was saved: the stats panel shows the trend and the
    // per-round history (BPM + drift for each round).
    await page.click('[data-action="cancel-countdown"]');
    await page.click('[data-action="change-settings"]'); // Back to levels
    await page.click('[data-action="level-stats"][data-level="1"]');
    const stats = page.locator('[data-role="level-stats"]');
    await expect(stats).toContainText('Played');
    await expect(stats).toContainText('BPM');
    await expect(stats).toContainText('R1');

    expect(errors).toEqual([]);
  } finally {
    await deleteTestUser(u.user.id);
  }
});

test('Silent Beat: manual device-mode run goes listen → silent → sound back → summary', async ({ page }) => {
  test.setTimeout(90000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const u = await createTestUser(false);

  try {
    // Fastest run: metronome only, 240 BPM, 1 audible + 1 silent measure,
    // 1 silence → (4 + 8 + 8 + 8) beats × 0.25s ≈ 7s.
    await page.addInitScript(() => localStorage.setItem('silentBeatBpm', '240'));
    await loginAsTestUser(page, u);
    await openGame(page);

    await walkManualToPlay(page);

    await expect(page.locator('.sb-play')).toBeVisible();
    await expect(page.locator('[data-role="tap-hint"]')).toContainText('SPACE');
    // Live measure map: 2 sound + 2 silent + 1 re-entry = 5 measures, with
    // the current measure tracked in real time.
    await expect(page.locator('[data-role="measures"] .sb-measure')).toHaveCount(5);
    await expect(page.locator('[data-role="measures"] .sb-m-sound')).toHaveCount(3);
    await expect(page.locator('[data-role="measures"] .sb-m-silence')).toHaveCount(2);
    await expect(page.locator('.sb-measure-label')).toHaveText('Measure 1 of 5');
    await expect(page.locator('[data-role="phase"]')).toContainText('Listen', { timeout: 10000 });
    await expect(page.locator('[data-role="phase"]')).toContainText('Silent', { timeout: 10000 });
    await expect(page.locator('.sb-measure-label')).toContainText('Measure 3 of 5');
    await expect(page.locator('.sb-stage')).toHaveClass(/sb-stage-silent/, { timeout: 10000 });
    await expect(page.locator('[data-role="phase"]')).toContainText('Sound back', { timeout: 10000 });
    // No taps in CI: the round scores "no strikes heard".
    await expect(page.locator('.sb-summary')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[data-role="summary-line"]')).toContainText('No strikes');
    await expect(page.locator('[data-role="summary-chips"] .sb-chip')).toHaveCount(1);

    // Change settings returns to the counts step.
    await page.click('[data-action="change-settings"]');
    await expect(page.locator('[data-value="silences"]')).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await deleteTestUser(u.user.id);
  }
});
