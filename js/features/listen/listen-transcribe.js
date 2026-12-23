// Chord listen: Transcribe. A count-in sets the tempo and where beat 1 is; every
// note heard after it is kept at its exact time and shown on a live strip. On
// stop, js/features/listen/transcribe-quantize.js places the notes on a grid (triplets
// included), ready to send to the Studio as a phrase.
import { followStep } from './listen-follow.js';
import { stopRecord } from './listen-clips.js';
import { setMultiNote, setNoteChoice } from './listen-engine.js';
import { labelToNote, noteName, panNotes } from './listen-notes.js';
import { startMic, stopLive, stopMic } from './listen-play.js';
import { each, listening, prefs, session, setMode, setTask, state } from './listen-state.js';
import { els, renderMode, reply } from './listen-view.js';
import { updateChordShapeDiagram } from '../chords/chord-shape-diagram.js';
import { releaseOpenPhrase, saveAsNewPhrase } from '../studio/controls.js';
import { setVisible } from '../../core/dom.js';
import { guardBeforeReplacingGrid } from '../courses/lesson-settings.js';
import { getAudioCtx, getMetronomeSound, metroClick, playNoteByLabel, unlockAudio } from '../../engine/noteplayer.js';
import { lightPan } from './listen-pan.js';
import { applyPattern } from '../../engine/pattern-crud.js';
import { navigate } from '../../core/router.js';
import { findOffset, quantize } from './transcribe-quantize.js';
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { updateUserLabelPreference } from '../../core/profile.js';

const SETTINGS_KEY = 'gp_listenTranscribe';
const SHAPE_KEY = 'gp_txCellShape'; // 'rect' (the prototype's) or 'round' (the Studio's)
const MULTI_KEY = 'gp_listenTranscribeMulti';
const BEAT_PX = 56; // the live strip's width per beat
const LIT_MS = 350; // how long a heard note stays lit on the pan
const EARLY_SHARE = 0.15; // a note this much of a beat before "1" is on it
const COUNT_IN_LEAD_MS = 150;
const GRID_NAMES = { 1: 'quarter notes', 2: '8th notes', 3: 'triplets', 4: '16th notes' };
const LOOKAHEAD_MS = 120; // sounds are scheduled this far ahead on the audio clock
const PLAYBACK_MUTE_MS = 1800; // the playback's ring must not be heard as notes

// phase: 'setup' | 'countin' | 'recording' | 'done'
// source: 'live' (the mic, after a count-in) or 'recording' (js/features/listen/listen-recording.js)
/** @type {import('../../types/app').TranscribeTake} */
const tx = {
  source: 'live', recordingName: '', takeMode: '', typedBpm: false, editing: false,
  bpm: 90, beatsPerBar: 4, click: true, metro: false, nextClick: 0,
  lag: 0, shift: 0, moves: [], history: [], take: 0, played: [], // ms the speakers trail the clock; beats every note was moved
  phase: 'setup', downbeat: 0, notes: [], grid: 'auto', result: null,
  raf: null, shownBeat: null, taps: [], lit: new Map(),
};

const beatMs = () => 60000 / tx.bpm;
// Where "1" was heard: the click reaches the player late through the speakers
// (Bluetooth most), so they play late by as much
const heardDownbeat = () => tx.downbeat + tx.lag;
const audioNow = () => (getAudioCtx()?.currentTime ?? 0) * 1000;

export const transcribing = () => state.mode === 'transcribe' && (tx.phase === 'countin' || tx.phase === 'recording');

export function loadTranscribeSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    if (saved.bpm) tx.bpm = saved.bpm;
    if (saved.beatsPerBar) tx.beatsPerBar = saved.beatsPerBar;
    if (typeof saved.click === 'boolean') tx.click = saved.click;
    tx.metro = saved.metro === true;
    prefs.transcribeMulti = localStorage.getItem(MULTI_KEY) !== '0';
  } catch { /* private mode: defaults */ }
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ bpm: tx.bpm, beatsPerBar: tx.beatsPerBar, click: tx.click, metro: tx.metro }));
    localStorage.setItem(MULTI_KEY, prefs.transcribeMulti ? '1' : '0');
  } catch { /* private mode */ }
}

// Transcribe hears every clear note by default (chords, melody over a bass);
// single-note picks the clearest, the higher of two. Octave overtones stay out.
export function applyNoteChoice() {
  if (state.mode === 'transcribe') {
    setNoteChoice({ pick: 'clearest', guardOctaves: true, spectralChords: true });
    setMultiNote(prefs.transcribeMulti);
  } else {
    setNoteChoice();
    setMultiNote(prefs.multi);
  }
}

