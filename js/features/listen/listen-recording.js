// Transcribe → Open a recording: the take's strikes and notes found offline
// (js/audio/strike-detector.js, in a worker), the tempo and beat 1 fitted to
// them, then onto the t-grid like a live take. The recording's player and the
// t-grid are linked: the playhead follows the player (playing, paused or
// dragged), and selecting a cell moves the player there. Only HTMLMediaElement
// is used, so a video can take the audio's place.
import { SAMPLE_RATE } from '../../audio/strike-detector.js';
import { fitBeatGrid } from '../../audio/tempo-detect.js';
import { panNotes } from './listen-notes.js';
import { els, reply } from './listen-view.js';
import { firstSelectedStep } from './listen-tgrid.js';
import { editing, loadRecordingTake, playStep, recordingTake, setGrid, setTakeTiming, stepAtTime, stepNotes, stepTime, stopPlayback } from './listen-transcribe.js';
import { handpanSound, lightPan } from './listen-pan.js';
import { playNoteByLabel } from '../../engine/noteplayer.js';
import { setVisible } from '../../core/dom.js';
import { openMic } from '../../audio/ios-audio.js';
import { stopMic } from './listen-play.js';
import { listening, state } from './listen-state.js';

const DEFAULT_GAP_MS = 95; // closest two strikes: 16ths up to ~150 BPM
const LEAD_IN_S = 0.05; // start just before a step, so its strike is heard whole…
const PLAYHEAD_LEAD_MS = 60; // …and light a cell this much before its strike, so that start shows that cell
const LATE_S = 0.03; // a handpan note this late still plays

/** @type {HTMLMediaElement | null} */
let media = null;
let mediaUrl = '';
let raf = 0;
let busy = false;
// The open recording, kept to fit again (options) or detect again (spacing)
/** @type {{ file: File, samples: Float32Array, notes: import('../../types/app').PanNote[], strikes: import('../../types/app').Strike[] } | null} */
let open = null;
/** @type {{ grid: 'auto' | number, bpm: number, gapMs: number }} */
const options = { grid: 'auto', bpm: 0, gapMs: DEFAULT_GAP_MS };
let shownStep = -1;
/** @type {number | null} */
let seekedFrom = null; // the selected step the player was last moved to
// Record audio: the mic into a file, opened as soon as it stops
/** @type {{ recorder: MediaRecorder, stream: MediaStream, chunks: Blob[], started: number, timer: number, discard: boolean } | null} */
let take = null;

export function pickRecording() {
  if (!busy) els.txFile.click();
}

/** @param {File} file */
export async function openRecording(file) {
  if (busy) return;
  const notes = panNotes().map(n => ({ label: n.label, midi: /** @type {number} */ (n.midi) }));
  if (!notes.length) { reply('Choose your handpan first.', { tone: 'warn' }); return; }
  busy = true;
  pauseRecording();
  stopPlayback();
  reply(`Listening to ${file.name}…`);
  try {
    const samples = await decodeMono(file);
    open = { file, samples, notes, strikes: [] };
    attachMedia(file);
    await detect();
  } catch (err) {
    reply(err instanceof Error && err.message.startsWith('No notes') ? err.message : 'This file couldn’t be read. Try a WAV or MP3.', { tone: 'warn' });
  } finally {
    busy = false;
  }
}

export const recordingAudio = () => !!take;

