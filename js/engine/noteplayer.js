/* ==== Audio and musical functionality including scales ==== */
import { audioIsPaused, isIOS, keepSoundOnInSilentMode, reclaimMediaPlayback } from '../audio/ios-audio.js';
import { gridA, gridB } from './grid-context.js';
import { setBeatsState, setSubdivisionState } from './rhythm-core.js';
import { supabase } from '../core/supabase-client.js';
import { currentUser, activeGrid, setActiveGrid } from '../core/state.js';
import { HistoryManager } from './history.js';
import { TransportRegistry } from './transport-ui.js';
import { isListening, getSelectedScaleName, setSelectedScaleName, getScale, setCurrentScale, getCurrentScaleId, playGhostNotes, ghostHandsShown, freePlay } from '../core/state.js';
import { SCALE_KEY_LOCAL, SCALE_KEY_REMOTE, AUDIO_DELAY, VISUAL_HEADSTART, BASE_PATH, SCALES } from '../core/config.js';
import { renderAllMeasures } from './notegrid.js';
import { coachingSession, isCoaching, isReviewing } from '../features/coaching/coaching-mode.js';
import { turnOffMic } from '../audio/transcription.js';
import { confirm } from '../ui/alert.js';

import { Modal } from '../ui/modal.js';
import { byId } from '../core/dom.js';
/** @typedef {import('./grid-context.js').GridContext} GridContext */

const SOUND_TAK = 'Tak';
const SOUND_SLAP = 'Slap';
const SOUND_GHOST = 'Ghost';

// Ghost notes only make sense on the grid the ghost hands themselves
// visualize (Grid A) — see js/features/handpan/virtual-hands.js.
function ghostNotesActive(c) {
  return c.id === 'A' && ghostHandsShown && playGhostNotes;
}

// highlighterFn and observers stay here as they are logic-bound
let highlighterFn = null;
let tickObservers = [];

export function registerHighlighter(fn) { highlighterFn = fn; }
export function addTickObserver(fn) { tickObservers.push(fn); }
export function removeTickObserver(fn) {
  tickObservers = tickObservers.filter(o => o !== fn);
}

let countdownRemaining = 0;
const COUNTDOWN_LENGTH = 4; // 4 steps

/** @param {string} label */
export function noteForLabel(label) {
  // 1. Common Sounds
  if (label === 'T') return SOUND_TAK;
  if (label === 'S') return SOUND_SLAP;

  // 2. Look up in current scale (Unified)
  const scale = getScale();
  if (!scale) return null;

  if (label === 'Ding' || label === 'D') return `${scale.ding}_ding`;

  // Return Pitch if found in map (e.g. "1" -> "A3")
  if (scale.map && scale.map[label]) return scale.map[label];

  // 3. Absolute Pitch Fallback (for MIDI songs)
  if (label && String(label).match(/^[A-G][#b]?[0-9]$/)) {
    return label;
  }

  return null;
}

// Custom handpans can override a label with the user's own recorded audio
// (see js/features/handpan/handpanmap.js's audioOverrides, built from note_map's audio_url
// fields) instead of the shared, pitch-named built-in samples.
// storagePath is only set when there's a real override — it's a path in
// the private handpan-audio bucket (not a fetchable URL; the bucket has no
// public access), downloaded via an authenticated request. Otherwise key
// is just the usual resolved pitch name, for the existing static-asset path.
/** @param {string} label */
function resolveSampleKey(label) {
  const scale = getScale();
  const overridePath = scale?.audioOverrides?.[label];
  if (overridePath) {
    return { key: `custom:${getCurrentScaleId()}:${label}`, storagePath: overridePath };
  }
  return { key: noteForLabel(label), storagePath: null };
}

// Build note → filename map from all .wav files in the audio folder.
// Strips any scale-name suffix so "As3-laSirena.wav" maps to the key "As3",
// the same as a plain "As3.wav" would. New files are picked up automatically.
const _audioFilePaths = Object.keys(import.meta.glob('../../public/assets/audio/*.wav'));
if (!_audioFilePaths.length) console.error('[Audio] No samples matched: check the glob path above'); // went silent once, after a file move
const NOTE_FILE_MAP = {};
for (const path of _audioFilePaths) {
  const filename = path.split('/').pop();
  const stem = (filename ?? '').replace(/\.wav$/, '');
  const noteKey = stem.split('-')[0];
  NOTE_FILE_MAP[noteKey] = filename;
}

// Whether the built-in library has a sample for this label's pitch
/** @param {string} label */
export function hasLibrarySample(label) {
  const key = noteForLabel(label);
  return !!key && !!NOTE_FILE_MAP[key.replace('#', 's')];
}

/** @param {string} note */
function noteToFile(note) {
  if (!note) return '';
  const base = note.replace('#', 's');
  return NOTE_FILE_MAP[base] ?? (base + '.wav');
}

/* Player Functionality */

// Metronome
/** @type {AudioContext | null} */
let audioCtx = null;
let audioUnlocked = false;
let samplesPreloaded = false;
// Safari requires a silent buffer playback to force audio hardware initialization.
// Without it, the hardware starts up 500–800ms after the first scheduled note,
// causing visuals to appear before any sound is heard.
let audioHardwareReady = false;

// Volume State (persisted with sanitization)
/** @param {string} key */
const getStoredVol = (key) => {
  const val = parseFloat(localStorage.getItem(key));
  return isFinite(val) ? Math.max(0, Math.min(1, val)) : 1.0;
};
let volInstrument = getStoredVol('gp_vol_inst');
let volMetronome = getStoredVol('gp_vol_metro');

/** @param {string} [type] */
export function getVolume(type) {
  if (type === 'metronome') return volMetronome;
  return volInstrument;
}

/**
 * @param {string | number} type
 * @param {number} [val]
 */
export function setVolume(type, val) {
  const sanitizedVal = isFinite(val) ? Math.max(0, Math.min(1, val)) : 1.0;
  if (type === 'metronome') {
    volMetronome = sanitizedVal;
    localStorage.setItem('gp_vol_metro', volMetronome);
    console.log('[Audio] Metronome volume set to:', volMetronome);
  } else {
    volInstrument = sanitizedVal;
    localStorage.setItem('gp_vol_inst', volInstrument);
    console.log('[Audio] Instrument volume set to:', volInstrument);
  }
}

export async function unlockAudio() {
  console.log('[Audio] unlockAudio called');
  audioUnlocked = true;
  keepSoundOnInSilentMode(); // needs this user gesture on older iOS
  watchForInterruptions();
  await ensureAudio();
  startAudioHardwareKeepAlive();
  return preloadAudioSamples();
}

// ===== HANDPAN SAMPLE BUFFERS =====
export const samples = {};

/** @param {{ bpm?: number, subdivision?: number }} [ctx] */
export function intervalMs(ctx) {
  const c = ctx || activeGrid;
  const bpm = Math.max(1, c.bpm || 120);
  // ms per step = ms per beat ÷ subdivision
  return (60000 / bpm) / (c.subdivision || 2);
}

// The context may exist before any gesture: it starts suspended, and samples
// decode into it, so the first touch only has to resume it.
function getContext() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    const ctx = new Ctx();
    audioCtx = ctx;
    // Safari auto-suspends after inactivity: resume so the next note isn't late
    ctx.addEventListener('statechange', () => {
      if (audioIsPaused(ctx) && audioUnlocked) {
        ctx.resume().catch(() => {});
        audioHardwareReady = false; // re-initializes on the next play
      }
    });
  }
  return audioCtx;
}