export function setTranscribeMulti(on) {
  prefs.transcribeMulti = on;
  saveSettings();
  applyNoteChoice();
  renderMode();
}

export function openTranscribe() {
  if (state.mode === 'transcribe') return;
  if (session.recording) stopRecord();
  if (state.mode === 'live') stopLive();
  if (listening()) stopMic(); // a recording needs no mic; a live take opens it on Start
  each('beforeLive'); // side jobs end
  if (state.task) setTask(null);
  setMode('transcribe');
  applyNoteChoice();
  renderMode();
}

export function closeTranscribe() {
  if (state.mode !== 'transcribe') return;
  if (transcribing()) stopTranscribing();
  stopPlayback();
  setMode('capture');
  applyNoteChoice();
  renderMode();
}

export function setTempo(bpm) {
  tx.bpm = Math.max(40, Math.min(220, Math.round(bpm) || tx.bpm));
  saveSettings();
  renderMode();
}

export function setBeatsPerBar(n) {
  tx.beatsPerBar = Number(n) || 4;
  saveSettings();
  renderMode();
}

/** @param {boolean} on */
export function setCountInClick(on) {
  tx.click = on;
  saveSettings();
  renderMode();
}

// The click carries on after the count-in (for headphones)
/** @param {boolean} on */
export function setMetronome(on) {
  tx.metro = on;
  saveSettings();
  renderMode();
}

// Shared by both kinds of take (Record audio, Record live)
export const takeMode = () => tx.takeMode;
export const tempoBpm = () => tx.bpm;
export const metronomeOn = () => tx.metro;
export const countInOn = () => tx.click;

// Tap tempo: the steady gap between the last few taps
export function tapTempo() {
  const now = performance.now();
  tx.taps = [...tx.taps.filter(t => now - t < 2500), now].slice(-5);
  if (tx.taps.length < 3) return;
  const gaps = tx.taps.slice(1).map((t, i) => t - tx.taps[i]).sort((a, b) => a - b);
  setTempo(60000 / gaps[Math.floor(gaps.length / 2)]);
}

export async function startTranscribing() {
  unlockAudio();
  if (!listening()) await startMic();
  if (!listening() || state.mode !== 'transcribe') return;
  stopPlayback();
  applyNoteChoice();
  tx.source = 'live';
  const startAt = audioNow() + COUNT_IN_LEAD_MS;
  tx.downbeat = startAt + tx.beatsPerBar * beatMs();
  const ctx = getAudioCtx();
  tx.lag = ((ctx?.outputLatency || 0) + (ctx?.baseLatency || 0)) * 1000;
  tx.shift = 0;
  tx.moves = [];
  tx.history = [];
  tx.take++;
  tx.notes = [];
  tx.result = null;
  tx.grid = 'auto';
  tx.phase = 'countin';
  tx.shownBeat = null;
  tx.nextClick = 0;
  if (tx.click) {
    const ctxNow = audioNow();
    for (let b = 0; b < tx.beatsPerBar; b++) metroClick(b === 0 ? 'downbeat' : 'beat', (startAt + b * beatMs() - ctxNow) / 1000);
  }
  clearStrip();
  cancelAnimationFrame(tx.raf);
  tick();
  renderMode();
}

export function stopTranscribing() {
  cancelAnimationFrame(tx.raf);
  tx.raf = null;
  tx.phase = tx.notes.length ? 'done' : 'setup';
  tx.played = tx.notes.slice(); // as played, before any edits
  els.pulse.querySelectorAll('.on').forEach(d => d.classList.remove('on'));
  els.txStrip.scrollLeft = 0; // the whole take, from its start
  if (tx.notes.length) requantize();
  if (listening()) stopMic(); // the take is done: the mic too
  tx.takeMode = '';
  renderMode();
  if (tx.notes.length) reply(`Transcribed ${tx.notes.length} note${tx.notes.length === 1 ? '' : 's'}. Check the grid (tap a note to select it, drag to move), then send it to the Studio.`);
}

