// @ts-check
// Calibrate's layout (plan/calibrate-redesign.md): the note panel sits beside
// the pan (a sheet below it on ≤900px), never over it; the rim notes stay on
// screen; photo rotation lives in the ⋯ menu.
const { test, expect } = require('./fixtures');
const { deleteTestUser } = require('./utils/auth-helper');
const { openCalibrate } = require('./utils/calibrate-helper');
const { gotoStudio, appModuleUrl, SOURCE_MODULES_ONLY } = require('./helpers');

const NOTE_MAP = [
  { id: 1, x: 50, y: 50, width: 20, height: 20, note: 'D', octave: 3, assignedNumber: 'Ding', side: 'top' },
  { id: 2, x: 70, y: 30, width: 12, height: 12, note: 'A', octave: 3, assignedNumber: '1', side: 'top' },
  { id: 3, x: 50, y: 85, width: 12, height: 12, note: 'C', octave: 5, assignedNumber: '2', side: 'bottom' },
  { id: 4, x: 15, y: 50, width: 12, height: 12, note: 'D', octave: 5, assignedNumber: '3', side: 'bottom' },
];

const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (a, b) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1;

// The note header's buttons sit apart, show their whole label and stay in the panel
async function expectTidyNoteHeader(page, sizeName) {
  const panel = await page.locator('#calPropertiesPanel').boundingBox();
  const buttons = [];
  for (const sel of ['#calFlipNote', '#calNextNote', '#deleteTonefieldBtn', '#calNoteClose']) {
    const el = page.locator(sel);
    if (!await el.isVisible()) continue;
    buttons.push({ sel, box: await el.boundingBox() });
    const clipped = await el.evaluate(b => b.scrollWidth > b.clientWidth + 1);
    expect(clipped, `${sizeName}: ${sel} label fits`).toBe(false);
  }
  for (const [i, a] of buttons.entries()) {
    expect(inside(a.box, panel), `${sizeName}: ${a.sel} inside the panel`).toBe(true);
    for (const b of buttons.slice(i + 1)) expect(overlaps(a.box, b.box), `${sizeName}: ${a.sel} clear of ${b.sel}`).toBe(false);
  }
}

const SIZES = {
  chromium: [{ name: 'desktop', width: 1440, height: 900 }, { name: 'laptop', width: 1280, height: 800 }, { name: 'tablet', width: 820, height: 1180 }],
  'Mobile Chrome': [{ name: 'phone' }],
  'Mobile Safari': [{ name: 'phone' }],
};

