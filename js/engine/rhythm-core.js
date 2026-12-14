/**
 * Core Rhythm Logic & State
 *
 * Extracted to resolve circular dependencies.
 * This file must be loaded BEFORE grid-context.js or noteplayer.js.
 *
 * Model: beats (per measure) × subdivision (steps per beat) = stepsPerMeasure
 * BPM always refers to beats per minute — what the user taps, what the metronome clicks.
 */

const DEFAULT_BEATS = 4;
const DEFAULT_SUBDIVISION = 2; // eighth notes

let beats = DEFAULT_BEATS;
let subdivision = DEFAULT_SUBDIVISION;

export let STEPS = beats * subdivision; // e.g. 4 × 2 = 8

export function getBeats() { return beats; }
export function getSubdivision() { return subdivision; }

/** @param {number} b */
export function setBeatsState(b) {
  beats = Math.max(1, Math.round(b));
  STEPS = beats * subdivision;
}

/** @param {number} s */
export function setSubdivisionState(s) {
  subdivision = Math.max(1, Math.round(s));
  STEPS = beats * subdivision;
}

// ---------------------------------------------------------------------------
// Migration helper — converts old { mode, timeSignature } → { beats, subdivision }
// ---------------------------------------------------------------------------
/** @param {Partial<import("../types/app").PhraseState>} state */
export function migratePatternState(state) {
  if (!state) return;
  if (state.subdivision !== undefined) return; // already new format

  const base = state.mode === '16' ? 16 : 8;
  const ts = state.timeSignature || '4/4';
  const parts = ts.split('/');
  const num = parseInt(parts[0]) || 4;
  const den = parseInt(parts[1]) || 4;

  state.beats = num;
  state.subdivision = Math.max(1, Math.round(base / den));
}
