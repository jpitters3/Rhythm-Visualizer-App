// Chord listen (route #listen): play chords, and the app writes them down.
// Capture: play a chord's notes one at a time; a clap or snap locks it in and
// starts the next. A double clap goes live: play the progression in time and
// the app follows the chords, working out tempo, pulse and time signature.
// Everything can also be said out loud: "remove the G", "add F sharp",
// "next chord", "replace the third chord", "start over" (js/audio/voice-commands.js).
// Record saves the raw audio as a Clip (Library → Clips) to just flow; a clip can
// come back here later and be listened to like the mic, to build its notation.
import { setMetronomeSound } from '../../engine/noteplayer.js';
import { clipsFeature, closeClip, openClip, seekClip, startRecord, stopRecord, toggleClipPlay, transcribeNotes } from './listen-clips.js';
import { setMultiNote } from './listen-engine.js';
import { applyNoteChoice, closeTranscribe, loadTranscribeSettings, openTranscribe, sendTranscription, setBeatsPerBar, setCountInClick, setMetronome, setTempo, setTranscribeMulti, playingBack, toggleSettings, startTranscribing, stopTranscribing, tapTempo, togglePlayback, transcribeFeature, transcribing, recordingTake, setCellShape, setFirstStrike, setLabelStyle, toggleEditing, setTakeMode, takeMode, countInOn, metronomeOn } from './listen-transcribe.js';
import { enterNote, tgridFeature, toggleEntryMic, wireTgrid } from './listen-tgrid.js';
import { panFeature, releaseTranscribePan, wirePan } from './listen-pan.js';
import { cancelRecordAudio, recordAudioFeature, recordingAudio, toggleRecordAudio } from './listen-record-audio.js';
import { sessionsFeature, wireSessions } from './listen-sessions.js';
import { wireFollow } from './listen-follow.js';
import { openRecording, pickRecording, recordingFeature, recordingOpen, recordingPlaying, toggleRecordingPlayback, setGridOption, setRecordingSpacing, setRecordingTempo, wireRecording } from './listen-recording.js';
import { labelName, scaleLabel } from './listen-notes.js';
import { change, clearAll, editChordAt, lockChord, playChord, sendToSongBuilder, sendToStudio, startLive, startMic, stopLive, stopMic, undo } from './listen-play.js';
import { onTakeAction, ownHandpan, setSoundsOn, soundsFeature, startTake } from './listen-sounds.js';
import { currentTake, features, listening, prefs, session, setTask, soundsOpen, state, teaching } from './listen-state.js';
import { TEACH_STRIKES, startTeach, stopTeach, teachFeature } from './listen-teach.js';
import { applyNoteNames, build, cardActions, els, flashCue, renderCaptured, renderLive, renderMode, reply } from './listen-view.js';
import { VOICE_KEY, resetPending, setVoiceOn, voiceFeature } from './listen-voice.js';
import { BUS_EVENT, Bus } from '../../core/bus.js';
import { onChordShapeLayout } from '../chords/chord-shape-diagram.js';
import { navigate, whenRouteReady } from '../../core/router.js';
import { currentUser, getSelectedScaleName, isAdminUser, userId } from '../../core/state.js';
import { onChange } from '../../core/stores.js';
import { loadCalibrationProfile } from '../../audio/transcription.js';
import { voiceSupported } from '../../audio/voice-listener.js';
import { byId } from '../../core/dom.js';
import './chord-listen.css';

const NAMES_KEY = 'gp_listenNoteNames';

const MULTI_KEY = 'gp_listenMultiNote';

let sessionScale = null; // the scale the chords on screen were played on

let pendingClip = null; // asked for from the Library before the view was ready

// Tapping a note puts it in the chord or takes it out (or picks the note for a task)
function onPanTap(e) {
  const key = e.target.closest?.('[data-note]')?.dataset.note;
  if (!key) return;
  if (soundsOpen()) {
    const take = currentTake();
    if (!take || take.phase === 'review') startTake(key);
    return;
  }
  const task = teaching();
  if (task) {
    task.label = key;
    task.freqs = [];
    renderMode();
    reply(`Strike ${labelName(key)} ${TEACH_STRIKES} times.`, { tone: 'ask' });
    return;
  }
  if (state.mode !== 'capture') return;
  const had = session.current.includes(key);
  change(() => { session.current = had ? session.current.filter(l => l !== key) : [...session.current, key]; });
  reply(`${had ? 'Removed' : 'Added'} ${labelName(key)}.`);
}

