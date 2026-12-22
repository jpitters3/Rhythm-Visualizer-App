// Transcribe → Record audio: the mic into a file, to a metronome if wanted, then
// transcribed as if it had been opened (no recording app needed). With the
// metronome on, its tempo is the take's. Headphones keep the click out: the
// browser's echo cancellation would, but it loses notes (tested: 9 of 12 heard).
import { openMic } from '../../audio/ios-audio.js';
import { getAudioCtx, getMetronomeSound, metroClick, setMetronomeSound, unlockAudio } from '../../engine/noteplayer.js';
import { setVisible } from '../../core/dom.js';
import { els, reply } from './listen-view.js';
import { stopMic } from './listen-play.js';
import { listening, state } from './listen-state.js';
import { openRecording, pauseRecording, recordingBusy, setRecordingTempo } from './listen-recording.js';
import { barBeats, stopPlayback } from './listen-transcribe.js';

const METRO_KEY = 'gp_txRecMetro';
const TICK_MS = 50;
const LOOKAHEAD_S = 0.15; // clicks are scheduled this far ahead on the audio clock
const START_LEAD_S = 0.1;

/** @type {{ on: boolean, bpm: number }} */
const metro = { on: false, bpm: 90 };
try { Object.assign(metro, JSON.parse(localStorage.getItem(METRO_KEY) || '{}')); } catch { /* private mode */ }

let panelOpen = false;
/** @type {import('../../types/app').AudioTake | null} */
let take = null;

export const recordingAudio = () => !!take;

function saveMetro() {
  try { localStorage.setItem(METRO_KEY, JSON.stringify(metro)); } catch { /* private mode */ }
}

// Record audio opens the setup (metronome), and closes it again
export function toggleRecordPanel() {
  if (take) return;
  panelOpen = !panelOpen;
  render();
}

// Start recording, or stop and transcribe
export async function toggleRecordAudio() {
  if (take) { take.recorder.stop(); return; }
  if (recordingBusy()) return;
  if (listening()) stopMic(); // the note-by-note mic
  pauseRecording();
  stopPlayback();
  await unlockAudio();
  let stream;
  try {
    stream = await openMic({ audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false } });
  } catch {
    reply('Panafide needs the microphone to record. Allow it in your browser settings and try again.', { tone: 'warn' });
    return;
  }
  const recorder = new MediaRecorder(stream);
  const ctx = getAudioCtx();
  /** @type {import('../../types/app').AudioTake} */
  const current = {
    recorder, stream, chunks: /** @type {Blob[]} */ ([]), started: performance.now(), timer: window.setInterval(tick, TICK_MS),
    discard: false, click: 0, clickAt: (ctx?.currentTime ?? 0) + START_LEAD_S,
  };
  recorder.ondataavailable = (e) => { if (e.data.size) current.chunks.push(e.data); };
  recorder.onstop = () => finish(current);
  take = current;
  recorder.start(1000);
  reply(metro.on ? `Recording at ${metro.bpm} BPM… play, then press Stop.` : 'Recording… play, then press Stop.');
  render();
}

/** @param {import('../../types/app').AudioTake} done */
function finish(done) {
  done.stream.getTracks().forEach(t => t.stop());
  clearInterval(done.timer);
  take = null;
  panelOpen = false;
  render();
  if (done.discard) return;
  if (!done.chunks.length) { reply('Nothing was recorded. Try again.', { tone: 'warn' }); return; }
  // The metronome's tempo is the take's; without it, the tempo is found
  els.txOptBpm.value = metro.on ? String(metro.bpm) : '';
  setRecordingTempo(els.txOptBpm.value);
  const type = done.recorder.mimeType || done.chunks[0].type;
  const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  openRecording(new File(done.chunks, `Recording ${time}.${ext}`, { type }));
}

// Leaving Transcribe drops a recording under way
export function cancelRecordAudio() {
  panelOpen = false;
  if (!take) return;
  take.discard = true;
  take.recorder.stop();
}

function tick() {
  scheduleClicks();
  renderGo();
}

function scheduleClicks() {
  const ctx = getAudioCtx();
  if (!take || !metro.on || !ctx) return;
  while (take.clickAt < ctx.currentTime + LOOKAHEAD_S) {
    metroClick(take.click % barBeats() === 0 ? 'downbeat' : 'beat', Math.max(0, take.clickAt - ctx.currentTime));
    take.click++;
    take.clickAt += 60 / metro.bpm;
  }
}

function renderGo() {
  const secs = take ? Math.floor((performance.now() - take.started) / 1000) : 0;
  els.txRecLabel.textContent = take ? `Stop ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : 'Start recording';
  els.txRecGo.classList.toggle('recording', !!take);
  els.txRecGo.setAttribute('aria-pressed', String(!!take));
}

function render() {
  if ((take || panelOpen) && state.mode !== 'transcribe') cancelRecordAudio();
  setVisible(els.txRec, panelOpen || !!take);
  els.txRecord.setAttribute('aria-expanded', String(panelOpen || !!take));
  els.txRecord.classList.toggle('active', panelOpen || !!take);
  els.txOpen.disabled = !!take;
  els.txRecMetro.setAttribute('aria-pressed', String(metro.on));
  els.txRecMetro.classList.toggle('active', metro.on);
  els.txRecSound.value = getMetronomeSound();
  els.txRecBpm.value = String(metro.bpm);
  [els.txRecMetro, els.txRecSound, els.txRecBpm].forEach((el) => { el.disabled = !!take; });
  renderGo();
}

export function wireRecordAudio() {
  els.txRecord.addEventListener('click', toggleRecordPanel);
  els.txRecGo.addEventListener('click', toggleRecordAudio);
  els.txRecMetro.addEventListener('click', () => { metro.on = !metro.on; saveMetro(); render(); });
  els.txRecSound.addEventListener('change', () => setMetronomeSound(els.txRecSound.value));
  els.txRecBpm.addEventListener('change', () => {
    const bpm = Math.round(Number(els.txRecBpm.value));
    if (bpm >= 40 && bpm <= 220) { metro.bpm = bpm; saveMetro(); }
    render();
  });
}

export const recordAudioFeature = { render };
