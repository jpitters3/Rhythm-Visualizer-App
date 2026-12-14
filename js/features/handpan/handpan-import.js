// Add a shared handpan from a link, including one from the other environment
// (staging ↔ production; admins only, via My Handpans → "Add from a link").
//
// Same environment: add_shared_handpan makes the copy (nothing re-uploaded).
// Other environment: its shared-handpan function hands over the handpan and
// short-lived links to its recordings; the photos and recordings are uploaded
// here as the player's own, except recordings already in this environment's
// sound library (same bytes, by SHA-256), which are reused.

import { supabase, SUPABASE_URL } from '../../core/supabase-client.js';
import { ENVIRONMENTS } from '../../core/config.js';
import { sha256Hex } from '../../core/utils.js';
import { uploadHandpanPhoto } from './handpan-photo.js';
import { addSharedHandpan } from './handpan-share.js';

export function currentEnvironment() {
  return Object.keys(ENVIRONMENTS).find(k => ENVIRONMENTS[k].supabaseUrl === SUPABASE_URL) ?? null;
}

// { env, token } from a share link (or a bare token, meaning this environment)
export function parseShareLink(text) {
  const raw = (text || '').trim();
  if (/^[A-Za-z0-9]{8,64}$/.test(raw)) return { env: currentEnvironment(), token: raw };
  let url;
  try { url = new URL(raw); } catch { throw new Error("That doesn't look like a handpan share link."); }
  const token = url.searchParams.get('handpan');
  if (!token) throw new Error("That link isn't a handpan share link (it has no ?handpan=).");
  const host = url.hostname;
  const env = Object.keys(ENVIRONMENTS).find(k =>
    ENVIRONMENTS[k].hosts.some(h => host === h || host.endsWith(`--${h}`))); // Netlify previews
  if (!env) throw new Error(`Links from ${host} can't be added.`);
  return { env, token };
}

// Returns the new user_handpans row. forceCopy runs the cross-environment
// path even within one environment (tests).
export async function importHandpanFromLink(text, { userId, sortOrder = 0, forceCopy = false }) {
  const { env, token } = parseShareLink(text);
  if (env === currentEnvironment() && !forceCopy) return addSharedHandpan(token);
  return copyFromEnvironment(env, token, { userId, sortOrder });
}

async function copyFromEnvironment(envKey, token, { userId, sortOrder }) {
  const env = ENVIRONMENTS[envKey];
  let res;
  try {
    res = await fetch(`${env.supabaseUrl}/functions/v1/shared-handpan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
  } catch {
    throw new Error(`Couldn't reach ${env.name}.`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `${env.name} couldn't share this handpan (${res.status}).`);
  const { handpan, sounds = {} } = body;

  const copyPhoto = async (url, suffix) => {
    if (!url) return null;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Couldn't download the handpan's ${suffix} photo.`);
    return uploadHandpanPhoto(await r.blob(), userId, suffix);
  };
  const top = await copyPhoto(handpan.top_image_url, 'top');
  const bottom = await copyPhoto(handpan.bottom_image_url, 'bottom');

  // A recording that can't be copied leaves its note on the built-in sample
  const paths = {};
  for (const [path, sound] of Object.entries(sounds)) {
    try {
      paths[path] = await copySound(path, sound, handpan);
    } catch (err) {
      console.warn(`Couldn't copy the recording ${path}:`, err);
    }
  }
  const noteMap = (handpan.note_map || []).map(tf => {
    if (!tf.audio_url) return tf;
    const { audio_url: from, ...rest } = tf;
    return paths[from] ? { ...rest, audio_url: paths[from] } : rest;
  });

  const { data: name } = await supabase.rpc('free_handpan_name', { p_name: handpan.name });
  const { data, error } = await supabase.from('user_handpans').insert({
    user_id: userId,
    name: name || handpan.name,
    builder: handpan.builder,
    scale_name: handpan.scale_name,
    top_image_url: top,
    bottom_image_url: bottom,
    image_rotation: handpan.image_rotation || 0,
    bottom_image_rotation: handpan.bottom_image_rotation || 0,
    note_map: noteMap,
    sort_order: sortOrder,
    is_active: true,
    copied_from: { env: envKey, id: handpan.id, owner_name: handpan.owner_name },
  }).select().single();
  if (error) throw error;
  return data;
}

// The path of this recording in this environment: reused if the same bytes
// are already a sound the player may use, otherwise uploaded as theirs.
async function copySound(path, { url }, handpan) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`download failed (${r.status})`);
  const blob = await r.blob();
  const sha256 = await sha256Hex(blob);

  const { data: known } = await supabase.from('sound_samples').select('storage_path').eq('sha256', sha256).limit(1);
  if (known?.length) return known[0].storage_path;

  const pitch = path.match(/^([A-G]s?)(\d)_/); // file names start with the pitch, e.g. 'Cs4_…'
  const newPath = `${path.replace(/\.wav$/i, '')}_${Date.now()}.wav`;
  const { error: upError } = await supabase.storage.from('handpan-audio')
    .upload(newPath, blob, { contentType: blob.type || 'audio/wav' });
  if (upError) throw upError;
  const { error } = await supabase.from('sound_samples').insert({
    storage_path: newPath,
    sha256,
    note: pitch ? pitch[1].replace('s', '#') : null,
    octave: pitch ? Number(pitch[2]) : null,
    builder: handpan.builder,
    scale_name: handpan.scale_name,
  });
  if (error) console.warn('Sound row not saved (the database adds one when the handpan uses it):', error);
  return newPath;
}