// The context, where audio has already started (scheduler, playback, mic)
export function requireAudioCtx() {
  if (!audioCtx) throw new Error('Audio has not started');
  return audioCtx;
}

export async function ensureAudio() {
  // Resuming needs a real user gesture
  const ctx = getContext();
  if (!audioUnlocked || !ctx) return;

  // Resume if suspended or interrupted (including newly created contexts)
  if (audioIsPaused(ctx)) {
    console.log('[Audio] Resuming paused AudioContext:', ctx.state);
    reclaimMediaPlayback();
    return ctx.resume()
      .then(() => console.log('[Audio] AudioContext resumed successfully, state:', ctx.state))
      .catch((err) => console.error('[Audio] Failed to resume AudioContext:', err));
  }

  return Promise.resolve();
}

// A phone call (or Siri, or another app's audio) pauses the AudioContext, and
// iOS only lets it restart inside a user gesture: try on every gesture, and
// when the app comes back to the foreground, until it's running again.
let watchingInterruptions = false;

function recoverAfterInterruption() {
  if (!audioUnlocked || !audioCtx || !audioIsPaused(audioCtx)) return;
  reclaimMediaPlayback();
  audioHardwareReady = false;
  audioCtx.resume().catch(() => {});
}

function watchForInterruptions() {
  if (watchingInterruptions) return;
  watchingInterruptions = true;
  for (const type of ['pointerdown', 'touchend', 'click', 'keydown']) {
    document.addEventListener(type, recoverAfterInterruption, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') recoverAfterInterruption();
  });
  window.addEventListener('pageshow', recoverAfterInterruption);
}

// Plays an inaudible single-sample buffer just to keep the actual output
// hardware alive — silent, near-zero cost either way.
function pingAudioHardware() {
  if (!audioCtx || audioCtx.state !== 'running') return;
  try {
    const buf = audioCtx.createBuffer(1, 1, audioCtx.sampleRate);
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(audioCtx.destination);
    src.start(0);
  } catch (_) {}
}

// Safari's audio hardware can take 500–800ms to initialize after AudioContext.resume()
// resolves. Pinging it forces the hardware to start up immediately, so by the time
// the scheduler runs, audio output is already live.
async function warmUpAudioHardware() {
  if (audioHardwareReady || !audioCtx || audioCtx.state !== 'running') return;
  pingAudioHardware();
  // Give the hardware time to come up before the real scheduler starts.
  await new Promise(r => setTimeout(r, 100));
  audioHardwareReady = true;
}

// For Safari: Never let the hardware go cold. 
// Ping it on a steady cadence for the whole session once audio is unlocked. 
// Cheap (a near-zero-length silent buffer a few times a minute) 
// and removes the need for per-call-site warm-up logic altogether.
/** @type {number | null} */
let keepAliveIntervalId = null;
const KEEP_ALIVE_INTERVAL_MS = 1500;

function startAudioHardwareKeepAlive() {
  if (keepAliveIntervalId) return;
  keepAliveIntervalId = setInterval(pingAudioHardware, KEEP_ALIVE_INTERVAL_MS);
}

// Preload note samples once audio is unlocked. Iterates LABELS (not raw
// pitch values) so each one can be checked against the current scale's
// audioOverrides — a custom handpan's own recorded note, when present,
// loads from its real URL instead of the shared built-in pitch sample.
export async function preloadScaleSamples() {
  const s = getScale();
  const labels = new Set(['Ding', ...Object.keys(s.map || {})]);
  await Promise.all([...labels].map(async (label) => {
    const { key, storagePath } = resolveSampleKey(label);
    if (!key) return;
    try {
      if (storagePath) {
        await loadCustomSample(key, storagePath);
      } else {
        await loadSample(key, `${BASE_PATH}assets/audio/${noteToFile(key)}`);
      }
    } catch (e) {
      // console.log(`Error loading sample [${key}]: ${e}`);
    }
  }));
}

// Every distinct note across every built-in scale — a small, fixed set
// (~22 notes as of writing). Loading all of it once at startup
async function preloadAllScaleSamples() {
  const notes = new Set();
  for (const s of Object.values(SCALES)) {
    notes.add((s.ding || 'D3') + '_ding');
    Object.values(s.map).forEach(n => notes.add(n));
  }
  await Promise.all([...notes].filter(n => !samples[n]).map(n => {
    const file = noteToFile(n);
    return loadSample(n, `${BASE_PATH}assets/audio/${file}`).catch(() => {});
  }));
}

// What the current pan plays, loaded at startup (before any touch, so the
// first tap isn't silent). start() awaits this; failed loads just stay silent.
let essentials = null;
function preloadEssentialSamples() {
  if (!getContext()) return Promise.resolve();
  /**
   * @param {string} key
   * @param {string} file
   */
  const quiet = (key, file) => loadSample(key, `${BASE_PATH}assets/audio/${file}`)
    .catch(e => console.warn(`[Audio] Could not load ${file}`, e));
  essentials ??= Promise.all([
    quiet(SOUND_TAK, 'dkurd_tak.wav'),
    quiet(SOUND_SLAP, 'dkurd_slap.wav'),
    quiet(SOUND_GHOST, 'Ghost2.wav'),
    preloadScaleSamples()
  ]);
  return essentials;
}