test('Calibrate keeps the pan clear of the note panel, on desktop, tablet and phone', async ({ page }, testInfo) => {
  const sizes = SIZES[testInfo.project.name];
  test.skip(!sizes, 'layout check; chromium and two phones are enough');
  test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
  test.setTimeout(120_000);
  const { user } = await openCalibrate(page, testInfo, NOTE_MAP, { name: 'Layout Test D Kurd' });
  try {
    const box = (sel) => page.locator(sel).boundingBox();
    for (const size of sizes) {
      if (size.width) await page.setViewportSize({ width: size.width, height: size.height });
      for (const selected of [null, '#tf-2', '.cal-arc-label[data-id="3"]']) {
        if (selected) await page.locator(selected).click();
        await expect(page.locator('#calNoteProps')).toBeVisible({ visible: !!selected });
        // The layout settles a frame after a resize
        await expect(async () => {
          const photo = await box('#calHandpanImage');
          const panel = await box('#calPropertiesPanel'); // null: no sheet on a phone without a note
          const stage = await box('#calStage');
          expect(photo && stage).toBeTruthy();
          if (panel) expect(overlaps(photo, panel), `${size.name}: panel over the pan (${selected ?? 'nothing selected'})`).toBe(false);
          expect(inside(photo, stage), `${size.name}: the pan fits its room`).toBe(true);
          expect(photo.width, `${size.name}: the pan isn't squeezed away`).toBeGreaterThan(240);
          const strip = await box('#calNoteStrip');
          const view = page.viewportSize();
          expect(strip && !overlaps(photo, strip), `${size.name}: note strip clear of the pan`).toBe(true);
          expect(strip.y + strip.height, `${size.name}: note strip on screen`).toBeLessThanOrEqual(view.height);
          for (const label of await page.locator('.cal-arc-label').all()) {
            expect(inside(await label.boundingBox(), stage), `${size.name}: rim note on screen`).toBe(true);
          }
          if (selected) await expectTidyNoteHeader(page, size.name);
        }).toPass({ timeout: 10_000 });
      }
      const isSheet = !size.width || size.width <= 900;
      if (isSheet) {
        // ≤900px: the sheet's handle opens pitch and shape; the pan shrinks, still uncovered
        await page.locator('#tf-2').click();
        const peekWidth = (await box('#calHandpanImage')).width;
        await expect(page.locator('#calPitchUp')).toBeHidden();
        const handle = page.locator('#calSheetHandle');
        await handle.click();
        await expect(handle).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('#calPitchUp')).toBeVisible();
        await expect(async () => {
          const photo = await box('#calHandpanImage');
          expect(photo.width).toBeLessThan(peekWidth);
          expect(overlaps(photo, await box('#calPropertiesPanel'))).toBe(false);
        }).toPass({ timeout: 10_000 });
        await handle.click();
      }
      await page.mouse.click(5, (await box('#calStage')).y + 5); // deselect
      if (isSheet) await expect(page.locator('#calPropertiesPanel')).toBeHidden(); // no sheet without a note
    }

    // The strip lists the notes in the view: all four on Pan, only the bottom two in Bottom
    await expect(page.locator('#calNoteStrip .cal-chip')).toHaveCount(4);
    await page.locator('#calViewSwitch').getByRole('button', { name: 'Bottom' }).click();
    await expect(page.locator('#calNoteStrip .cal-chip')).toHaveText(['2C5', '3D5']);
    await page.locator('#calViewSwitch').getByRole('button', { name: 'Pan' }).click();

    // Photo rotation is in the ⋯ menu; Escape closes it
    const more = page.locator('#calMoreBtn');
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#calImgRotInput')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#calMoreMenu')).toBeHidden();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('the setup wizard uses the same layout: its panel never covers the pan', async ({ page }, testInfo) => {
  const sizes = SIZES[testInfo.project.name];
  test.skip(!sizes, 'layout check; chromium and two phones are enough');
  test.skip(SOURCE_MODULES_ONLY, 'imports app modules: dev server only');
  await gotoStudio(page);
  const url = await appModuleUrl(page, '/js/features/calibration/guided-calibration.js');
  const hp = {
    id: 'layout-test', name: 'Wizard Layout D Kurd', note_map: [],
    top_image_url: new URL('/assets/images/handpan-for-groovepan.png', testInfo.project.use.baseURL).href,
  };
  await page.evaluate(async ({ url, hp }) => {
    const { startGuidedCalibration } = await import(url);
    startGuidedCalibration(hp, () => {}, () => {});
  }, { url, hp });
  await expect(page.locator('#guidedCalOverlay')).toBeVisible();
  await expect(page.locator('#guidedCalName')).toHaveText('Wizard Layout D Kurd');

  const box = (sel) => page.locator(sel).boundingBox();
  for (const size of sizes) {
    if (size.width) await page.setViewportSize({ width: size.width, height: size.height });
    await expect(async () => {
      const photo = await box('#guidedCalImage');
      const panel = await box('.guided-cal-panel');
      const stage = await box('#guidedCalStage');
      expect(photo && panel && stage).toBeTruthy();
      expect(overlaps(photo, panel), `${size.name}: panel over the pan`).toBe(false);
      expect(inside(photo, stage), `${size.name}: the pan fits its room`).toBe(true);
    }).toPass({ timeout: 10_000 });
  }
  await page.locator('#guidedCalCloseBtn').click();
  await expect(page.locator('#guidedCalOverlay')).toBeHidden();
});
