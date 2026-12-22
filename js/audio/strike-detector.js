// Strikes and their notes from a recording, offline. A strike is a sudden rise
// across the spectrum; its note is the pan note whose partials (1×, 2×, 3×) grew
// most from just before the strike to just after, so a note still ringing from
// earlier doesn't win again. No pitch growth at all: a slap ('S').
// One note per strike. Pure: no DOM or audio, so it runs in a worker.
// From the transcription prototype (plan/listen-transcribe-v2.md).

/** @import { PanNote, Strike, StrikeFlag } from '../types/app' */

/** Samples must be mono at this rate */
export const SAMPLE_RATE = 24000;
const HOP = 48; // 2 ms between spectra
const FRAME = 288; // 12 ms of audio per spectrum…
const FFT_SIZE = 512; // …zero-padded
const PEAK_REACH = 60; // a strike stands this many hops (120 ms) above its surroundings
const SETTLE = 240; // judge the note 10 ms after the strike (past the hand's noise)…
const DECAY = 0.94; // …against the ring before it, which fades this much meanwhile
const PARTIAL_WEIGHTS = [1, 0.45, 0.15];
const KERNEL_BINS = 8192; // partial frequencies rounded to this resolution
const SLAP_BELOW = 0.037; // a best note this weak means no pitch: a slap
const WEAK_BELOW = 0.08;
const RUNNER_UP_SHARE = 0.55; // a second note this close is worth a look
// A slap is a burst of hiss too; a pitchless rise without one is ringing notes
// beating against each other, not a strike (real slaps measured 75+, beating ~0)
const SLAP_MIN_HISS = 20;
const HISS_FROM_HZ = 2500;
const HISS_BEFORE = 400, HISS_AFTER = 40; // samples

const TAU = Math.PI * 2;
/** @param {number} n @param {(i: number) => number} f */
const filled = (n, f) => Float64Array.from({ length: n }, (_, i) => f(i));
/** @param {number} i @param {number} n */
const hann = (i, n) => 0.5 - 0.5 * Math.cos(TAU * i / (n - 1));

/** Log magnitudes of one zero-padded frame at a time. @param {number} gain */
function spectrumReader(gain) {
  const re = new Float64Array(FFT_SIZE), im = new Float64Array(FFT_SIZE);
  const taper = filled(FRAME, i => hann(i, FRAME) * 4 * gain);
  const cos = filled(FFT_SIZE / 2, i => Math.cos(TAU * i / FFT_SIZE));
  const sin = filled(FFT_SIZE / 2, i => -Math.sin(TAU * i / FFT_SIZE));
  const bitReversed = filled(FFT_SIZE, i => { let k = 0; for (let j = 0; j < 9; j++) { k = 2 * k + (i & 1); i >>= 1; } return k; });
  /** @param {Float32Array} x @param {number} start @param {Float64Array} out FFT_SIZE / 2 + 1 levels */
  return (x, start, out) => {
    re.fill(0);
    for (let j = 0; j < FRAME; j++) re[bitReversed[j]] = (x[start + j] ?? 0) * taper[j];
    im.fill(0);
    for (let half = 1; half < FFT_SIZE; half *= 2) {
      const step = FFT_SIZE / (2 * half);
      for (let b = 0; b < FFT_SIZE; b += 2 * half) {
        for (let a = b, k = 0; a < b + half; a++, k += step) {
          const d = a + half, r = cos[k] * re[d] - sin[k] * im[d], q = sin[k] * re[d] + cos[k] * im[d];
          re[d] = re[a] - r; im[d] = im[a] - q; re[a] += r; im[a] += q;
        }
      }
    }
    for (let j = 0; j <= FFT_SIZE / 2; j++) out[j] = Math.log1p(Math.hypot(re[j], im[j]));
  };
}

/** How much the spectrum rose since the last frame, per hop (rises only). @param {Float32Array} x @param {number} gain */
function spectralFlux(x, gain) {
  const frames = Math.max(0, Math.floor((x.length - FRAME) / HOP) + 1);
  const out = new Float32Array(frames);
  const read = spectrumReader(gain);
  let prev = new Float64Array(FFT_SIZE / 2 + 1), level = new Float64Array(FFT_SIZE / 2 + 1);
  for (let f = 0; f < frames; f++) {
    read(x, f * HOP, level);
    let rise = 0;
    for (let j = 0; j <= FFT_SIZE / 2; j++) rise += Math.max(0, level[j] - prev[j]);
    [prev, level] = [level, prev];
    if (f) out[f] = rise * FRAME / FFT_SIZE;
  }
  return out;
}

