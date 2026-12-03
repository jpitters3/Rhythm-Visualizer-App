// Calibrate: record or replace the selected tonefield's own sound, the way
// Chord Listen's Note sounds does (js/note-take.js does the recording).
import { supabase } from './supabase-client.js';
import { openMic } from './ios-audio.js';
import { ensureAudio, getAudioCtx } from './noteplayer.js';
import { setNoteAudio, uploadNoteAudio } from './note-audio.js';
import { startNoteTake } from './note-take.js';

const STRIKE_RMS = 0.04; // same onset level as Chord Listen

let row = null;
let ctx = null;     // { handpan, tf, beforeSave, onSaved }
let take = null;
let stream = null;
let message = '';   // a one-off note under the status (timeout, errors)
let saving = false;

const pitch = (tf) => `${tf.note}${tf.octave}`;
const label = (tf) => tf.assignedNumber || pitch(tf);

// Show the sound row for `tf` (null hides it)
export function showTonefieldSound(next) {
  row ??= document.getElementById('calSoundRow');
  if (!row) return;
  if (ctx?.tf !== next?.tf) {
    stopTonefieldSound();
    message = '';
  }
  ctx = next?.tf ? next : null;
  row.hidden = !ctx;
  render();
}

// Leaving the note or Calibrate: drop any take and close the mic
export function stopTonefieldSound() {
  take?.cancel();
  take = null;
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
}

function render() {
  if (!row || !ctx) return;
  const { tf } = ctx;
  const name = pitch(tf);
  let status;
  let buttons;
  if (saving) {
    status = `Saving ${name}…`;
    buttons = '';
  } else if (!take) {
    status = tf.audio_url ? 'Your own recording' : 'Built-in sample';
    buttons = `${tf.audio_url ? '<button type="button" class="secondary-btn small-btn" data-sound="play-saved">▶ Listen</button>' : ''}
      <button type="button" class="secondary-btn small-btn" data-sound="record">🎙 ${tf.audio_url ? 'Re-record' : 'Record your own'}</button>`;
  } else if (take.phase === 'waiting') {
    status = `Strike ${name} once and let it ring…`;
    buttons = '<button type="button" class="secondary-btn small-btn" data-sound="cancel">Cancel</button>';
  } else if (take.phase === 'recording') {
    status = `Recording ${name}… stay quiet (${Math.ceil(take.remainingMs() / 1000)})`;
    buttons = '<button type="button" class="secondary-btn small-btn" data-sound="cancel">Cancel</button>';
  } else if (take.phase === 'review') {
    status = `${name} recorded.`;
    buttons = `<button type="button" class="secondary-btn small-btn" data-sound="play-take">▶ Listen</button>
      <button type="button" class="secondary-btn small-btn" data-sound="record">Re-record</button>
      <button type="button" class="secondary-btn small-btn" data-sound="cancel">Cancel</button>
      <button type="button" class="primary-btn small-btn" data-sound="save">Save</button>`;
  } else {
    status = 'Processing…';
    buttons = '';
  }
  row.querySelector('.cal-sound-status').textContent = status;
  row.querySelector('.cal-sound-message').textContent = message;
  const actions = row.querySelector('.cal-sound-actions');
  const phase = saving ? 'saving' : take?.phase || 'idle';
  if (actions.dataset.phase !== phase) { // keep buttons under a finger during ticks
    actions.innerHTML = buttons;
    actions.dataset.phase = phase;
  }
}

export function onSoundAction(e) {
  const action = e.target.closest('[data-sound]')?.dataset.sound;
  if (!action || !ctx) return;
  if (action === 'record') record();
  else if (action === 'cancel') { stopTonefieldSound(); render(); }
  else if (action === 'play-take' && take?.url) new Audio(take.url).play();
  else if (action === 'play-saved') playSaved();
  else if (action === 'save') save();
}

async function record() {
  take?.cancel();
  take = null;
  message = '';
  try {
    await ensureAudio();
    stream ??= await openMic({ audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false } });
  } catch (err) {
    message = `Couldn't use the microphone: ${err.message}`;
    render();
    return;
  }
  const t = startNoteTake(stream, { audioCtx: getAudioCtx(), strikeRms: STRIKE_RMS, onChange: onTakeChange });
  take = t;
  render();
}

function onTakeChange(t) {
  if (t !== take) return;
  if (t.phase === 'timeout' || t.phase === 'failed') {
    message = t.phase === 'timeout' ? 'Didn’t hear a strike. Try again.' : 'That recording didn’t come through. Try again.';
    if (t.error) console.error('Tonefield recording failed', t.error);
    take = null;
  }
  render();
}

async function playSaved() {
  const { data, error } = await supabase.storage.from('handpan-audio').createSignedUrl(ctx.tf.audio_url, 600);
  if (error) {
    message = "Couldn't load this recording.";
    render();
    return;
  }
  new Audio(data.signedUrl).play();
}

async function save() {
  if (take?.phase !== 'review' || saving) return;
  const { handpan, tf, beforeSave, onSaved } = ctx;
  saving = true;
  message = '';
  render();
  try {
    await beforeSave?.(); // a tonefield added moments ago must be saved first
    const path = await uploadNoteAudio(handpan, { note: tf.note, octave: tf.octave }, take.blob);
    const noteMap = await setNoteAudio(handpan.id, label(tf), path);
    tf.audio_url = path;
    onSaved?.(noteMap);
    message = `Saved. ${pitch(tf)} plays your own pan now.`;
    take?.release();
    take = null;
    stream?.getTracks().forEach(t => t.stop());
    stream = null;
  } catch (err) {
    console.error('Saving tonefield sound failed', err);
    message = 'Couldn’t save that sound. Check your connection and try Save again.'; // the take stays
  }
  saving = false;
  render();
}
