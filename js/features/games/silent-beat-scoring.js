// Silent Beat scoring — pure functions so the matching math is unit-testable.
//
// Two traps a naive average falls into:
//   1. Cancellation: strikes are matched to their nearest pulse beat, which is
//      ambiguous past half a beat — a late strike snaps to the NEXT beat and
//      scores "early", so signed deviations cancel ("Perfect!" for sloppiness).
//      Fixed by taking magnitude = mean |deviation| and direction = sign of the
//      MEDIAN deviation.
//   2. Ignoring the worst errors: strikes too far from any beat used to be
//      dropped as "strays", letting a couple of lucky taps read as a perfect
//      round. Fixed by counting EVERY strike, strays included — a round full
//      of strays scores badly, as it should. The stray flag now only drives
//      the chart's hollow-dot styling.

/**
 * @param {number[]} values
 */
export function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Verdict for one round's matched hits. Every hit counts, strays included.
 * @param {{ dev: number, stray: boolean }[]} hits
 * @returns {{ avgAbs: number, medianDev: number } | null} null when there were no hits at all
 */
export function scoreHits(hits) {
  if (!hits.length) return null;
  const avgAbs = hits.reduce((a, h) => a + Math.abs(h.dev), 0) / hits.length;
  return { avgAbs, medianDev: median(hits.map(h => h.dev)) };
}

/**
 * A signed representative deviation for display: the magnitude with the
 * median's sign, so describeDeviation/rating render "Late (±269ms late)".
 * @param {{ avgAbs: number, medianDev: number }} score
 */
export function representativeDeviation(score) {
  return score.avgAbs * (score.medianDev >= 0 ? 1 : -1);
}
