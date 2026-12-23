// @ts-check
// Transcribe → Open recording (js/features/listen/listen-recording.js): a real D Kurd take
// (tests/fixtures/audio/dkurd-groove.*) onto the t-grid, linked to its player, then to the Studio.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { SOURCE_MODULES_ONLY, appModuleUrl, gotoStudio } = require('./helpers');

const FIXTURE = path.join(__dirname, 'fixtures/audio/dkurd-groove');
const key = require(`${FIXTURE}.json`);

// Chord listen is admin-only until it ships
/** @type {Awaited<ReturnType<typeof createTestUser>>} */
let admin;
test.beforeAll(async () => {
  admin = await createTestUser(true);
  const { error } = await supabaseAdmin.from('profiles').update({ handpan_scale: 'D Kurd' }).eq('user_id', admin.user.id);
  if (error) throw error;
});
test.afterAll(async () => { if (admin) await deleteTestUser(admin.user.id); });

// The admin's saved clips, files and rows: each session test starts with none
async function removeClips() {
  const { data: clips } = await supabaseAdmin.from('clips').select('id, audio_url').eq('user_id', admin.user.id);
  if (!clips?.length) return;
  await supabaseAdmin.storage.from('user-clips').remove(clips.map(c => /** @type {string} */ (c.audio_url)));
  await supabaseAdmin.from('clips').delete().in('id', clips.map(c => c.id));
}
test.describe.configure({ timeout: 90_000 });

/** @param {import('@playwright/test').Page} page */
const bars = page => page.locator('.cl-tx-phrase .cl-tx-bar:not(.cl-tx-count-row)');
/** @param {import('@playwright/test').Page} page */
const cells = page => page.locator('.cl-tx-phrase .cl-tx-cell');
/** @param {import('@playwright/test').Page} page */
const playingCell = page => cells(page).evaluateAll(cs => cs.findIndex(c => c.classList.contains('playing')));
/** @param {import('@playwright/test').Page} page */
const barTexts = page => bars(page).evaluateAll(rows => rows.map(r => [...r.querySelectorAll('.cl-tx-cell')].map(c => c.textContent).join(' ')));

// The detected settings start folded away
/** @param {import('@playwright/test').Page} page */
async function openSettings(page) {
  const btn = page.locator('.cl-tx-opts-btn');
  if (await btn.getAttribute('aria-expanded') !== 'true') await btn.click();
  await expect(page.locator('.cl-tx-options')).toBeVisible();
}

/** @param {import('@playwright/test').Page} page */
async function openRecording(page) {
  await gotoStudio(page); // with the tours skipped
  await loginAsTestUser(page, admin);
  await page.goto('/#listen', { waitUntil: 'networkidle' }); // the scale (D Kurd) has arrived
  await page.locator('[data-m="transcribe"]').click();
  await page.locator('.cl-tx-file').setInputFiles(`${FIXTURE}.wav`);
  await expect(bars(page)).toHaveCount(8, { timeout: 20000 });
}

test('a recording lands on the t-grid bar by bar, slaps included; the mic stays off', { tag: '@core' }, async ({ page }) => {
  await openRecording(page);
  expect(await barTexts(page)).toEqual(key.bars.map(b => b.replace(/-/g, '–')));
  await expect(page.locator('.cl-tx-title')).toHaveText('8 bars · 120 BPM');
  await expect(page.locator('.cl-tx-stats')).toContainText('60 strikes');
  await expect(page.locator('.cl-tx-stats')).toContainText('3 to review');
  await expect(page.locator('.cl-tx-stats')).toContainText('Estimated tempo');
  await expect(page.locator('.cl-tx-cell.to-check')).toHaveCount(3);
  await expect(page.locator('.cl-tx-cell.to-check').first()).toHaveAttribute('title', /Check by ear/);
  await expect(page.locator('.cl-tx-cell.is-ding').first()).toHaveText('D');
  await expect(page.locator('.cl-stage')).toBeHidden(); // no chord stage here
  await expect(page.locator('.cl-view')).not.toHaveAttribute('data-mode', 'capture'); // the mic never opened
});

