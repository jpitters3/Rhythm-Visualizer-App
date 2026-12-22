// @ts-check
// Built-in note samples (js/engine/noteplayer.js): some files carry a suffix
// (As3-laSirena.wav). After a file move the lookup found none, and those notes
// went silent on custom handpans while plain names (Bb3.wav) still played.
const { test, expect } = require('./fixtures');
const { gotoStudio } = require('./helpers');

test('a pitch whose sample file has a suffix loads that file', async ({ page }) => {
  await gotoStudio(page);
  const asked = [];
  page.on('request', r => { if (r.url().includes('/assets/audio/')) asked.push(decodeURIComponent(r.url().split('/').pop() || '')); });
  await page.evaluate(async () => {
    const player = await import(`${location.origin}/js/engine/noteplayer.js`);
    await player.unlockAudio();
    await player.ensureNoteSampleLoaded('A#3');
  });
  await expect.poll(() => asked).toContain('As3-laSirena.wav');
  expect(asked).not.toContain('As3.wav');
});
