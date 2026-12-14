// @ts-check
// Admins add a shared handpan from a link, including one from the other
// environment (js/features/handpan/handpan-import.js). The cross-environment path runs here
// against this environment's own shared-handpan function (forceCopy).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { gotoStudio, appModuleUrl, SOURCE_MODULES_ONLY } = require('./helpers');

const NAME = 'Import Test D Kurd';
const PHOTO = '/assets/images/handpan-for-groovepan.png';
const TOKEN_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const newToken = () => Array.from({ length: 16 }, () => TOKEN_CHARS[Math.floor(Math.random() * TOKEN_CHARS.length)]).join('');
const imageName = (url) => decodeURIComponent(url.split('/handpan-images/')[1]);

test.describe('Adding a handpan from a link (admins)', () => {
  let owner, admin, handpan, audioPath, token;

  test.beforeEach(async ({ page }, testInfo) => {
    test.slow();
    test.skip(testInfo.project.name !== 'chromium', 'admin tool; one project is enough');
    owner = await createTestUser(false);
    admin = await createTestUser(true);

    audioPath = `A3_importtest_${Date.now()}_${Math.floor(Math.random() * 1e4)}.wav`;
    const wav = fs.readFileSync(path.join(__dirname, '../public/assets/audio/A3.wav'));
    const up = await supabaseAdmin.storage.from('handpan-audio').upload(audioPath, wav, { contentType: 'audio/wav' });
    if (up.error) throw up.error;
    const sound = await supabaseAdmin.from('sound_samples')
      .insert({ storage_path: audioPath, note: 'A', octave: 3, recorded_by: owner.user.id });
    if (sound.error) throw sound.error;

    token = newToken();
    const hp = await supabaseAdmin.from('user_handpans').insert({
      user_id: owner.user.id, name: NAME, builder: 'Import Test', scale_name: 'D Kurd',
      top_image_url: new URL(PHOTO, testInfo.project.use.baseURL).href,
      note_map: [
        { id: 1, x: 50, y: 50, width: 20, height: 20, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' },
        { id: 2, x: 70, y: 30, width: 12, height: 12, note: 'A', octave: 3, assignedNumber: '1', side: 'top', audio_url: audioPath },
      ],
      is_active: false, share_token: token, shared_at: new Date().toISOString(), is_audio_shared: true,
    }).select().single();
    if (hp.error) throw hp.error;
    handpan = hp.data;
    await supabaseAdmin.from('profiles').update({ first_name: 'Ollie' }).eq('user_id', owner.user.id);

    await loginAsTestUser(page, admin);
    await page.evaluate(() => { location.hash = '#studio'; });
    await page.waitForSelector('.measure-row');
  });

  test.afterEach(async () => {
    // Files the copies uploaded (photos, thumbnails, recordings) don't go with the user
    const { data: copies } = await supabaseAdmin.from('user_handpans').select('top_image_url, note_map').eq('user_id', admin?.user.id ?? '');
    const photos = (copies ?? []).map(c => c.top_image_url).filter(u => u?.includes('/handpan-images/')).map(imageName);
    if (photos.length) await supabaseAdmin.storage.from('handpan-images').remove(photos.flatMap(p => [p, p.replace(/\.(png|jpe?g)$/, '_thumb.webp')]));
    const audio = [...new Set((copies ?? []).flatMap(c => c.note_map.map(t => t.audio_url)).filter(p => p && p !== audioPath))];

    for (const u of [owner, admin]) if (u) await deleteTestUser(u.user.id);
    for (const p of [audioPath, ...audio].filter(Boolean)) {
      await supabaseAdmin.from('sound_samples').delete().eq('storage_path', p);
      await supabaseAdmin.storage.from('handpan-audio').remove([p]);
    }
    owner = admin = handpan = audioPath = token = undefined;
  });

  test('a link from this environment adds a linked copy from My Handpans; again, under a free name', async ({ page }) => {
    await page.evaluate(() => document.getElementById('myScalesBtn')?.click());
    const field = page.locator('#hpAddLinkInput');
    const cards = page.locator('#myScalesModal .hp-card', { hasText: NAME });
    await expect(field).toBeVisible({ timeout: 15000 });
    await field.fill(`https://panafide-staging.netlify.app/?handpan=${token}`);
    await page.locator('#hpAddLinkBtn').click();
    await expect(cards).toHaveCount(1, { timeout: 15000 });

    const { data: copies } = await supabaseAdmin.from('user_handpans').select('id, copied_from, note_map').eq('user_id', admin.user.id);
    expect(copies).toHaveLength(1);
    expect(copies[0].copied_from).toEqual({ env: 'same', id: handpan.id, owner_name: 'Ollie' });
    expect(copies[0].note_map).toEqual(handpan.note_map); // same recording, linked
    await expect(page.locator('#scaleSelect')).toHaveValue(`custom:${copies[0].id}`);

    // A bare token works too, and a name already taken gets a number (Use closed the panel)
    const reloaded = page.waitForResponse(r => r.url().includes('/rest/v1/user_handpans'));
    await page.evaluate(() => document.getElementById('myScalesBtn')?.click());
    await reloaded; // the list re-renders once loaded, clearing the field
    await page.locator('#hpAddLinkInput').fill(token);
    await page.locator('#hpAddLinkBtn').click();
    await expect(cards).toHaveCount(2, { timeout: 15000 });
    await expect(page.locator('#myScalesModal .hp-card', { hasText: `${NAME} (2)` })).toBeVisible();
  });

  test('from another environment, photos and recordings become the admin\'s own; a second copy reuses the recording', async ({ page }) => {
    test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
    const url = await appModuleUrl(page, '/js/features/handpan/handpan-import.js');
    const importOnce = () => page.evaluate(async ({ url, token, userId }) => {
      const { importHandpanFromLink } = await import(url);
      const copy = await importHandpanFromLink(`https://panafide-staging.netlify.app/?handpan=${token}`, { userId, forceCopy: true });
      return copy.id;
    }, { url, token, userId: admin.user.id });

    const firstId = await importOnce();
    const { data: first } = await supabaseAdmin.from('user_handpans').select('*').eq('id', firstId).single();
    expect(first.copied_from).toEqual({ env: 'staging', id: handpan.id, owner_name: 'Ollie' });
    expect(first.name).toBe(NAME);

    // Photo re-uploaded under the admin, with a thumbnail
    const photo = imageName(first.top_image_url);
    expect(photo.startsWith(`${admin.user.id}_`)).toBe(true);
    const { data: files } = await supabaseAdmin.storage.from('handpan-images').list('', { search: admin.user.id });
    expect(files.map(f => f.name).sort()).toEqual([photo, photo.replace(/\.png$/, '_thumb.webp')].sort());

    // Recording uploaded as a new sound the admin recorded, linked to the copy
    const newPath = first.note_map.find(t => t.assignedNumber === '1').audio_url;
    expect(newPath).not.toBe(audioPath);
    expect(newPath).toMatch(/^A3_importtest_.*\.wav$/);
    expect(first.note_map.find(t => t.assignedNumber === 'Ding').audio_url).toBeUndefined();
    const { data: sound } = await supabaseAdmin.from('sound_samples').select('id, sha256, recorded_by, note, octave').eq('storage_path', newPath).single();
    expect(sound).toMatchObject({ recorded_by: admin.user.id, note: 'A', octave: 3 });
    expect(sound.sha256).toMatch(/^[0-9a-f]{64}$/);
    const { data: links } = await supabaseAdmin.from('handpan_sounds').select('sound_id, note_label').eq('user_handpan_id', firstId);
    expect(links).toEqual([{ sound_id: sound.id, note_label: '1' }]);

    // Same bytes again: no second upload
    const secondId = await importOnce();
    const { data: second } = await supabaseAdmin.from('user_handpans').select('name, note_map').eq('id', secondId).single();
    expect(second.name).toBe(`${NAME} (2)`);
    expect(second.note_map.find(t => t.assignedNumber === '1').audio_url).toBe(newPath);
    const { count } = await supabaseAdmin.from('sound_samples').select('id', { count: 'exact', head: true }).like('storage_path', `${audioPath.replace(/\.wav$/, '')}%`);
    expect(count).toBe(2); // the original and one copy
  });

  test('a link stops working once sharing stops, and odd links are refused clearly', async ({ page }) => {
    test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
    await supabaseAdmin.from('user_handpans').update({ share_token: null }).eq('id', handpan.id);
    const url = await appModuleUrl(page, '/js/features/handpan/handpan-import.js');
    const errors = await page.evaluate(async ({ url, token, userId }) => {
      const { importHandpanFromLink } = await import(url);
      const tryLink = (link) => importHandpanFromLink(link, { userId, forceCopy: true }).then(() => 'added', e => e.message);
      return Promise.all([
        tryLink(`https://panafide-staging.netlify.app/?handpan=${token}`),
        tryLink('https://example.com/?handpan=abcdefgh1234'),
        tryLink('https://panafide.com/#studio'),
        tryLink('not a link'),
      ]);
    }, { url, token, userId: admin.user.id });
    expect(errors).toEqual([
      'This handpan is no longer shared',
      "Links from example.com can't be added.",
      "That link isn't a handpan share link (it has no ?handpan=).",
      "That doesn't look like a handpan share link.",
    ]);
  });

  test('members who aren\'t admins don\'t get the field', async ({ browser }, testInfo) => {
    const member = await createTestUser(false);
    const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
    try {
      const memberPage = await context.newPage();
      await gotoStudio(memberPage);
      await loginAsTestUser(memberPage, member);
      await memberPage.evaluate(() => document.getElementById('myScalesBtn')?.click());
      await expect(memberPage.locator('#myScalesModal .hp-list-empty')).toBeVisible({ timeout: 15000 });
      await expect(memberPage.locator('#hpAddLinkInput')).toHaveCount(0);
    } finally {
      await context.close();
      await deleteTestUser(member.user.id);
    }
  });
});
