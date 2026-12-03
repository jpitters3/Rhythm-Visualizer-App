// @ts-check
// iPhone silent switch (js/ios-audio.js): the page asks iOS to treat its
// sound as media playback, so the switch doesn't mute it, and switches to
// play-and-record only while the microphone is open.
const { test, expect } = require('./fixtures');

// A stand-in for Safari's navigator.audioSession (iOS 16.4+), and a fake mic.
async function stubAudioSession(page, { micFails = false } = {}) {
  await page.addInitScript(({ micFails }) => {
    const log = [];
    const session = { log };
    let type = 'auto';
    Object.defineProperty(session, 'type', {
      get: () => type,
      set: (t) => { type = t; log.push(t); },
    });
    Object.defineProperty(navigator, 'audioSession', { value: session, configurable: true });
    navigator.mediaDevices.getUserMedia = async () => {
      if (micFails) throw new DOMException('Denied', 'NotAllowedError');
      const ctx = new AudioContext();
      return ctx.createMediaStreamDestination().stream;
    };
  }, { micFails });
}

test.describe('iPhone silent switch', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'logic check; real silent-switch behaviour needs an iPhone');
  });

  test('the page asks for media playback from the start', async ({ page }) => {
    await stubAudioSession(page);
    await page.goto('/#studio');
    await expect.poll(() => page.evaluate(() => navigator.audioSession.type)).toBe('playback');
  });

  test('the mic switches to play-and-record and back when it closes', async ({ page }) => {
    await stubAudioSession(page);
    await page.goto('/#studio');
    const types = await page.evaluate(async () => {
      const { openMic } = await import('/js/ios-audio.js');
      const seen = [];
      const stream = await openMic({ audio: true });
      seen.push(navigator.audioSession.type);
      const second = await openMic({ audio: true }); // two features listening at once
      stream.getAudioTracks().forEach(t => t.stop());
      seen.push(navigator.audioSession.type); // still recording: the second mic is open
      second.getAudioTracks().forEach(t => t.stop());
      seen.push(navigator.audioSession.type);
      return seen;
    });
    expect(types).toEqual(['play-and-record', 'play-and-record', 'playback']);
  });

  test('a refused mic goes back to playback', async ({ page }) => {
    await stubAudioSession(page, { micFails: true });
    await page.goto('/#studio');
    const result = await page.evaluate(async () => {
      const { openMic } = await import('/js/ios-audio.js');
      try { await openMic({ audio: true }); return 'opened'; } catch (err) { return err.name; }
    });
    expect(result).toBe('NotAllowedError');
    expect(await page.evaluate(() => navigator.audioSession.type)).toBe('playback');
  });
});

// Safari's real audioSession (Playwright's WebKit has it), set once the app starts.
test('WebKit: the real audioSession is set to playback', async ({ page, browserName }) => {
  test.skip(browserName !== 'webkit', 'WebKit only');
  await page.goto('/#studio');
  test.skip(!await page.evaluate(() => 'audioSession' in navigator), 'this WebKit build has no audioSession');
  await expect.poll(() => page.evaluate(() => navigator.audioSession.type), { timeout: 20000 }).toBe('playback');
});
