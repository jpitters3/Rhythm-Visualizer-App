// Clips (Library → Clips): audio recordings in the user-clips bucket, one row
// each in the clips table. Shared by the Library and Chord listen's Record.
import { supabase } from '../../core/supabase-client.js';
import { currentUser } from '../../core/state.js';

const BUCKET = 'user-clips';

// Safari records mp4/aac, Chrome and Firefox webm/ogg: keep the real type
function extensionFor(type) {
  if (type === 'video/mp4') return 'mp4';
  if (type === 'video/quicktime') return 'mov';
  if (/mp4|aac|m4a/.test(type)) return 'm4a';
  if (/ogg/.test(type)) return 'ogg';
  if (/wav/.test(type)) return 'wav';
  return 'webm';
}

export function clipTitle(prefix = 'Recording') {
  const now = new Date();
  const day = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const time = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${prefix} – ${day} ${time}`;
}

export function uploadErrMsg(err, bytes) {
  const status = String(err?.statusCode ?? err?.status ?? '');
  const msg = (err?.message ?? '').toLowerCase();
  const isTooLarge = status === '413' || msg.includes('too large') || msg.includes('payload') || msg.includes('exceeded');
  if (isTooLarge) {
    const mb = (bytes / 1024 / 1024).toFixed(1);
    return `Recording is too large to upload (${mb} MB). The limit is 50 MB — try a shorter clip.`;
  }
  return 'Upload failed — check your connection and try again.';
}

// Uploads and records a clip (with a Transcribe session's transcription, if
// given). Resolves { clip } or { error } (a message to show).
/**
 * @param {Blob} blob
 * @param {{ title: string, durationSecs: number, transcription?: import('../../types/app').TranscribeSession | null }} details
 * @returns {Promise<import('../../types/app').ClipUpload>}
 */
export async function uploadClip(blob, { title, durationSecs, transcription = null }) {
  if (!currentUser) return { error: 'Sign in to save clips.' };
  const id = crypto.randomUUID();
  const type = (blob.type || 'audio/webm').split(';')[0];
  const path = `${currentUser.id}/${id}.${extensionFor(type)}`;

  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: type });
  if (uploadError) return { error: uploadErrMsg(uploadError, blob.size) };

  const row = { id, user_id: currentUser.id, title, audio_url: path, duration_secs: durationSecs, transcription };
  const { error } = await supabase.from('clips').insert(row);
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]); // no orphaned audio
    return { error: `Could not save clip: ${error.message}` };
  }
  return { clip: { ...row, created_at: new Date().toISOString() } };
}

export async function clipSignedUrl(clip, seconds = 3600) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(clip.audio_url, seconds);
  return error ? null : data?.signedUrl || null;
}

// The clip's audio as a Blob (a same-origin copy the analyser can read)
export async function fetchClipBlob(clip) {
  const url = await clipSignedUrl(clip, 600);
  if (!url) return null;
  const res = await fetch(url);
  return res.ok ? res.blob() : null;
}

/** A saved session's transcription, replaced @param {string} id @param {import('../../types/app').TranscribeSession} transcription @returns {Promise<{ error?: string }>} */
export async function saveClipTranscription(id, transcription) {
  const { error } = await supabase.from('clips').update({ transcription }).eq('id', id);
  return error ? { error: `Could not save: ${error.message}` } : {};
}

/** The signed-in user's Transcribe sessions, newest first @returns {Promise<import('../../types/app').SessionClip[] | null>} null: couldn't load */
export async function listSessionClips() {
  if (!currentUser) return [];
  const { data, error } = await supabase.from('clips')
    .select('id, title, audio_url, duration_secs, created_at, transcription')
    .eq('user_id', currentUser.id).not('transcription', 'is', null)
    .order('created_at', { ascending: false });
  if (error) return null;
  return /** @type {import('../../types/app').SessionClip[]} */ (data);
}