// A recording's strikes, fitted to a tempo and beat 1 (ms from the recording's start)
/** @param {{ strikes: import('../../types/app').Strike[], bpm: number, downbeat: number, name: string, typed?: boolean }} take */
export function loadRecordingTake({ strikes, bpm, downbeat, name, typed = false }) {
  stopPlayback();
  Object.assign(tx, {
    source: 'recording', recordingName: name, bpm, downbeat, typedBpm: typed, lag: 0, shift: 0, moves: [], history: [],
    take: tx.take + 1, grid: 'auto', phase: 'done',
    notes: strikes.map(s => ({ label: s.label, at: s.time * 1000, flags: s.flags })),
  });
  tx.played = tx.notes.slice();
  clearStrip();
  tx.notes.forEach(n => addStripNote(n.label, (n.at - downbeat) / beatMs()));
  setLaneWidth(Math.ceil((tx.notes.at(-1).at - downbeat) / beatMs()) + 2);
  requantize();
  renderMode();
}

export const recordingTake = () => state.mode === 'transcribe' && tx.phase === 'done' && tx.source === 'recording';

/** The take as a session saves it @returns {import('../../types/app').TakeSnapshot} */
export function takeSnapshot() {
  const { bpm, downbeat, typedBpm, beatsPerBar, shift, moves, grid, notes, played } = tx;
  return structuredClone({ bpm, downbeat, typedBpm, beatsPerBar, shift, moves, grid, notes, played });
}

// A saved session's take, over the one loadRecordingTake just made from its strikes
/** @param {import('../../types/app').TakeSnapshot} saved */
export function restoreTake(saved) {
  stopPlayback();
  Object.assign(tx, structuredClone(saved), { history: [] });
  requantize();
  renderMode();
}

export function setGrid(grid) {
  stopPlayback();
  tx.grid = grid === 'auto' ? 'auto' : Number(grid);
  requantize();
  renderMode();
}

// Record audio or Record live: one at a time, sharing the take's settings;
// the chosen one again closes them. The mic is on only in Record live (its
// notes are heard as played); Record audio opens its own on Start.
/** @param {'audio' | 'live'} mode */
export async function setTakeMode(mode) {
  if (transcribing()) return;
  tx.takeMode = tx.takeMode === mode ? '' : mode;
  renderMode();
  if (tx.takeMode === 'live' && !listening()) await startMic();
  else if (tx.takeMode !== 'live' && listening()) stopMic();
  renderMode();
}

// A take is done: its setup closes
export function closeTakeSetup() {
  tx.takeMode = '';
  renderMode();
}

// Which step of the bar the first note is on (a pickup starts late): every note
// moves by as many steps, as "Move all notes" did
/** @param {number} step */
export function setFirstStrike(step) {
  const r = tx.result;
  if (!r) return;
  const first = firstNoteStep(r);
  if (first == null) return;
  stopPlayback();
  const stepsPerBar = tx.beatsPerBar * r.subdivision;
  tx.moves.push((step - (first % stepsPerBar)) / r.subdivision);
  tx.shift = Math.round(tx.moves.reduce((a, b) => a + b, 0) * 12) / 12;
  requantize();
  renderMode();
}

/** @param {import('../../types/app').QuantizeResult} r */
const firstNoteStep = r => r.noteSteps.reduce((min, s) => (s != null && (min == null || s < min) ? s : min), /** @type {number | null} */ (null));

// A recording's tempo and beat 1 fitted again (a typed tempo, another grid); edits are kept
/** @param {{ bpm: number, downbeat: number, typed: boolean }} timing */
export function setTakeTiming({ bpm, downbeat, typed }) {
  if (tx.source !== 'recording' || !tx.result) return;
  stopPlayback();
  Object.assign(tx, { bpm, downbeat, typedBpm: typed, shift: 0, moves: [] });
  requantize();
  renderMode();
}

// "1" as the t-grid places notes: where it was heard, less the player's moves
const placedDownbeat = () => heardDownbeat() - tx.shift * beatMs();

// The player's feel: the notes as played, against the "1" they heard. Edits and
// shifts don't change it, so moved notes land exactly on their step.
function requantize() {
  const downbeat = placedDownbeat();
  const offset = findOffset(tx.played.map(n => (n.at - heardDownbeat()) / beatMs()));
  tx.result = quantize(tx.notes, { bpm: tx.bpm, beatsPerBar: tx.beatsPerBar, downbeat, grid: tx.grid, offset });
  renderResult();
}

