// @ts-check
// Custom handpan setup: the calibration screens place tonefields exactly as
// the Studio will show them, bottom notes work with or without a bottom
// photo, and Adjust Tonefields gets out of the way.
const { test, expect } = require('./fixtures');
const { gotoStudio, appModuleUrl, SOURCE_MODULES_ONLY } = require('./helpers');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');

// A 2560×1600 landscape photo stands in for a handpan photo
const PHOTO = '/assets/images/backgrounds/cartoon-sky.jpg';
const PHOTO_ASPECT = 2560 / 1600;

async function openFineTune(page, noteMap = []) {
  await gotoStudio(page);
  await page.waitForSelector('.measure-row');
  const url = await appModuleUrl(page, '/js/features/calibration/calibration.js');
  await page.evaluate(async ({ url, photo, noteMap }) => {
    const { enterCalibrationMode } = await import(url);
    // A made-up id: autosaves fail quietly, which is fine here.
    enterCalibrationMode({ id: 'test-handpan', name: 'Test pan', top_image_url: photo, note_map: noteMap }, () => {});
  }, { url, photo: PHOTO, noteMap });
  await expect(page.locator('#calibrationOverlay')).toBeVisible();
  await expect.poll(() => page.locator('#calHandpanImage').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
}

test.describe('Custom handpan calibration', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'layout check; one project is enough');
    test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
  });

  test('the calibration box keeps the photo\u2019s shape, even on a short wide window', async ({ page }) => {
    // Short and wide: the old max-height squeezed the box and letterboxed the photo
    await page.setViewportSize({ width: 1400, height: 600 });
    await openFineTune(page);
    // The box takes the photo's shape just after it loads
    await expect.poll(async () => {
      const b = await page.locator('#calCanvasContainer').boundingBox();
      return b && b.width / b.height;
    }).toBeCloseTo(PHOTO_ASPECT, 1);
    const box = await page.locator('#calCanvasContainer').boundingBox();
    const img = await page.locator('#calHandpanImage').boundingBox();
    expect(Math.abs(img.width - box.width)).toBeLessThan(2);
    expect(Math.abs(img.height - box.height)).toBeLessThan(2);
  });

  test('bottom notes can be placed without a bottom photo', async ({ page }) => {
    await openFineTune(page, [{ id: 1, x: 50, y: 50, width: 12, height: 12, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' }]);
    const view = (name) => page.locator('#calViewSwitch').getByRole('button', { name });
    await expect(view('Pan')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#calTonefieldsLayer .tonefield')).toHaveCount(1);
    await expect(page.locator('.cal-side-hint')).toBeHidden(); // no bottom notes to explain yet

    await view('Bottom').click();
    await expect(view('Bottom')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#calCanvasContainer')).toHaveClass(/cal-mirrored/);
    await expect(page.locator('.cal-side-hint')).toContainText('no bottom photo');
    await expect(page.locator('#calTonefieldsLayer .tonefield')).toHaveCount(0); // the Ding is on top

    await page.locator('#headerAddTonefieldBtn').click(); // no menu here: only bottom notes
    await expect(page.locator('#calAddMenu')).toBeHidden();
    await expect(page.locator('#calTonefieldsLayer .tonefield')).toHaveCount(1);

    await view('Pan').click(); // back to the pan: the Ding, and the new note on the rim
    await expect(page.locator('#calCanvasContainer')).not.toHaveClass(/cal-mirrored/);
    await expect(page.locator('.cal-side-hint')).toContainText('Drag one to turn it');
    await expect(page.locator('#calTonefieldsLayer .tonefield')).toHaveCount(1);
    await expect(page.locator('.cal-arc-label')).toHaveCount(1);
  });
});

test('Adjust Tonefields closes the settings drawer and shows a Done bar', async ({ page }) => {
  await gotoStudio(page);
  await page.waitForSelector('.measure-row');
  const drawer = page.locator('#handpanSettingsDrawer');
  const tab = page.locator('.tab-btn[data-tab="handpanSettingsDrawer"]');
  if (await tab.isVisible()) await tab.click();
  else await page.locator('#scalePillBtn').click();
  await expect(drawer).toHaveClass(/open/);

  await page.locator('#calBtn').click();
  await expect(drawer).not.toHaveClass(/open/);
  await expect(page.locator('body')).toHaveClass(/calibrating/);
  const bar = page.locator('.hp-adjust-bar');
  await expect(bar).toBeVisible();

  await bar.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('body')).not.toHaveClass(/calibrating/);
  await expect(bar).toBeHidden();
  await expect(page.locator('#calBtn')).toHaveText('Adjust Tonefields');
});

test('first-time setup can add bottom notes, numbered after the top ones', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'flow check; one project is enough');
  test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
  // A silent stand-in microphone; notes are entered by hand ("Enter manually")
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream;
  });
  await gotoStudio(page);
  await page.waitForSelector('.measure-row');
  const url = await appModuleUrl(page, '/js/features/calibration/guided-calibration.js');
  await page.evaluate(async ({ url, photo }) => {
    const { startGuidedCalibration } = await import(url);
    startGuidedCalibration({ id: 'test-handpan', name: 'Test pan', top_image_url: photo, note_map: [] }, () => {}, () => {});
  }, { url, photo: PHOTO });

  const canvas = page.locator('#guidedCalCanvasContainer');
  const status = page.locator('#guidedCalStatus');
  async function placeNote(note, octave, at) {
    await page.locator('#gcalManualToggle').click();
    await page.locator('#gcalManualNote').selectOption(note);
    await page.locator('#gcalManualOctave').selectOption(String(octave));
    await page.locator('#gcalManualUseBtn').click();
    await expect(canvas).toHaveClass(/gcal-tappable/);
    const box = await canvas.boundingBox();
    await page.mouse.click(box.x + box.width * at.x, box.y + box.height * at.y);
  }

  await page.locator('#gcalModeSystemBtn').click();
  await page.locator('#gcalStartBtn').click();
  await placeNote('D', 3, { x: 0.5, y: 0.5 });           // Ding
  await expect(status).toContainText('Play another note');
  await placeNote('E', 4, { x: 0.5, y: 0.2 });           // top note 1
  await expect(status).toContainText('1 note added');
  await page.locator('#gcalDoneBtn').click();

  await page.locator('#gcalBottomBtn').click();
  await expect(status).toContainText('Play a bottom note');
  await expect(status).toContainText('No bottom photo');
  // The merged view: the top as it is, its notes faded for orientation
  await expect(canvas).not.toHaveClass(/cal-mirrored/);
  // Drawn as Calibrate's tonefields, at the size they're saved with (11% of the frame)
  const context = page.locator('#guidedCalDotsLayer .tonefield.gcal-note-context');
  await expect(context).toHaveCount(2);
  await expect(context.locator('.tf-label')).toHaveText(['D3', 'E4']);
  const [dot, layer] = [await context.first().boundingBox(), await page.locator('#guidedCalDotsLayer').boundingBox()];
  expect(dot.width / layer.width).toBeCloseTo(0.11, 2);

  await placeNote('C', 5, { x: 0.9, y: 0.5 });           // bottom note, on the right of the rim
  await expect(status).toContainText('1 bottom note added');
  const arc = page.locator('#guidedCalDotsLayer .cal-arc-label');
  await expect(arc).toHaveText('C5');
  const [arcBox, frame] = [await arc.boundingBox(), await page.locator('#guidedCalDotsLayer').boundingBox()];
  expect((arcBox.x + arcBox.width / 2 - frame.x) / frame.width).toBeGreaterThan(0.85); // drawn where tapped
  await page.locator('#gcalDoneBtn').click();

  // The summary: Calibrate's strip chips, bottom notes after a divider
  const chips = page.locator('.gcal-summary-strip .cal-chip');
  await expect(chips).toHaveText(['DingD3', '1E4', '2C5']);
  await expect(page.locator('.gcal-summary-strip .cal-strip-divider')).toHaveText('Bottom');
  await expect(chips.nth(2)).toHaveAttribute('aria-label', 'Note 2 · bottom, C5');
  await expect(status).not.toContainText(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u); // no emoji
});

