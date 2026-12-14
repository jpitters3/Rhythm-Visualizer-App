// @ts-check
// iPhone silent switch (js/audio/ios-audio.js): the page asks iOS to treat its
// sound as media playback, so the switch doesn't mute it, and switches to
// play-and-record only while the microphone is open.
const { test, expect } = require('./fixtures');
const { gotoStudio } = require('./helpers');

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
});

// Safari's real audioSession (Playwright's WebKit has it), set once the app starts.
test('WebKit: the real audioSession is set to playback', async ({ page, browserName }) => {
  test.skip(browserName !== 'webkit', 'WebKit only');
  await page.goto('/#studio');
  test.skip(!await page.evaluate(() => 'audioSession' in navigator), 'this WebKit build has no audioSession');
  await expect.poll(() => page.evaluate(() => navigator.audioSession.type), { timeout: 20000 }).toBe('playback');
});

// A phone call puts iOS audio in an 'interrupted' state; the app used to only
// recover from 'suspended', so sound stayed off until a reload.
//
// The harness (injected before the app loads) records each AudioContext the app
// makes and, on a 'test:interrupt' event, fakes iOS's interruption on it.
// Results go to <html data-test-audio>, so nothing is imported from the app and
// it works on the built site too.
async function phoneCallHarness(page) {
  await page.addInitScript(() => {
    const contexts = [];
    const Native = window.AudioContext;
    window.AudioContext = class extends Native {
      constructor(...args) {
        super(...args);
        contexts.push(this);
      }
    };
    let inGesture = false;
    addEventListener('pointerdown', () => { inGesture = true; }, { capture: true });
    const report = (ctx) => {
      document.documentElement.dataset.testAudio = JSON.stringify({ state: ctx.state, resumes: ctx.resumes });
    };
    document.addEventListener('test:interrupt', (e) => {
      const ctx = contexts.at(-1);
      if (!ctx) return;
      let state = 'interrupted';
      inGesture = false;
      Object.defineProperty(ctx, 'state', { get: () => state, configurable: true });
      ctx.resumes = 0;
      // iOS refuses a resume outside a gesture; a refusing harness models that.
      ctx.resume = async () => {
        ctx.resumes++;
        if (!e.detail?.refuseOutsideGesture || inGesture) state = 'running';
        report(ctx);
      };
      report(ctx);
      ctx.dispatchEvent(new Event('statechange'));
    });
  });
}

const audio = async (page) => JSON.parse(await page.locator('html').getAttribute('data-test-audio') || '{}');

async function interruptAfterUnlock(page, detail = {}) {
  await page.goto('/#studio');
  await page.waitForSelector('.measure-row');
  await page.locator('body').click({ position: { x: 5, y: 5 } }); // the unlocking gesture
  await page.waitForTimeout(300);
  await page.evaluate((d) => document.dispatchEvent(new CustomEvent('test:interrupt', { detail: d })), detail);
}

test.describe('after a phone call', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'logic check; real interruptions need an iPhone');
  });

  test('the context is resumed as soon as it reports the interruption', async ({ page }) => {
    await phoneCallHarness(page);
    await interruptAfterUnlock(page);
    await expect.poll(async () => (await audio(page)).state).toBe('running');
  });

  test('if iOS refuses, the next tap brings sound back', async ({ page }) => {
    await phoneCallHarness(page);
    await interruptAfterUnlock(page, { refuseOutsideGesture: true });
    await expect.poll(async () => (await audio(page)).resumes).toBeGreaterThanOrEqual(1);
    expect((await audio(page)).state).toBe('interrupted'); // refused without a tap
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await expect.poll(async () => (await audio(page)).state).toBe('running');
  });

  test('coming back to the app tries to resume too', async ({ page }) => {
    await phoneCallHarness(page);
    await interruptAfterUnlock(page, { refuseOutsideGesture: true });
    await expect.poll(async () => (await audio(page)).resumes).toBeGreaterThanOrEqual(1);
    const before = (await audio(page)).resumes;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(async () => (await audio(page)).resumes).toBeGreaterThan(before);
  });
});

// Samples used to load only after the first touch, so opening the Studio and
// tapping the Ding straight away gave a few silent taps.
test.describe('the first tap on the pan', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!['chromium', 'Mobile Chrome'].includes(testInfo.project.name), 'logic check; Chromium desktop and phone');
  });

  test('samples load before any touch, and the first tap plays', async ({ page }, testInfo) => {
    await page.addInitScript(() => {
      const seen = { decoded: 0, notes: 0 };
      const report = () => { document.documentElement.dataset.testSound = JSON.stringify(seen); };
      const decode = BaseAudioContext.prototype.decodeAudioData;
      BaseAudioContext.prototype.decodeAudioData = function (...args) {
        return decode.apply(this, args).then((buf) => { seen.decoded++; report(); return buf; });
      };
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.buffer?.length > 1) { seen.notes++; report(); } // not the 1-sample keep-alive ping
        return start.apply(this, args);
      };
    });
    const sound = async () => JSON.parse(await page.locator('html').getAttribute('data-test-sound') || '{}');

    await gotoStudio(page);
    await page.waitForSelector('.measure-row');
    await expect.poll(async () => (await sound()).decoded ?? 0, { timeout: 15000 }).toBeGreaterThan(5);
    expect((await sound()).notes ?? 0).toBe(0);

    const ding = page.locator('.hp-dot[data-note="Ding"]').first();
    if (testInfo.project.use.hasTouch) await ding.tap({ force: true });
    else await ding.click({ force: true });
    await expect.poll(async () => (await sound()).notes ?? 0, { timeout: 1500 }).toBeGreaterThan(0);
  });
});