// After the first gesture, every other built-in scale (~29 MB) in the background
export async function preloadAudioSamples() {
  const ready = preloadEssentialSamples();
  if (!samplesPreloaded) {
    samplesPreloaded = true;
    ready.then(preloadAllScaleSamples, preloadAllScaleSamples);
  }
  return ready;
}
/**
 * @param {string | number} key
 * @param {RequestInfo | URL} url
 */
async function loadSample(key, url) {
  const ctx = getContext();
  if (!ctx) return;

  const res = await fetch(url);
  const arrayBuffer = await res.arrayBuffer();
  samples[key] = await ctx.decodeAudioData(arrayBuffer);
}

// handpan-audio is a private bucket — no fetchable public URL. Storage's
// own download() authenticates with the caller's live session and is
// checked against RLS (owner, or the handpan was shared) on every call;
// unlike a signed URL, nothing here ever expires, since there's no
// time-limited token embedded anywhere — just a normal authenticated
// request, same as any other Supabase call the app already makes.
/**
 * @param {string | number} key
 * @param {string} storagePath
 */
async function loadCustomSample(key, storagePath) {
  const ctx = getContext();
  if (!ctx) return;

  const { data: blob, error } = await supabase.storage.from('handpan-audio').download(storagePath);
  if (error) throw error;
  const arrayBuffer = await blob.arrayBuffer();
  samples[key] = await ctx.decodeAudioData(arrayBuffer);
}

// One note's sample again, e.g. after a new recording of it was saved
/** @param {string} label */
export async function reloadLabelSample(label) {
  const { key, storagePath } = resolveSampleKey(label);
  if (!key) return;
  if (storagePath) await loadCustomSample(key, storagePath);
  else await loadSample(key, `${BASE_PATH}assets/audio/${noteToFile(key)}`);
}

// Samples are pitch-named and scale-agnostic (e.g. "Bb3.wav"), but only the
// currently active scale's pitches get preloaded at startup — so anything
// wanting to play a pitch outside that (e.g. a Mini-Course preview playing
// its own intended scale rather than the viewer's) needs to lazy-load it
// first. Safe to call repeatedly: no-ops once cached.
/** @param {string | number} note */
export async function ensureNoteSampleLoaded(note) {
  if (!note || samples[note]) return;
  const file = noteToFile(note);
  if (!file) return;
  await loadSample(note, `${BASE_PATH}assets/audio/${file}`);
}

let currentMetroSound = localStorage.getItem('metronomeSoundPref') || 'Click';

export function getMetronomeSound() {
  return currentMetroSound;
}

/** @param {string} sound */
export function setMetronomeSound(sound) {
  currentMetroSound = sound;
  localStorage.setItem('metronomeSoundPref', sound);
}

/**
 * @param {string} kind
 * @param {string} [soundOverride]
 */
export function metroClick(kind, delay = 0, soundOverride) {
  ensureAudio();
  if (!audioCtx) return;

  const t = audioCtx.currentTime + (isFinite(delay) ? delay : 0);
  if (!isFinite(t)) return;

  const sound = soundOverride ?? currentMetroSound;
  if (sound === 'Shaker') {
    // Shaker Synthesis (Filtered White Noise)
    const bufferSize = audioCtx.sampleRate * 0.1; // 100ms noise buffer
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noiseSource = audioCtx.createBufferSource();
    noiseSource.buffer = buffer;

    // Bandpass to focus on the 'tsss' frequencies (7kHz - 10kHz)
    const bandpass = audioCtx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.setValueAtTime(8000, t);
    bandpass.Q.setValueAtTime(1.5, t);

    const gain = audioCtx.createGain();
    const peakVol = (kind === 'downbeat') ? 0.35 : (kind === 'beat' ? 0.25 : 0.15);
    const targetLevel = Math.max(0.0001, peakVol * volMetronome);

    // Shaker Envelope: fast attack, smooth decay
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(targetLevel, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);

    noiseSource.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(audioCtx.destination);

    noiseSource.start(t);
    noiseSource.stop(t + 0.1);
    holdAhead(noiseSource, t);
  } else {
    // Classic Square Click
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = 'square';
    const freq = (kind === 'downbeat') ? 1600 : (kind === 'beat' ? 1300 : 1000);
    const level = (kind === 'downbeat') ? 0.28 : (kind === 'beat' ? 0.20 : 0.12);

    osc.frequency.setValueAtTime(freq, t);

    // Click Envelope (with volume control)
    const targetLevel = Math.max(0.0001, level * volMetronome);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(targetLevel, t + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(t);
    osc.stop(t + 0.04);
    holdAhead(osc, t);
  }
}

/**
 * @param {number} stepIndex
 * @param {string} [mode]
 */
export function isDownbeatStep(stepIndex, mode) {
  // At 16th notes (subdivision ≥ 4) hands alternate every 2 steps so that
  // R/L assignments stay at the 8th-note level, matching getEffectiveHand().
  const handStride = (mode || 2) >= 4 ? 2 : 1;
  return Math.floor(stepIndex / handStride) % 2 === 0;
}

// Helpers for the Countdown UI
function showCountdown(num) {
  const overlay = document.getElementById('countdownOverlay');
  const text = document.getElementById('countdownNumber');

  if (overlay && text) {
    overlay.style.display = 'flex';
    text.textContent = num;

    // Use WAAPI to pulse the number without forcing a reflow
    text.animate([
      { transform: 'scale(1.5)', opacity: 0 },
      { transform: 'scale(1)', opacity: 1 }
    ], {
      duration: 300,
      easing: 'ease-out'
    });
  }
}

function hideCountdown() {
  const overlay = document.getElementById('countdownOverlay');
  if (overlay) overlay.style.display = 'none';
}

// Helper for Sticking Logic - Exported for Virtual Hands
/** @param {number} stepIdx */
export function resolveHand(stepIdx, handData, subIdx = 0, isChord = false, mode = '16') {
  // 1. Explicit Sticking (manual override)
  let explicit = null;
  if (Array.isArray(handData)) {
    explicit = handData[subIdx];
  } else if (typeof handData === 'string') {
    explicit = handData;
  }

  if (explicit === 'L') return 'L';
  if (explicit === 'R') return 'R';

  // 2. Chord / Slot Logic
  if (isChord) {
    return (subIdx <= 1) ? 'L' : 'R';
  }

  // 3. Default Time-Based Logic (for single notes)
  return isDownbeatStep(stepIdx, mode) ? 'R' : 'L';
}

// === LOOKAHEAD SCHEDULER ===
let nextNoteTime = 0.0;
const scheduleAheadTime = 0.1; // 100ms looks ahead
/** @type {{ at: number, time: number, step: number, ctx: GridContext, audioStartTime: number }[]} */
const visualQueue = []; // at: the beat's audio time; time: when it's drawn

// A locked iPhone fires timers late and unevenly, so a 100 ms lookahead plays
// beats late and bunched. There, while the page is hidden, beats are scheduled
// seconds ahead: the audio clock keeps time, not the timer. Those sounds are
// kept so Stop can cancel them, and coming back rewinds to the first unheard
// beat (edits are heard at once). Other devices keep the short lookahead.
const BACKGROUND_AHEAD_S = 4;
const backgroundMode = () => isIOS() && document.hidden;
/** @type {{ src: AudioScheduledSourceNode, at: number }[]} */
let aheadSources = [];
/** @type {{ ctx: GridContext, step: number, time: number, audioStartTime: number, loopCount: number, targetAudioStart: number | null }[]} */
let aheadSteps = [];

/** @param {AudioScheduledSourceNode} src @param {number} at */
function holdAhead(src, at) {
  if (backgroundMode()) aheadSources.push({ src, at });
}

// Sounds scheduled to start at or after `from` are cancelled
/** @param {number} from */
function cancelAheadSounds(from) {
  aheadSources.forEach(({ src, at }) => { if (at >= from) { try { src.stop(); } catch { /* already ended */ } } });
  aheadSources = aheadSources.filter(({ at }) => at < from);
}

// The screen is back: drop what was scheduled ahead and carry on from the first unheard beat
/** @param {GridContext} c */
function returnFromBackground(c) {
  const now = requireAudioCtx().currentTime;
  const from = aheadSteps.find(s => s.ctx === c && s.time > now);
  if (from) {
    cancelAheadSounds(from.time + AUDIO_DELAY - 0.06); // a flam's grace note starts 50 ms early
    Object.assign(c, { audioStep: from.step, audioStartTime: from.audioStartTime, loopCount: from.loopCount, targetAudioStart: from.targetAudioStart });
    nextNoteTime = from.time;
  }
  // Beats due while hidden: only the latest is drawn
  const mine = visualQueue.filter(j => j.ctx === c && (!from || j.at < from.time));
  const due = mine.filter(j => j.time <= now);
  const keep = new Set([...mine.filter(j => j.time > now), ...due.slice(-1)]);
  for (let i = visualQueue.length - 1; i >= 0; i--) if (visualQueue[i].ctx === c && !keep.has(visualQueue[i])) visualQueue.splice(i, 1);
  aheadSteps = aheadSteps.filter(s => s.ctx !== c);
  aheadSources = aheadSources.filter(({ at }) => at > now - 1);
  audioSchedulerTick(c);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!isIOS() || document.hidden || !audioCtx) return;
    [gridA, gridB].forEach(c => { if (c?.playing) returnFromBackground(c); });
  });
}

