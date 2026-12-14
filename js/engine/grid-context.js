/**
 * GridContext manages the state for an independent rhythm grid.
 * This allows multiple grids to coexist without global variable collisions.
 */
import { getBeats, getSubdivision } from './rhythm-core.js';
import { setGridA, setGridB, setActiveGrid } from '../core/state.js';
import { byId } from '../core/dom.js';

export function cloneSections(list) {
  return Array.isArray(list) ? list.map(sec => (sec ? { ...sec } : null)) : [];
}

export class GridContext {
  /**
   * @param {string} id
   * @param {string} containerId
   */
  constructor(id, containerId) {
    this.id = id;
    this.containerId = containerId;

    // Rhythm model: beats per measure × subdivision (steps per beat)
    this.beats = getBeats();           // e.g. 4
    this.subdivision = getSubdivision(); // e.g. 2 → 8th notes

    // State
    /** @type {import('../types/app').StepLabel[]} */
    this.innerLabels = Array(this.stepsPerMeasure).fill('');
    this.innerHands = Array(this.stepsPerMeasure).fill(null);
    this.innerFlams = Array(this.stepsPerMeasure).fill('');
    // Per measure: null or { color, label } (song sections)
    this.measureSections = [];
    this.step = 0;
    this.playing = false;
    this.bpm = 90;
    this.metronomeOn = false;
    this.metronomeSubdiv = true;
    this.countdownEnabled = false;
    // Count-in length in steps; noteplayer defaults to 4
    /** @type {number | undefined} */
    this.countdownSteps = undefined;
    // Web Audio time of step 0, set by noteplayer
    /** @type {number | undefined} */
    this.audioStartTime = undefined;
    // The saved subdivision when mobile has doubled it (see applyPattern)
    /** @type {number | null} */
    this.mobileOriginalSubdivision = null;
    // Studio and most playback contexts are an infinite loop sequencer by
    // design — reaching the end just wraps back to step 0 and keeps going
    // (see nextNote() in js/engine/noteplayer.js)
    this.loopPlayback = true;
    this.isMuted = false;
    this.transcriptionIndex = 0;
    this.tags = [];

    // Playback timers
    this.timers = [];

    // UI state
    this.activeSubIndex = null;
    this.caretIndex = 0;
    this.anchorIndex = null;
    this.rangeStart = null;
    this.rangeEnd = null;
    this.selecting = false;

    this._measures = 1;
  }

  get stepsPerMeasure() {
    return this.beats * this.subdivision;
  }

  get measures() {
    return Math.max(1, Math.ceil(this.innerLabels.length / this.stepsPerMeasure));
  }

  /** @param {number} m */
  setMeasures(m) {
    this._measures = m;
    this.innerLabels = Array(m * this.stepsPerMeasure).fill('');
    this.innerHands = Array(m * this.stepsPerMeasure).fill(null);
    this.innerFlams = Array(m * this.stepsPerMeasure).fill('');
    this.measureSections = [];
  }

  setBpm(bpm) {
    this.bpm = bpm;

    // Sync UI
    const bpmInput = byId(`bpmInput-${this.id}`, HTMLInputElement);
    const bpmVal = document.getElementById(`bpmVal-${this.id}`);
    if (bpmInput) bpmInput.value = bpm;
    if (bpmVal) bpmVal.textContent = bpm;
  }

  copyGrid(otherGrid) {
    // Copy per-step arrays by value (chord/multi cells hold arrays — aliasing
    // would tie the two grids' chords together).
    const cloneSteps = a => (Array.isArray(a) ? a.map(v => (Array.isArray(v) ? v.slice() : v)) : a);
    this.innerLabels = cloneSteps(otherGrid.innerLabels);
    this.innerHands = cloneSteps(otherGrid.innerHands);
    this.innerFlams = cloneSteps(otherGrid.innerFlams);
    this.measureSections = cloneSections(otherGrid.measureSections);
    this.step = otherGrid.step;
    this.playing = otherGrid.playing;
    this.bpm = otherGrid.bpm;
    this.metronomeOn = otherGrid.metronomeOn;
    this.metronomeSubdiv = otherGrid.metronomeSubdiv;
    this.countdownEnabled = otherGrid.countdownEnabled;
    this.isMuted = otherGrid.isMuted;
    this.beats = otherGrid.beats;
    this.subdivision = otherGrid.subdivision;
    this.transcriptionIndex = otherGrid.transcriptionIndex;
    this.tags = otherGrid.tags;
    this.timers = otherGrid.timers;
    this.activeSubIndex = otherGrid.activeSubIndex;
    this.caretIndex = otherGrid.caretIndex;
    this.anchorIndex = otherGrid.anchorIndex;
    this.rangeStart = otherGrid.rangeStart;
    this.rangeEnd = otherGrid.rangeEnd;
    this.selecting = otherGrid.selecting;
    this._measures = otherGrid.measures;
  }

  // Helper to get DOM elements for this context
  get container() {
    return document.getElementById(this.containerId);
  }

  get cells() {
    return this.container ? this.container.querySelectorAll('.cell') : [];
  }

  get bpmInput() {
    return document.getElementById(`bpmInput-${this.id}`);
  }

  get playBtn() {
    return document.getElementById(`playBtn-${this.id}`);
  }

  get muteBtn() {
    return document.getElementById(`muteBtn-${this.id}`);
  }

  reset() {
    const s = this.stepsPerMeasure;
    const m = this.measures;
    this.innerLabels = Array(m * s).fill('');
    this.innerHands = Array(m * s).fill(null);
    this.innerFlams = Array(m * s).fill('');
    this.measureSections = [];
    this.step = 0;
    this.playing = false;
    this.transcriptionIndex = 0;
  }
}

// Global instances (exported)
export const gridA = new GridContext('A', 'measures');
export const gridB = new GridContext('B', 'measures-B');

// Re-export activeGrid from state.js to maintain compatibility
export { activeGrid } from '../core/state.js';

// Sync with central state
setGridA(gridA);
setGridB(gridB);
setActiveGrid(gridA);