// Record audio, then transcribe it as if it had been opened (no recording app needed)
export async function toggleRecordAudio() {
  if (take) { take.recorder.stop(); return; }
  if (busy) return;
  if (listening()) stopMic(); // the note-by-note mic
  pauseRecording();
  stopPlayback();
  let stream;
  try {
    stream = await openMic({ audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false } });
  } catch {
    reply('Panafide needs the microphone to record. Allow it in your browser settings and try again.', { tone: 'warn' });
    return;
  }
  const recorder = new MediaRecorder(stream);
  const current = { recorder, stream, chunks: /** @type {Blob[]} */ ([]), started: performance.now(), timer: window.setInterval(renderRecordButton, 250), discard: false };
  recorder.ondataavailable = (e) => { if (e.data.size) current.chunks.push(e.data); };
  recorder.onstop = () => {
    stream.getTracks().forEach(t => t.stop());
    clearInterval(current.timer);
    take = null;
    renderRecordButton();
    if (current.discard) return;
    if (!current.chunks.length) { reply('Nothing was recorded. Try again.', { tone: 'warn' }); return; }
    const type = recorder.mimeType || current.chunks[0].type;
    const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    openRecording(new File(current.chunks, `Recording ${time}.${ext}`, { type }));
  };
  take = current;
  recorder.start(1000);
  reply('Recording… play, then press Stop.');
  renderRecordButton();
}

// Leaving Transcribe drops a recording under way
export function cancelRecordAudio() {
  if (!take) return;
  take.discard = true;
  take.recorder.stop();
}

