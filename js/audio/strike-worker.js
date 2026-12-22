// Runs js/audio/strike-detector.js off the main thread: a long take takes seconds.
import { detectStrikes } from './strike-detector.js';

/** @param {MessageEvent<{ samples: Float32Array, notes: import('../types/app').PanNote[], minMs: number, gainDb: number }>} e */
self.onmessage = (e) => {
  try {
    self.postMessage({ strikes: detectStrikes(e.data.samples, { notes: e.data.notes, minMs: e.data.minMs, gainDb: e.data.gainDb }) });
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
