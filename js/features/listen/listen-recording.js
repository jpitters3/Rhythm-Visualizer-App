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
import { loadRecordingTake, recordingTake, stepAtTime, stepTime, stopPlayback } from './listen-transcribe.js';
import { setVisible } from '../../core/dom.js';

const MIN_GAP_MS = 95; // closest two strikes: 16ths up to ~150 BPM
const LEAD_IN_S = 0.05; // start just before a step, so its strike is heard whole…
const PLAYHEAD_LEAD_MS = 60; // …and light a cell this much before its strike, so that start shows that cell

/** @type {HTMLMediaElement | null} */
let media = null;
let mediaUrl = '';
let raf = 0;
let busy = false;
let shownStep = -1;
/** @type {number | null} */
let seekedFrom = null; // the selected step the player was last moved to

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
    const strikes = await detectInWorker(samples, notes);
    if (!strikes.length) throw new Error('No notes found in this recording.');
    const { bpm, downbeat } = fitBeatGrid(strikes.map(s => s.time * 1000), { stepsPerBeat: 2 });
    attachMedia(file);
    loadRecordingTake({ strikes, bpm, downbeat, name: file.name });
  } catch (err) {
    reply(err instanceof Error && err.message.startsWith('No notes') ? err.message : 'This file couldn’t be read. Try a WAV or MP3.', { tone: 'warn' });
  } finally {
    busy = false;
  }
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

/** @param {Float32Array} samples @param {import('../../types/app').PanNote[]} notes @returns {Promise<import('../../types/app').Strike[]>} */
function detectInWorker(samples, notes) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../../audio/strike-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      worker.terminate();
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data.strikes);
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message)); };
    worker.postMessage({ samples, notes, minMs: MIN_GAP_MS }, [samples.buffer]);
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
  el.addEventListener('play', () => { stopPlayback(); follow(); });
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
  const cells = /** @type {NodeListOf<HTMLElement>} */ (els.txPhrase.querySelectorAll('.cl-tx-cell'));
  cells.forEach((c, i) => c.classList.toggle('playing', i === step));
  if (recordingPlaying()) cells[step]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
  if (!on) pauseRecording();
  shownStep = -1; // the t-grid may have been redrawn
  paintPlayhead();
}

export function wireRecording() {
  // After the t-grid's own handlers (listen-tgrid.js) have updated the selection
  els.txPhrase.addEventListener('pointerup', seekToSelection);
  els.txPhrase.addEventListener('keyup', seekToSelection);
}

export const recordingFeature = { render, beforeStop: pauseRecording };
