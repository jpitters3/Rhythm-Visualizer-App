// Recording one note's own sound (a "take"): wait for the strike, record its
// 8-second decay, trim the lead-in, then review. The screens differ (setup's
// wizard, Chord Listen's Note sounds, Calibrate); this part is the same.
import { trimLeadIn } from './note-audio.js';

export const TAKE_MS = 8000;   // the strike and its long decay
const WAIT_MS = 15000;         // give up if no strike comes
const TICK_MS = 250;
// High-bitrate opus: the default dulls a pan's harmonics, and this is the one
// lossy step before the WAV
const BITS_PER_SECOND = 256000;

// phase: 'waiting' → 'recording' → 'processing' → 'review' (blob, url),
// or 'timeout' / 'failed' / 'cancelled'. onChange(take) runs on every phase
// change and tick. The caller calls strike() when it hears the note (or right
// away, when the pitch is already known), or passes strikeRms to have any
// sound that loud count as the strike.
/**
 * @param {MediaStream} stream
 * @param {{ audioCtx?: AudioContext, onChange?: (take: any) => void, waitMs?: number, strikeRms?: number | null }} [options]
 */
export function startNoteTake(stream, { audioCtx, onChange = () => {}, waitMs = WAIT_MS, strikeRms = null } = {}) {
  const mimeType = typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
  const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: BITS_PER_SECOND });
  const chunks = [];
  const startedAt = performance.now();
  /** @type {number | null} */
  let timer = null;

  const take = {
    phase: 'waiting',
    strikeAt: 0,
    blob: null,
    url: null,
    error: null,
    remainingMs: () => (take.phase === 'recording' ? Math.max(0, TAKE_MS - (performance.now() - take.strikeAt)) : TAKE_MS),
    strike() {
      if (take.phase !== 'waiting') return;
      take.strikeAt = performance.now();
      set('recording');
    },
    cancel() {
      if (['cancelled', 'review', 'failed', 'timeout'].includes(take.phase)) return discard('cancelled');
      stopRecorder();
      set('cancelled');
    },
    // Done with the review (saved or thrown away)
    release() { discard(take.phase); },
  };

  function set(phase) {
    if (phase !== 'waiting') stopLevel();
    take.phase = phase;
    onChange(take);
  }
  function discard(phase) {
    if (take.url) URL.revokeObjectURL(take.url);
    take.url = null;
    take.blob = null;
    take.phase = phase;
  }
  function stopRecorder() {
    clearInterval(timer);
    if (recorder.state !== 'inactive') {
      recorder.onstop = null; // nobody waits on a discarded take
      recorder.stop();
    }
  }

  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.start();
  const stopLevel = strikeRms ? listenForStrike(stream, audioCtx, strikeRms, () => take.strike()) : () => {};
  timer = setInterval(() => {
    if (take.phase === 'waiting' && performance.now() - startedAt > waitMs) {
      stopRecorder();
      set('timeout');
    } else if (take.phase === 'recording' && take.remainingMs() <= 0) {
      finish();
    } else if (take.phase === 'waiting' || take.phase === 'recording') {
      onChange(take);
    }
  }, TICK_MS);

  function finish() {
    clearInterval(timer);
    set('processing');
    recorder.onstop = async () => {
      if (take.phase !== 'processing') return;
      try {
        const raw = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        take.blob = await trimLeadIn(raw, audioCtx);
        take.url = URL.createObjectURL(take.blob);
        set('review');
      } catch (err) {
        take.error = err;
        set('failed');
      }
    };
    recorder.stop();
  }

  onChange(take);
  return take;
}

// Calls onStrike once the mic's level passes `rms`; returns a stop function
function listenForStrike(stream, audioCtx, rms, onStrike) {
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    if (Math.sqrt(sum / buf.length) > rms) onStrike();
  }, 30);
  return () => {
    clearInterval(timer);
    source.disconnect();
  };
}