test('a quiet recording (an iPhone in call mode, 30 dB down) is brought up and transcribed the same', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'Mobile Safari', 'only iPhones are brought up; other devices are left as they were');
  const wav = fs.readFileSync(`${FIXTURE}.wav`);
  const data = wav.indexOf('data') + 8;
  for (let i = data; i + 1 < wav.length; i += 2) wav.writeInt16LE(Math.round(wav.readInt16LE(i) * 10 ** (-30 / 20)), i);
  const quiet = testInfo.outputPath('dkurd-groove-quiet.wav');
  fs.writeFileSync(quiet, wav);

  await gotoStudio(page);
  await loginAsTestUser(page, admin);
  await page.goto('/#listen', { waitUntil: 'networkidle' });
  await page.locator('[data-m="transcribe"]').click();
  await page.locator('.cl-tx-file').setInputFiles(quiet);
  await expect(bars(page)).toHaveCount(8, { timeout: 20000 });
  expect(await barTexts(page)).toEqual(key.bars.map(b => b.replace(/-/g, '–')));
});

test('a recording with no notes leaves the open one as it was, and its options still work', async ({ page }, testInfo) => {
  const wav = fs.readFileSync(`${FIXTURE}.wav`);
  wav.fill(0, wav.indexOf('data') + 8);
  const silent = testInfo.outputPath('silent.wav');
  fs.writeFileSync(silent, wav);
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  await openRecording(page);
  await page.locator('.cl-tx-file').setInputFiles(silent);
  await expect(page.locator('.cl-voice-reply')).toHaveText('No notes found in this recording.', { timeout: 20000 });
  expect(await barTexts(page)).toEqual(key.bars.map(b => b.replace(/-/g, '–')));
  await expect(page.locator('.cl-tx-file-name')).toHaveText('dkurd-groove.wav');

  // Record audio sets the tempo like this when a take ends; it once refitted the empty file and threw
  await openSettings(page);
  await page.locator('.cl-tx-opt-bpm').fill('100');
  await page.locator('.cl-tx-opt-bpm').dispatchEvent('change');
  await expect(page.locator('.cl-tx-title')).toContainText('100 BPM');
  expect(errors.filter(e => !e.includes('access control checks'))).toEqual([]); // WebKit's cancelled sample loads aren't errors
});

test('one player, linked to the t-grid both ways', async ({ page }) => {
  await openRecording(page);
  const player = page.locator('.cl-tx-media audio');
  const paused = () => player.evaluate(a => /** @type {HTMLAudioElement} */ (a).paused);
  // The app's own controls, not the browser's
  await expect(page.locator('.cl-tx-player')).toBeVisible();
  await expect(player).toBeHidden();
  await expect(page.locator('.cl-tx-pl-dur')).toHaveText('0:16');
  await page.locator('.cl-tx-pl-play').click();
  await expect.poll(paused).toBe(false);
  await expect(page.locator('.cl-tx-pl-play')).toHaveClass(/playing/);
  await page.locator('.cl-tx-pl-play').click();
  await expect.poll(paused).toBe(true);

  // Space plays and pauses it (not the Studio's grid)
  await page.locator('.cl-tx-title').click(); // no button focused
  await page.keyboard.press('Space');
  await expect.poll(paused).toBe(false);
  await page.keyboard.press('Space');
  await expect.poll(paused).toBe(true);
  expect(await page.evaluate(async () => (await import(`${location.origin}/js/engine/grid-context.js`)).gridA.playing)).toBeFalsy();

  // The scrub bar: half way is 0:08
  await page.locator('.cl-tx-pl-seek').fill('500');
  await expect(page.locator('.cl-tx-pl-time')).toHaveText('0:08');

  // The recording downloads as it was opened
  await expect(page.locator('.cl-tx-download')).toHaveAttribute('download', 'dkurd-groove.wav');
  await expect(page.locator('.cl-tx-download')).toHaveAttribute('href', /^blob:/);

  // A click on a cell plays the recording from its strike
  await cells(page).nth(16).click(); // bar 3, beat 1
  await expect.poll(() => player.evaluate(a => !/** @type {HTMLAudioElement} */ (a).paused)).toBe(true);
  await expect.poll(() => playingCell(page)).toBeGreaterThanOrEqual(16);
  await player.evaluate(a => /** @type {HTMLAudioElement} */ (a).pause());

  // Scrubbing (paused) moves the playhead: bar 5, beat 1
  await player.evaluate((a, t) => { /** @type {HTMLAudioElement} */ (a).currentTime = t; }, key.strikes[30].time / 1000);
  await expect.poll(() => playingCell(page)).toBe(32);

  // Playing: the playhead moves on
  await player.evaluate(a => /** @type {HTMLAudioElement} */ (a).play());
  await expect.poll(() => playingCell(page), { timeout: 4000 }).toBeGreaterThan(33);
  await player.evaluate(a => /** @type {HTMLAudioElement} */ (a).pause());
});

