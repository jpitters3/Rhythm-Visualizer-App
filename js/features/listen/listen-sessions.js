// Transcribe → sessions: a recording saved with its transcription (a Clip whose
// transcription column holds the options, strikes and take), opened again as
// it was left: the audio, tempo, beat 1, grid and edited notes.
import { fetchClipBlob, listSessionClips, saveClipTranscription, uploadClip } from '../library/clips.js';
import { scaleLabel } from './listen-notes.js';
import { els, reply } from './listen-view.js';
import { openSavedRecording, recordingBusy, recordingDuration, recordingFile, recordingIsVideo, recordingSession, sessionClipId, setSessionClipId } from './listen-recording.js';
import { setVisible } from '../../core/dom.js';
import { FEATURE, canAccess } from '../../core/gated-feature.js';
import { BUS_EVENT, Bus } from '../../core/bus.js';

let saving = false;
let savedPrint = ''; // the session as last saved or opened: anything else is unsaved

// The scale is left out: opening on another pan isn't an edit
/** @param {import('../../types/app').TranscribeSession} s */
const fingerprint = s => JSON.stringify({ ...s, scale: '' });
/** @param {string} name */
const titleOf = name => name.replace(/\.[^.]+$/, '');

async function saveSession() {
  const session = recordingSession();
  const file = recordingFile();
  if (!session || !file || saving) return;
  if (recordingIsVideo() && !canAccess(FEATURE.VIDEO_SESSIONS)) { Bus.emit(BUS_EVENT.SHOW_UPGRADE_MODAL, { feature: FEATURE.VIDEO_SESSIONS }); return; }
  saving = true;
  render();
  const id = sessionClipId();
  let error;
  if (id) {
    ({ error } = await saveClipTranscription(id, session));
  } else {
    const upload = await uploadClip(file, { title: titleOf(file.name), durationSecs: Math.round(recordingDuration()), transcription: session });
    error = upload.error;
    if (upload.clip) setSessionClipId(upload.clip.id);
  }
  saving = false;
  if (error) {
    reply(error, { tone: 'warn' });
  } else {
    savedPrint = fingerprint(session);
    reply(id ? 'Session saved.' : `Session saved. Open it again with Open session; its ${recordingIsVideo() ? 'video' : 'audio'} is in Library → Clips too.`);
  }
  render();
}

async function togglePicker() {
  const open = els.txSessions.hidden;
  setVisible(els.txSessions, open);
  els.txSessionsBtn.setAttribute('aria-expanded', String(open));
  if (!open) return;
  els.txSessionList.replaceChildren(listNote('Loading your sessions…'));
  const clips = await listSessionClips();
  if (!clips) { els.txSessionList.replaceChildren(listNote('Your sessions couldn’t be loaded. Check your connection and try again.')); return; }
  if (!clips.length) { els.txSessionList.replaceChildren(listNote('No saved sessions yet. Transcribe a recording, then press Save session.')); return; }
  els.txSessionList.replaceChildren(...clips.map(sessionRow));
}

/** @param {string} text */
function listNote(text) {
  const p = document.createElement('p');
  p.className = 'cl-tx-session-note';
  p.textContent = text;
  return p;
}

/** @param {import('../../types/app').SessionClip} clip */
function sessionRow(clip) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'cl-tx-session';
  const name = document.createElement('span');
  name.className = 'cl-tx-session-name';
  name.textContent = clip.title;
  const meta = document.createElement('span');
  meta.className = 'cl-tx-session-meta';
  const day = new Date(clip.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const secs = Math.round(clip.duration_secs ?? 0);
  meta.textContent = [day, `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, `${Math.round(clip.transcription.take.bpm)} BPM`, clip.transcription.scale].join(' · ');
  row.append(name, meta);
  row.addEventListener('click', () => openSession(clip));
  return row;
}

/** @param {import('../../types/app').SessionClip} clip */
async function openSession(clip) {
  if (recordingBusy()) return;
  setVisible(els.txSessions, false);
  els.txSessionsBtn.setAttribute('aria-expanded', 'false');
  reply(`Opening ${clip.title}…`);
  const blob = await fetchClipBlob(clip);
  if (!blob) { reply('This session’s recording couldn’t be loaded. Check your connection and try again.', { tone: 'warn' }); return; }
  const ext = clip.audio_url?.match(/\.[a-z0-9]+$/i)?.[0] ?? '';
  const saved = clip.transcription;
  if (!(await openSavedRecording(new File([blob], clip.title + ext, { type: blob.type }), saved, clip.id))) return;
  const now = recordingSession();
  savedPrint = now ? fingerprint(now) : '';
  reply(saved.scale === scaleLabel()
    ? `Opened ${clip.title}.`
    : `Opened ${clip.title}. It was transcribed on ${saved.scale}; detecting again on ${scaleLabel()} may hear other notes.`);
  render();
}

function render() {
  const session = recordingSession();
  setVisible(els.txSave, !!session);
  if (!session) return;
  const saved = !!sessionClipId() && fingerprint(session) === savedPrint;
  els.txSave.disabled = saving || saved;
  els.txSave.textContent = saving ? 'Saving…' : saved ? '✓ Saved' : 'Save session';
}

export function wireSessions() {
  els.txSave.addEventListener('click', saveSession);
  els.txSessionsBtn.addEventListener('click', togglePicker);
}

export const sessionsFeature = { render };
