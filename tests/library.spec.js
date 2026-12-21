// @ts-check
// The Library route (js/features/library/library.js): browsing, searching, opening, renaming
// and deleting saved phrases.
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { seedPattern, deleteUserContent } = require('./utils/seed-helper');
const { navigateTo, phraseAction } = require('./helpers');
const { waitForPageReady } = require('./utils/page-helper');

const card = (page, name) =>
  page.locator('#libraryGrid .library-card', { has: page.locator('.library-card-title', { hasText: name }) });
const folderCard = (page, name) =>
  page.locator('#libraryFolders .lib-folder-card', { has: page.locator('.lib-folder-name', { hasText: name }) });

/** Opens a card's ⋯ menu and picks an item. */
async function cardAction(page, target, label) {
  await target.locator('.lib-menu-btn').click();
  await page.locator('#libContextMenu .lib-context-item', { hasText: label }).click();
}

/**
 * Answers the app's own dialog (#confirmModal, js/ui/alert.js): types `value` into it when it
 * asks for text, then OK. A browser dialog would never show it, so the test would fail here.
 */
async function answerDialog(page, value) {
  const dialog = page.locator('#confirmModal.open');
  await expect(dialog).toBeVisible();
  if (value !== undefined) await page.fill('#confirmInput', value);
  await page.click('#confirmOkBtn');
  await expect(dialog).toHaveCount(0);
}

async function seedFolder(userId, name, tab = 'phrases', parentId = null) {
  const { data, error } = await supabaseAdmin.from('library_folders')
    .insert({ user_id: userId, name, tab, parent_id: parentId }).select('id').single();
  if (error) throw error;
  return data.id;
}

// Marks the cards on screen and listens for "Loading…", so a test can tell whether an action
// redrew the Library or only changed what it touched.
async function watchForRedraw(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.library-card, .lib-folder-card').forEach(el => { el.dataset.kept = '1'; });
    window.libraryShowedLoading = false;
    new MutationObserver(() => {
      if (document.querySelector('#libraryGrid')?.textContent?.includes('Loading')) window.libraryShowedLoading = true;
    }).observe(document.querySelector('#view-library'), { childList: true, subtree: true, characterData: true });
  });
}

/** The cards still on screen are the same elements as before, and "Loading…" never showed. */
async function expectNoRedraw(page, stillShown) {
  for (const locator of stillShown) await expect(locator).toHaveAttribute('data-kept', '1');
  expect(await page.evaluate(() => window.libraryShowedLoading)).toBe(false);
}

async function openLibrary(page, user) {
  await loginAsTestUser(page, user);
  await navigateTo(page, 'library');
  await expect(page.locator('#view-library')).toBeVisible();
}

