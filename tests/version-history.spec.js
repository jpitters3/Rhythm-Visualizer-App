// @ts-check
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { gotoStudio, phraseAction } = require('./helpers');
const { waitForAppReady } = require('./utils/page-helper');

// Phrase version history: kept by a database trigger (migration
// 20261216000000_pattern_versions.sql), shown by js/features/studio/version-history.js.

/** @param {string[]} first the first few step labels */
const phrase = (first) => ({
  version: 'v1.0', beats: 4, subdivision: 2, bpm: 90, steps: 8, measures: 1,
  labels: [...first, ...Array(8 - first.length).fill('')], hands: Array(8).fill(null),
});

async function signInToStudio(page, user) {
  await gotoStudio(page);
  await waitForAppReady(page);
  await page.evaluate(() => document.getElementById('authBtn')?.click());
  await page.locator('#authEmail').fill(user.email);
  await page.click('#authContinueBtn');
  await page.locator('#authPasswordRow').waitFor({ state: 'visible', timeout: 10000 });
  await page.locator('#authPass').fill(user.password);
  await page.click('#authLogin');
  await page.locator('#accountBtn').waitFor({ state: 'visible', timeout: 15000 });
  await waitForAppReady(page);
}

/** @param {string} userId @param {string} name */
async function seedPhrase(userId, name, data) {
  const { data: row, error } = await supabaseAdmin.from('patterns')
    .insert({ user_id: userId, name, data, source: 'manual' }).select('id').single();
  if (error) throw error;
  return row.id;
}

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();

// Desktop shows a ◀ ▶ bar, mobile a sheet listing the versions
const historyPanel = (page) => page.locator('.version-history-bar, .version-history-sheet');
const shownVersion = (page) => page.locator('.version-history-bar .vh-label, .vh-row[aria-selected="true"]');

/** @param {'older' | 'newer'} direction */
async function step(page, direction) {
  await historyPanel(page).waitFor(); // opens after the version list loads
  if (await page.locator('.version-history-sheet').count()) {
    const selected = '.vh-row[aria-selected="true"]';
    await page.locator(direction === 'older' ? `${selected} + .vh-row` : `.vh-row:has(+ ${selected})`).click();
  } else {
    await page.locator('.version-history-bar')
      .getByRole('button', { name: direction === 'older' ? 'Older version' : 'Newer version' }).click();
  }
}

