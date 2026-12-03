// @ts-check
// My Handpans: the left sidepanel listing a player's custom handpans (was the
// My Scales modal), with photo cards, Use and Duplicate.
const path = require('path');
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');

const NOTE_MAP = [
  { id: 1, x: 50, y: 50, width: 20, height: 20, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' },
  { id: 2, x: 70, y: 30, width: 12, height: 12, note: 'A', octave: 3, assignedNumber: '1', side: 'top' },
  { id: 3, x: 30, y: 70, width: 12, height: 12, note: 'C', octave: 4, assignedNumber: '2', side: 'bottom' },
];

test.describe('My Handpans', () => {
  let user;

  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium' && testInfo.project.name !== 'Mobile Chrome', 'chromium and one phone are enough');
    user = await createTestUser(true); // admin: Panafide+ features, so Duplicate isn't gated
    const { error } = await supabaseAdmin.from('user_handpans').insert({
      user_id: user.user.id, name: 'Test Makers D Kurd', builder: 'Test Makers', scale_name: 'D Kurd',
      top_image_url: new URL('/assets/images/handpan-for-groovepan.png', testInfo.project.use.baseURL).href,
      note_map: NOTE_MAP, is_active: false,
    });
    if (error) throw error;
    await loginAsTestUser(page, user);
    await page.evaluate(() => { location.hash = '#studio'; });
    await page.waitForSelector('.measure-row');
  });

  test.afterEach(async () => {
    if (user) await deleteTestUser(user.user.id); // their handpans go with them
    user = undefined;
  });

  test('opens from the left as a sidepanel, with photo cards', async ({ page }) => {
    // Another sidepanel first: opening My Handpans closes it
    await page.evaluate(() => document.getElementById('toggleSidebarBtn')?.click());
    await expect(page.locator('#courseSidebar')).toHaveClass(/open/);

    await page.evaluate(() => document.getElementById('myScalesBtn')?.click());
    const panel = page.locator('#myScalesModal');
    await expect(panel).toHaveClass(/open/);
    await expect(page.locator('#courseSidebar')).not.toHaveClass(/open/);
    await expect(panel.locator('.sidebar-header h3')).toHaveText('My Handpans');
    const box = await panel.boundingBox();
    expect(box.x).toBeLessThanOrEqual(1); // from the left edge

    const card = panel.locator('.hp-card', { hasText: 'Test Makers D Kurd' });
    await expect(card).toBeVisible({ timeout: 15000 });
    await expect(card.locator('.hp-card-meta')).toHaveText('Test Makers · D Kurd');
    await expect(card.locator('.hp-card-badges span')).toHaveText(['3 notes', '1 bottom']);
    await expect(card.locator('.hp-card-photo img')).toHaveJSProperty('complete', true);
    expect(await card.locator('.hp-card-photo img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);

    await page.locator('#closeMyScalesBtn').click();
    await expect(panel).not.toHaveClass(/open/);
  });

  test('a failed background removal still creates the handpan, with the real reason', async ({ page }) => {
    // As remove.bg answers when the account is out of credits
    await page.route('**/functions/v1/remove-background', route => route.fulfill({
      status: 500, contentType: 'application/json',
      body: JSON.stringify({ error: 'remove.bg error (402): Insufficient credits' }),
    }));
    await page.evaluate(() => document.getElementById('myScalesBtn')?.click());
    await page.locator('#createHandpanBtn').click();
    await page.fill('#hpBuilderName', 'Fallback Makers');
    await page.fill('#hpScaleName', 'C Major');
    await page.setInputFiles('#hpTopImage', path.join(__dirname, '../public/assets/images/handpan-for-groovepan.png'));
    await page.locator('#saveNewHandpanBtn').click();

    const notice = page.locator('#confirmModal');
    await expect(notice).toHaveClass(/open/, { timeout: 15000 });
    await expect(notice).toContainText("couldn't remove your photo's background");
    await expect(notice).toContainText('Insufficient credits'); // not "non-2xx status code"
    await page.locator('#confirmOkBtn').click();

    await expect(page.locator('#guidedCalOverlay')).toBeVisible({ timeout: 15000 }); // on to setup
    const { data } = await supabaseAdmin.from('user_handpans').select('top_image_url').eq('user_id', user.user.id).eq('builder', 'Fallback Makers').single();
    expect(data.top_image_url).toContain('/handpan-images/');
    const photo = await fetch(data.top_image_url);
    expect(photo.ok).toBe(true);
    await supabaseAdmin.storage.from('handpan-images').remove([data.top_image_url.split('/handpan-images/')[1]]);
  });

  test('Duplicate adds a copy, and Use switches the Studio to it', async ({ page }) => {
    await page.evaluate(() => document.getElementById('myScalesBtn')?.click());
    const panel = page.locator('#myScalesModal');
    const original = panel.locator('.hp-card', { hasText: 'Test Makers D Kurd' });
    await expect(original).toBeVisible({ timeout: 15000 });

    await original.getByRole('button', { name: /^Duplicate/ }).click();
    const copy = panel.locator('.hp-card', { hasText: 'D Kurd (copy)' });
    await expect(copy).toBeVisible();
    await expect(copy.locator('.hp-card-badges')).toContainText('Copy');

    const { data: rows } = await supabaseAdmin.from('user_handpans')
      .select('id, name, note_map, top_image_url, copied_from').eq('user_id', user.user.id);
    const saved = rows.find(r => r.name.includes('(copy)'));
    const source = rows.find(r => !r.name.includes('(copy)'));
    expect(saved.note_map).toEqual(source.note_map);
    expect(saved.top_image_url).toBe(source.top_image_url); // the photo is shared, not re-uploaded
    expect(saved.copied_from).toEqual({ env: 'self', id: source.id });

    await copy.getByRole('button', { name: 'Use', exact: true }).click();
    await expect(panel).not.toHaveClass(/open/);
    await expect(page.locator('#scaleSelect')).toHaveValue(`custom:${saved.id}`);
    await expect.poll(() => page.locator('#handpanOverlay .hp-dot[data-note="1"]').evaluate(d => d.style.left), { timeout: 15000 }).toBe('70%');

    await page.evaluate(() => document.getElementById('myScalesBtn')?.click());
    await expect(panel.locator('.hp-card.in-use')).toContainText('D Kurd (copy)');
    await expect(panel.locator('.hp-card.in-use').getByRole('button', { name: 'In use' })).toBeDisabled();
  });
});
