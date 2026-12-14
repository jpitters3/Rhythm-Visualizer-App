// @ts-check
// Sharing a custom handpan by link: the owner makes a link, someone else adds
// a copy that plays the owner's recordings (linked, not copied), and stopping
// sharing kills the link but never the copies.
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { gotoStudio } = require('./helpers');

const NAME = 'Share Test D Kurd';
const noteMap = (audioPath) => [
  { id: 1, x: 50, y: 50, width: 20, height: 20, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' },
  { id: 2, x: 70, y: 30, width: 12, height: 12, note: 'A', octave: 3, assignedNumber: '1', side: 'top', audio_url: audioPath },
  { id: 3, x: 30, y: 70, width: 12, height: 12, note: 'C', octave: 4, assignedNumber: '2', side: 'bottom' },
];

// A Supabase client signed in as a test user, to check what they can read
async function clientFor(u) {
  const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email: u.email, password: u.password });
  if (error) throw error;
  return client;
}

const canPlay = async (client, p) => {
  const { data, error } = await client.storage.from('handpan-audio').download(p);
  return !error && !!data && data.size > 0;
};

test.describe('Sharing a handpan', () => {
  let owner, friend, handpan, audioPath, soundId;
  let extraAudio = [];

  test.beforeEach(async ({ page }, testInfo) => {
    test.slow(); // two people signing in
    // Mobile Safari too: photos and dialogs have had Safari-only problems
    test.skip(!['chromium', 'Mobile Chrome', 'Mobile Safari'].includes(testInfo.project.name), 'chromium and two phones are enough');
    owner = await createTestUser(true);
    friend = await createTestUser(false); // free plan, no handpans yet: may add one

    // One recorded note, as js/features/handpan/note-audio.js would leave it
    audioPath = `A3_sharetest_${Date.now()}_${Math.floor(Math.random() * 1e4)}.wav`;
    const wav = fs.readFileSync(path.join(__dirname, '../public/assets/audio/A3.wav'));
    const up = await supabaseAdmin.storage.from('handpan-audio').upload(audioPath, wav, { contentType: 'audio/wav' });
    if (up.error) throw up.error;
    const sound = await supabaseAdmin.from('sound_samples')
      .insert({ storage_path: audioPath, note: 'A', octave: 3, recorded_by: owner.user.id }).select('id').single();
    if (sound.error) throw sound.error;
    soundId = sound.data.id;

    const hp = await supabaseAdmin.from('user_handpans').insert({
      user_id: owner.user.id, name: NAME, builder: 'Share Test', scale_name: 'D Kurd',
      top_image_url: new URL('/assets/images/handpan-for-groovepan.png', testInfo.project.use.baseURL).href,
      note_map: noteMap(audioPath), is_active: false,
    }).select().single();
    if (hp.error) throw hp.error;
    handpan = hp.data;
    await supabaseAdmin.from('profiles').update({ first_name: 'Shary' }).eq('user_id', owner.user.id);

    await loginAsTestUser(page, owner);
    await page.evaluate(() => { location.hash = '#studio'; });
    await page.waitForSelector('.measure-row');
  });

  test.afterEach(async () => {
    // Users first (their handpans and links go with them), then the test sound
    for (const u of [owner, friend]) if (u) await deleteTestUser(u.user.id);
    if (soundId) await supabaseAdmin.from('sound_samples').delete().eq('id', soundId);
    if (audioPath) await supabaseAdmin.storage.from('handpan-audio').remove([audioPath]);
    for (const p of extraAudio) {
      await supabaseAdmin.from('sound_samples').delete().eq('storage_path', p);
      await supabaseAdmin.storage.from('handpan-audio').remove([p]);
    }
    extraAudio = [];
    owner = friend = handpan = audioPath = soundId = undefined;
  });

  async function shareFromPanel(page, { withSounds }) {
    await page.evaluate(() => document.getElementById('myScalesBtn')?.click());
    const card = page.locator('#myScalesModal .hp-card', { hasText: NAME });
    await expect(card).toBeVisible({ timeout: 15000 });
    await card.getByRole('button', { name: `Share ${NAME}` }).click();

    const dialog = page.locator('#handpanShareModal');
    await expect(dialog).toHaveClass(/open/);
    await expect(dialog.locator('#hpShareTitle')).toHaveText(`Share ${NAME}`);
    await dialog.locator('#hpShareSounds').setChecked(withSounds);
    await dialog.getByRole('button', { name: 'Create link' }).click();
    const link = dialog.locator('#hpShareLinkInput');
    await expect(link).toHaveValue(/\?handpan=[A-Za-z0-9]{16}$/);
    await expect(card.locator('.hp-card-badges')).toContainText('Shared');
    return link.inputValue();
  }

  // The friend in their own browser, as in real life; the owner stays signed in on `page`
  async function openAsFriend(browser, testInfo, link) {
    const { baseURL, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = testInfo.project.use;
    const context = await browser.newContext({ baseURL, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });
    const friendPage = await context.newPage();
    await gotoStudio(friendPage);
    await loginAsTestUser(friendPage, friend);
    await friendPage.goto(link);
    const preview = friendPage.locator('#sharedHandpanModal');
    await expect(preview).toHaveClass(/open/, { timeout: 15000 });
    return { friendPage, preview };
  }

  test('a friend adds a copy that plays the owner\'s recordings, and keeps it after sharing stops', async ({ page, browser }, testInfo) => {
    const link = await shareFromPanel(page, { withSounds: true });
    const { data: shared } = await supabaseAdmin.from('user_handpans').select('share_token, is_audio_shared').eq('id', handpan.id).single();
    expect(link).toContain(shared.share_token);
    expect(shared.is_audio_shared).toBe(true);

    const { friendPage, preview } = await openAsFriend(browser, testInfo, link);
    await expect(preview.locator('#sharedHpTitle')).toHaveText(NAME);
    await expect(preview.locator('.shared-hp-owner')).toHaveText('Shared by Shary');
    await expect(preview.locator('.hp-card-badges span')).toHaveText(['3 notes', '1 bottom', '🎙 1 recorded sounds']);
    await expect(friendPage).not.toHaveURL(/handpan=/); // the link is consumed

    await preview.getByRole('button', { name: 'Add to my handpans' }).click();
    await expect(preview).not.toHaveClass(/open/);

    const { data: copies } = await supabaseAdmin.from('user_handpans').select('*').eq('user_id', friend.user.id);
    expect(copies).toHaveLength(1);
    const copy = copies[0];
    expect(copy.copied_from).toEqual({ env: 'same', id: handpan.id, owner_name: 'Shary' });
    expect(copy.note_map).toEqual(handpan.note_map);
    expect(copy.share_token).toBeNull();
    await expect(friendPage.locator('#scaleSelect')).toHaveValue(`custom:${copy.id}`);
    await friendPage.context().close();

    // Linked to the same sound, no new file
    const { data: links } = await supabaseAdmin.from('handpan_sounds').select('sound_id, note_label').eq('user_handpan_id', copy.id);
    expect(links).toEqual([{ sound_id: soundId, note_label: '1' }]);
    const asFriend = await clientFor(friend);
    expect(await canPlay(asFriend, audioPath)).toBe(true);

    const { data: counted } = await supabaseAdmin.from('user_handpans').select('add_count').eq('id', handpan.id).single();
    expect(counted.add_count).toBe(1);

    // The friend can't read the owner's handpan directly any more, only via the link
    const { data: direct } = await asFriend.from('user_handpans').select('id').eq('id', handpan.id);
    expect(direct).toEqual([]);

    // Stop sharing: the owner is told 1 person added it; the copy keeps playing
    const dialog = page.locator('#handpanShareModal');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await page.locator('#myScalesModal .hp-card', { hasText: NAME }).getByRole('button', { name: `Share ${NAME}` }).click();
    await expect(dialog.locator('.hp-share-count')).toHaveText('1 person has added this handpan.');
    await dialog.getByRole('button', { name: 'Stop sharing' }).click();
    await expect(page.locator('#confirmModal')).toContainText('They keep their copies');
    await page.locator('#confirmOkBtn').click();
    await expect(dialog.getByRole('button', { name: 'Create link' })).toBeVisible();

    const { data: after } = await supabaseAdmin.from('user_handpans').select('share_token').eq('id', handpan.id).single();
    expect(after.share_token).toBeNull();
    expect(await canPlay(asFriend, audioPath)).toBe(true);
    const { data: stillThere } = await supabaseAdmin.from('user_handpans').select('id').eq('id', copy.id);
    expect(stillThere).toHaveLength(1);
    const { data: gone } = await asFriend.rpc('get_shared_handpan', { p_token: shared.share_token });
    expect(gone).toBeNull();
  });

  test('without its sounds, a copy gets the layout but no recordings', async ({ page, browser }, testInfo) => {
    const link = await shareFromPanel(page, { withSounds: false });
    const { friendPage, preview } = await openAsFriend(browser, testInfo, link);
    await expect(preview.locator('.hp-card-badges span')).toHaveText(['3 notes', '1 bottom']);
    await preview.getByRole('button', { name: 'Add to my handpans' }).click();
    await expect(preview).not.toHaveClass(/open/);

    await friendPage.context().close();
    const { data: [copy] } = await supabaseAdmin.from('user_handpans').select('id, note_map').eq('user_id', friend.user.id);
    expect(copy.note_map.some(t => t.audio_url)).toBe(false);
    const { data: links } = await supabaseAdmin.from('handpan_sounds').select('sound_id').eq('user_handpan_id', copy.id);
    expect(links).toEqual([]);
    expect(await canPlay(await clientFor(friend), audioPath)).toBe(false);
  });

  test('a free member at their limit gets the upgrade prompt, not hidden behind the preview', async ({ page, browser }, testInfo) => {
    await supabaseAdmin.from('user_handpans').insert({ user_id: friend.user.id, name: 'Friend\'s own pan', note_map: [], is_active: false,
      top_image_url: handpan.top_image_url });
    const link = await shareFromPanel(page, { withSounds: false });
    const { friendPage, preview } = await openAsFriend(browser, testInfo, link);
    await preview.getByRole('button', { name: 'Add to my handpans' }).click();
    await expect(friendPage.locator('#upgradeModal')).toHaveClass(/open/);
    await expect(preview).not.toHaveClass(/open/);
    const { data: mine } = await supabaseAdmin.from('user_handpans').select('id').eq('user_id', friend.user.id);
    expect(mine).toHaveLength(1); // nothing added
    await friendPage.context().close();
  });

  test('the database holds a free member to one handpan, however they add it', async ({ page }) => {
    const link = await shareFromPanel(page, { withSounds: false });
    const token = new URL(link).searchParams.get('handpan');
    const asFriend = await clientFor(friend);

    // The first is fine…
    const first = await asFriend.rpc('add_shared_handpan', { p_token: token });
    expect(first.error).toBeNull();
    // …a second isn't, by link or by inserting directly
    const second = await asFriend.rpc('add_shared_handpan', { p_token: token });
    expect(second.error?.hint).toBe('upgrade');
    const direct = await asFriend.from('user_handpans').insert({ user_id: friend.user.id, name: 'Sneaky second', top_image_url: handpan.top_image_url, note_map: [] });
    expect(direct.error?.hint).toBe('upgrade');
    const { data: mine } = await supabaseAdmin.from('user_handpans').select('id').eq('user_id', friend.user.id);
    expect(mine).toHaveLength(1);

    // Admins (and Player+) aren't limited
    const asOwner = await clientFor(owner);
    const extra = await asOwner.from('user_handpans').insert({ user_id: owner.user.id, name: 'Owner second', top_image_url: handpan.top_image_url, note_map: [] });
    expect(extra.error).toBeNull();
  });

  test('a recording the app never registered still becomes a sound once a handpan uses it', async () => {
    const asOwner = await clientFor(owner);
    const p = `C4_unregistered_${Date.now()}_${Math.floor(Math.random() * 1e4)}.wav`;
    extraAudio.push(p);
    const wav = fs.readFileSync(path.join(__dirname, '../public/assets/audio/A3.wav'));
    const up = await asOwner.storage.from('handpan-audio').upload(p, wav, { contentType: 'audio/wav' });
    expect(up.error).toBeNull();
    const { data: before } = await supabaseAdmin.from('sound_samples').select('id').eq('storage_path', p);
    expect(before).toEqual([]); // as if registerSound had failed

    const map = handpan.note_map.map(t => t.assignedNumber === '2' ? { ...t, audio_url: p } : t);
    const { error } = await asOwner.from('user_handpans').update({ note_map: map }).eq('id', handpan.id);
    expect(error).toBeNull();

    const { data: sound } = await supabaseAdmin.from('sound_samples')
      .select('id, note, octave, recorded_by, recorded_on_handpan').eq('storage_path', p).single();
    expect(sound).toMatchObject({ note: 'C', octave: 4, recorded_by: owner.user.id, recorded_on_handpan: handpan.id });
    const { data: links } = await supabaseAdmin.from('handpan_sounds').select('note_label').eq('sound_id', sound.id);
    expect(links).toEqual([{ note_label: '2' }]);
  });

  test('an invitation notification opens the share dialog for its handpan', async ({ page }) => {
    await supabaseAdmin.from('notifications').insert({
      user_id: owner.user.id, type: 'handpan_share_invite', title: 'You can now share your handpan',
      body: 'Sharing is here.', data: { handpanId: handpan.id },
    });
    await page.reload();
    await page.waitForSelector('.measure-row');
    // Loaded (the badge is hidden on phones, but its count is still set)
    await expect.poll(() => page.evaluate(() => document.getElementById('notifBadge')?.textContent), { timeout: 15000 }).toBe('1');
    await page.evaluate(() => document.getElementById('notifBell')?.click());
    await page.locator('.notif-item[data-type="handpan_share_invite"]').click();
    await expect(page.locator('#myScalesModal')).toHaveClass(/open/);
    await expect(page.locator('#handpanShareModal #hpShareTitle')).toHaveText(`Share ${NAME}`);
  });
});
