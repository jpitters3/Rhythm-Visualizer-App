/**
 * verify-handpan-sounds.js — STAGING ONLY
 *
 * Checks that every custom handpan's recorded notes still play for its owner,
 * and (with --after, once 20261203000000_sound_samples.sql is applied) that
 * the sound library and its links are right:
 *   - every file in handpan-audio has a sound_samples row
 *   - every recorded note is linked in handpan_sounds
 *   - a duplicate shares its original's sounds (no new files) and plays
 *   - another user can play a handpan shared with its sounds, not a private one
 *
 * Signs in as handpan owners with magic links (no email is sent), so it is
 * refused against production.
 *
 * Usage:
 *   node scripts/verify-handpan-sounds.js          # before the migration
 *   node scripts/verify-handpan-sounds.js --after  # after it
 */

require('dotenv').config(); // .env = staging
const { createClient } = require('@supabase/supabase-js');

const PRODUCTION_PROJECT = 'ycdlqkaymkgpbpgtqubs';
const URL_ = process.env.VITE_SUPABASE_URL;
const ANON = process.env.VITE_SUPABASE_ANON_KEY;
if (!URL_ || URL_.includes(PRODUCTION_PROJECT)) {
  console.error('Refusing to run: staging only.');
  process.exit(1);
}
const admin = createClient(URL_, process.env.SUPABASE_SERVICE_ROLE_KEY);
const after = process.argv.includes('--after');
let failures = 0;
const fail = (msg) => { failures++; console.log(`  ✘ ${msg}`); };
const ok = (msg) => console.log(`  ✓ ${msg}`);

async function sessionFor(userId) {
  const { data: { user } } = await admin.auth.admin.getUserById(userId);
  const { data: link, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email: user.email });
  if (error) throw error;
  const client = createClient(URL_, ANON, { auth: { persistSession: false } });
  const { error: otpError } = await client.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token });
  if (otpError) throw otpError;
  return client;
}

const recorded = (hp) => (hp.note_map || []).filter(t => t.audio_url);

async function canDownload(client, path) {
  const { data, error } = await client.storage.from('handpan-audio').download(path);
  return !error && data && data.size > 0;
}

async function main() {
  const { data: handpans, error } = await admin.from('user_handpans').select('*');
  if (error) throw error;
  const withAudio = handpans.filter(h => recorded(h).length);

  console.log(`\n1. Every recorded note plays for its owner (${withAudio.length} handpans)`);
  for (const hp of withAudio) {
    const client = await sessionFor(hp.user_id);
    const notes = recorded(hp);
    let playable = 0;
    for (const tf of notes) if (await canDownload(client, tf.audio_url)) playable++;
    if (playable === notes.length) ok(`${hp.name}: ${playable}/${notes.length}`);
    else fail(`${hp.name}: only ${playable}/${notes.length} play`);
  }

  if (!after) {
    console.log(failures ? `\n${failures} problem(s).` : '\nBaseline OK. Apply the migration, then run with --after.');
    return;
  }

  console.log('\n2. The sound library and its links');
  const { data: files } = await admin.storage.from('handpan-audio').list('', { limit: 1000 });
  const { data: sounds } = await admin.from('sound_samples').select('id, storage_path, note, octave, recorded_on_handpan');
  const byPath = new Map(sounds.map(s => [s.storage_path, s]));
  const missing = (files || []).filter(f => f.name && !byPath.has(f.name));
  missing.length ? fail(`${missing.length} files have no sound row`) : ok(`all ${files.length} files are sounds`);
  const noPitch = sounds.filter(s => !s.note || s.octave == null);
  noPitch.length ? fail(`${noPitch.length} sounds have no pitch`) : ok('every sound has a pitch');

  const { data: links } = await admin.from('handpan_sounds').select('user_handpan_id, sound_id, note_label');
  for (const hp of withAudio) {
    const mine = links.filter(l => l.user_handpan_id === hp.id);
    if (mine.length === recorded(hp).length) ok(`${hp.name}: ${mine.length} notes linked`);
    else fail(`${hp.name}: ${mine.length} links for ${recorded(hp).length} recorded notes`);
  }

  console.log('\n3. A duplicate shares its original\'s sounds and plays');
  const original = withAudio[0];
  const owner = await sessionFor(original.user_id);
  const filesBefore = files.length;
  const { data: copy, error: copyError } = await owner.from('user_handpans').insert({
    user_id: original.user_id, name: `${original.name} (verify copy)`, builder: original.builder,
    scale_name: `${original.scale_name} (verify copy)`, top_image_url: original.top_image_url,
    note_map: original.note_map, is_active: false, copied_from: { env: 'self', id: original.id },
  }).select().single();
  if (copyError) fail(`couldn't duplicate: ${copyError.message}`);
  else {
    try {
      const { data: copyLinks } = await admin.from('handpan_sounds').select('sound_id').eq('user_handpan_id', copy.id);
      const originalSounds = new Set(links.filter(l => l.user_handpan_id === original.id).map(l => l.sound_id));
      const same = copyLinks.filter(l => originalSounds.has(l.sound_id)).length;
      same === recorded(original).length ? ok(`copy links the same ${same} sounds`) : fail(`copy links ${same}/${recorded(original).length}`);
      let playable = 0;
      for (const tf of recorded(copy)) if (await canDownload(owner, tf.audio_url)) playable++;
      playable === recorded(copy).length ? ok(`copy plays ${playable}/${recorded(copy).length}`) : fail(`copy plays ${playable}/${recorded(copy).length}`);
      const { data: filesNow } = await admin.storage.from('handpan-audio').list('', { limit: 1000 });
      filesNow.length === filesBefore ? ok('no audio files were added') : fail(`${filesNow.length - filesBefore} files were added`);
    } finally {
      await admin.from('user_handpans').delete().eq('id', copy.id);
    }
  }

  console.log('\n4. Someone else: shared sounds play, private ones don\'t');
  const { data: stranger } = await admin.auth.admin.createUser({
    email: `verify.sounds.${Date.now()}@example.com`, password: `Verify-${Math.random().toString(36).slice(2)}!`, email_confirm: true,
  });
  try {
    const other = await sessionFor(stranger.user.id);
    const shared = withAudio.find(h => h.is_audio_shared);
    const priv = withAudio.find(h => !h.is_audio_shared);
    if (shared) (await canDownload(other, recorded(shared)[0].audio_url)) ? ok(`plays shared "${shared.name}"`) : fail(`can't play shared "${shared.name}"`);
    else console.log('  – no handpan shared with its sounds to check');
    if (priv) (await canDownload(other, recorded(priv)[0].audio_url)) ? fail(`CAN play private "${priv.name}"`) : ok(`can't play private "${priv.name}"`);
    else console.log('  – no private handpan with sounds to check');
  } finally {
    await admin.auth.admin.deleteUser(stranger.user.id);
  }

  console.log(failures ? `\n✘ ${failures} problem(s).` : '\n✓ All checks passed.');
  process.exitCode = failures ? 1 : 0;
}

main().catch(err => { console.error(err); process.exit(1); });
