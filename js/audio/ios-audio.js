// iPhone silent switch: Safari plays Web Audio as ringer-style sound, so the
// switch mutes the whole app. Media playback isn't muted by it, so the page
// asks to be treated as media:
//   - iOS 16.4+: navigator.audioSession.type = 'playback'
//   - older iOS: a silent looping <audio> element started on the first tap
// While the microphone is open the session needs 'play-and-record' instead;
// openMic() switches to it and back.

const session = typeof navigator !== 'undefined' ? navigator.audioSession : undefined;
const liveMicTracks = new Set();
/** @type {HTMLAudioElement} */
let silentLoop = /** @type {any} */ (null);

/** @param {string} type */
function setSessionType(type) {
  if (!session) return false;
  try {
    session.type = type;
    return true;
  } catch {
    return false;
  }
}

const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS

// A quarter-second of 8-bit silence as a WAV blob URL.
function silentWavUrl() {
  const rate = 8000;
  const samples = rate / 4;
  const buf = new ArrayBuffer(44 + samples);
  const v = new DataView(buf);
  const text = (/** @type {number} */ at, /** @type {string} */ s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + samples, true); text(8, 'WAVE');
  text(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  text(36, 'data'); v.setUint32(40, samples, true);
  new Uint8Array(buf, 44).fill(128);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

function playSilentLoop() {
  if (!silentLoop) {
    silentLoop = document.createElement('audio');
    silentLoop.src = silentWavUrl();
    silentLoop.loop = true;
    silentLoop.setAttribute('playsinline', '');
    silentLoop.setAttribute('x-webkit-airplay', 'deny');
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && silentLoop?.paused) silentLoop.play().catch(() => {});
    });
  }
  silentLoop.play().catch(() => {});
}

// At startup: ask for media playback where iOS supports it.
export function preferMediaPlayback() {
  if (!liveMicTracks.size) setSessionType('playback');
}

// From the first tap or click (a user gesture), for iOS without audioSession.
export function keepSoundOnInSilentMode() {
  if (session || !isIOS()) return;
  playSilentLoop();
}

/** @param {MediaStreamTrack} track */
function micClosed(track) {
  liveMicTracks.delete(track);
  if (!liveMicTracks.size) setSessionType('playback');
}

// getUserMedia with the session switched to recording while the mic is live.
/** @param {MediaStreamConstraints | undefined} constraints */
export async function openMic(constraints) {
  setSessionType('play-and-record');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    if (!liveMicTracks.size) setSessionType('playback');
    throw err;
  }
  for (const track of stream.getAudioTracks()) {
    liveMicTracks.add(track);
    const stop = track.stop.bind(track);
    track.stop = () => { stop(); micClosed(track); };
    track.addEventListener('ended', () => micClosed(track), { once: true });
  }
  return stream;
}

// A phone call or Siri puts iOS audio in an extra 'interrupted' state, which
// needs resume() just like 'suspended'.
export const audioIsPaused = (ctx) => ctx?.state === 'suspended' || ctx?.state === 'interrupted';

// After an interruption: ask for media playback again (older iOS: restart the
// silent loop, which the call paused).
export function reclaimMediaPlayback() {
  preferMediaPlayback();
  if (!session && silentLoop?.paused) silentLoop.play().catch(() => {});
}

// For tests.
export const audioSessionType = () => session?.type ?? null;