/** How much the hiss above HISS_FROM_HZ rose across a strike. @param {(x: Float32Array, start: number, out: Float64Array) => void} read @param {Float32Array} x @param {number} t */
function hissRise(read, x, t) {
  const before = new Float64Array(FFT_SIZE / 2 + 1), after = new Float64Array(FFT_SIZE / 2 + 1);
  read(x, t - HISS_BEFORE, before);
  read(x, t + HISS_AFTER, after);
  let rise = 0;
  for (let j = Math.round(HISS_FROM_HZ * FFT_SIZE / SAMPLE_RATE); j <= FFT_SIZE / 2; j++) rise += Math.max(0, after[j] - before[j]);
  return rise;
}

/** Sample positions of the flux peaks that stand out, at least `gap` hops apart. @param {Float32Array} flux @param {number} threshold @param {number} gap */
function peaks(flux, threshold, gap) {
  const candidates = [];
  for (let i = 1; i < flux.length - 1; i++) {
    if (flux[i] < threshold || flux[i] < flux[i - 1] || flux[i] <= flux[i + 1]) continue;
    let before = flux[i], after = flux[i];
    for (let j = i - 1; j >= 0 && j >= i - PEAK_REACH && flux[j] <= flux[i]; j--) before = Math.min(before, flux[j]);
    for (let j = i + 1; j < flux.length && j <= i + PEAK_REACH && flux[j] <= flux[i]; j++) after = Math.min(after, flux[j]);
    if (flux[i] - Math.max(before, after) >= threshold) candidates.push(i);
  }
  // Strongest first, each blocking its neighbours
  candidates.sort((a, b) => flux[b] - flux[a]);
  const blocked = new Uint8Array(flux.length), kept = [];
  for (const i of candidates) {
    if (blocked[i]) continue;
    kept.push(i);
    blocked.fill(1, Math.max(0, i - gap + 1), i + gap);
  }
  return kept.sort((a, b) => a - b).map(i => i * HOP + FRAME / 2 - HOP);
}

/** Windowed cos/sin pairs at each note's three partials. @param {number[]} freqs @param {number} n */
function kernels(freqs, n) {
  return freqs.flatMap(f => [1, 2, 3].map(m => {
    const w = TAU * Math.round(f * m * KERNEL_BINS / SAMPLE_RATE) / KERNEL_BINS;
    return [filled(n, i => 4 / n * hann(i, n) * Math.cos(w * i)), filled(n, i => 4 / n * hann(i, n) * Math.sin(w * i))];
  }));
}

/** Strength of one partial in the n samples from offset. @param {Float32Array} x @param {number} offset @param {Float64Array[]} kernel */
function partialLevel(x, offset, [cos, sin]) {
  let a = 0, b = 0;
  const last = Math.min(cos.length, x.length - offset);
  for (let j = Math.max(0, -offset); j < last; j++) {
    const v = x[offset + j];
    a += v * cos[j]; b += v * sin[j];
  }
  return Math.hypot(a, b);
}

/**
 * @param {Float32Array} samples mono at SAMPLE_RATE
 * @param {{ notes: PanNote[], minMs?: number, threshold?: number, gainDb?: number }} options
 *   notes: the pan's notes; minMs: closest two strikes can be (150; 95 for fast 16ths)
 * @returns {Strike[]}
 */
export function detectStrikes(samples, { notes, minMs = 150, threshold = 4.3, gainDb = 0 }) {
  if (!(minMs >= 45 && minMs <= 1000 && threshold > 0 && Math.abs(gainDb) <= 60)) throw new Error('Invalid detector settings');
  if (!notes.length) return [];
  const gain = 10 ** (gainDb / 20);
  const n = Math.round(Math.min(140, minMs - 10) * SAMPLE_RATE / 1000);
  const times = peaks(spectralFlux(samples, gain), threshold, Math.round(minMs / 2));
  const basis = kernels(notes.map(note => 440 * 2 ** ((note.midi - 69) / 12)), n);
  const read = spectrumReader(gain);
  return times.flatMap(t => {
    const scores = notes.map((_, i) => PARTIAL_WEIGHTS.reduce((total, weight, m) => {
      const k = basis[3 * i + m];
      const growth = partialLevel(samples, t + SETTLE, k) - DECAY * partialLevel(samples, t - SETTLE - n, k);
      return total + weight * Math.max(0, growth) * gain;
    }, 0));
    const [best, next] = scores.map((_, i) => i).sort((i, j) => scores[j] - scores[i]);
    /** @type {StrikeFlag[]} */
    const flags = [];
    const slap = scores[best] < SLAP_BELOW;
    if (slap && hissRise(read, samples, t) < SLAP_MIN_HISS) return [];
    if (slap) flags.push({ kind: 'slap' });
    else {
      if (scores[best] < WEAK_BELOW) flags.push({ kind: 'weak' });
      if (next !== undefined && scores[next] > RUNNER_UP_SHARE * scores[best]) flags.push({ kind: 'also', label: notes[next].label });
    }
    return [{ time: t / SAMPLE_RATE, label: slap ? 'S' : notes[best].label, flags }];
  });
}