function nextNote(c) {
  const secondsPerBeat = intervalMs(c) / 1000;
  nextNoteTime += secondsPerBeat;
  c.audioStep++;

  // Transition from Countdown end (-1 -> 0) to Start Step
  // If we were counting down, audioStep just hit 0.
  // If we have a target start (e.g. caret at 5), jump there now.
  if (c.audioStep === 0 && typeof c.targetAudioStart === 'number') {
    c.audioStep = c.targetAudioStart;
    c.targetAudioStart = null;
  }

  // Wrap around for looping (only if positive)
  if (c.audioStep >= c.cells.length) {
    // Shifting audioStartTime forward by one full pattern length
    // ensures getPlaybackPosition stays perfectly synced across loops.
    const patternDuration = (c.cells.length * intervalMs(c)) / 1000;
    c.audioStartTime += patternDuration;
    c.audioStep = 0;
    c.loopCount = (c.loopCount || 0) + 1;
  }
}

/**
 * @param {number} step
 * @param {number} time
 */
function scheduleAudio(c, step, time) {
  // Capture output latency on the first scheduled note of each playback session.
  // audioCtx is guaranteed non-null here since the scheduler is already running.
  if (c.outputLatency === undefined) {
    c.outputLatency = requireAudioCtx().outputLatency ?? requireAudioCtx().baseLatency ?? 0;
  }

  // Store the time and step of the note being scheduled for visual sync
  c.lastScheduledTime = time;
  c.lastScheduledStep = step;

  // Fire the visual when the sound is actually heard: scheduled audio time
  // (time + AUDIO_DELAY) plus the hardware output buffer delay (outputLatency).
  // VISUAL_HEADSTART shifts this earlier if you want visuals to lead the sound.
  visualQueue.push({
    at: time,
    time: time + AUDIO_DELAY + (c.outputLatency || 0) - (VISUAL_HEADSTART || 0),
    step: step,
    ctx: c,
    audioStartTime: c.audioStartTime
  });

  // Delay relative to AudioContext time
  const delay = Math.max(0, time - requireAudioCtx().currentTime + AUDIO_DELAY);

  // 1. COUNTDOWN
  if (step < 0) {
    const countNum = Math.abs(step);
    // Audio Click for countdown
    if (c.metronomeOn) metroClick('beat', delay);
    return;
  }

  // 2. PATTERN (silent in free play: only the metronome plays along)
  const realStep = step % c.cells.length;
  const currentData = freePlay ? null : c.innerLabels[realStep];

  if (Array.isArray(currentData)) {
    currentData.forEach((label) => {
      if (label) playNoteByLabel(label, realStep, delay);
    });
  } else if (currentData) {
    playNoteByLabel(currentData, realStep, delay);
  } else if (ghostNotesActive(c)) {
    // Ghost note: empty step, soft touch sound instead of a real note.
    playNoteSample(SOUND_GHOST, delay);
  }

  // Flam: play grace note 30ms before the primary note
  const flamLabel = !freePlay && c.innerFlams && c.innerFlams[realStep];
  if (flamLabel && typeof flamLabel === 'string') {
    const graceDelay = Math.max(0, delay - 0.050);
    playNoteByLabel(flamLabel, realStep, graceDelay);
  }

  // 3. METRONOME
  if (c.metronomeOn) {
    const sub = c.subdivision || 2;
    const isBeat = (realStep % sub === 0);
    if (isBeat) {
      const stepsPerMeasure = c.stepsPerMeasure || 8;
      const isDownbeat = (realStep % stepsPerMeasure === 0);
      metroClick(isDownbeat ? 'downbeat' : 'beat', delay);
    } else if (c.metronomeSubdiv) {
      metroClick('subdiv', delay);
    }
  }
}