// The count-in, the pulse and the strip's playhead, on the audio clock
function tick() {
  tx.raf = requestAnimationFrame(tick);
  const beatPos = (audioNow() - tx.downbeat) / beatMs();
  if (tx.phase === 'countin' && beatPos >= -EARLY_SHARE) {
    tx.phase = 'recording';
    renderMode();
  }
  const beat = Math.floor(beatPos + 0.02);
  if (beat !== tx.shownBeat) {
    tx.shownBeat = beat;
    showBeat(beat);
    renderStage();
  }
  if (tx.phase === 'recording') moveHead(beatPos);
  if (tx.metro) scheduleClicks();
  if (tx.lit.size) fadeLit();
}

// The metronome while playing: each beat after the count-in, just ahead of time
function scheduleClicks() {
  const now = audioNow();
  let at = tx.downbeat + tx.nextClick * beatMs();
  while (at < now + LOOKAHEAD_MS) {
    if (at >= now) metroClick(tx.nextClick % tx.beatsPerBar === 0 ? 'downbeat' : 'beat', (at - now) / 1000);
    tx.nextClick++;
    at = tx.downbeat + tx.nextClick * beatMs();
  }
}

function ensurePulseDots() {
  if (els.pulse.childElementCount === tx.beatsPerBar) return;
  els.pulse.replaceChildren(...Array.from({ length: tx.beatsPerBar }, () => {
    const dot = document.createElement('span');
    dot.className = 'cl-pulse-dot';
    return dot;
  }));
}

function showBeat(beat) {
  ensurePulseDots();
  const n = tx.beatsPerBar;
  [...els.pulse.children].forEach((d, i) => d.classList.toggle('on', i === ((beat % n) + n) % n));
  els.stage.classList.remove('beat');
  void els.stage.offsetWidth; // restart the ring animation
  els.stage.classList.add('beat');
  if (beat >= 0) setLaneWidth(beat + 2);
}

function fadeLit() {
  const now = performance.now();
  let changed = false;
  tx.lit.forEach((t, label) => {
    if (now - t > LIT_MS) { tx.lit.delete(label); changed = true; }
  });
  if (changed) renderStage();
}

// --- The live strip: each note at its real time, low notes at the bottom ---

function clearStrip() {
  els.txLane.querySelectorAll('.cl-tx-note, .cl-tx-bar-line').forEach(n => n.remove());
  els.txLane.style.setProperty('--beat-px', `${BEAT_PX}px`);
  els.txLane.style.setProperty('--bar-px', `${BEAT_PX * tx.beatsPerBar}px`);
  setLaneWidth(tx.beatsPerBar * 2);
  moveHead(0);
  els.txStrip.scrollLeft = 0;
}

function setLaneWidth(beats) {
  const width = Math.max(beats * BEAT_PX, els.txStrip.clientWidth);
  if (els.txLane.dataset.width !== String(width)) {
    els.txLane.dataset.width = String(width);
    els.txLane.style.setProperty('--lane-width', `${width}px`);
  }
}

function moveHead(beatPos) {
  const x = Math.max(0, beatPos) * BEAT_PX;
  els.txHead.style.setProperty('--x', `${x.toFixed(1)}px`);
  const view = els.txStrip;
  if (x > view.scrollLeft + view.clientWidth * 0.75) view.scrollLeft = x - view.clientWidth * 0.5;
}

function addStripNote(label, beatPos) {
  const notes = panNotes();
  const row = Math.max(0, notes.findIndex(n => n.label === label));
  const el = document.createElement('span');
  el.className = 'cl-tx-note';
  el.textContent = noteName(labelToNote(label) || '');
  el.style.setProperty('--x', `${(Math.max(0, beatPos) * BEAT_PX).toFixed(1)}px`);
  el.style.setProperty('--y', String(notes.length > 1 ? row / (notes.length - 1) : 0.5));
  els.txLane.appendChild(el);
}

// --- What the stage shows while transcribing ---

function renderStage() {
  updateChordShapeDiagram(els.bigDiagram, [...tx.lit.keys()]);
  let slot = 'Transcribe';
  let name = '';
  if (tx.phase === 'countin') {
    slot = 'Count-in';
    name = tx.shownBeat == null ? '' : String(tx.shownBeat + tx.beatsPerBar + 1);
  } else if (tx.phase === 'recording') {
    slot = `Bar ${Math.floor(Math.max(0, tx.shownBeat ?? 0) / tx.beatsPerBar) + 1}`;
    name = [...tx.lit.keys()].map(l => noteName(labelToNote(l) || '')).join(' · ') || '…';
  } else if (tx.phase === 'done') {
    name = tx.lit.size ? [...tx.lit.keys()].map(l => noteName(labelToNote(l) || '')).join(' · ') : `${tx.notes.length} notes`;
  } else {
    name = listening() ? 'Ready' : '';
  }
  els.slot.textContent = slot;
  els.name.textContent = name;
  els.txLiveStatus.textContent = transcribing() ? [slot, name].filter(Boolean).join(' · ') : '';
  els.notes.textContent = `${Math.round(tx.bpm)} BPM · ${tx.beatsPerBar}/4`;
  els.stage.classList.toggle('has-chord', !!name);
}