test('the Studio pan beside the grid, lit as it plays; the recording or the handpan heard', async ({ page }) => {
  await openRecording(page);
  const pan = page.locator('#view-listen .cl-tx-pan #handpanWrap');
  await expect(pan).toBeVisible();
  const player = page.locator('.cl-tx-media audio');
  const muted = () => player.evaluate(a => /** @type {HTMLAudioElement} */ (a).muted);

  // The handpan's sound: the recording is muted while it plays, and the notes light up
  await page.locator('[data-sound="handpan"]').click();
  await cells(page).nth(2).click(); // note 3
  await expect(pan.locator('.hp-dot[data-note="3"].active')).toHaveCount(1);
  await expect.poll(muted).toBe(true);
  await player.evaluate(a => /** @type {HTMLAudioElement} */ (a).pause());

  // The recording's sound, remembered
  await page.locator('[data-sound="recording"]').click();
  await cells(page).nth(1).click(); // note 1
  await expect(pan.locator('.hp-dot[data-note="1"].active')).toHaveCount(1);
  await expect.poll(muted).toBe(false);
  await player.evaluate(a => /** @type {HTMLAudioElement} */ (a).pause());
  expect(await page.evaluate(() => localStorage.getItem('gp_txSound'))).toBe('recording');

  // Back in the Studio, the pan is too
  await page.goto('/#studio');
  await expect(page.locator('#view-listen #handpanWrap')).toHaveCount(0);
  await expect(page.locator('#handpanWrap')).toBeVisible();
});

test('Record audio and Record live: one at a time, one set of settings, one Start', async ({ page, browserName }) => {
  const fakeMic = browserName === 'chromium'; // WebKit has no fake mic here
  await gotoStudio(page);
  await loginAsTestUser(page, admin);
  await page.goto('/#listen', { waitUntil: 'networkidle' });
  await page.locator('[data-m="transcribe"]').click();
  const audio = page.locator('[data-take="audio"]');
  const live = page.locator('[data-take="live"]');
  const go = page.locator('.cl-tx-go');
  await expect(page.locator('.cl-tx-take')).toBeHidden();

  await audio.click();
  await expect(page.locator('.cl-tx-take')).toBeVisible();
  await expect(audio).toHaveAttribute('aria-pressed', 'true');
  await expect(go).toHaveCount(1);
  await expect(go).toHaveText('Start recording');
  await page.locator('.cl-tx-bpm-input').fill('100');
  await page.locator('.cl-tx-bpm-input').dispatchEvent('change');
  await page.locator('.cl-tx-click').click(); // Count-in off
  await expect(page.locator('.cl-tx-click')).toHaveAttribute('aria-pressed', 'false');

  // Live: the same settings, the same (one) Start
  await live.click();
  await expect(live).toHaveAttribute('aria-pressed', 'true');
  await expect(audio).toHaveAttribute('aria-pressed', 'false');
  await expect(go).toHaveText('Start');
  await expect(page.locator('.cl-tx-bpm-input')).toHaveValue('100');
  await expect(page.locator('.cl-tx-click')).toHaveAttribute('aria-pressed', 'false');
  if (fakeMic) await expect(page.locator('.cl-view')).toHaveAttribute('data-mode', 'transcribe'); // Record live listens

  // Back to audio: the mic is off until Start; the chosen one again closes it
  await audio.click();
  await expect(page.locator('.cl-view')).toHaveAttribute('data-mode', 'idle');
  await audio.click();
  await expect(page.locator('.cl-tx-take')).toBeHidden();
});