test.describe('Library', () => {
  let user;
  const ts = Date.now();
  const morning = `Morning Groove ${ts}`;
  const evening = `Evening Flow ${ts}`;

  test.beforeEach(async ({ page }) => {
    test.setTimeout(90000);
    user = await createTestUser();
    await seedPattern(user.user.id, morning);
    await seedPattern(user.user.id, evening, {
      labels: ['2', '', '', '', '', '', '', ''], hands: [], flams: [], beats: 4, subdivision: 2, measures: 1, bpm: 100,
    });
    await loginAsTestUser(page, user);
    await navigateTo(page, 'library');
    await expect(page.locator('#view-library')).toBeVisible();
  });

  test.afterEach(async () => {
    if (user) {
      await deleteUserContent(user.user.id);
      await deleteTestUser(user.user.id);
    }
  });

  test('lists saved phrases, search filters them, and opening one loads it in the Studio', { tag: '@core' }, async ({ page }) => {
    // The Library's first load competes with the burst of requests the app
    // fires right after sign-in; under a loaded test run it can pass 5s.
    await expect(card(page, morning)).toBeVisible({ timeout: 15000 });
    await expect(card(page, evening)).toBeVisible();

    await page.fill('#librarySearch', 'Morning Groove');
    await expect(card(page, morning)).toBeVisible();
    await expect(card(page, evening)).toHaveCount(0);
    await page.fill('#librarySearch', '');
    await expect(card(page, evening)).toBeVisible();

    await card(page, evening).click();
    await page.waitForURL('**/#studio');
    await expect(page.locator('#patternSelect')).toHaveValue(evening);
    await expect(page.locator('#measures .cell').first().locator('.inner')).toHaveText('2');
  });

  test('renaming and deleting a phrase from its menu', { tag: '@core' }, async ({ page }) => {
    const renamed = `${morning} renamed`;

    await card(page, morning).locator('.lib-menu-btn').click();
    await page.locator('#libContextMenu .lib-context-item', { hasText: 'Rename' }).click();
    await expect(page.locator('#confirmInput')).toHaveValue(morning);
    await answerDialog(page, renamed);
    await expect(card(page, renamed)).toBeVisible();
    await expect(page.locator('#libraryGrid .library-card-title', { hasText: new RegExp(`^${morning}$`) })).toHaveCount(0);

    await card(page, renamed).locator('.lib-menu-btn').click();
    await page.locator('#libContextMenu .lib-context-item', { hasText: 'Delete' }).click();
    await expect(page.locator('#confirmModal.open')).toContainText('Delete phrase?');
    await answerDialog(page);
    await expect(card(page, renamed)).toHaveCount(0);
    await expect(card(page, evening)).toBeVisible();

    const { data } = await supabaseAdmin.from('patterns').select('name').eq('user_id', user.user.id);
    expect((data || []).map(p => p.name)).toEqual([evening]);
  });

  test('folders: create, move a phrase in, open, rename, and delete', async ({ page }) => {
    await expect(card(page, morning)).toBeVisible({ timeout: 15000 });

    await page.click('#libraryNewFolder');
    await answerDialog(page, 'Gigs');
    await expect(folderCard(page, 'Gigs')).toContainText('0 items');

    await cardAction(page, card(page, morning), 'Move…');
    await expect(page.locator('.lib-picker-item', { hasText: 'No folder (root)' })).toBeVisible();
    await page.locator('.lib-picker-item', { hasText: 'Gigs' }).click();
    await expect(card(page, morning)).toHaveCount(0);
    await expect(folderCard(page, 'Gigs')).toContainText('1 item');

    // Inside the folder: only its phrases, a way back, no folder row
    await folderCard(page, 'Gigs').click();
    await expect(page.locator('#libraryBreadcrumb')).toContainText('Gigs');
    await expect(card(page, morning)).toBeVisible();
    await expect(card(page, evening)).toHaveCount(0);
    await expect(page.locator('#libraryFolders .lib-folder-card')).toHaveCount(0);

    // Search looks in every folder, not just the open one
    await page.fill('#librarySearch', 'Evening Flow');
    await expect(card(page, evening)).toBeVisible();
    await page.fill('#librarySearch', '');
    await expect(card(page, evening)).toHaveCount(0);

    await page.click('.lib-crumb-root');
    await expect(page.locator('#libraryBreadcrumb')).toBeHidden();
    await expect(card(page, evening)).toBeVisible();

    await cardAction(page, folderCard(page, 'Gigs'), 'Rename');
    await answerDialog(page, 'Gigs 2027');
    await expect(folderCard(page, 'Gigs 2027')).toBeVisible();

    // Deleting a folder moves what was in it back to the top level
    await cardAction(page, folderCard(page, 'Gigs 2027'), 'Delete folder');
    await answerDialog(page);
    await expect(page.locator('#libraryFolders .lib-folder-card')).toHaveCount(0);
    await expect(card(page, morning)).toBeVisible();

    const { data: folders } = await supabaseAdmin.from('library_folders').select('id').eq('user_id', user.user.id);
    expect(folders).toEqual([]);
  });

  test('dragging a phrase or a folder onto a folder moves it there', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Cards are only draggable with a mouse');
    await seedFolder(user.user.id, 'Practice');
    await seedFolder(user.user.id, 'Warmups');
    await page.reload();
    await navigateTo(page, 'library');
    await expect(folderCard(page, 'Practice')).toContainText('0 items', { timeout: 15000 });
    await expect(card(page, morning)).toBeVisible();
    await watchForRedraw(page);

    await card(page, evening).dragTo(folderCard(page, 'Practice'));
    await expect(card(page, evening)).toHaveCount(0);
    await expect(folderCard(page, 'Practice')).toContainText('1 item');

    await folderCard(page, 'Warmups').dragTo(folderCard(page, 'Practice'));
    await expect(folderCard(page, 'Warmups')).toHaveCount(0);
    await expect(folderCard(page, 'Practice')).toContainText('1 item, 1 folder');

    // Only the moved cards changed: nothing else redrew
    await expectNoRedraw(page, [card(page, morning), folderCard(page, 'Practice')]);
    await expect.poll(async () => {
      const { data } = await supabaseAdmin.from('patterns').select('folder_id').eq('user_id', user.user.id).eq('name', evening).single();
      return data?.folder_id;
    }).not.toBeNull();
  });

  test('moving with Move… changes only what moved; a failed save puts it back', async ({ page }) => {
    await seedFolder(user.user.id, 'Practice');
    await page.reload();
    await navigateTo(page, 'library');
    await expect(folderCard(page, 'Practice')).toContainText('0 items', { timeout: 15000 });
    await expect(card(page, morning)).toBeVisible();
    await watchForRedraw(page);

    await cardAction(page, card(page, evening), 'Move…');
    await page.locator('.lib-picker-item', { hasText: 'Practice' }).click();
    await expect(card(page, evening)).toHaveCount(0);
    await expect(folderCard(page, 'Practice')).toContainText('1 item');
    await expectNoRedraw(page, [card(page, morning), folderCard(page, 'Practice')]);

    // The save fails: the phrase comes back and the error shows
    await page.route(/rest\/v1\/patterns\?/, route => route.request().method() === 'PATCH'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Server unavailable' }) })
      : route.continue());
    await cardAction(page, card(page, morning), 'Move…');
    await page.locator('.lib-picker-item', { hasText: 'Practice' }).click();
    await expect(page.locator('#confirmModal.open')).toContainText('Could not move');
    await page.click('#confirmOkBtn');
    await expect(card(page, morning)).toBeVisible();
    await expect(folderCard(page, 'Practice')).toContainText('1 item');
  });

  test('folders inside folders: create, move into, follow the path, delete moves contents up', async ({ page }) => {
    const tourId = await seedFolder(user.user.id, 'Tour');
    await seedFolder(user.user.id, 'Practice');
    await page.reload();
    await navigateTo(page, 'library');
    await expect(folderCard(page, 'Tour')).toBeVisible({ timeout: 15000 });

    // A folder made inside Tour shows there, not at the top level
    await folderCard(page, 'Tour').click();

    await page.click('#libraryNewFolder');
    await answerDialog(page, 'Encores');
    await expect(folderCard(page, 'Encores')).toContainText('0 items');
    await page.click('.lib-crumb-root');
    await expect(folderCard(page, 'Encores')).toHaveCount(0);
    await expect(folderCard(page, 'Tour')).toContainText('0 items, 1 folder');

    // The picker lists the whole tree
    await cardAction(page, card(page, morning), 'Move…');
    await expect(page.locator('.lib-picker-item')).toHaveText(['📂No folder (root)', '📁Practice', '📁Tour', '📁Encores']);
    await page.locator('.lib-picker-item', { hasText: 'Encores' }).click();
    await expect(card(page, morning)).toHaveCount(0);

    await folderCard(page, 'Tour').click();
    await folderCard(page, 'Encores').click();
    await expect(page.locator('#libraryBreadcrumb')).toHaveText(/Library\s*›\s*Tour\s*›\s*Encores/);
    await expect(card(page, morning)).toBeVisible();
    await page.locator('.lib-crumb-link', { hasText: 'Tour' }).click();
    await expect(folderCard(page, 'Encores')).toContainText('1 item');

    // Deleting Encores leaves its phrase in Tour, one level up
    await cardAction(page, folderCard(page, 'Encores'), 'Delete folder');
    await expect(page.locator('#confirmModal.open')).toContainText('moves to "Tour"');
    await answerDialog(page);
    await expect(folderCard(page, 'Encores')).toHaveCount(0);
    await expect(card(page, morning)).toBeVisible();
    const { data: moved } = await supabaseAdmin.from('patterns').select('folder_id').eq('user_id', user.user.id).eq('name', morning).single();
    expect(moved?.folder_id).toBe(tourId);

    // A folder can move into another, but not into itself
    await page.click('.lib-crumb-root');
    await cardAction(page, folderCard(page, 'Tour'), 'Move…');
    await expect(page.locator('.lib-picker-item')).toHaveText(['📂No folder (root)', '📁Practice']);
    await page.locator('.lib-picker-item', { hasText: 'Practice' }).click();
    await expect(folderCard(page, 'Tour')).toHaveCount(0);
    await expect(folderCard(page, 'Practice')).toContainText('0 items, 1 folder');
  });

  test('duplicate, archive, and restore a phrase', async ({ page }) => {
    await expect(card(page, morning)).toBeVisible({ timeout: 15000 });

    await cardAction(page, card(page, morning), 'Duplicate');
    await answerDialog(page);
    await expect(card(page, `${morning} (copy)`)).toBeVisible();

    await cardAction(page, card(page, evening), 'Archive');
    await expect(card(page, evening)).toHaveCount(0);

    await page.click('.library-tab[data-tab="archive"]');
    await expect(card(page, evening)).toBeVisible();
    await expect(card(page, morning)).toHaveCount(0);
    // Nothing to search or file in the archive
    await expect(page.locator('#libraryNewFolder')).toBeHidden();
    await expect(page.locator('#librarySearch')).toBeHidden();

    await cardAction(page, card(page, evening), 'Restore');
    await expect(page.locator('#libraryGrid')).toContainText('Archive is empty.');

    await page.click('.library-tab[data-tab="phrases"]');
    await expect(card(page, evening)).toBeVisible();
  });

  test('newest first by default; the sort button flips it', async ({ page }) => {
    await supabaseAdmin.from('patterns').update({ updated_at: new Date(Date.now() - 3600e3).toISOString() })
      .eq('user_id', user.user.id).eq('name', morning);
    await page.reload();
    await navigateTo(page, 'library');
    const titles = page.locator('#libraryGrid .library-card-title');
    await expect(titles).toHaveText([evening, morning], { timeout: 15000 });

    await page.click('#librarySortOrder');
    await expect(page.locator('#librarySortOrder')).toHaveText('Oldest first');
    await expect(titles).toHaveText([morning, evening]);
  });

  test('a name containing HTML shows as plain text', async ({ page }) => {
    const tricky = `<img src=x onerror="document.body.dataset.pwned=1"> ${ts}`;
    await seedPattern(user.user.id, tricky);
    await page.reload();
    await navigateTo(page, 'library');
    await expect(card(page, tricky)).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#libraryGrid img')).toHaveCount(0);
    await expect(page.locator('body')).not.toHaveAttribute('data-pwned');
  });
});