// Audio scheduling and visual-queue processing used to both run inside the
// same requestAnimationFrame callback below. That coupling meant any slow
// tick observer (e.g. grid-autoscroll.js's per-measure layout/scroll work)
// could delay the NEXT rAF frame, which delayed the next round of audio
// scheduling — and since scheduleAheadTime is only 100ms, a long-enough
// frame could drain that lookahead buffer and make upcoming notes play
// late or bunched. Splitting them so audio scheduling runs on its own
// dedicated setInterval — decoupled from rendering entirely — means a slow
// visual frame can now only ever make visuals lag briefly; it can no
// longer make sound late. This is the standard "two clocks" pattern for
// precise Web Audio scheduling (setInterval for the lookahead loop, rAF
// only for anything visual).
const LOOKAHEAD_INTERVAL_MS = 25;

function audioSchedulerTick(c) {
  if (!c.playing) return;
  const now = requireAudioCtx().currentTime;
  const background = backgroundMode();
  if (background) {
    aheadSteps = aheadSteps.filter(s => s.time > now - 1);
    aheadSources = aheadSources.filter(({ at }) => at > now - 1);
  }
  while (nextNoteTime < now + (background ? BACKGROUND_AHEAD_S : scheduleAheadTime)) {
    // c.loopPlayback === false: a one-shot phrase reached its last step —
    // stop scheduling instead of wrapping into step 0 again (nextNote()'s
    // own wrap is unconditional). The caller is expected to call stop()
    // itself once it notices playback has reached the end; this just keeps
    // the ~100ms lookahead from scheduling/playing the top of the phrase
    // again before that stop() actually lands.
    if (c.loopPlayback === false && c.audioStep >= c.cells.length) break;
    if (background) {
      // Later than even the long lookahead: skip the missed beat rather than bunch it
      if (nextNoteTime < now) { nextNote(c); continue; }
      aheadSteps.push({ ctx: c, step: c.audioStep, time: nextNoteTime, audioStartTime: c.audioStartTime, loopCount: c.loopCount || 0, targetAudioStart: c.targetAudioStart ?? null });
    }
    scheduleAudio(c, c.audioStep, nextNoteTime);
    nextNote(c);
  }
}

function visualLoop(c) {
  if (!c.playing) return;

  const currentTime = requireAudioCtx().currentTime;
  for (let job = visualQueue[0]; job && job.time <= currentTime; job = visualQueue[0]) {
    visualQueue.shift();
    tick(job.ctx, job.step, job.time, job.audioStartTime);
  }

  c.timerID = requestAnimationFrame(() => visualLoop(c));
}

function scheduler(c) {
  if (!c.playing) return;

  audioSchedulerTick(c);
  if (c.audioSchedulerIntervalId) clearInterval(c.audioSchedulerIntervalId);
  c.audioSchedulerIntervalId = setInterval(() => audioSchedulerTick(c), LOOKAHEAD_INTERVAL_MS);

  visualLoop(c);
}

/** @param {GridContext} ctx @param {number | null} [overrideStep] @param {number | null} [audioTime] @param {number | null} [audioStartTime] */
export function tick(ctx, overrideStep = null, audioTime = null, audioStartTime = null) {
  const c = ctx || activeGrid;
  c.lastTickTime = performance.now(); // Track time for smooth animations

  if (audioTime !== null) {
    c.lastTickAudioTime = audioTime;
  } else if (audioCtx) {
    c.lastTickAudioTime = audioCtx.currentTime;
  }

  if (audioStartTime !== null) {
    c.audioStartTime = audioStartTime;
  }

  // Calculate rendering latency: How late did this visual tick fire compared to its intended scheduled audio time?
  // VISUAL_HEADSTART is already subtracted in scheduleAudio, so `audioTime` is exactly when this visual should have fired.
  let latency = 0;
  if (audioCtx && audioTime !== null) {
    latency = Math.max(0, audioCtx.currentTime - audioTime);
  }

  // If called by scheduler, overrideStep is passed.
  // If called manually or by old code, use c.step (but likely deprecated usage)
  const isScheduler = (overrideStep !== null);

  // If scheduler sets step, use it. Otherwise use c.step
  if (isScheduler) c.step = overrideStep;

  if (!c.playing && !isScheduler) return; // Guard for manual calls
  if (c.isMuted && !isScheduler) return;

  // COUNTDOWN VISUALS
  if (c.step < 0) {
    showCountdown(Math.abs(c.step));
    return;
  } else {
    // Hide if done
    if (byId('countdownOverlay').style.display !== 'none') {
      hideCountdown();
      if (isCoaching() && !coachingSession.actualStartTime) {
        coachingSession.actualStartTime = Date.now();
      }
    }
  }

  const currentData = c.innerLabels[c.step];
  const currentHandsData = c.innerHands[c.step];
  const stepNotes = [];
  const stepHands = [];

  // Only highlight handpan for Grid A (and not in free play, where the grid is silent)
  const shouldHighlight = (c.id === 'A') && !freePlay;

  // Highlight Multiple Notes (Visual Only)
  if (Array.isArray(currentData)) {
    currentData.forEach((label, subIdx) => {
      if (label) {
        const hand = resolveHand(c.step, currentHandsData, subIdx, true, c.subdivision);
        if (shouldHighlight) {
          if (typeof highlighterFn === 'function') {
            highlighterFn(label, c.step, hand, latency);
          }
        }
        stepNotes.push(label);
        stepHands.push(hand);
      }
    });
  } else if (currentData) {
    const hand = resolveHand(c.step, currentHandsData, 0, false, c.subdivision);
    if (shouldHighlight) {
      if (typeof highlighterFn === 'function') {
        highlighterFn(currentData, c.step, hand, latency);
      }
    }
    stepNotes.push(currentData);
    stepHands.push(hand);
  }
  // Ghost notes (empty step, ghostNotesActive(c)) intentionally don't
  // highlight the T tonefield here — see scheduleAudio() below for the
  // sound, and virtual-hands.js for the hand still touching T visually.

  // Notify Observers (e.g. Virtual Hands, Presentation Mode, Transcription)
  if (tickObservers.length > 0) {
    tickObservers.forEach(fn => fn(c, stepNotes, stepHands));
  }

  // Update Visuals (Play Class)
  const allCells = c.cells;
  const prev = c.container?.querySelector('.cell.play');
  if (prev) {
    prev.classList.remove('play');
    prev.style.animationDelay = '';
    prev.style.transitionDelay = '';
  }

  const cell = allCells[c.step];
  if (cell) {
    // Apply negative animation/transition delay so CSS perfectly snaps to the audio reality
    if (latency > 0) {
      const offset = `-${latency.toFixed(3)}s`;
      cell.style.animationDelay = offset;
      cell.style.transitionDelay = offset;
    } else {
      cell.style.animationDelay = '';
      cell.style.transitionDelay = '';
    }
    cell.classList.add('play');
  }

  c.transcriptionIndex = c.step;

  // If NOT scheduler (legacy), advance step manually??
  // No, we assume scheduler drives this now. 
  // If isScheduler is false, we might want to advance? 
  // Let's assume tick is ONLY visual now.
}