test('a save keeps the version before it, at most once per 10 minutes', async () => {
  const user = await createTestUser();
  try {
    const id = await seedPhrase(user.user.id, 'Warriors', phrase(['1']));
    for (const labels of [['2'], ['3']]) {
      const { error } = await supabaseAdmin.from('patterns').update({ data: phrase(labels) }).eq('id', id);
      if (error) throw error;
    }
    const { data: versions } = await supabaseAdmin.from('pattern_versions').select('data').eq('pattern_id', id);
    expect(versions).toHaveLength(1);
    expect(versions[0].data.labels[0]).toBe('1');
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('step back through versions, restore one, and keep editing it', { tag: '@core' }, async ({ page }) => {
  const user = await createTestUser();
  try {
    const id = await seedPhrase(user.user.id, 'Warriors', phrase(['5', '5']));
    const { error } = await supabaseAdmin.from('pattern_versions').insert([
      { pattern_id: id, user_id: user.user.id, name: 'Warriors', data: phrase(['1']), saved_at: daysAgo(3), created_at: daysAgo(3) },
      { pattern_id: id, user_id: user.user.id, name: 'Warriors', data: phrase(['2']), saved_at: daysAgo(1), created_at: daysAgo(1) },
    ]);
    if (error) throw error;
    await signInToStudio(page, user);
    await expect(page.locator('#patternSelect')).toHaveValue('Warriors');

    const panel = historyPanel(page);
    const cell = page.locator('.measure-row .cell').first();
    await phraseAction(page, 'Version history');
    await expect(shownVersion(page)).toContainText('Now');

    await step(page, 'older');
    await expect(shownVersion(page)).toContainText('Yesterday');
    await expect(cell).toContainText('2');
    await expect(page.locator('#gridPhraseName')).toHaveText('Warriors'); // not "Untitled" while previewing
    await step(page, 'older');
    await expect(shownVersion(page)).not.toContainText('Yesterday');
    await expect(cell).toContainText('1');
    await step(page, 'newer');
    await expect(cell).toContainText('2');

    await panel.getByRole('button', { name: 'Restore this version' }).click();
    await expect(panel).toHaveCount(0);
    await expect(page.locator('.toast', { hasText: 'Restored the version from Yesterday' })).toBeVisible();
    await expect(page.locator('#patternSelect')).toHaveValue('Warriors');

    const saved = async () => (await supabaseAdmin.from('patterns').select('name, data').eq('user_id', user.user.id)).data ?? [];
    expect((await saved())[0].data.labels[0]).toBe('2');
    const { data: versions } = await supabaseAdmin.from('pattern_versions').select('data').eq('pattern_id', id);
    expect(versions.map(v => v.data.labels[0]).sort()).toEqual(['1', '2', '5']); // what it replaced is kept

    // The restored phrase is open as normal: an edit auto-saves into it, not into a copy
    await page.locator('.measure-row .cell').nth(3).click();
    await page.keyboard.press('7');
    await expect.poll(async () => (await saved())[0]?.data.labels[3], { timeout: 15000 }).toBe('7');
    expect((await saved()).map(r => r.name)).toEqual(['Warriors']);
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('closing version history leaves the phrase as it was', async ({ page }) => {
  const user = await createTestUser();
  try {
    const id = await seedPhrase(user.user.id, 'Warriors', phrase(['5']));
    const { error } = await supabaseAdmin.from('pattern_versions').insert(
      { pattern_id: id, user_id: user.user.id, name: 'Warriors', data: phrase(['1']), saved_at: daysAgo(2), created_at: daysAgo(2) });
    if (error) throw error;
    await signInToStudio(page, user);
    await expect(page.locator('#patternSelect')).toHaveValue('Warriors');

    const panel = historyPanel(page);
    const cell = page.locator('.measure-row .cell').first();
    await phraseAction(page, 'Version history');
    await step(page, 'older');
    await expect(cell).toContainText('1');
    await page.waitForTimeout(3000); // past the auto-save delay: the preview must not save
    await panel.getByRole('button', { name: 'Close' }).click();

    await expect(panel).toHaveCount(0);
    await expect(cell).toContainText('5');
    await expect(page.locator('#patternSelect')).toHaveValue('Warriors');
    const { data: rows } = await supabaseAdmin.from('patterns').select('data').eq('id', id);
    expect(rows[0].data.labels[0]).toBe('5');
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('free members see the last 3 versions; older ones offer Panafide+', async ({ page }) => {
  const user = await createTestUser();
  try {
    const id = await seedPhrase(user.user.id, 'Warriors', phrase(['5']));
    const { error } = await supabaseAdmin.from('pattern_versions').insert([1, 2, 3, 4].map(n => (
      { pattern_id: id, user_id: user.user.id, name: 'Warriors', data: phrase([String(n)]), saved_at: daysAgo(n + 1), created_at: daysAgo(n + 1) })));
    if (error) throw error;
    await signInToStudio(page, user);
    await expect(page.locator('#patternSelect')).toHaveValue('Warriors');

    const cell = page.locator('.measure-row .cell').first();
    await phraseAction(page, 'Version history');
    for (const n of ['1', '2', '3']) {
      await step(page, 'older');
      await expect(cell).toContainText(n);
    }
    await step(page, 'older');
    await expect(page.locator('#upgradeModal')).toHaveClass(/open/);
    await expect(cell).toContainText('3'); // the locked version is not shown
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('Save keeps a checkpoint, labelled Saved, even within 10 minutes', async ({ page }) => {
  const user = await createTestUser();
  try {
    const id = await seedPhrase(user.user.id, 'Warriors', phrase(['5']));
    await signInToStudio(page, user);
    await expect(page.locator('#patternSelect')).toHaveValue('Warriors');

    const cell = page.locator('.measure-row .cell').first();
    const badge = page.locator('#phraseSaveStatus');
    const save = async (label = /^Saved · new version at /) => {
      await phraseAction(page, /^Save$/); // no prompt: saves under the open name
      await expect(badge).toHaveAttribute('aria-label', label);
    };
    const checkpoints = async () => (await supabaseAdmin.from('pattern_versions')
      .select('data').eq('pattern_id', id).eq('kind', 'saved').order('created_at')).data?.map(v => v.data.labels[0]);

    await cell.click();
    await page.keyboard.press('7');
    await save();
    await expect.poll(checkpoints).toEqual(['7']);
    await expect(page.locator('#confirmModal')).not.toHaveClass(/open/);
    await save('Saved · no change since the last version'); // no duplicate
    await expect(badge).toHaveText('No change');
    await cell.click();
    await page.keyboard.press('8');
    await save();
    await expect.poll(checkpoints).toEqual(['7', '8']);

    // The checkpoint of the phrase as it is now is "Now"; the one before is listed
    await phraseAction(page, 'Version history');
    await step(page, 'older');
    await expect(shownVersion(page)).toContainText('Saved · Today');
    await expect(cell).toContainText('7');
  } finally {
    await deleteTestUser(user.user.id);
  }
});