function renderRecordButton() {
  const secs = take ? Math.floor((performance.now() - take.started) / 1000) : 0;
  els.txRecord.textContent = take ? `■ Stop ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : '● Record audio';
  els.txRecord.classList.toggle('recording', !!take);
  els.txRecord.setAttribute('aria-pressed', String(!!take));
  els.txOpen.disabled = !!take;
}

// Strikes from the open recording, then onto the t-grid
async function detect() {
  if (!open) return;
  // A copy goes to the worker: the original stays for detecting again
  open.strikes = await detectInWorker(open.samples.slice(), open.notes, options.gapMs);
  if (!open.strikes.length) throw new Error('No notes found in this recording.');
  const { bpm, downbeat } = fit();
  loadRecordingTake({ strikes: open.strikes, bpm, downbeat, name: open.file.name, typed: options.bpm > 0 });
  if (options.grid !== 'auto') setGrid(options.grid);
}

// Triplets and 16ths are fitted at their own steps; a typed tempo skips the search
function fit() {
  const stepsPerBeat = options.grid === 3 || options.grid === 4 ? options.grid : 2;
  return fitBeatGrid((open?.strikes ?? []).map(s => s.time * 1000), { stepsPerBeat, bpm: options.bpm });
}

/** @param {string} value */
export function setGridOption(value) {
  options.grid = value === 'auto' ? 'auto' : Number(value);
  if (!recordingTake()) { setGrid(options.grid); return; }
  setTakeTiming({ ...fit(), typed: options.bpm > 0 });
  setGrid(options.grid);
}

/** @param {string} value blank: auto */
export function setRecordingTempo(value) {
  const bpm = Number(value);
  options.bpm = bpm >= 40 && bpm <= 220 ? bpm : 0;
  if (recordingTake()) setTakeTiming({ ...fit(), typed: options.bpm > 0 });
}

/** @param {string} value */
export async function setRecordingSpacing(value) {
  options.gapMs = Number(value) || DEFAULT_GAP_MS;
  if (!open || busy) return;
  busy = true;
  try { await detect(); } catch (err) { reply(err instanceof Error ? err.message : String(err), { tone: 'warn' }); } finally { busy = false; }
}

// Mono at the detector's rate: decoding into a 24 kHz context resamples it
/** @param {File} file */
async function decodeMono(file) {
  const ctx = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
  const mono = new Float32Array(decoded.length);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const ch = decoded.getChannelData(c);
    for (let i = 0; i < mono.length; i++) mono[i] += ch[i] / decoded.numberOfChannels;
  }
  return mono;
}

/** @param {Float32Array} samples @param {import('../../types/app').PanNote[]} notes @param {number} minMs @returns {Promise<import('../../types/app').Strike[]>} */
function detectInWorker(samples, notes, minMs) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../../audio/strike-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      worker.terminate();
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data.strikes);
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message)); };
    worker.postMessage({ samples, notes, minMs }, [samples.buffer]);
  });
}

// --- The player, linked to the t-grid ---

/** @param {File} file */
function attachMedia(file) {
  if (mediaUrl) URL.revokeObjectURL(mediaUrl);
  mediaUrl = URL.createObjectURL(file);
  const el = document.createElement('audio');
  el.className = 'cl-tx-player';
  el.controls = true;
  el.preload = 'auto';
  el.src = mediaUrl;
  el.addEventListener('play', () => {
    stopPlayback();
    el.muted = handpanSound() === 'handpan';
    shownStep = -1; // the step it starts in counts as reached
    follow();
  });
  el.addEventListener('pause', () => { cancelAnimationFrame(raf); paintPlayhead(); });
  el.addEventListener('seeked', paintPlayhead);
  el.addEventListener('timeupdate', paintPlayhead);
  media = el;
  seekedFrom = null;
  shownStep = -1;
  els.txMedia.replaceChildren(el);
}

export const recordingPlaying = () => !!media && !media.paused;

export function pauseRecording() {
  media?.pause();
}

function follow() {
  cancelAnimationFrame(raf);
  paintPlayhead();
  if (recordingPlaying()) raf = requestAnimationFrame(follow);
}

// The cell under the player's position
function paintPlayhead() {
  if (!media || !recordingTake()) return;
  const step = stepAtTime(media.currentTime * 1000 + PLAYHEAD_LEAD_MS);
  if (step === shownStep) return;
  shownStep = step;
  if (recordingPlaying()) reachStep(step);
  const cells = /** @type {NodeListOf<HTMLElement>} */ (els.txPhrase.querySelectorAll('.cl-tx-cell'));
  cells.forEach((c, i) => c.classList.toggle('playing', i === step));
  if (recordingPlaying()) cells[step]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// Playing: the step's notes light on the pan, and with the handpan's sound (the
// recording muted) its samples play at the strike's time; not after a jump into it
/** @param {number} step */
function reachStep(step) {
  if (!media) return;
  const notes = stepNotes(step);
  lightPan(notes);
  media.muted = handpanSound() === 'handpan';
  const delay = stepTime(step) / 1000 - media.currentTime;
  if (media.muted && delay > -LATE_S) notes.forEach(l => playNoteByLabel(l, step, Math.max(0, delay)));
}

// Selecting a cell moves the player there (playing or not)
function seekToSelection() {
  const step = firstSelectedStep();
  if (!media || !recordingTake() || step == null || step === seekedFrom) return;
  seekedFrom = step;
  media.currentTime = Math.max(0, stepTime(step) / 1000 - LEAD_IN_S);
}

function render() {
  if (take && state.mode !== 'transcribe') cancelRecordAudio();
  renderRecordButton();
  const on = recordingTake() && !!media;
  setVisible(els.txMedia, on);
  if (!on) pauseRecording();
  shownStep = -1; // the t-grid may have been redrawn
  paintPlayhead();
}

// Outside Edit mode a click plays from the cell: the recording from its strike, or a live take's notes
/** @param {MouseEvent} e */
function playFromCell(e) {
  if (editing()) return;
  const cell = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('.cl-tx-cell'));
  if (!cell) return;
  const step = Number(cell.dataset.step);
  if (!media || !recordingTake()) { playStep(step); return; }
  media.currentTime = Math.max(0, stepTime(step) / 1000 - LEAD_IN_S);
  media.play().catch(() => reply('This recording can’t play here.', { tone: 'warn' }));
}

export function wireRecording() {
  els.txPhrase.addEventListener('click', playFromCell);
  // In Edit mode, after the t-grid's own handlers (listen-tgrid.js) have updated the selection
  els.txPhrase.addEventListener('pointerup', seekToSelection);
  els.txPhrase.addEventListener('keyup', seekToSelection);
}

export const recordingFeature = { render, beforeStop: pauseRecording };