test('the options: tempo, first strike, grid', async ({ page }) => {
  await openRecording(page);
  await openSettings(page);
  // A typed tempo is kept
  await page.locator('.cl-tx-opt-bpm').fill('100');
  await page.locator('.cl-tx-opt-bpm').dispatchEvent('change');
  await expect(page.locator('.cl-tx-title')).toContainText('100 BPM');
  await expect(page.locator('.cl-tx-stats')).toContainText('Your tempo');
  await page.locator('.cl-tx-opt-bpm').fill('');
  await page.locator('.cl-tx-opt-bpm').dispatchEvent('change');
  await expect(page.locator('.cl-tx-title')).toHaveText('8 bars · 120 BPM');

  // The first strike on the bar's last 8th (a pickup): bar 1 is that one note
  await page.locator('.cl-tx-opt-first').selectOption('7');
  await expect(bars(page).first().locator('.cl-tx-cell')).toHaveText(['–', '–', '–', '–', '–', '–', '–', 'D']);
  await page.locator('.cl-tx-opt-first').selectOption('0');
  await expect.poll(async () => (await barTexts(page))[0]).toBe(key.bars[0]);

  // 16ths: twice the steps per bar
  await page.locator('.cl-tx-opt-grid').selectOption('4');
  await expect(bars(page).first().locator('.cl-tx-cell')).toHaveCount(16);
});

test('a session saved and opened again: the audio, the options and the edited notes as left', async ({ page }) => {
  await removeClips();
  await openRecording(page);
  // A pickup and an edit, so the reopened grid can't just be detected again
  await openSettings(page);
  await page.locator('.cl-tx-opt-first').selectOption('7');
  await page.locator('.cl-tx-edit-toggle').click();
  await cells(page).nth(9).click();
  await page.locator('[data-ed="delete"]').click();
  await page.locator('.cl-tx-edit-toggle').click();
  const edited = await barTexts(page);
  const title = await page.locator('.cl-tx-title').textContent();

  const save = page.locator('.cl-tx-save');
  await expect(save).toHaveText('Save session');
  await save.click();
  await expect(save).toHaveText('✓ Saved', { timeout: 20000 });
  await expect(save).toBeDisabled();

  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('[data-m="transcribe"]').click();
  await page.locator('.cl-tx-sessions-btn').click();
  const row = page.locator('.cl-tx-session');
  await expect(row).toHaveCount(1);
  await expect(row.locator('.cl-tx-session-name')).toHaveText('dkurd-groove');
  await row.click();
  await expect(bars(page).first()).toBeVisible({ timeout: 20000 });
  expect(await barTexts(page)).toEqual(edited);
  await expect(page.locator('.cl-tx-title')).toHaveText(/** @type {string} */ (title));
  await expect(page.locator('.cl-tx-opt-first')).toHaveValue('7');
  await expect(page.locator('.cl-tx-file-name')).toHaveText(/^dkurd-groove/);
  await expect(page.locator('.cl-tx-player')).toBeVisible();
  await expect(save).toHaveText('✓ Saved');

  // A change makes it unsaved; saving again updates the same clip
  await page.locator('.cl-tx-opt-first').selectOption('0');
  await expect(save).toHaveText('Save session');
  await save.click();
  await expect(save).toHaveText('✓ Saved', { timeout: 20000 });
  const { data: clips } = await supabaseAdmin.from('clips').select('audio_url').eq('user_id', admin.user.id);
  expect(clips).toHaveLength(1);
  await removeClips();
});

