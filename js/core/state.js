import { writable, derived } from 'svelte/store';
import { ADMIN_EMAILS } from './config.js';
import { Bus, BUS_EVENT } from './bus.js';

/**
 * Global State Management
 */

// Initial State
export let innerLabels = [];
export function setInnerLabels(v) { innerLabels = v; }

// Global Grid Instances. js/engine/grid-context.js sets all three when it loads,
// before anything reads them, so they're typed as always present.
/** @typedef {import('../engine/grid-context.js').GridContext} GridContext */
/** @type {GridContext} */
export let gridA;
/** @type {GridContext} */
export let gridB;
/** @type {GridContext} */
export let activeGrid;

/** @param {GridContext} g */
export const setGridA = (g) => { gridA = g; };
/** @param {GridContext} g */
export const setGridB = (g) => { gridB = g; };
/** @param {GridContext} g */
export const setActiveGrid = (g) => { activeGrid = g; };

export const getGridA = () => gridA;
export const getGridB = () => gridB;
export const getActiveGrid = () => activeGrid;

// UI Modes
export let editHandsMode = false;
/** @param {boolean} v */
export function setEditHandsMode(v) { editHandsMode = v; }

export let isEditMulti = false;
export let multiEditSessionSlot = null; // 0-3 during a session, null when inactive
/** @param {boolean} v */
export function setIsEditMulti(v) {
  isEditMulti = v;
  multiEditSessionSlot = v ? 0 : null; // reset cursor on every new session
}
export function advanceMultiEditSessionSlot() {
  if (multiEditSessionSlot !== null) multiEditSessionSlot++;
}
export function setMultiEditSessionSlot(v) { multiEditSessionSlot = v; }

export let isEditFlam = false;
/** @param {boolean} v */
export function setIsEditFlam(v) { isEditFlam = v; }

export let longPressFired = false;
/** @param {boolean} v */
export function setLongPressFired(v) { longPressFired = v; }

// Create Your Own Rhythm (js/features/games/create-rhythm-game.js) sets this while active —
// a plain tap on a beat writes Ding directly, same as a Caps-Lock click in
// the Studio grid (js/engine/notegrid.js), since the game's whole point is quickly
// building a rhythm of Ding strikes by hand.
export let tapToDingMode = false;
/** @param {boolean} v */
export function setTapToDingMode(v) { tapToDingMode = v; }

// Rhythm by Ear (js/features/games/rhythm-ear-game.js): a plain tap steps a beat through
// these labels, then back to empty. null = off.
export let tapCycle = null;
export function setTapCycle(labels) { tapCycle = labels; }

export let labelNotation = localStorage.getItem('labelNotation') || 'musical';
/** Grid count labels, 'musical' (1 & 2 &) or 'numeric' (1 2 3); labelNotation mirrors it */
export const gridNotation = writable(labelNotation);
/** @param {string} v */
export function setLabelNotation(v) {
  labelNotation = v;
  localStorage.setItem('labelNotation', v);
  gridNotation.set(v);
}

export let isListening = false;
/** @param {boolean} v */
export function setIsListening(v) { isListening = v; }

// Sub-option of ghost hands (see virtual-hands.js) — off by default so
// existing users don't suddenly hear new sounds on empty steps.
export let playGhostNotes = localStorage.getItem('playGhostNotes') === 'true';
/** @param {string | boolean} v */
export function setPlayGhostNotes(v) {
  playGhostNotes = v;
  localStorage.setItem('playGhostNotes', v);
}

// Mirrors virtual-hands.js's own `enabled` flag (source of truth, owns the
// 'vHandsEnabled' persistence) so noteplayer.js can gate ghost-note playback
// on it without importing virtual-hands.js, which would be circular
// (virtual-hands.js already imports from noteplayer.js).
export let ghostHandsShown = true;
/** @param {boolean} v */
export function setGhostHandsShown(v) { ghostHandsShown = v; }

export let isCalibrationMode = false;
/** @param {boolean} v */
export function setIsCalibrationMode(v) { isCalibrationMode = v; }

// The open lesson, set by js/features/courses/courses.js. Here so lesson-settings.js and
// autosave.js can read it without importing courses.js (which imports controls.js).
/** @type {import('../types/app').CourseLesson | null} */
export let currentLesson = null;
/** @param {import('../types/app').CourseLesson | null} l */
export function setCurrentLesson(l) { currentLesson = l; }

// Free play (js/features/studio/free-play.js): just the pan; the grid neither plays nor takes notes
export let freePlay = false;
/** Free play on or off; freePlay mirrors it */
export const freePlayOn = writable(false);
/** @param {boolean} on */
export function setFreePlay(on) { freePlay = on; freePlayOn.set(on); }

// Auth State (Migrated from auth.js / profile.js)
/** @type {import('@supabase/supabase-js').User | null} */
export let currentUser = null;
/** The signed-in user as a store; currentUser mirrors it until every reader moves over. */
export const user = writable(/** @type {import('@supabase/supabase-js').User | null} */ (null));
/** @param {import('@supabase/supabase-js').User | null} u */
export function setCurrentUser(u) { currentUser = u; user.set(u); }
/** The signed-in user's id: changes only when someone else signs in or out */
export const userId = derived(user, u => u?.id ?? null);

/** The signed-in user, for code that only runs signed in. Throws if nobody is. */
export function requireUser() {
  if (!currentUser) throw new Error('Not signed in');
  return currentUser;
}

export function isAdminUser(user) {
  const email = user?.email?.toLowerCase?.() || "";
  const isMetadataAdmin = user?.user_metadata?.is_admin === true;
  // ONLY use explicit list or metadata
  return ADMIN_EMAILS.has(email) || isMetadataAdmin;
}

// Scale State
let selectedScaleName = null;
let currentScale = {
  ding: "D3",
  map: { "1": "A3", "2": "Bb3", "3": "C4", "4": "D4", "5": "E4", "6": "F4", "7": "G4", "8": "A4" }
};

export function getSelectedScaleName() { return selectedScaleName; }
/** @param {string} n */
export function setSelectedScaleName(n) { selectedScaleName = n; }
export function getScale() { return currentScale; }
export function setCurrentScale(scaleObj) {
  if (!scaleObj) return;
  currentScale = scaleObj;
  Bus.emit(BUS_EVENT.SCALE_APPLIED, { name: selectedScaleName });
}

/**
 * Returns a unique ID for the current scale, used for calibration keys.
 * Format: 'sys_<slug>' or 'custom_<uuid>'
 */
export function getCurrentScaleId() {
  const name = getSelectedScaleName();
  if (!name) return 'sys_default';

  if (name.startsWith('custom:')) {
    return 'custom_' + name.split(':')[1];
  }

  // For system scales, slugify the name
  return 'sys_' + name.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
}