function setNamesOn(on) {
  prefs.names = on;
  try { localStorage.setItem(NAMES_KEY, on ? '1' : '0'); } catch { /* private mode */ }
  applyNoteNames();
}

// The page's controls, once it's built
// Space plays and pauses Listen's own playback, never the Studio's (hidden) grid
/** @param {KeyboardEvent} e */
function onSpace(e) {
  if (e.code !== 'Space' || e.repeat || !document.body.classList.contains('route-listen')) return;
  const target = /** @type {Element} */ (e.target);
  if (target.closest?.('input, select, textarea, [contenteditable]')) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (target instanceof HTMLButtonElement) target.blur(); // or it would click as well
  if (state.mode !== 'transcribe') return;
  if (recordingAudio()) toggleRecordAudio(); // Stop
  else if (transcribing()) stopTranscribing();
  else if (recordingTake()) toggleRecordingPlayback();
  else togglePlayback();
}

function wire() {
  els.back.addEventListener('click', () => (window.history.length > 1 ? window.history.back() : navigate('studio')));
  els.micBtn.addEventListener('click', () => (listening() ? stopMic() : startMic()));
  els.lockBtn.addEventListener('click', () => { flashCue('single'); lockChord(); });
  els.voiceBtn.addEventListener('click', () => setVoiceOn(!prefs.voice));
  els.recordBtn.addEventListener('click', async () => {
    const r = session.recording ? stopRecord() : await startRecord();
    if (r) reply(r.text, { tone: r.tone });
  });
  els.clipPlay.addEventListener('click', toggleClipPlay);
  els.clipSeek.addEventListener('input', () => seekClip(Number(els.clipSeek.value)));
  els.clipClose.addEventListener('click', () => closeClip());
  els.savedBuild.addEventListener('click', () => session.savedClip && openClip(session.savedClip.row, session.savedClip.blob));
  els.savedTranscribe.addEventListener('click', () => transcribeNotes(session.savedClip));
  els.transcribeBtn.addEventListener('click', () => transcribeNotes());
  els.savedOpen.addEventListener('click', async () => {
    navigate('library');
    await whenRouteReady('library');
    Bus.emit(BUS_EVENT.OPEN_LIBRARY_TAB, { tab: 'clips' });
  });
  els.namesBtn.addEventListener('click', () => setNamesOn(!prefs.names));
  els.soundsBtn.addEventListener('click', () => setSoundsOn(!soundsOpen()));
  els.soundsActions.addEventListener('click', onTakeAction);
  els.multiBtn.addEventListener('click', () => {
    if (state.mode === 'transcribe') {
      setTranscribeMulti(!prefs.transcribeMulti);
      reply(prefs.transcribeMulti
        ? 'Multi-note on: every clear note counts, so chords and a melody over a bassline are kept.'
        : 'Single note: the clearest note of each strike, the higher of two equally clear.');
      return;
    }
    prefs.multi = !prefs.multi;
    try { localStorage.setItem(MULTI_KEY, prefs.multi ? '1' : '0'); } catch { /* private mode */ }
    setMultiNote(prefs.multi);
    renderMode();
    reply(prefs.multi
      ? 'Multi-note on: every note heard in a strike counts, octaves included.'
      : 'Multi-note off: only the strongest note in each strike counts.');
  });
  // The tabs
  els.modeCapture.addEventListener('click', () => {
    if (state.mode === 'transcribe') closeTranscribe();
    else if (state.mode === 'live') stopLive();
  });
  els.modeLive.addEventListener('click', async () => {
    closeTranscribe();
    if (state.mode === 'live') return;
    if (!listening()) await startMic();
    if (listening()) startLive();
  });
  els.modeTranscribe.addEventListener('click', openTranscribe);

  // Transcribe
  // The take panel's one Start: Record audio's, or Record live's
  els.txGo.addEventListener('click', () => {
    if (recordingAudio() || takeMode() === 'audio') toggleRecordAudio();
    else if (transcribing()) stopTranscribing();
    else startTranscribing();
  });
  for (const b of /** @type {HTMLButtonElement[]} */ (els.txTakeBtns)) {
    b.addEventListener('click', () => { if (!recordingAudio()) setTakeMode(b.dataset.take === 'audio' ? 'audio' : 'live'); });
  }
  els.txMetroSound.addEventListener('change', () => setMetronomeSound(els.txMetroSound.value));
  els.txAgain.addEventListener('click', () => (recordingTake() ? pickRecording() : startTranscribing()));
  els.txOpen.addEventListener('click', () => pickRecording('recording'));
  els.txOpenVideo.addEventListener('click', () => pickRecording('video'));
  els.txFile.addEventListener('change', () => {
    const file = els.txFile.files?.[0];
    els.txFile.value = ''; // the same file can be opened again
    if (file) openRecording(file);
  });
  els.txSend.addEventListener('click', sendTranscription);
  els.txBpm.addEventListener('change', () => setTempo(Number(els.txBpm.value)));
  els.txSetup.querySelectorAll('[data-bpm]').forEach(b => b.addEventListener('click', () => setTempo(Number(els.txBpm.value) + Number(b.dataset.bpm))));
  els.txTap.addEventListener('click', tapTempo);
  els.txBeats.addEventListener('change', () => setBeatsPerBar(els.txBeats.value));
  els.txClick.addEventListener('click', () => setCountInClick(!countInOn()));
  els.txMetro.addEventListener('click', () => setMetronome(!metronomeOn()));
  // A recording's Play is its player's: the handpan's sound plays over it muted
  els.txPlay.addEventListener('click', () => { if (recordingOpen()) toggleRecordingPlayback(); else togglePlayback(); });
  wireFollow(() => playingBack() || recordingPlaying());
  els.txOptsBtn.addEventListener('click', toggleSettings);
  els.txEditToggle.addEventListener('click', toggleEditing);
  els.txView.querySelectorAll('[data-shape]').forEach(b => b.addEventListener('click', () => setCellShape(/** @type {HTMLElement} */ (b).dataset.shape || 'rect')));
  els.txView.querySelectorAll('[data-labels]').forEach(b => b.addEventListener('click', () => setLabelStyle(/** @type {HTMLElement} */ (b).dataset.labels || 'Numbers')));
  els.txOptGrid.addEventListener('change', () => setGridOption(els.txOptGrid.value));
  els.txOptBpm.addEventListener('change', () => setRecordingTempo(els.txOptBpm.value));
  els.txOptFirst.addEventListener('change', () => setFirstStrike(Number(els.txOptFirst.value)));
  els.txOptGap.addEventListener('change', () => setRecordingSpacing(els.txOptGap.value));
  wireTgrid();
  wireRecording(); // after the t-grid: it reads the selection the t-grid just set
  wireSessions();
  document.addEventListener('keydown', onSpace, { capture: true }); // before the Studio's
  wirePan((label, alt) => enterNote(label, { advance: !alt }));
  els.txMic.addEventListener('click', toggleEntryMic);

  els.teachBtn.addEventListener('click', () => {
    if (teaching()) { stopTeach(); return; }
    const r = startTeach();
    reply(r.text, { tone: r.tone });
  });
  els.teachCancel.addEventListener('click', stopTeach);
  els.bigDiagram.addEventListener('click', onPanTap);
  els.liveBtn.addEventListener('click', () => (state.mode === 'live' ? stopLive() : startLive()));
  els.undoBtn.addEventListener('click', undo);
  els.clearBtn.addEventListener('click', clearAll);
  els.toSongBtn.addEventListener('click', sendToSongBuilder);
  els.toStudioBtn.addEventListener('click', sendToStudio);
  const { scaleSelect } = els;
  scaleSelect.addEventListener('pointerdown', syncScaleSelect); // custom handpans may have loaded since
  scaleSelect.addEventListener('focus', syncScaleSelect);
  scaleSelect.addEventListener('change', () => pickScale(scaleSelect.value));
}