test('Edit mode, cell shape and note names', async ({ page }) => {
  await openRecording(page);
  await expect(page.locator('.cl-tx-edit')).toBeHidden();
  await page.locator('.cl-tx-edit-toggle').click();
  await expect(page.locator('.cl-tx-edit')).toBeVisible();
  await cells(page).nth(3).click();
  await expect(cells(page).nth(3)).toHaveClass(/selected/);
  await page.locator('.cl-tx-edit-toggle').click();
  await expect(page.locator('.cl-tx-cell.selected')).toHaveCount(0);

  await page.locator('[data-shape="round"]').click();
  await expect(page.locator('.cl-tx-phrase')).toHaveClass(/round/);
  await page.locator('[data-shape="rect"]').click();
  await expect(page.locator('.cl-tx-phrase')).not.toHaveClass(/round/);

  await page.locator('[data-labels="Pitches"]').click();
  await expect(cells(page).first()).toHaveText('D3');
  await page.locator('[data-labels="Numbers"]').click();
  await expect(cells(page).first()).toHaveText('D');
});

test('writing over a cell: keys, pan taps, a double-tapped chord cell, and notes heard', async ({ page }) => {
  await openRecording(page);
  await page.locator('.cl-tx-edit-toggle').click();
  await expect(page.locator('.cl-tx-mic')).toBeVisible();
  // As if the mic heard a note (listen-play.js's onNote, which the engine calls)
  /** @param {string} label */
  const hear = label => page.evaluate(async (l) => {
    const play = await import(`${location.origin}/js/features/listen/listen-play.js`); // the app's own instance
    play.onNote(l, performance.now());
  }, label);

  // A heard note overwrites the selected cell (and clears its check-by-ear dot)
  await cells(page).nth(6).click(); // 5, marked to check
  await expect(cells(page).nth(6)).toHaveClass(/to-check/);
  await hear('8');
  await expect(cells(page).nth(6)).toHaveText('8');
  await expect(cells(page).nth(6)).not.toHaveClass(/to-check/);
  await expect(cells(page).nth(6)).toHaveClass(/selected/); // the Studio's Auto-advance is off

  // Keys: D, S, T and the pan's note numbers
  await cells(page).nth(3).click();
  await page.keyboard.press('7');
  await expect(cells(page).nth(3)).toHaveText('7');
  await page.keyboard.press('d');
  await expect(cells(page).nth(3)).toHaveText('D');

  // A tap on the pan
  const pan = page.locator('#view-listen #handpanWrap');
  await cells(page).nth(1).click();
  await pan.locator('.hp-dot[data-note="6"]').click();
  await expect(cells(page).nth(1)).toHaveText('6');

  // Double-tapped: a chord cell, the notes add up
  await cells(page).nth(2).dblclick();
  await expect(page.locator('.cl-tx-sel')).toHaveText('Chord: up to 4 notes');
  await expect(cells(page).nth(2)).toHaveClass(/chord-entry/);
  await pan.locator('.hp-dot[data-note="1"]').click();
  await pan.locator('.hp-dot[data-note="5"]').click();
  await expect(cells(page).nth(2)).toHaveText('1/5');
  await page.keyboard.press('Escape');
  await expect(page.locator('.cl-tx-cell.chord-entry')).toHaveCount(0);

  // Undo takes back one note at a time
  await page.locator('[data-ed="undo"]').click();
  await expect(cells(page).nth(2)).toHaveText('1');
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

test('a video: shown with its own controls, and the t-grid follows it both ways', async ({ page }) => {
  await removeClips();
  await gotoStudio(page);
  await loginAsTestUser(page, admin);
  await page.goto('/#listen', { waitUntil: 'networkidle' });
  // The same take, as a video whose sound starts 0.3 s in (tests/fixtures/video/dkurd-groove.webm)
  const chooser = page.waitForEvent('filechooser');
  await page.locator('.cl-tx-open-video').click();
  await (await chooser).setFiles(path.join(__dirname, 'fixtures/video/dkurd-groove.webm'));
  await expect(bars(page)).toHaveCount(8, { timeout: 20000 });
  await expect(page.locator('.cl-tx-title')).toHaveText('8 bars · 120 BPM');

  const video = page.locator('.cl-tx-media video');
  await expect(video).toBeVisible();
  expect(await video.evaluate(v => /** @type {HTMLVideoElement} */ (v).controls && /** @type {HTMLVideoElement} */ (v).playsInline)).toBe(true);
  await expect(page.locator('.cl-tx-player')).toBeHidden(); // not two sets of controls
  await expect(page.locator('.cl-tx-media audio')).toHaveCount(0);

  // The video's time moves the playhead: bar 5, beat 1
  const strike = key.strikes[30].time / 1000 + 0.3;
  /** @param {number} t */
  const seek = t => video.evaluate((v, t) => { /** @type {HTMLVideoElement} */ (v).currentTime = t; }, t);
  await seek(strike);
  await expect.poll(() => playingCell(page)).toBe(32);

  // A click on a cell moves the video to its strike and plays it
  await cells(page).nth(16).click();
  await expect.poll(() => video.evaluate(v => !/** @type {HTMLVideoElement} */ (v).paused)).toBe(true);
  await expect.poll(() => playingCell(page), { timeout: 4000 }).toBeGreaterThan(16);
  await video.evaluate(v => /** @type {HTMLVideoElement} */ (v).pause());

  // Sync: the grid half a beat later puts that strike on the cell before
  await seek(strike);
  await expect.poll(() => playingCell(page)).toBe(32);
  await openSettings(page);
  await expect(page.locator('.cl-tx-opt-sync')).toBeVisible();
  await page.locator('.cl-tx-opt-sync-input').fill('250');
  await page.locator('.cl-tx-opt-sync-input').press('Enter');
  await expect.poll(() => playingCell(page)).toBe(31);

  // Saved as a session (an admin passes Pro), it opens again as the video, synced as left
  const edited = await barTexts(page);
  const save = page.locator('.cl-tx-save');
  await expect(save).toHaveText('Save session');
  await save.click();
  await expect(save).toHaveText('✓ Saved', { timeout: 30000 });
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.cl-tx-sessions-btn').click();
  await page.locator('.cl-tx-session').click();
  await expect(bars(page).first()).toBeVisible({ timeout: 30000 });
  expect(await barTexts(page)).toEqual(edited);
  await expect(page.locator('.cl-tx-media video')).toBeVisible();
  await expect(page.locator('.cl-tx-player')).toBeHidden();
  await expect(page.locator('.cl-tx-opt-sync-input')).toHaveValue('250');
  await expect(save).toHaveText('✓ Saved');
  await removeClips();
});

// Who gets video mode, and who can save a video session
const VIDEO_PLANS = [
  { name: 'a free member', profile: { role: 'student', subscription_tier: 'player' }, video: false, save: false },
  { name: 'a teacher', profile: { role: 'teacher', subscription_tier: 'player' }, video: true, save: false },
  { name: 'a Pro member', profile: { role: 'student', subscription_tier: 'pro', subscription_expires_at: new Date(Date.now() + 30 * 864e5).toISOString() }, video: true, save: true },
];
for (const plan of VIDEO_PLANS) {
  test(`video access for ${plan.name}: video mode ${plan.video ? 'yes' : 'no'}, saving a video session ${plan.save ? 'yes' : 'no'}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'access rules, not browser behaviour');
    test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
    const user = await createTestUser(false);
    try {
      const { error } = await supabaseAdmin.from('profiles').update(plan.profile).eq('user_id', user.user.id);
      if (error) throw error;
      await gotoStudio(page);
      await loginAsTestUser(page, user);
      const profileUrl = await appModuleUrl(page, '/js/core/profile.js');
      const gatesUrl = await appModuleUrl(page, '/js/core/gated-feature.js');
      await expect.poll(() => page.evaluate(async url => (await import(url)).currentProfile?.role, profileUrl)).toBe(plan.profile.role);
      const access = await page.evaluate(async url => {
        const g = await import(url);
        return { video: g.canUseVideo(), save: g.canAccess(g.FEATURE.VIDEO_SESSIONS) };
      }, gatesUrl);
      expect(access).toEqual({ video: plan.video, save: plan.save });
    } finally {
      await deleteTestUser(user.user.id);
    }
  });
}

test('the settings fold away under Settings, and stay as left', async ({ page }) => {
  await openRecording(page);
  const btn = page.locator('.cl-tx-opts-btn');
  await expect(page.locator('.cl-tx-options')).toBeHidden();
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await btn.click();
  await expect(page.locator('.cl-tx-options')).toBeVisible();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.cl-tx-file').setInputFiles(`${FIXTURE}.wav`);
  await expect(bars(page)).toHaveCount(8, { timeout: 20000 });
  await expect(page.locator('.cl-tx-options')).toBeVisible();
  await btn.click();
  await expect(page.locator('.cl-tx-options')).toBeHidden();
});

test('a desktop screen: every control in view, only the bars scroll; the player beside the pan', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name.startsWith('Mobile'), 'the desktop layout');
  await page.setViewportSize({ width: 1440, height: 800 });
  await openRecording(page);
  // The page itself doesn't scroll; Play is on screen
  const view = page.locator('#view-listen');
  expect(await view.evaluate(v => v.scrollHeight - v.clientHeight)).toBeLessThanOrEqual(1);
  const play = await page.locator('.cl-tx-play').boundingBox();
  expect(play && play.y + play.height).toBeLessThanOrEqual(800);
  // The bars scroll in their own box
  const phrase = page.locator('.cl-tx-phrase');
  expect(await phrase.evaluate(p => p.scrollHeight > p.clientHeight)).toBe(true);
  await expect(page.locator('.cl-tx-pan .cl-tx-media .cl-tx-player')).toBeVisible();

  // A short screen: the page scrolls, Play stays pinned in view
  await page.setViewportSize({ width: 1440, height: 640 });
  const pinned = await page.locator('.cl-tx-play').boundingBox();
  expect(pinned && pinned.y + pinned.height).toBeLessThanOrEqual(640);
});

test('a phone: the player stays above the t-grid', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('Mobile'), 'the phone layout');
  await openRecording(page);
  await expect(page.locator('.cl-tx-block .cl-tx-media .cl-tx-player')).toBeVisible();
  await expect(page.locator('.cl-tx-pan .cl-tx-media')).toHaveCount(0);
});

test('Follow: the bars scroll with playback; scrolling them yourself stops it, the button brings it back', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name.startsWith('Mobile'), 'wheel scrolling');
  await page.setViewportSize({ width: 1440, height: 760 });
  await openRecording(page);
  const follow = page.locator('.cl-tx-follow');
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  const phrase = page.locator('.cl-tx-phrase');
  const scrolled = () => phrase.evaluate(p => p.scrollTop);
  expect(await scrolled()).toBe(0);
  const audio = page.locator('.cl-tx-media audio');
  // From bar 6: its bar is below the box, so the box scrolls to it
  await audio.evaluate((a, t) => { const el = /** @type {HTMLAudioElement} */ (a); el.currentTime = t; el.muted = true; return el.play(); }, key.strikes[38].time / 1000);
  await expect.poll(scrolled).toBeGreaterThan(100);

  // A wheel over the bars while it plays: Follow goes off
  await phrase.hover();
  await page.mouse.wheel(0, -400);
  await expect(follow).toHaveAttribute('aria-pressed', 'false');
  await audio.evaluate(a => /** @type {HTMLAudioElement} */ (a).pause());
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
});

test('a video column: Show switches between the video and the handpan while the t-grid keeps following', async ({ page }) => {
  await removeClips();
  await gotoStudio(page);
  await loginAsTestUser(page, admin);
  await page.goto('/#listen', { waitUntil: 'networkidle' });
  const chooser = page.waitForEvent('filechooser');
  await page.locator('.cl-tx-open-video').click();
  await (await chooser).setFiles(path.join(__dirname, 'fixtures/video/dkurd-groove.webm'));
  await expect(bars(page)).toHaveCount(8, { timeout: 20000 });

  const video = page.locator('.cl-tx-media video');
  const pan = page.locator('.cl-tx-pan-host');
  await expect(page.locator('.cl-tx-show-wrap')).toBeVisible();
  await expect(page.locator('[data-show="video"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(video).toBeVisible();
  await expect(pan).toBeHidden();

  await video.evaluate(v => { const el = /** @type {HTMLVideoElement} */ (v); el.muted = true; return el.play(); });
  await page.locator('[data-show="handpan"]').click();
  await expect(video).toBeHidden();
  await expect(pan).toBeVisible();
  // Still playing, the playhead still moving with the hidden video
  expect(await video.evaluate(v => /** @type {HTMLVideoElement} */ (v).paused)).toBe(false);
  const at = await playingCell(page);
  await expect.poll(() => playingCell(page), { timeout: 4000 }).toBeGreaterThan(at + 1);

  await page.locator('[data-show="video"]').click();
  await expect(video).toBeVisible();
  await expect(pan).toBeHidden();
  const back = await playingCell(page);
  await expect.poll(() => playingCell(page), { timeout: 4000 }).toBeGreaterThan(back + 1);
  await video.evaluate(v => /** @type {HTMLVideoElement} */ (v).pause());
});

test('one Play for both sounds: the handpan plays over the muted recording, whose playhead moves; switching is instant', async ({ page }) => {
  await openRecording(page);
  const audio = page.locator('.cl-tx-media audio');
  const play = page.locator('.cl-tx-play');
  /** @returns {Promise<{ paused: boolean, muted: boolean, time: number }>} */
  const status = () => audio.evaluate(a => { const el = /** @type {HTMLAudioElement} */ (a); return { paused: el.paused, muted: el.muted, time: el.currentTime }; });
  await page.locator('[data-sound="handpan"]').click();

  // The grid's Play plays the recording, muted: the handpan's sound, the recording's playhead
  await play.click();
  await expect.poll(async () => (await status()).paused).toBe(false);
  await expect(play).toHaveText('■ Stop');
  expect((await status()).muted).toBe(true);
  await expect.poll(async () => (await status()).time).toBeGreaterThan(1);
  await expect.poll(() => playingCell(page)).toBeGreaterThan(2);

  // Switched as it plays: heard at once, still playing
  await page.locator('[data-sound="recording"]').click();
  expect(await status()).toMatchObject({ paused: false, muted: false });
  await page.locator('[data-sound="handpan"]').click();
  expect(await status()).toMatchObject({ paused: false, muted: true });

  // Stop keeps the place
  await play.click();
  await expect(play).toHaveText('▶ Play');
  const stopped = await status();
  expect(stopped.paused).toBe(true);
  expect(stopped.time).toBeGreaterThan(1);
});
