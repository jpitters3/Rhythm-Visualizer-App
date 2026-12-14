import { test } from 'node:test';
import assert from 'node:assert/strict';

// A stand-in for Safari's navigator.audioSession and a fake microphone, set up
// before js/audio/ios-audio.js reads them.
let micFails = false;
const session = { type: 'auto' };
class FakeTrack extends EventTarget {
  stop() {}
}
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    audioSession: session,
    userAgent: 'test',
    mediaDevices: {
      async getUserMedia() {
        if (micFails) throw Object.assign(new Error('Denied'), { name: 'NotAllowedError' });
        const track = new FakeTrack();
        return { getAudioTracks: () => [track] };
      },
    },
  },
});

const { openMic, preferMediaPlayback, audioIsPaused } = await import('../../js/audio/ios-audio.js');

test('asks for media playback', () => {
  preferMediaPlayback();
  assert.equal(session.type, 'playback');
});

test('the mic switches to play-and-record and back once every mic is closed', async () => {
  const first = await openMic({ audio: true });
  assert.equal(session.type, 'play-and-record');
  const second = await openMic({ audio: true }); // two features listening at once
  first.getAudioTracks().forEach(t => t.stop());
  assert.equal(session.type, 'play-and-record'); // the second is still open
  second.getAudioTracks().forEach(t => t.stop());
  assert.equal(session.type, 'playback');
});

test('a mic that ends on its own (e.g. unplugged) also switches back', async () => {
  const stream = await openMic({ audio: true });
  assert.equal(session.type, 'play-and-record');
  stream.getAudioTracks()[0].dispatchEvent(new Event('ended'));
  assert.equal(session.type, 'playback');
});

test('a refused mic goes back to playback', async () => {
  micFails = true;
  await assert.rejects(openMic({ audio: true }), { name: 'NotAllowedError' });
  assert.equal(session.type, 'playback');
  micFails = false;
});

test('a call’s "interrupted" state counts as paused, like "suspended"', () => {
  assert.equal(audioIsPaused({ state: 'interrupted' }), true);
  assert.equal(audioIsPaused({ state: 'suspended' }), true);
  assert.equal(audioIsPaused({ state: 'running' }), false);
  assert.equal(audioIsPaused(null), false);
});