// The Studio's own scale list (system scales and the player's custom handpans)
function syncScaleSelect() {
  const main = byId('scaleSelect', HTMLSelectElement);
  const select = els.view.querySelector('.cl-scale-select');
  if (!main || !select) return;
  if (select.innerHTML !== main.innerHTML) select.innerHTML = main.innerHTML;
  select.value = main.value;
}

function pickScale(value) {
  const main = byId('scaleSelect', HTMLSelectElement);
  if (!main || main.value === value) return;
  main.value = value;
  main.dispatchEvent(new Event('change')); // handpanmap.js applies it, then SCALE_APPLIED
}

// The pan changed under us (picked here, in the Studio, or restored on load):
// redraw, reload what was taught for it, and drop chords from the old pan
async function onScaleApplied() {
  if (!els.view.firstElementChild) return;
  const name = getSelectedScaleName();
  const hasChords = session.captured.length || session.current.length || session.live;
  if (sessionScale && name !== sessionScale && hasChords) {
    if (state.mode === 'live') stopLive();
    change(() => {
      session.captured = [];
      session.current = [];
      session.live = null;
      session.editingIndex = null;
      els.progression.replaceChildren();
    });
    reply(`Switched to ${scaleLabel()}. Those chords were on the other pan, so this is a fresh start (Undo brings them back).`);
  }
  sessionScale = name;
  if (teaching()) setTask(null);
  if (soundsOpen() && !ownHandpan()) setSoundsOn(false);
  resetPending();
  if (listening()) await loadCalibrationProfile();
  refreshScaleView();
}