test.describe('Library tabs', () => {
  let user;
  const ts = Date.now();

  test.beforeEach(async () => {
    test.setTimeout(90000);
    user = await createTestUser();
  });

  test.afterEach(async () => {
    if (!user) return;
    await supabaseAdmin.from('clips').delete().eq('user_id', user.user.id);
    await deleteUserContent(user.user.id);
    await deleteTestUser(user.user.id);
  });

  test('compositions have their own folders, and can be renamed and archived', async ({ page }) => {
    const title = `Night Set ${ts}`;
    const { data: comp } = await supabaseAdmin.from('compositions')
      .insert({ user_id: user.user.id, title }).select('id').single();
    await supabaseAdmin.from('composition_sections').insert({
      composition_id: comp.id, position: 0, type: 'phrase', title: 'A', pattern_snapshot: { labels: ['1'], beats: 4, subdivision: 1, measures: 1 },
    });
    await seedFolder(user.user.id, 'Phrase folder', 'phrases');
    await seedFolder(user.user.id, 'Setlists', 'compositions');

    await openLibrary(page, user);
    await expect(folderCard(page, 'Phrase folder')).toBeVisible({ timeout: 15000 });
    await page.click('.library-tab[data-tab="compositions"]');
    await expect(card(page, title)).toBeVisible({ timeout: 15000 });
    await expect(folderCard(page, 'Setlists')).toBeVisible();
    await expect(folderCard(page, 'Phrase folder')).toHaveCount(0);

    await cardAction(page, card(page, title), 'Rename');
    await answerDialog(page, `${title} v2`);
    await expect(card(page, `${title} v2`)).toBeVisible();

    await cardAction(page, card(page, `${title} v2`), 'Archive');
    await expect(card(page, `${title} v2`)).toHaveCount(0);
    await page.click('.library-tab[data-tab="archive"]');
    await expect(card(page, `${title} v2`)).toBeVisible();
  });

  test('Shared with Me lists only phrases saved from someone else\'s link', async ({ page }) => {
    const own = `Own Phrase ${ts}`;
    const shared = `Friend Phrase ${ts}`;
    await seedPattern(user.user.id, own);
    await supabaseAdmin.from('patterns').insert({
      user_id: user.user.id, name: shared, data: { labels: ['1'], beats: 4, subdivision: 1, measures: 1 }, source: 'shared',
    });

    await openLibrary(page, user);
    await page.click('.library-tab[data-tab="shared"]');
    await expect(card(page, shared)).toBeVisible({ timeout: 15000 });
    await expect(card(page, own)).toHaveCount(0);
    await expect(page.locator('#libraryNewFolder')).toBeHidden();
  });

  test('Clips: list, rename and delete recordings', async ({ page }) => {
    await supabaseAdmin.from('clips').insert([
      { user_id: user.user.id, title: 'Morning jam', audio_url: `${user.user.id}/missing-1.webm`, duration_secs: 65 },
    ]);

    await openLibrary(page, user);
    await page.click('.library-tab[data-tab="clips"]');
    const row = page.locator('.clip-row', { hasText: 'Morning jam' });
    await expect(row).toBeVisible({ timeout: 15000 });
    await expect(row.locator('.clip-meta')).toContainText('01:05');
    await expect(page.locator('#clipsRecordBtn')).toBeVisible();

    // Listen is admin-only, so its menu item is too
    await row.locator('.clip-menu-btn').click();
    await expect(page.locator('#libContextMenu')).not.toContainText('Build notation in Listen');
    await page.locator('#libContextMenu .lib-context-item', { hasText: 'Rename' }).click();
    await page.locator('#confirmModal.open').waitFor();
    await page.fill('#confirmInput', 'Evening jam');
    await page.click('#confirmOkBtn');
    const renamed = page.locator('.clip-row', { hasText: 'Evening jam' });
    await expect(renamed).toBeVisible();

    await renamed.locator('.clip-menu-btn').click();
    await page.locator('#libContextMenu .lib-context-item', { hasText: 'Delete' }).click();
    await page.locator('#confirmModal.open').waitFor();
    await page.click('#confirmOkBtn');
    await expect(page.locator('#libraryGrid')).toContainText('No clips yet.');
  });

  test('with nothing saved, the Library offers to create a first phrase', async ({ page }) => {
    await openLibrary(page, user);
    await expect(page.locator('#libraryGrid')).toContainText('No phrases saved yet.', { timeout: 15000 });
    await page.click('#libraryCreatePhraseBtn');
    await page.locator('#confirmModal.open').waitFor();
    await expect(page.locator('#confirmInput')).toHaveValue('New Phrase');
    await page.click('#confirmOkBtn');
    await page.waitForURL('**/#studio');
    await expect(page.locator('#patternSelect')).toHaveValue('New Phrase');
  });

  test('the Studio\'s Move phrase files the open phrase into a folder', async ({ page }) => {
    const name = `Movable ${ts}`;
    await seedPattern(user.user.id, name);
    const folderId = await seedFolder(user.user.id, 'Warmups');

    await openLibrary(page, user);
    await card(page, name).click({ timeout: 15000 });
    await page.waitForURL('**/#studio');
    await expect(page.locator('#patternSelect')).toHaveValue(name);

    await phraseAction(page, 'Move phrase');
    await page.locator('.lib-picker-item', { hasText: 'Warmups' }).click();
    await expect.poll(async () => {
      const { data } = await supabaseAdmin.from('patterns').select('folder_id').eq('user_id', user.user.id).eq('name', name).single();
      return data?.folder_id;
    }).toBe(folderId);
  });
});

