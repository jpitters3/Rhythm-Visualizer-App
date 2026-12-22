// Transcribe → Open a recording: the take's strikes and notes found offline
// (js/audio/strike-detector.js, in a worker), the tempo and beat 1 fitted to
// them, then onto the t-grid like a live take. The recording's player and the
// t-grid are linked: the playhead follows the player (playing, paused or
// dragged), and selecting a cell moves the player there. Only HTMLMediaElement
// is used, so a video can take the audio's place.
import { SAMPLE_RATE } from '../../audio/strike-detector.js';
import { fitBeatGrid } from '../../audio/tempo-detect.js';
import { panNotes, scaleLabel } from './listen-notes.js';
import { els, reply } from './listen-view.js';
import { firstSelectedStep } from './listen-tgrid.js';
import { editing, loadRecordingTake, playStep, recordingTake, restoreTake, setGrid, setTakeTiming, stepAtTime, stepNotes, stepTime, stopPlayback, takeSnapshot } from './listen-transcribe.js';
import { handpanSound, lightPan } from './listen-pan.js';
import { playNoteByLabel } from '../../engine/noteplayer.js';
import { setVisible } from '../../core/dom.js';
import { isIOS } from '../../audio/ios-audio.js';

const DEFAULT_GAP_MS = 95; // closest two strikes: 16ths up to ~150 BPM
const LEAD_IN_S = 0.05; // start just before a step, so its strike is heard whole…
const PLAYHEAD_LEAD_MS = 60; // …and light a cell this much before its strike, so that start shows that cell
const LATE_S = 0.03; // a handpan note this late still plays
const TARGET_PEAK = 0.78; // the level the detector was tuned at (tests/fixtures/audio/dkurd-groove)
const MAX_GAIN_DB = 40; // an iPhone in call mode records ~20–30 dB under that

/** @type {HTMLMediaElement | null} */
let media = null;
let mediaUrl = '';
let raf = 0;
let busy = false;
// The open recording, kept to fit again (options) or detect again (spacing)
/** @type {import('../../types/app').OpenRecording | null} */
let open = null;
/** @type {{ grid: 'auto' | number, bpm: number, gapMs: number }} */
const options = { grid: 'auto', bpm: 0, gapMs: DEFAULT_GAP_MS };
let shownStep = -1;
/** @type {string | null} */
let sessionId = null; // the clip this recording is saved as (js/features/listen/listen-sessions.js)
/** @type {number | null} */
let seekedFrom = null; // the selected step the player was last moved to
let scrubbing = false; // the scrub bar held: it doesn't follow the player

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
    const rec = { file, samples, gainDb: levelGain(samples), notes, strikes: /** @type {import('../../types/app').Strike[]} */ ([]) };
    rec.strikes = await detect(rec); // a file with no notes leaves the open recording as it was
    open = rec;
    sessionId = null;
    attachMedia(file);
    loadTake();
  } catch (err) {
    reply(err instanceof Error && err.message.startsWith('No notes') ? err.message : 'This file couldn’t be read. Try a WAV or MP3.', { tone: 'warn' });
  } finally {
    busy = false;
  }
}

export const recordingBusy = () => busy;

/** The open recording as a session saves it, or null @returns {import('../../types/app').TranscribeSession | null} */
export function recordingSession() {
  if (!open || !recordingTake()) return null;
  return { v: 1, scale: scaleLabel(), options: { ...options }, strikes: open.strikes, take: takeSnapshot() };
}

export const recordingFile = () => open?.file ?? null;
export const sessionClipId = () => sessionId;
/** @param {string} id */
export const setSessionClipId = (id) => { sessionId = id; };

// A saved session: its audio, then its options, strikes and take as saved, without detecting again
/** @param {File} file @param {import('../../types/app').TranscribeSession} saved @param {string} id */
export async function openSavedRecording(file, saved, id) {
  if (busy) return false;
  const notes = panNotes().map(n => ({ label: n.label, midi: /** @type {number} */ (n.midi) }));
  if (!notes.length) { reply('Choose your handpan first.', { tone: 'warn' }); return false; }
  busy = true;
  pauseRecording();
  stopPlayback();
  try {
    const samples = await decodeMono(file);
    open = { file, samples, gainDb: levelGain(samples), notes, strikes: saved.strikes };
    sessionId = id;
    Object.assign(options, saved.options);
    els.txOptGap.value = String(options.gapMs);
    attachMedia(file);
    const { bpm, downbeat, typedBpm } = saved.take;
    loadRecordingTake({ strikes: saved.strikes, bpm, downbeat, name: file.name, typed: typedBpm });
    restoreTake(saved.take);
    return true;
  } catch {
    reply('This session’s recording couldn’t be read.', { tone: 'warn' });
    return false;
  } finally {
    busy = false;
  }
}

// A recording's strikes; none is an error, so the open recording is never left without any
/** @param {import('../../types/app').OpenRecording} rec */
async function detect(rec) {
  // A copy goes to the worker: the original stays for detecting again
  const strikes = await detectInWorker(rec.samples.slice(), rec.notes, options.gapMs, rec.gainDb);
  if (!strikes.length) throw new Error('No notes found in this recording.');
  return strikes;
}