// --- The result: the phrase in measures of circles ---

// Counts within a beat, by steps per beat
const COUNTS = { 1: ['1'], 2: ['1', '&'], 3: ['1', 'trip', 'let'], 4: ['1', 'e', '&', 'a'] };
/** Beats in a bar (the Beats per bar setting) */
export const barBeats = () => tx.beatsPerBar;
/** "1", "&", "2"… for each step of a bar @param {number} sub */
export const barCounts = sub => Array.from({ length: tx.beatsPerBar * sub }, (_, i) => (i % sub ? COUNTS[sub][i % sub] : String(i / sub + 1)));

/** @param {import('../../types/app').QuantizeResult} r */
function renderOptions(r) {
  els.txOptGrid.value = String(tx.grid);
  if (document.activeElement !== els.txOptBpm) els.txOptBpm.value = tx.typedBpm ? String(tx.bpm) : '';
  els.txOptBpm.placeholder = `Auto (${Math.round(tx.bpm)})`;
  const counts = barCounts(r.subdivision);
  const sub = r.subdivision;
  els.txOptFirst.replaceChildren(...counts.map((c, i) => new Option(i % sub ? `${Math.floor(i / sub) + 1} ${c}` : `Beat ${c}`, String(i))));
  const first = firstNoteStep(r);
  els.txOptFirst.value = String(first == null ? 0 : first % counts.length);
}

function renderResult() {
  const r = tx.result;
  if (!r) return;
  const checks = stepChecks(r);
  els.txTitle.textContent = `${r.measures} bar${r.measures === 1 ? '' : 's'} · ${Math.round(tx.bpm)} BPM`;
  const count = tx.source === 'recording' ? tx.played.length : tx.notes.length;
  const stats = [`${count} ${tx.source === 'recording' ? 'strike' : 'note'}${count === 1 ? '' : 's'}`];
  if (tx.source === 'recording') {
    stats.push(`${checks.size} to review`, tx.typedBpm ? 'Your tempo' : 'Estimated tempo');
  } else {
    stats.push('Count-in tempo');
  }
  stats.push(GRID_NAMES[r.subdivision]);
  if (r.rounded) stats.push(`${r.rounded} moved to fit`);
  if (r.dropped) stats.push(`${r.dropped} before beat 1 left out`);
  els.txStats.replaceChildren(...stats.map((t) => {
    const span = document.createElement('span');
    span.textContent = t;
    return span;
  }));
  renderOptions(r);

  const stepsPerBar = tx.beatsPerBar * r.subdivision;
  /** @param {string} cls @param {string} n @param {HTMLElement[]} items */
  const row = (cls, n, items) => {
    const bar = document.createElement('div');
    bar.className = cls;
    bar.style.setProperty('--steps', String(stepsPerBar));
    const num = document.createElement('span');
    num.className = 'cl-tx-bar-n';
    num.textContent = n;
    const cells = document.createElement('div');
    cells.className = 'cl-tx-cells';
    cells.append(...items);
    bar.append(num, cells);
    return bar;
  };
  const counts = barCounts(r.subdivision).map((c) => {
    const el = document.createElement('span');
    el.className = 'cl-tx-count';
    el.textContent = c;
    return el;
  });
  const bars = [row('cl-tx-bar cl-tx-count-row', '#', counts)];
  for (let m = 0; m < r.measures; m++) {
    const cells = [];
    for (let i = 0; i < stepsPerBar; i++) {
      const at = m * stepsPerBar + i;
      const labels = stepLabels(r.steps[at]);
      const cell = document.createElement('span');
      cell.className = 'cl-tx-cell';
      cell.dataset.step = String(at);
      cell.textContent = labels.map(cellText).join('/') || '–';
      cell.classList.toggle('is-beat', i % r.subdivision === 0);
      cell.classList.toggle('has-note', labels.length > 0);
      cell.classList.toggle('is-empty', !labels.length);
      cell.classList.toggle('is-ding', labels.includes('Ding'));
      cell.classList.toggle('is-slap', labels.length === 1 && labels[0] === 'S');
      const check = checks.get(at);
      if (check) cell.classList.add('to-check');
      const where = `Bar ${m + 1}, ${counts[i].textContent}`;
      const what = labels.map(l => (l === 'S' ? 'slap' : noteName(labelToNote(l) || l))).join(' and ') || 'let ring';
      cell.title = `${where}: ${what}${check ? `. Check by ear: ${check}` : ''}`;
      cells.push(cell);
    }
    bars.push(row('cl-tx-bar', String(m + 1), cells));
  }
  els.txPhrase.replaceChildren(...bars);
  els.txPhrase.classList.toggle('round', cellShape() === 'round');
  els.txPhrase.classList.toggle('editing', tx.editing);
  els.txView.querySelectorAll('[data-shape]').forEach(b => b.classList.toggle('active', /** @type {HTMLElement} */ (b).dataset.shape === cellShape()));
  els.txView.querySelectorAll('[data-labels]').forEach(b => b.classList.toggle('active', /** @type {HTMLElement} */ (b).dataset.labels === (showPitches() ? 'Pitches' : 'Numbers')));
  els.txEditToggle.setAttribute('aria-pressed', String(tx.editing));
  els.txEditToggle.classList.toggle('active', tx.editing);
  els.txLegend.replaceChildren(
    showPitches() ? 'S = slap · – = let ring · ' : 'D = Ding · S = slap · – = let ring · ',
    Object.assign(document.createElement('span'), { className: 'cl-tx-dot' }), 'check by ear',
    tx.editing ? '' : ' · tap a step to play from it',
  );
}