/** @param {GridContext} ctx */
function getMetroClickKind(ctx) {
  const c = ctx || activeGrid;
  const sub = c.subdivision || 2;
  const isBeat = (c.step % sub === 0);
  const isDownbeat = (c.step === 0);
  return isDownbeat ? 'downbeat' : (isBeat ? 'beat' : 'sub');
}

/**
 * @param {string} label
 * @param {number | null} [step]
 */
export function playNoteByLabel(label, step, delay = 0) {
  const resolved = resolveSampleKey(label);
  let note = resolved.key; // e.g. "C#", "D3_ding", or "custom:<scaleId>:<label>"

  // Simon Fallback: If label doesn't exist in current scale, try handpan defaults
  if (!note && (label === 'Ding' || label.match(/^[1-8]$/))) {
    const handpanDefaults = {
      'Ding': 'D3_ding',
      '1': 'A3', '2': 'Bb3', '3': 'C4', '4': 'D4', '5': 'E4', '6': 'F4', '7': 'G4', '8': 'A4'
    };
    note = handpanDefaults[label];
    console.log(`[Audio] Simon Fallback applied for "${label}" -> Note: "${note}"`);
  }

  // Safety net: an override should already be preloaded by
  // preloadScaleSamples() whenever its handpan is selected, but if it
  // somehow isn't cached yet, kick off the load now so at least the NEXT
  // hit on this note has it (this hit stays silent — matches
  // playNoteSample's existing "not loaded yet" behavior).
  if (resolved.storagePath && !samples[note]) {
    loadCustomSample(note, resolved.storagePath).catch(() => {});
  }

  console.log(`[Audio] playNoteByLabel: "${label}" -> Note: "${note}" (Step: ${step})`);
  if (note) { playNoteSample(note, delay); }
}

/**
 * @param {number} b
 * @param {GridContext} [ctx]
 */
export function setBeats(b, ctx) {
  const c = ctx || activeGrid;
  const val = Math.max(1, Math.round(b));
  if (val === c.beats) return;
  const wasPlaying = c.playing;
  if (wasPlaying) stop(c);

  c.beats = val;

  // Keep both grids in sync when editing Grid A's global settings
  if (c === gridA) {
    setBeatsState(val);
    gridB.beats = val;
  }

  renderAllMeasures(c);
  if (wasPlaying) start(c);
  // Measure settings now live inside the (possibly multiply-cloned) transport
  // template rather than a single #tsBeats element — sync every registered
  // instance for this ctx instead of one singular id (mirrors how BPM already
  // avoids this via TransportRegistry.updateAll). gridB's own value was just
  // mirrored above too (c === gridA branch) — its transport instances need
  // their own refresh, not just gridA's.
  if (TransportRegistry) {
    TransportRegistry.updateAll(c);
    if (c === gridA) TransportRegistry.updateAll(gridB);
  }
}

/**
 * @param {number} s
 * @param {GridContext} [ctx]
 */
export function setSubdivision(s, ctx) {
  const c = ctx || activeGrid;
  const val = Math.max(1, Math.round(s));
  if (val === c.subdivision) return;
  const wasPlaying = c.playing;
  if (wasPlaying) stop(c);

  c.subdivision = val;

  if (c === gridA) {
    setSubdivisionState(val);
    gridB.subdivision = val;
  }

  renderAllMeasures(c);
  if (wasPlaying) start(c);
  if (TransportRegistry) {
    TransportRegistry.updateAll(c);
    if (c === gridA) TransportRegistry.updateAll(gridB);
  }
}

// ---------------------------------------------------------------------------
// Back-compat shims — old callers that still use setMode / setTimeSignature
// ---------------------------------------------------------------------------
/** @param {string} nextMode */
export function setMode(nextMode, ctx) {
  // '8' → subdivision 2, '16' → subdivision 4
  setSubdivision(nextMode === '16' ? 4 : 2, ctx);
}

/**
 * @param {string} ts
 * @param {undefined} [ctx]
 */
export function setTimeSignature(ts, ctx) {
  if (!ts || !ts.includes('/')) return;
  const [num, den] = ts.split('/').map(Number);
  // beats = numerator, subdivision derived from denominator (base 8)
  setBeats(num || 4, ctx);
  setSubdivision(Math.max(1, Math.round(8 / (den || 4))), ctx);
}

// ==== PLAY HANDPAN SOUNDS ====
/** @param {string | number} key */
export function playSample(key) {
  ensureAudio();
  if (!audioCtx) return;

  const buffer = samples[key];
  if (!buffer) return; // not loaded yet

  const src = audioCtx.createBufferSource();
  const gain = audioCtx.createGain();

  src.buffer = buffer;

  // Tiny fade-in only (prevents click)
  // Note: exponentialRampToValueAtTime cannot use 0, must use small positive value
  const t = audioCtx.currentTime;
  const targetVol = Math.max(0.0001, volInstrument);
  console.log('[Audio] playSample using volInstrument:', volInstrument, 'targetVol:', targetVol);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(targetVol, t + 0.005);

  // Tiny fade out (prevents click)
  const dur = buffer.duration;
  gain.gain.setValueAtTime(targetVol, t + Math.max(0, dur - 0.02));
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  src.connect(gain);
  gain.connect(audioCtx.destination);

  src.start(t);
}

export function playTone() {
  ensureAudio();
  if (!audioCtx) return;

  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(330, t);

  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.18, t + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.20);

  osc.connect(gain);
  gain.connect(audioCtx.destination);

  osc.start(t);
  osc.stop(t + 0.22);
}

