/**
 * seed-sync-test-users.js
 *
 * Staging-only: adds Panafide accounts whose email addresses exercise the
 * Tekmatix sync's name guessing (Clients → Sync with Tekmatix → Send all).
 * They use @example.com, so no real person is involved and no email is sent.
 *
 * Usage:
 *   node scripts/seed-sync-test-users.js           # add them (skips ones that exist)
 *   node scripts/seed-sync-test-users.js --remove  # delete them again
 */

require('dotenv').config(); // .env = staging; never .env.prod
const { createClient } = require('@supabase/supabase-js');

const PRODUCTION_PROJECT = 'ycdlqkaymkgpbpgtqubs';
const url = process.env.VITE_SUPABASE_URL;
if (!url || url.includes(PRODUCTION_PROJECT)) {
  console.error('Refusing to run: this script is for staging only.');
  process.exit(1);
}
const supabase = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY);

// email, profile names, and what the review should propose
const PEOPLE = [
  ['williamslayla@example.com', {}, 'Layla Williams (run together)'],
  ['olivia.martin@example.com', {}, 'Olivia Martin'],
  ['chen.mei@example.com', {}, 'Mei Chen (surname first)'],
  ['aman.ari2310@example.com', {}, 'Aman Ari (digits dropped)'],
  ['johnsmith88@example.com', {}, 'John Smith'],
  ['rosho.studio@example.com', {}, 'Rosho ("studio" ignored)'],
  ['k.morgan@example.com', {}, 'last name Morgan only (initial)'],
  ['xqzv1234@example.com', {}, 'no guess'],
  ['dubnitzkyavital@example.com', { first_name: 'Avital' }, 'Avital (profile) + Dubnitzky (email)'],
  ['sam.handpan@example.com', { first_name: 'Samuel', last_name: 'Lee' }, 'Samuel Lee (profile wins)'],
];

async function allUsers() {
  const users = [];
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 1000) return users;
  }
}

async function add() {
  const existing = new Set((await allUsers()).map(u => u.email));
  for (const [email, names, expect] of PEOPLE) {
    if (existing.has(email)) { console.log(`exists   ${email}`); continue; }
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password: `SyncTest-${Math.random().toString(36).slice(2)}!`,
      email_confirm: true,
      user_metadata: names,
    });
    if (error) { console.error(`failed   ${email}: ${error.message}`); continue; }
    const { error: profileError } = await supabase.from('profiles').upsert(
      { user_id: data.user.id, role: 'student', ...names }, { onConflict: 'user_id' });
    if (profileError) console.error(`profile  ${email}: ${profileError.message}`);
    console.log(`added    ${email.padEnd(30)} → expect ${expect}`);
  }
}

async function remove() {
  const emails = new Set(PEOPLE.map(([email]) => email));
  for (const user of (await allUsers()).filter(u => emails.has(u.email))) {
    const { error } = await supabase.auth.admin.deleteUser(user.id);
    console.log(error ? `failed   ${user.email}: ${error.message}` : `removed  ${user.email}`);
  }
}

(process.argv.includes('--remove') ? remove() : add()).catch(err => {
  console.error(err.message);
  process.exit(1);
});