// 123: D for the Ding, numbers, S; C D: note names
const cellText = (/** @type {string} */ l) => {
  if (l === 'S' || l === 'T') return l;
  if (!showPitches()) return l === 'Ding' ? 'D' : l;
  return noteName(labelToNote(l) || '') || l;
};

// What to check by ear, by step: the detector's doubts about a recording's notes
/** @param {NonNullable<typeof tx.result>} r @returns {Map<number, string>} */
function stepChecks(r) {
  const checks = new Map();
  tx.notes.forEach((n, i) => {
    const step = r.noteSteps[i];
    const doubts = (n.flags ?? []).flatMap(f => (f.kind === 'weak' ? ['a quiet note'] : f.kind === 'also' ? [`could be ${noteName(labelToNote(f.label) || '') || f.label}`] : []));
    if (step != null && doubts.length) checks.set(step, [checks.get(step), ...doubts].filter(Boolean).join(', '));
  });
  return checks;
}

// --- Editing the t-grid (js/features/listen/listen-tgrid.js): changes are to the notes' times,
// so they survive a new grid or shift ---

// Only in Edit mode: otherwise a click plays from the cell, and the t-grid's handlers stand aside
export const tgridResult = () => (state.mode === 'transcribe' && tx.phase === 'done' && tx.editing ? tx.result : null);

export const editing = () => tx.editing;

export function toggleEditing() {
  tx.editing = !tx.editing;
  if (!tx.editing && listening() && !transcribing()) stopMic(); // the mic writes only in Edit mode
  renderResult(); // fresh cells: no selection left over
  renderMode();
}

/** @param {string} shape 'rect' | 'round' */
export function setCellShape(shape) {
  try { localStorage.setItem(SHAPE_KEY, shape); } catch { /* private mode */ }
  renderResult();
}

const cellShape = () => { try { return localStorage.getItem(SHAPE_KEY) || 'rect'; } catch { return 'rect'; } };
const showPitches = () => localStorage.getItem('handpanLabelPref') === 'Pitches';

// The pan's own 123 / C D setting: the Studio and the pan follow, and it's saved
/** @param {string} value 'Numbers' | 'Pitches' */
export function setLabelStyle(value) {
  Bus.emit(BUS_EVENT.SET_LABEL_PREF, { value });
  updateUserLabelPreference(value);
  renderResult();
}

// A click outside Edit mode, on a live take's cell: its notes
/** @param {number} step */
export function playStep(step) {
  const r = tx.result;
  if (!r) return;
  stepLabels(r.steps[step]).forEach(l => { playNoteByLabel(l, step); tx.lit.set(l, performance.now()); });
  lightPan(stepLabels(r.steps[step]));
  renderStage();
}
export const tgridTake = () => tx.take;
export const beatLength = () => beatMs();