test('admins get the Progressions button; it opens Progressions', async ({ page }) => {
  test.setTimeout(90000);
  const admin = await createTestUser(true);
  try {
    await openLibrary(page, admin);
    await page.click('#openProgressionsBtn');
    await expect(page.locator('#progressionsModal')).toBeVisible();
  } finally {
    await deleteTestUser(admin.user.id);
  }
});

test('signed out, the Library asks you to sign in', async ({ page }) => {
  await waitForPageReady(page);
  await navigateTo(page, 'library');
  await expect(page.locator('#libraryGrid')).toContainText('Sign in to view your phrases');
  await expect(page.locator('#libraryNewFolder')).toBeHidden();
  await page.click('#librarySignInBtn');
  await expect(page.locator('#authModal')).toHaveClass(/open/);
});

// Signing in lands in the Studio (dashboard.js); back in the Library, the new user's phrases show
test('after signing in from the Library, it shows your phrases', async ({ page }) => {
  test.setTimeout(90000);
  const user = await createTestUser();
  const phrase = `Signed In Phrase ${Date.now()}`;
  await seedPattern(user.user.id, phrase);
  try {
    await waitForPageReady(page);
    await navigateTo(page, 'library');
    await page.click('#librarySignInBtn');
    await page.fill('#authEmail', user.email);
    await page.click('#authContinueBtn');
    await page.locator('#authPasswordRow').waitFor({ state: 'visible', timeout: 10000 });
    await page.fill('#authPass', user.password);
    await page.click('#authLogin');
    await expect(page.locator('#authModal')).not.toHaveClass(/open/, { timeout: 15000 });
    await expect(page.locator('#view-studio')).toBeVisible();
    await navigateTo(page, 'library');
    await expect(card(page, phrase)).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#libraryGrid')).not.toContainText('Sign in to view');
  } finally {
    await deleteTestUser(user.user.id);
  }
});