// Where a tonefield sits as a fraction of the photo under it: the number that
// has to match between the Studio and the Calibrate Handpan screen.
// Retries: the Studio can redraw its dots just after loading a handpan, which
// briefly detaches the one being measured.
async function onPhoto(page, tonefield, photo) {
  let result;
  await expect(async () => {
    const t = await page.locator(tonefield).boundingBox();
    const p = await page.locator(photo).boundingBox();
    expect(t && p).toBeTruthy();
    result = { x: (t.x + t.width / 2 - p.x) / p.width, y: (t.y + t.height / 2 - p.y) / p.height, w: t.width / p.width };
  }).toPass({ timeout: 10000 });
  return result;
}

test('Calibrate Handpan shows tonefields exactly where the Studio does', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'webkit' || testInfo.project.name === 'firefox', 'chromium and the phones are enough');
  test.setTimeout(120000);
  const user = await createTestUser();
  const noteMap = [
    { id: 1, x: 50, y: 50, width: 20, height: 20, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' },
    { id: 2, x: 88, y: 14, width: 12, height: 12, note: 'A', octave: 3, assignedNumber: '1', side: 'top' },
    { id: 3, x: 12, y: 75, width: 12, height: 12, note: 'C', octave: 4, assignedNumber: '2', side: 'top' },
  ];
  const { data: hp, error } = await supabaseAdmin.from('user_handpans').insert({
    user_id: user.user.id, name: 'Frame Test', builder: 'Frame', scale_name: 'Test',
    top_image_url: new URL('/assets/images/handpan-for-groovepan.png', testInfo.project.use.baseURL).href,
    note_map: noteMap, is_active: true,
  }).select().single();
  if (error) throw error;
  try {
    await loginAsTestUser(page, user);
    await page.evaluate(() => { location.hash = '#studio'; });
    await page.waitForSelector('.measure-row');
    await expect(page.locator(`#scaleSelect option[value="custom:${hp.id}"]`)).toHaveCount(1, { timeout: 15000 });
    await page.evaluate((v) => {
      const s = document.getElementById('scaleSelect');
      s.value = v;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }, `custom:${hp.id}`);
    // The custom map has replaced the default scale's (its Ding sits at exactly 50%)
    await expect(page.locator('#handpanOverlay .hp-dot[data-note="Ding"]')).toHaveCSS('left', /.+/);
    await expect.poll(() => page.locator('#handpanOverlay .hp-dot[data-note="1"]').evaluate(d => d.style.left), { timeout: 15000 }).toBe('88%');
    await page.waitForTimeout(300); // the photo has its final size

    const studio = {};
    for (const n of ['Ding', '1', '2']) studio[n] = await onPhoto(page, `#handpanOverlay .hp-dot[data-note="${n}"]`, '#handpanImg');

    const tab = page.locator('.tab-btn[data-tab="handpanSettingsDrawer"]');
    if (await tab.isVisible()) await tab.click();
    else await page.locator('#scalePillBtn').click();
    await page.locator('#calibrateHandpanBtn').click();
    await expect(page.locator('#calibrationOverlay')).toBeVisible();
    await expect(page.locator('#calTonefieldsLayer .tonefield')).toHaveCount(3);
    await page.waitForTimeout(300); // the frame is set a frame after the photo loads

    for (const [n, id] of [['Ding', 1], ['1', 2], ['2', 3]]) {
      const cal = await onPhoto(page, `#tf-${id}`, '#calHandpanImage');
      expect(cal.x, `${n} across`).toBeCloseTo(studio[n].x, 2);
      expect(cal.y, `${n} down`).toBeCloseTo(studio[n].y, 2);
      expect(cal.w, `${n} size`).toBeCloseTo(studio[n].w, 2);
    }
  } finally {
    await supabaseAdmin.from('user_handpans').delete().eq('id', hp.id);
    await deleteTestUser(user.user.id);
  }
});
