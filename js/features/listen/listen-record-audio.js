// Transcribe → Record audio: the mic into a file, to the take's count-in and
// metronome if wanted (the settings Record live shares), then transcribed as if
// it had been opened (no recording app needed). With the metronome on, its
// tempo is the take's. Headphones keep the click out: the browser's echo
// cancellation would, but it loses notes (tested: 9 of 12 heard).
import { openMic } from '../../audio/ios-audio.js';
import { getAudioCtx, metroClick, unlockAudio } from '../../engine/noteplayer.js';
import { els, reply } from './listen-view.js';
import { setVisible } from '../../core/dom.js';
import { stopMic } from './listen-play.js';
import { listening, state } from './listen-state.js';
import { openRecording, pauseRecording, recordingBusy, setRecordingTempo } from './listen-recording.js';
import { barBeats, closeTakeSetup, countInOn, metronomeOn, stopPlayback, takeMode, tempoBpm } from './listen-transcribe.js';

const TICK_MS = 50;
const LOOKAHEAD_S = 0.15; // clicks are scheduled this far ahead on the audio clock
const START_LEAD_S = 0.1;

/** @type {import('../../types/app').AudioTake | null} */
let take = null;

export const recordingAudio = () => !!take;

/** @returns {HTMLButtonElement[]} */
const takeButtons = () => els.txTakeBtns;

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
    recorder, stream, chunks: [], started: performance.now(), timer: window.setInterval(tick, TICK_MS),
    discard: false, click: 0, clickAt: (ctx?.currentTime ?? 0) + START_LEAD_S, bpm: tempoBpm(), metro: metronomeOn(),
  };
  recorder.ondataavailable = (e) => { if (e.data.size) current.chunks.push(e.data); };
  recorder.onstop = () => finish(current);
  take = current;
  recorder.start(1000);
  reply(current.metro ? `Recording at ${current.bpm} BPM… play, then press Stop.` : 'Recording… play, then press Stop.');
  render();
}

/** @param {import('../../types/app').AudioTake} done */
function finish(done) {
  done.stream.getTracks().forEach(t => t.stop());
  clearInterval(done.timer);
  take = null;
  closeTakeSetup();
  if (done.discard) return;
  if (!done.chunks.length) { reply('Nothing was recorded. Try again.', { tone: 'warn' }); return; }
  // The metronome's tempo is the take's; without it, the tempo is found
  els.txOptBpm.value = done.metro ? String(done.bpm) : '';
  setRecordingTempo(els.txOptBpm.value);
  const type = done.recorder.mimeType || done.chunks[0].type;
  const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  openRecording(new File(done.chunks, `Recording ${time}.${ext}`, { type }));
}

// Leaving Transcribe drops a recording under way
export function cancelRecordAudio() {
  if (!take) return;
  take.discard = true;
  take.recorder.stop();
}

function tick() {
  scheduleClicks();
  render();
}

// A bar of count-in, then the metronome (either, both or neither)
function scheduleClicks() {
  const ctx = getAudioCtx();
  if (!take || !ctx) return;
  while (take.clickAt < ctx.currentTime + LOOKAHEAD_S) {
    const countIn = countInOn() && take.click < barBeats();
    if (!take.metro && !countIn) return; // the count-in is over, and no metronome
    metroClick(take.click % barBeats() === 0 ? 'downbeat' : 'beat', Math.max(0, take.clickAt - ctx.currentTime));
    take.click++;
    take.clickAt += 60 / take.bpm;
  }
}

// Record audio's Start, while it's the chosen take (the panel's one Start button)
function render() {
  if (take && state.mode !== 'transcribe') cancelRecordAudio();
  els.txOpen.disabled = !!take;
  els.txOpenVideo.disabled = !!take;
  if (take) takeButtons().forEach((b) => { b.disabled = true; });
  if (takeMode() !== 'audio' && !take) return;
  const secs = take ? Math.floor((performance.now() - take.started) / 1000) : 0;
  els.txGoLabel.textContent = take ? `Stop ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : 'Start recording';
  els.txGo.classList.toggle('recording', !!take);
  els.txGo.setAttribute('aria-pressed', String(!!take));
  setVisible(els.txSetup, !take);
}

export const recordAudioFeature = { render };