// Regression: a slow load for one tab used to finish after a switch to another
// tab and overwrite its grid (js/features/library/library.js renderSeq). Delaying the phrase list
// makes the race deterministic. Full suite only; not @core.
test('switching tabs while a slow load is in flight shows the new tab\'s items', async ({ page }) => {
  test.setTimeout(90000);
  const user = await createTestUser();
  const ts = Date.now();
  const phrase = `Slow Phrase ${ts}`;
  const title = `Fast Song ${ts}`;
  await seedPattern(user.user.id, phrase);
  await supabaseAdmin.from('compositions').insert({ user_id: user.user.id, title });
  try {
    await loginAsTestUser(page, user);
    await page.route(/rest\/v1\/patterns\?select=name%2Cdata%2Cupdated_at/, async route => {
      await new Promise(r => setTimeout(r, 3000));
      await route.continue();
    });
    await navigateTo(page, 'library');
    await page.click('.library-tab[data-tab="compositions"]');
    const grid = page.locator('#libraryGrid');
    await expect(grid.locator('.library-card', { hasText: title })).toBeVisible({ timeout: 15000 });
    // Past the delayed phrases response, the grid must still show compositions.
    await page.waitForTimeout(4000);
    await expect(grid.locator('.library-card', { hasText: title })).toBeVisible();
    await expect(grid.locator('.library-card', { hasText: phrase })).toHaveCount(0);
  } finally {
    await deleteUserContent(user.user.id);
    await deleteTestUser(user.user.id);
  }
});