// The open recording's strikes onto the t-grid
function loadTake() {
  if (!open) return;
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
  if (!recordingTake() || !open?.strikes.length) { setGrid(options.grid); return; }
  setTakeTiming({ ...fit(), typed: options.bpm > 0 });
  setGrid(options.grid);
}

/** @param {string} value blank: auto */
export function setRecordingTempo(value) {
  const bpm = Number(value);
  options.bpm = bpm >= 40 && bpm <= 220 ? bpm : 0;
  if (recordingTake() && open?.strikes.length) setTakeTiming({ ...fit(), typed: options.bpm > 0 });
}

/** @param {string} value */
export async function setRecordingSpacing(value) {
  options.gapMs = Number(value) || DEFAULT_GAP_MS;
  if (!open || busy) return;
  busy = true;
  try { open.strikes = await detect(open); loadTake(); } catch (err) { reply(err instanceof Error ? err.message : String(err), { tone: 'warn' }); } finally { busy = false; }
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

// An iPhone's quiet recording is brought up to the detector's level, whose strike
// threshold is absolute. Other devices record at a level that already works: left as is.
/** @param {Float32Array} samples */
function levelGain(samples) {
  if (!isIOS()) return 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  return peak > 0 ? Math.min(MAX_GAIN_DB, Math.max(0, 20 * Math.log10(TARGET_PEAK / peak))) : 0;
}

/** @param {Float32Array} samples @param {import('../../types/app').PanNote[]} notes @param {number} minMs @param {number} gainDb @returns {Promise<import('../../types/app').Strike[]>} */
function detectInWorker(samples, notes, minMs, gainDb) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../../audio/strike-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      worker.terminate();
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data.strikes);
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message)); };
    worker.postMessage({ samples, notes, minMs, gainDb }, [samples.buffer]);
  });
}

// --- The player, linked to the t-grid ---

/** @param {File} file */
function attachMedia(file) {
  if (mediaUrl) URL.revokeObjectURL(mediaUrl);
  mediaUrl = URL.createObjectURL(file);
  const el = document.createElement('audio');
  el.hidden = true; // the app's own controls play it (.cl-tx-player)
  el.preload = 'auto';
  el.src = mediaUrl;
  el.addEventListener('play', () => {
    stopPlayback();
    el.muted = handpanSound() === 'handpan';
    shownStep = -1; // the step it starts in counts as reached
    follow();
  });
  el.addEventListener('pause', () => { cancelAnimationFrame(raf); paintPlayhead(); paintPlayer(); });
  el.addEventListener('seeked', paintPlayhead);
  el.addEventListener('timeupdate', () => { paintPlayhead(); paintPlayer(); });
  el.addEventListener('loadedmetadata', paintPlayer);
  media?.remove();
  media = el;
  seekedFrom = null;
  shownStep = -1;
  els.txMedia.append(el);
  els.txDownload.href = mediaUrl;
  els.txDownload.download = file.name;
  paintPlayer();
}

// A recorded take (MediaRecorder) has no duration in its header: the decoded length is it
const duration = () => (open ? open.samples.length / SAMPLE_RATE : media && Number.isFinite(media.duration) ? media.duration : 0);
export const recordingDuration = () => duration();
/** @param {number} secs */
const clock = secs => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`;

function paintPlayer() {
  if (!media) return;
  const d = duration();
  els.txPlTime.textContent = clock(media.currentTime);
  els.txPlDur.textContent = clock(d);
  if (!scrubbing) els.txPlSeek.value = String(d ? Math.round((media.currentTime / d) * 1000) : 0);
  els.txPlSeek.style.setProperty('--p', `${Number(els.txPlSeek.value) / 10}%`);
  els.txPlPlay.classList.toggle('playing', !media.paused);
  els.txPlPlay.setAttribute('aria-label', media.paused ? 'Play' : 'Pause');
}

/** Play or pause the recording (the player's button, Space) */
export function toggleRecordingPlayback() {
  if (!media) return;
  if (media.paused) media.play().catch(() => reply('This recording can’t play here.', { tone: 'warn' }));
  else media.pause();
}

function onScrub() {
  if (!media) return;
  scrubbing = true;
  media.currentTime = (Number(els.txPlSeek.value) / 1000) * duration();
  paintPlayer();
}

export const recordingPlaying = () => !!media && !media.paused;

export function pauseRecording() {
  media?.pause();
}

function follow() {
  cancelAnimationFrame(raf);
  paintPlayhead();
  paintPlayer();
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
  const on = recordingTake() && !!media;
  setVisible(els.txMedia, on);
  setVisible(els.txDownload, on);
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
  els.txPlPlay.addEventListener('click', toggleRecordingPlayback);
  els.txPlSeek.addEventListener('input', onScrub);
  els.txPlSeek.addEventListener('change', () => { scrubbing = false; paintPlayer(); });
  els.txPhrase.addEventListener('click', playFromCell);
  // In Edit mode, after the t-grid's own handlers (listen-tgrid.js) have updated the selection
  els.txPhrase.addEventListener('pointerup', seekToSelection);
  els.txPhrase.addEventListener('keyup', seekToSelection);
}

export const recordingFeature = { render, beforeStop: pauseRecording };
