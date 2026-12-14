// @ts-check
// Calibrate's merged view: bottom notes as arcs around the rim, exactly where
// the Studio's merged view puts them (js/features/calibration/perimeter-arc.js), and draggable
// around the edge.
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');

const NOTE_MAP = [
  { id: 1, x: 50, y: 50, width: 20, height: 20, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' },
  { id: 2, x: 85, y: 50, width: 12, height: 12, note: 'C', octave: 5, assignedNumber: '1', side: 'bottom' },
  { id: 3, x: 30, y: 80, width: 12, height: 12, note: 'D', octave: 5, assignedNumber: '2', side: 'bottom' },
];

// An element's centre as a fraction of the photo under it
async function onPhoto(page, label, photo) {
  let result;
  await expect(async () => {
    const t = await page.locator(label).boundingBox();
    const p = await page.locator(photo).boundingBox();
    expect(t && p).toBeTruthy();
    result = { x: (t.x + t.width / 2 - p.x) / p.width, y: (t.y + t.height / 2 - p.y) / p.height };
  }).toPass({ timeout: 10000 });
  return result;
}

test('Calibrate\'s merged view puts bottom notes where the Studio does, and drags them around the rim', async ({ page }, testInfo) => {
  test.skip(!['chromium', 'Mobile Chrome', 'Mobile Safari'].includes(testInfo.project.name), 'layout check; chromium and two phones are enough');
  test.setTimeout(120000);
  const user = await createTestUser();
  const { data: hp, error } = await supabaseAdmin.from('user_handpans').insert({
    user_id: user.user.id, name: 'Merged Test', builder: 'Test', scale_name: 'Test',
    top_image_url: new URL('/assets/images/handpan-for-groovepan.png', testInfo.project.use.baseURL).href,
    note_map: NOTE_MAP, is_active: true,
  }).select().single();
  if (error) throw error;
  try {
    await page.addInitScript(() => localStorage.setItem('gp_handpanSide', 'perimeter'));
    await loginAsTestUser(page, user);
    await page.evaluate(() => { location.hash = '#studio'; });
    await page.waitForSelector('.measure-row');
    await expect(page.locator(`#scaleSelect option[value="custom:${hp.id}"]`)).toHaveCount(1, { timeout: 15000 });
    await page.evaluate((v) => {
      const s = document.getElementById('scaleSelect');
      s.value = v;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }, `custom:${hp.id}`);
    // The arcs themselves (a text label's box is shifted by its font)
    const studioArc = (n) => `.hp-perimeter-svg .hp-arc[data-note="${n}"]`;
    await expect(page.locator(studioArc('1'))).toHaveCount(1, { timeout: 15000 });
    await page.waitForTimeout(300); // the photo has its final size
    const studio = { 2: await onPhoto(page, studioArc('1'), '#handpanImg'), 3: await onPhoto(page, studioArc('2'), '#handpanImg') };

    const tab = page.locator('.tab-btn[data-tab="handpanSettingsDrawer"]');
    if (await tab.isVisible()) await tab.click();
    else await page.locator('#scalePillBtn').click();
    await page.locator('#calibrateHandpanBtn').click();
    await expect(page.locator('#calibrationOverlay')).toBeVisible();

    // Opens merged: the top's Ding as a tonefield, the bottom notes on the rim
    await expect(page.locator('#calViewSwitch').getByRole('button')).toHaveText(['Pan', 'Bottom']);
    await expect(page.locator('#calViewSwitch').getByRole('button', { name: 'Pan' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#calTonefieldsLayer .tonefield')).toHaveCount(1);
    await expect(page.locator('.cal-arc-label')).toHaveText(['C5', 'D5']);
    // The frame is set a frame after the photo loads (later on a busy machine)
    await expect(async () => {
      for (const id of [2, 3]) {
        const cal = await onPhoto(page, `.cal-arc[data-id="${id}"]`, '#calHandpanImage');
        expect(cal.x, `note ${id} across`).toBeCloseTo(studio[id].x, 2);
        expect(cal.y, `note ${id} down`).toBeCloseTo(studio[id].y, 2);
      }
    }).toPass({ timeout: 10000 });

    // Selecting one opens its settings; dragging moves it around the rim
    const label = page.locator('.cal-arc-label[data-id="2"]');
    const from = await label.boundingBox();
    const photo = await page.locator('#calHandpanImage').boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await expect(page.locator('#calNoteName')).toHaveText('C5');
    // To the top of the pan
    await page.mouse.move(photo.x + photo.width / 2, photo.y + photo.height * 0.05, { steps: 8 });
    await page.mouse.up();
    await expect(page.locator('#calSaveStatus')).toHaveText('All changes saved', { timeout: 10000 });

    const { data } = await supabaseAdmin.from('user_handpans').select('note_map').eq('id', hp.id).single();
    const moved = data.note_map.find(t => t.id === 2);
    expect(Math.hypot(moved.x - 50, moved.y - 50)).toBeCloseTo(35, 1); // same distance from the centre
    expect(moved.x).toBeCloseTo(50, 0); // now at the top
    expect(moved.y).toBeLessThan(20);
    expect(data.note_map.find(t => t.id === 3)).toMatchObject({ x: 30, y: 80 });

    // Add asks top or bottom; a top note goes on the photo
    const add = page.locator('#headerAddTonefieldBtn');
    await add.click();
    await expect(add).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('menuitem', { name: /Top note/ }).click();
    await expect(page.locator('#calAddMenu')).toBeHidden();
    await expect(page.locator('#calTonefieldsLayer .tonefield')).toHaveCount(2);

    // A bottom note goes on the rim, clear of the other bottom notes, 35 from the centre
    await add.click();
    await page.getByRole('menuitem', { name: /Bottom note/ }).click();
    await expect(page.locator('.cal-arc-label')).toHaveCount(3);
    await expect(page.locator('.cal-arc-label.selected')).toHaveCount(1);
    await expect(page.locator('#calSaveStatus')).toHaveText('All changes saved', { timeout: 10000 });
    const { data: after } = await supabaseAdmin.from('user_handpans').select('note_map').eq('id', hp.id).single();
    expect(after.note_map.filter(t => t.side === 'top')).toHaveLength(2);
    const bottoms = after.note_map.filter(t => t.side === 'bottom');
    expect(bottoms).toHaveLength(3);
    const added = bottoms.find(t => t.id !== 2 && t.id !== 3);
    expect(Math.hypot(added.x - 50, added.y - 50)).toBeCloseTo(35, 1);
    const angle = (t) => Math.atan2(t.y - 50, 50 - t.x) * 180 / Math.PI; // as drawn on the rim
    for (const other of bottoms.filter(t => t !== added)) {
      const d = Math.abs(angle(added) - angle(other)) % 360;
      expect(Math.min(d, 360 - d), `clear of note ${other.id}`).toBeGreaterThan(90);
    }
  } finally {
    await deleteTestUser(user.user.id);
  }
});
