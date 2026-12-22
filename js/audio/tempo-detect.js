// Tempo and metre from note times (ms). Shared by Free record and Chord listen.

// Dominant inter-onset interval, folded into 40–180 BPM
export function detectBpm(times) {
  if (times.length < 4) return null;

  // Consecutive inter-onset intervals, ignoring pauses > 3 s and glitches < 60 ms
  const iois = [];
  for (let i = 1; i < times.length; i++) {
    const d = times[i] - times[i - 1];
    if (d >= 60 && d <= 3000) iois.push(d);
  }
  if (iois.length < 3) return null;

  // Histogram with 10 ms bins, triangle-smoothed so nearby bins share weight
  const BIN = 10;
  const bins = new Float32Array(301); // 0..3000 ms
  iois.forEach(d => {
    const b = Math.round(d / BIN);
    if (b >= bins.length) return;
    bins[b]     += 1;
    if (b > 0)  bins[b - 1] += 0.5;
    if (b > 1)  bins[b - 2] += 0.25;
    if (b < bins.length - 1) bins[b + 1] += 0.5;
    if (b < bins.length - 2) bins[b + 2] += 0.25;
  });

  let peak = 1, peakVal = 0;
  for (let i = 1; i < bins.length; i++) {
    if (bins[i] > peakVal) { peakVal = bins[i]; peak = i; }
  }

  const ioi = peak * BIN; // dominant IOI in ms
  if (ioi < 60) return null;

  let bpm = 60000 / ioi;
  while (bpm > 180) bpm /= 2;
  while (bpm < 40)  bpm *= 2;

  return Math.round(bpm);
}

const FIT_MIN_BPM = 60, FIT_MAX_BPM = 190, FIT_BPM_STEP = 0.05;
const SHARED_STEP_COST = 0.36; // two notes on one step: a too-slow guess
const EMPTY_STEP_COST = 0.015; // empty steps: a too-fast guess (16ths for 8ths)

// A steady pulse through note times (ms): the tempo whose grid of steps they sit
// closest to, and where beat 1 is. The first note is on beat 1, or `firstStep`
// steps after it for a pickup. A typed bpm skips the search.
// From the transcription prototype (plan/listen-transcribe-v2.md).
/**
 * @param {number[]} times
 * @param {{ stepsPerBeat?: number, bpm?: number, firstStep?: number }} [options]
 * @returns {{ bpm: number, downbeat: number }} downbeat in ms, on the same clock as times
 */
export function fitBeatGrid(times, { stepsPerBeat = 2, bpm = 0, firstStep = 0 } = {}) {
  if (!times.length) throw new Error('No strikes found.');
  const t0 = times[0], span = times[times.length - 1] - t0;
  const stepMs = (/** @type {number} */ b) => 60000 / (b * stepsPerBeat);
  let tempo = bpm || 120;
  if (!bpm && times.length >= 3) {
    let best = Infinity;
    for (let k = FIT_MIN_BPM / FIT_BPM_STEP; k <= FIT_MAX_BPM / FIT_BPM_STEP; k++) {
      const b = k * FIT_BPM_STEP, d = stepMs(b);
      let loss = 0, prev = -1;
      for (const t of times) {
        const x = (t - t0) / d, step = Math.round(x);
        loss += (x - step) ** 2 + (prev === step ? SHARED_STEP_COST : 0);
        prev = step;
      }
      loss = loss / times.length + EMPTY_STEP_COST * Math.max(0, (span / d + 1) / times.length - 1);
      if (loss < best) { best = loss; tempo = b; }
    }
    tempo = Math.round(tempo * 100) / 100;
  }
  const step = stepMs(tempo);
  // Beat 1 where the notes sit on average (the median), not just the first one
  const phase = times.map(t => t - t0 - Math.round((t - t0) / step) * step).sort((a, b) => a - b);
  return { bpm: tempo, downbeat: t0 + phase[Math.floor(times.length / 2)] - firstStep * step };
}

// Beats per bar from how long each chord lasted: the metre (4 or 3) that more
// chords last a whole number of bars in. Counting fits, rather than adding up
// how far off each chord is, keeps a few freely played chords from outvoting a
// steady groove. Ties: the closer overall fit, then 4.
export function detectBeatsPerBar(chordBeats) {
  const lengths = chordBeats.filter(b => b >= 2);
  if (lengths.length < 2) return null;
  const fits = m => lengths.filter(b => b % m === 0).length;
  if (fits(3) !== fits(4)) return fits(3) > fits(4) ? 3 : 4;
  const misfit = m => lengths.reduce((sum, b) => sum + Math.abs(b - m * Math.max(1, Math.round(b / m))), 0);
  return misfit(3) < misfit(4) ? 3 : 4;
}