// When a step of the t-grid is played (ms, on the notes' clock)
export function stepTime(step) {
  const r = /** @type {NonNullable<typeof tx.result>} */ (tx.result); // the t-grid is showing
  return placedDownbeat() + (step / r.subdivision + r.offset) * beatMs();
}

// The step playing at a time (ms, on the notes' clock)
export function stepAtTime(ms) {
  const r = tx.result;
  if (!r) return -1;
  return Math.floor(((ms - placedDownbeat()) / beatMs() - r.offset) * r.subdivision);
}

// Each change can be undone
/** @param {import('../../types/app').NotesEdit} change */
export function editNotes(change) {
  if (!tx.result) return;
  stopPlayback();
  tx.history.push(tx.notes);
  tx.notes = change(tx.notes.slice());
  requantize();
  renderMode();
}

export const canUndoEdit = () => tx.history.length > 0;

export function undoEdit() {
  if (!tx.history.length) return;
  stopPlayback();
  tx.notes = tx.history.pop();
  requantize();
  renderMode();
}

// --- Playing the result back: the grid as it would go to the Studio ---

const play = { raf: null, start: 0, next: 0, shown: -1 };

export const playingBack = () => play.raf != null;

export function togglePlayback() {
  if (playingBack()) stopPlayback();
  else startPlayback();
}

function startPlayback() {
  if (!tx.result) return;
  unlockAudio();
  play.start = audioNow() + COUNT_IN_LEAD_MS;
  play.next = 0;
  play.shown = -1;
  playTick();
  renderPlayButton();
}

export function stopPlayback() {
  if (!playingBack()) return;
  cancelAnimationFrame(play.raf);
  play.raf = null;
  els.txPhrase.querySelectorAll('.playing').forEach(c => c.classList.remove('playing'));
  renderPlayButton();
}

/** A toggle button's look and state @param {HTMLElement} b @param {boolean} on */
function showPressed(b, on) {
  b.classList.toggle('active', on);
  b.setAttribute('aria-pressed', String(on));
}
/** @returns {HTMLButtonElement[]} */
const takeButtons = () => els.txTakeBtns;
const stepLabels = s => (Array.isArray(s) ? s : s ? [s] : []);
/** A step's pan labels @param {number} step @returns {string[]} */
export const stepNotes = step => stepLabels(tx.result?.steps[step]);

function playTick() {
  play.raf = requestAnimationFrame(playTick);
  const r = tx.result;
  if (!r) { stopPlayback(); return; }
  const stepMs = beatMs() / r.subdivision;
  const now = audioNow();
  while (play.next < r.steps.length && play.start + play.next * stepMs < now + LOOKAHEAD_MS) {
    const i = play.next++;
    const delay = Math.max(0, play.start + i * stepMs - now);
    stepLabels(r.steps[i]).forEach(l => playNoteByLabel(l, i, delay / 1000));
    if (tx.metro && i % r.subdivision === 0) metroClick(i % (tx.beatsPerBar * r.subdivision) === 0 ? 'downbeat' : 'beat', delay / 1000);
    session.muteUntil = performance.now() + delay + PLAYBACK_MUTE_MS;
  }
  const current = Math.floor((now - play.start) / stepMs);
  if (current !== play.shown && current >= 0) {
    play.shown = current;
    const cells = els.txPhrase.querySelectorAll('.cl-tx-cell');
    cells.forEach((c, i) => c.classList.toggle('playing', i === current));
    followStep(current);
    stepLabels(r.steps[current]).forEach(l => tx.lit.set(l, performance.now()));
    lightPan(stepLabels(r.steps[current]));
    renderStage();
  }
  if (tx.lit.size) fadeLit();
  if (current >= r.steps.length) stopPlayback();
}

function renderPlayButton() {
  els.txPlay.textContent = playingBack() ? '■ Stop' : '▶ Play';
  els.txPlay.setAttribute('aria-pressed', String(playingBack()));
}

// The Studio calls the Ding "D"
const studioLabel = l => (l === 'Ding' ? 'D' : l);