export function playSlap() {
  ensureAudio();
  if (!audioCtx) return;

  const t = audioCtx.currentTime;
  const bufferSize = Math.floor(audioCtx.sampleRate * 0.05);
  const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1);

  const noise = audioCtx.createBufferSource();
  noise.buffer = buffer;

  const hp = audioCtx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(800, t);

  const gain = audioCtx.createGain();  // Click Envelope
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(1.0 * volMetronome, t + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);

  noise.connect(hp);
  hp.connect(gain);
  gain.connect(audioCtx.destination);

  noise.start(t);
  noise.stop(t + 0.06);
}

/** @param {string | number} label */
export function playHandpanSoundForLabel(label) {
  if (samples[label]) playSample(label);
}

// ===== PLAY NOTES BY PITCH =====
const noteSamples = {};

/** @param {string} n */
export function playNoteSample(n, delay = 0) {
  ensureAudio();
  const buffer = samples[n];
  if (!audioCtx || !buffer) return;

  // Safari fix: if still suspended after ensureAudio(), defer scheduling until
  // after the resume resolves so the note plays at the correct current time.
  if (audioIsPaused(audioCtx)) {
    audioCtx.resume().then(() => scheduleNoteSample(n, buffer, 0)).catch(() => {});
    return;
  }

  scheduleNoteSample(n, buffer, delay);
}

/** @param {number} delay */
function scheduleNoteSample(n, buffer, delay) {
  const ac = requireAudioCtx();
  const src = ac.createBufferSource();
  const gain = ac.createGain();

  src.buffer = buffer;

  const targetVol = Math.max(0.0001, volInstrument || 1.0);
  const startTime = ac.currentTime + (isFinite(delay) ? delay : 0);

  if (!isFinite(targetVol) || !isFinite(startTime)) {
    console.error('[Audio] Non-finite value in scheduleNoteSample:', { targetVol, startTime, delay });
    return;
  }

  gain.gain.setValueAtTime(targetVol, startTime);

  src.connect(gain);
  gain.connect(ac.destination);
  src.start(startTime);
  holdAhead(src, startTime);
}


// fromStep: start here instead of at the caret.
/** @param {GridContext} ctx */
export async function start(ctx, isSync = true, skipCountdown = false, fromStep = null) {
  const c = ctx || activeGrid;

  if (c.playing) return;

  await unlockAudio();
  await warmUpAudioHardware();

  c.playing = true;
  c.loopCount = 0; // Reset visual loop counter
  const caret = (c.caretIndex !== null && c.caretIndex >= 0) ? c.caretIndex : 0;
  const targetStart = fromStep != null && Number.isInteger(fromStep) && fromStep >= 0 ? fromStep % c.cells.length : caret;

  // COUNTDOWN SETUP
  const isGravity = document.body.classList.contains('mode-gravity') && document.body.classList.contains('present');
  const useCountdown = (isListening || isReviewing() || isGravity || c.countdownEnabled) && !skipCountdown;
  if (useCountdown) {
    c.audioStep = -(c.countdownSteps || 4);
    c.targetAudioStart = targetStart;
  } else {
    c.audioStep = targetStart;
    c.targetAudioStart = null;
  }

  // Init Scheduler
  const secondsPerBeat = intervalMs(c) / 1000;
  nextNoteTime = requireAudioCtx().currentTime;

  // audioStartTime is when step 0 plays (or would have, when starting
  // mid-phrase), as nextNote() assumes on every loop.
  const countIn = useCountdown ? (c.countdownSteps || 4) * secondsPerBeat : 0;
  c.audioStartTime = nextNoteTime + countIn - targetStart * secondsPerBeat;

  c.lastTickAudioTime = nextNoteTime;

  visualQueue.length = 0;
  c.cells.forEach(el => el.classList.remove('play'));

  scheduler(c);

  if (c.id === 'A') {
    window.dispatchEvent(new CustomEvent('playbackStateChange', { detail: { grid: c } }));
  }

  // A -> B Sync
  if (isSync && c === gridA && gridB) {
    const isDual = document.getElementById('dualModeBtn')?.classList.contains('active');
    if (isDual) {
      stop(gridB, false);
      start(gridB, false);
      if (TransportRegistry) TransportRegistry.updateAll(gridB);
    }
  }
}

// Seconds between a step's playback position and when it is heard: the
// scheduling buffer, the device's output buffer and the visual head start.
/** @param {GridContext} ctx */
export function audibleLagSeconds(ctx) {
  const c = ctx || activeGrid;
  return AUDIO_DELAY + (c.outputLatency || 0) + (VISUAL_HEADSTART || 0);
}

/** @param {GridContext} ctx */
export function getPlaybackPosition(ctx) {
  const c = ctx || activeGrid;
  if (!c.playing || !audioCtx || typeof c.audioStartTime === 'undefined') {
    return { step: c.step || 0, fraction: 0 };
  }

  const now = audioCtx.currentTime;
  const beatDuration = intervalMs(c) / 1000;

  // Apply latency compensation (moves visuals ahead of audio engine)
  const adjustedNow = now + (VISUAL_HEADSTART || 0);

  // Calculate total steps since playback start
  const totalSteps = (adjustedNow - c.audioStartTime) / beatDuration;

  // Return the continuous step index (including loops)
  const step = Math.floor(totalSteps);
  const fraction = totalSteps - step;
  const loopOffset = (c.loopCount || 0) * c.cells.length;

  return {
    step: step + loopOffset,
    fraction: fraction
  };
}

/** @param {GridContext} [ctx] */
export function stop(ctx, isSync = true) {
  turnOffMic();
  hideCountdown();

  const c = ctx || activeGrid;

  c.playing = false;
  c.outputLatency = undefined;
  if (c.timerID) cancelAnimationFrame(c.timerID);
  c.timerID = null;
  if (c.audioSchedulerIntervalId) clearInterval(c.audioSchedulerIntervalId);
  c.audioSchedulerIntervalId = null;
  visualQueue.length = 0;
  if (audioCtx && aheadSources.length) cancelAheadSounds(audioCtx.currentTime); // seconds scheduled ahead on a locked iPhone
  aheadSteps = aheadSteps.filter(s => s.ctx !== c);

  c.step = 0;
  c.transcriptionIndex = 0;

  c.cells.forEach(cell => {
    cell.classList.remove('play');
    cell.style.animationDelay = '';
    cell.style.transitionDelay = '';
  });
  if (c.id === 'A') {
    window.dispatchEvent(new CustomEvent('playbackStateChange', { detail: { grid: c } }));
  }

  // A -> B Sync
  if (isSync && c === gridA && gridB) {
    stop(gridB, false);
    if (TransportRegistry) TransportRegistry.updateAll(gridB);
  }
}

