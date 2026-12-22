// @ts-check
// Playback with the screen off (js/engine/noteplayer.js): a locked iPhone fires timers
// late and unevenly, so there beats are scheduled seconds ahead on the audio clock.
// Simulated here by marking the page hidden and freezing it, as a late timer would.
const { test, expect } = require('./fixtures');
const { gotoStudio, clearGrid } = require('./helpers');

/** Each click the metronome schedules: its start time and the clock when it was scheduled. @param {import('@playwright/test').Page} page */
async function recordClicks(page) {
  await page.addInitScript(() => {
    const log = { starts: /** @type {{ when: number, now: number }[]} */ ([]), cancels: 0 };
    Object.defineProperty(window, 'clickLog', { value: log });
    const start = OscillatorNode.prototype.start;
    const stop = OscillatorNode.prototype.stop;
    OscillatorNode.prototype.start = function (when = 0) {
      log.starts.push({ when, now: this.context.currentTime });
      return start.call(this, when);
    };
    OscillatorNode.prototype.stop = function (...args) {
      if (!args.length) log.cancels++; // the metronome's own stop() always has a time
      return stop.apply(this, args);
    };
  });
}

/** @param {import('@playwright/test').Page} page @param {boolean} hidden */
const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

/** The page's main thread held, as a locked iPhone holds its timers @param {import('@playwright/test').Page} page @param {number} ms */
const freeze = (page, ms) => page.evaluate((t) => { const end = performance.now() + t; while (performance.now() < end) { /* busy */ } }, ms);

/** @param {import('@playwright/test').Page} page */
const clicks = page => page.evaluate(() => /** @type {any} */ (window).clickLog);

/** @param {import('@playwright/test').Page} page */
async function playMetronome(page) {
  await gotoStudio(page);
  await page.waitForSelector('.measure-row');
  await clearGrid(page, 'A');
  await page.keyboard.press('m');
  await page.keyboard.press('Space');
  await expect(page.locator('#mainTransport-A .t-play-btn')).toHaveClass(/playing/);
  await page.waitForTimeout(1000);
}

test('a locked iPhone: clicks stay even through a frozen timer, and Stop cancels what was scheduled ahead', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'Mobile Safari', 'iPhones only');
  await recordClicks(page);
  await playMetronome(page);

  await setHidden(page, true);
  await page.waitForTimeout(300);
  const { starts: ahead } = await clicks(page);
  expect(Math.max(...ahead.map((/** @type {{ when: number, now: number }} */ s) => s.when - s.now))).toBeGreaterThan(2); // seconds ahead

  await freeze(page, 2500);
  await page.waitForTimeout(500);
  await setHidden(page, false);
  await page.waitForTimeout(800);

  // Even spacing: no click bunched onto another after the freeze
  const times = (await clicks(page)).starts.map((/** @type {{ when: number }} */ s) => s.when).sort((/** @type {number} */ a, /** @type {number} */ b) => a - b);
  const unique = times.filter((/** @type {number} */ t, /** @type {number} */ i) => i === 0 || t - times[i - 1] > 0.001); // the screen's return re-schedules beats it cancelled
  const gaps = unique.slice(1).map((/** @type {number} */ t, /** @type {number} */ i) => t - unique[i]);
  const beat = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  expect(Math.min(...gaps)).toBeGreaterThan(beat * 0.8);
  expect(Math.max(...gaps)).toBeLessThan(beat * 1.2);

  // Stop while hidden: the clicks scheduled ahead are cancelled
  await setHidden(page, true);
  await page.waitForTimeout(300);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await clicks(page)).cancels).toBeGreaterThan(3);
});

test('other devices keep the short lookahead while hidden', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'Mobile Safari', 'iPhones schedule ahead');
  await recordClicks(page);
  await playMetronome(page);
  await setHidden(page, true);
  await page.waitForTimeout(1000);
  await page.keyboard.press('Space');
  const { starts, cancels } = await clicks(page);
  expect(Math.max(...starts.map((/** @type {{ when: number, now: number }} */ s) => s.when - s.now))).toBeLessThan(0.3);
  expect(cancels).toBe(0);
});