function refreshScaleView() {
  if (!els.view.firstElementChild) return;
  syncScaleSelect();
  applyNoteNames();
  renderCaptured();
  renderLive();
  renderMode();
}

// Admin-only until it ships; everyone else gets a placeholder at #listen
function showComingSoon() {
  if (els.view.querySelector('.cl-head')) {
    if (listening() || session.recording) stopMic();
    navigate('studio'); // signed out while here
    return;
  }
  els.view.innerHTML = '<div class="cl-container cl-gate"><p>Chord listen isn\'t available yet.</p></div>';
}

function onEnter() {
  if (!isAdminUser(currentUser)) return showComingSoon();
  if (!els.view.querySelector('.cl-head')) {
    build();
    wire();
  }
  if (pendingClip) {
    const row = pendingClip;
    pendingClip = null;
    closeTranscribe(); // a clip from the Library is for chords: Capture
    setTimeout(() => openClip(row), 0);
  }
  sessionScale ??= getSelectedScaleName();
  // The pan or scale may have changed: redraw the shape and its note names
  syncScaleSelect();
  applyNoteNames();
  renderCaptured();
  renderLive();
  renderMode();
}

export function initChordListen() {
  els.view = document.getElementById('view-listen');
  if (!els.view) return;
  features.push(voiceFeature, teachFeature, soundsFeature, clipsFeature, transcribeFeature, tgridFeature, recordingFeature, sessionsFeature, recordAudioFeature, panFeature);
  loadTranscribeSettings();
  cardActions.play = playChord;
  cardActions.edit = (i) => {
    const r = editChordAt(i);
    reply(r.text, { tone: r.tone });
    els.stage.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  try { prefs.voice = voiceSupported() && localStorage.getItem(VOICE_KEY) !== '0'; } catch { prefs.voice = voiceSupported(); }
  try { prefs.names = localStorage.getItem(NAMES_KEY) !== '0'; } catch { prefs.names = true; }
  try { prefs.multi = localStorage.getItem(MULTI_KEY) === '1'; } catch { prefs.multi = false; }
  applyNoteChoice();
  addEventListener('routeChanged', (e) => {
    if (e.detail.route === 'listen') onEnter();
    else {
      releaseTranscribePan();
      cancelRecordAudio();
      if (listening() || session.recording) stopMic(); // a recording in progress is saved
    }
  });
  // The saved scale arrives after load (and again after sign-in); follow it.
  // Deferred a tick: custom handpans set their name just after their notes.
  Bus.on(BUS_EVENT.SCALE_APPLIED, () => setTimeout(onScaleApplied, 0));
  // Signed in, the main dropdown is rebuilt once custom handpans load; keep the copy in step
  const mainScaleSelect = document.getElementById('scaleSelect');
  if (mainScaleSelect) new MutationObserver(syncScaleSelect).observe(mainScaleSelect, { childList: true });
  // A cold load on #listen routes before auth resolves
  onChange(userId, () => {
    if (document.body.classList.contains('route-listen')) onEnter();
  });
  Bus.on(BUS_EVENT.OPEN_CLIP_IN_LISTEN, (e) => {
    pendingClip = e.detail?.clip || null;
    if (document.body.classList.contains('route-listen')) onEnter();
  });
  onChordShapeLayout(() => { if (els.view.firstElementChild) applyNoteNames(); });
}