/** @param {GridContext} ctx */
export function restartIfPlaying(ctx) {
  const c = ctx || activeGrid;
  if (c.playing) {
    stop(c, true); // keep sync when restarting A
    start(c, true);
  }
}

export function getAudioCtx() { return audioCtx; }

// ===== SUBDIVISION STRETCH =====

const SUB_NAMES = { 1: 'quarter notes', 2: '8th notes', 4: '16th notes' };

/** @param {GridContext} ctx */
function hasNotes(ctx) {
  return ctx.innerLabels.some(l => {
    if (Array.isArray(l)) return l.some(x => x && x !== '');
    return l && l !== '';
  });
}

/**
 * @param {GridContext} ctx
 * @param {number} factor
 */
function stretchGrid(ctx, factor) {
  const oldLen = ctx.innerLabels.length;
  const newLen = oldLen * factor;
  const newLabels = Array(newLen).fill('');
  const newHands  = Array(newLen).fill(null);
  const newFlams  = Array(newLen).fill('');
  for (let i = 0; i < oldLen; i++) {
    newLabels[i * factor] = ctx.innerLabels[i];
    newHands[i * factor]  = ctx.innerHands[i];
    newFlams[i * factor]  = ctx.innerFlams[i];
  }
  ctx.innerLabels = newLabels;
  ctx.innerHands  = newHands;
  ctx.innerFlams  = newFlams;
}

/**
 * @param {GridContext} ctx
 * @param {number} factor
 */
function hasNotesAtSubdivisions(ctx, factor) {
  return ctx.innerLabels.some((l, i) => {
    if (i % factor === 0) return false;
    if (Array.isArray(l)) return l.some(x => x && x !== '');
    return l && l !== '';
  });
}

/**
 * @param {GridContext} ctx
 * @param {number} factor
 */
function compressGrid(ctx, factor) {
  const oldLen = ctx.innerLabels.length;
  const newLen = Math.ceil(oldLen / factor);
  const newLabels = Array(newLen).fill('');
  const newHands  = Array(newLen).fill(null);
  const newFlams  = Array(newLen).fill('');
  for (let i = 0; i < newLen; i++) {
    newLabels[i] = ctx.innerLabels[i * factor];
    newHands[i]  = ctx.innerHands[i * factor];
    newFlams[i]  = ctx.innerFlams[i * factor];
  }
  ctx.innerLabels = newLabels;
  ctx.innerHands  = newHands;
  ctx.innerFlams  = newFlams;
}

let stretchModal = null;
let settleStretch = null; // resolves the open dialog's promise

/** @param {number} toSub */
function showSubdivStretchDialog(toSub) {
  return new Promise(resolve => {
    const el = document.getElementById('subdivStretchModal');
    if (!el) { resolve('keep'); return; }
    const title = document.getElementById('subdivStretchTitle');
    if (title) title.textContent = `Switching to ${SUB_NAMES[toSub] || `subdivision ${toSub}`}`;
    let choice = 'keep'; // Esc or a backdrop click keeps the notes as they are
    const buttons = new AbortController();
    settleStretch = () => { buttons.abort(); settleStretch = null; resolve(choice); };
    stretchModal ??= new Modal(el, { onClose: () => settleStretch?.() });
    /** @param {string} val */
    const choose = (val) => { choice = val; stretchModal.close(); };
    document.getElementById('subdivStretchBtn')?.addEventListener('click', () => choose('stretch'), { signal: buttons.signal });
    document.getElementById('subdivKeepBtn')?.addEventListener('click', () => choose('keep'), { signal: buttons.signal });
    stretchModal.open();
  });
}

// ===== BEATS / SUBDIVISION SELECT HANDLERS =====
// Extracted out of initNotePlayer() — the beats/subdivision <select>s used to be a
// single #tsBeats/#tsSub pair; now they live inside the (possibly multiply-cloned)
// transport template, so js/engine/transport-ui.js calls these per-instance, once per select
// the user actually interacts with. ctx is whichever grid that particular transport
// instance is bound to (mirrors how BPM is already independent per instance) — but
// the stretch/compress note-data operation below intentionally still always applies to
// BOTH gridA and gridB together, exactly as before this change, since that's an
// irreversible-ish data operation and no one asked for gridA/gridB to stretch
// independently; only the *value* is now per-instance, not the safety behavior.
/** @param {string} newValRaw */
export function handleBeatsSelectChange(newValRaw, ctx = activeGrid) {
  if (HistoryManager) HistoryManager.pushState();
  setBeats(parseInt(newValRaw) || 4, ctx);
}

/** @param {string} newValRaw */
export async function handleSubdivisionSelectChange(newValRaw, ctx = activeGrid, selectEl = null) {
  if (HistoryManager) HistoryManager.pushState();
  const c = ctx || activeGrid || gridA;
  const newVal = parseInt(newValRaw) || 2;
  const oldVal = c.subdivision;

  if (newVal > oldVal && hasNotes(c)) {
    // Upgrading to finer subdivision — offer to stretch
    const factor = newVal / oldVal;
    const choice = await showSubdivStretchDialog(newVal);
    if (choice === 'stretch') {
      stretchGrid(gridA, factor);
      if (gridB) stretchGrid(gridB, factor);
    }
  } else if (newVal < oldVal) {
    // Downgrading to coarser subdivision — warn if notes will be lost
    const factor = oldVal / newVal;
    if (hasNotesAtSubdivisions(c, factor)) {
      const toName = SUB_NAMES[newVal] || `subdivision ${newVal}`;
      const ok = await confirm(
        `Notes that fall between beats will be permanently deleted when switching to ${toName}. Continue?`,
        'Notes will be lost'
      );
      if (!ok) {
        if (selectEl) selectEl.value = oldVal;
        return;
      }
    }
    compressGrid(gridA, factor);
    if (gridB) compressGrid(gridB, factor);
  }

  setSubdivision(newVal, ctx);
}

// ===== INITIALIZATION =====
export function initNotePlayer() {
  preloadEssentialSamples();
  // Attempt to unlock audio on ANY user interaction (Click, Key, Touch)
  const unlockEvents = ['click', 'keydown', 'touchstart'];
  function unlockHandler() {
    unlockAudio();
    unlockEvents.forEach(evt => document.removeEventListener(evt, unlockHandler));
  }
  unlockEvents.forEach(evt => document.addEventListener(evt, unlockHandler, { once: true }));
}