export async function sendTranscription() {
  const r = tx.result;
  if (!r) return;
  stopPlayback();
  if (!await guardBeforeReplacingGrid('You have unsaved changes. Discard them and replace the grid with this transcription?')) return;
  await releaseOpenPhrase(); // a new phrase, never the one that was open
  const labels = r.steps.map(s => (Array.isArray(s) ? s.map(studioLabel) : s ? studioLabel(s) : ''));
  navigate('studio');
  await applyPattern({
    version: 'v1.0',
    beats: tx.beatsPerBar,
    subdivision: r.subdivision,
    bpm: Math.round(tx.bpm),
    steps: tx.beatsPerBar * r.subdivision,
    measures: r.measures,
    labels,
    hands: labels.map(() => null), // hands can't be heard; left for the player
    flams: labels.map(() => ''),
    tags: [],
  });
  const when = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  await saveAsNewPhrase(`Transcribed ${when}`);
}

// The detected settings (grid, tempo, beat 1, spacing): folded away until wanted
const OPTIONS_KEY = 'gp_txSettings';
let settingsOpen = false;
try { settingsOpen = localStorage.getItem(OPTIONS_KEY) === 'open'; } catch { /* private mode */ }

export function toggleSettings() {
  settingsOpen = !settingsOpen;
  try { localStorage.setItem(OPTIONS_KEY, settingsOpen ? 'open' : 'closed'); } catch { /* private mode */ }
  renderMode();
}

// --- Plugged into the core ---

function renderTranscribe() {
  const open = state.mode === 'transcribe';
  setVisible(els.txBlock, open);
  if (!open) return;
  const busy = transcribing();
  const recording = tx.source === 'recording' && tx.phase === 'done';
  setVisible(els.txSound, recording); // a live take has only the handpan's sound
  els.txMic.setAttribute('aria-pressed', String(listening()));
  els.txMic.classList.toggle('active', listening());
  const live = tx.source === 'live';
  const mode = busy ? 'live' : tx.takeMode;
  setVisible(els.txTake, !!mode);
  takeButtons().forEach((b) => {
    showPressed(b, b.dataset.take === mode);
    b.disabled = busy;
  });
  setVisible(els.txSetup, !busy);
  if (mode !== 'audio') { // Record audio's module draws its own Start
    els.txGo.classList.toggle('recording', busy);
    els.txGo.setAttribute('aria-pressed', String(busy));
    els.txGoLabel.textContent = busy ? 'Stop' : 'Start';
  }
  els.txTakeNote.textContent = busy ? '' : mode === 'audio'
    ? 'With the metronome on, its tempo is the take’s. Use headphones, or the mic records the click too.'
    : 'A count-in, then each note goes onto the grid as you play.';
  if (document.activeElement !== els.txBpm) els.txBpm.value = String(Math.round(tx.bpm));
  els.txBeats.value = String(tx.beatsPerBar);
  showPressed(els.txClick, tx.click);
  showPressed(els.txMetro, tx.metro);
  els.txMetroSound.value = getMetronomeSound();
  els.bpm.textContent = String(Math.round(tx.bpm));
  els.meter.textContent = `${tx.beatsPerBar}/4`;
  els.txAgain.textContent = recording ? 'Open another' : 'Start again';
  els.txFileName.textContent = recording ? tx.recordingName : '';
  ensurePulseDots();
  const result = tx.phase === 'done' && !!tx.result;
  setVisible(els.txResult, result);
  setVisible(els.txEdit, result && tx.editing);
  setVisible(els.txOptions, result && settingsOpen);
  els.txOptsBtn.setAttribute('aria-expanded', String(settingsOpen));
  els.txOptsBtn.classList.toggle('active', settingsOpen);
  els.txOptions.querySelectorAll('.cl-tx-opt-rec').forEach(o => setVisible(/** @type {HTMLElement} */ (o), recording));
  setVisible(els.txStrip, live && (busy || (tx.takeMode === 'live' && !result)));
  setVisible(els.txEmpty, !result && !busy && !tx.takeMode);
}

export const transcribeFeature = {
  // Every note heard in Transcribe is the transcription's, never a chord's
  onNote: (label, at) => {
    if (state.mode !== 'transcribe' || !transcribing()) return false; // after a take: the t-grid's (Edit mode)
    tx.lit.set(label, performance.now());
    const beatPos = (at - heardDownbeat()) / beatMs();
    if (beatPos >= -EARLY_SHARE) {
      tx.notes.push({ label, at });
      addStripNote(label, beatPos);
      setVisible(els.txEmpty, false);
    }
    renderStage();
    return true;
  },
  beforeStop: () => { stopPlayback(); if (transcribing()) stopTranscribing(); },
  renderStage,
  render: renderTranscribe,
};
