require('dotenv').config();
const { test, expect } = require('@playwright/test');
const { createClient } = require('@supabase/supabase-js');
const { waitForPageReady, waitForAppReady } = require('./page-helper');

const supabaseAdmin = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// Users this worker created and hasn't deleted yet; tests/fixtures.js deletes
// any a test leaves behind, even when it times out.
const liveTestUsers = new Set();
const trackedTestUsers = () => [...liveTestUsers];
// For a user shared by many tests (a worker fixture): the per-test cleanup
// leaves it alone, and whoever shares it deletes it.
const shareTestUser = (userId) => { liveTestUsers.delete(userId); };

const TEST_USER_EMAIL = /^test\.user\.\d{13}\.\d+@example\.com$/;
const PRODUCTION_PROJECT = 'ycdlqkaymkgpbpgtqubs';

async function createTestUser(isAdmin = false) {
  const timestamp = Date.now();
  const random = Math.floor(Math.random() * 10000);
  const email = `test.user.${timestamp}.${random}@example.com`;
  const password = `TestPass${timestamp}!`;

  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      is_admin: isAdmin
    }
  });

  if (error) {
    throw new Error(`Failed to create test user: ${error.message}`);
  }
  liveTestUsers.add(data.user.id);

  // No DB trigger creates this row on signup — only the app's own in-browser
  // signUp() flow does (js/core/auth.js), which admin.createUser() bypasses.
  // Several RLS policies key off profiles.role (e.g. "Student selects their
  // assigned published assignments" on public.assignments), so without this
  // a test user can create data fine via this admin client but then fail to
  // read it back through the app's own (RLS-bound) queries.
  const { error: profileError } = await supabaseAdmin.from('profiles').upsert({
    user_id: data.user.id,
    role: isAdmin ? 'admin' : 'student',
  }, { onConflict: 'user_id' });

  if (profileError) {
    throw new Error(`Failed to create test user profile: ${profileError.message}`);
  }

  return {
    email,
    password,
    user: data.user,
  };
}

async function deleteTestUser(userId) {
  const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
  if (error && !/not.found/i.test(error.message)) {
    console.error(`Failed to delete test user ${userId}:`, error.message);
    return;
  }
  liveTestUsers.delete(userId);
}

// Safety net for killed runs: deletes test users older than `olderThanMinutes`,
// so a run going on elsewhere keeps its own. Never runs against production.
async function sweepTestUsers({ olderThanMinutes = 60 } = {}) {
  if (String(process.env.VITE_SUPABASE_URL).includes(PRODUCTION_PROJECT)) return 0;
  const cutoff = Date.now() - olderThanMinutes * 60000;
  const stale = [];
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    stale.push(...data.users.filter(u => TEST_USER_EMAIL.test(u.email || '') && Date.parse(u.created_at) < cutoff));
    if (data.users.length < 1000) break;
  }
  for (let i = 0; i < stale.length; i += 10) {
    await Promise.all(stale.slice(i, i + 10).map(u => supabaseAdmin.auth.admin.deleteUser(u.id)));
  }
  return stale.length;
}

async function loginAsTestUser(page, testUser) {
  // auth-helper.js
  await waitForPageReady(page);

  // On mobile the account button lives inside the hamburger menu — open it first.
  const mobileMenu = page.locator('#mobileMenuBtn');
  if (await mobileMenu.isVisible()) await mobileMenu.click();

  // Auth Logic...
  const authBtnSelector = await page.locator('#authBtn').isVisible() ? '#authBtn' : '#accountBtn';
  const loginBtn = page.locator(authBtnSelector);

  // If button text implies not logged in, log in
  const btnText = await loginBtn.innerText();
  if (btnText.includes('Sign In') || btnText.includes('Register')) {
    await loginBtn.click();
    await expect(page.locator('#authModal')).toHaveClass(/open/);

    // Step 1: Enter email and click Continue (app checks if email exists via Supabase)
    await page.fill('#authEmail', testUser.email);
    await page.click('#authContinueBtn');

    // Step 2: Wait for password row to appear, then fill and submit
    await page.locator('#authPasswordRow').waitFor({ state: 'visible', timeout: 10000 });
    await page.fill('#authPass', testUser.password);
    await page.click('#authLogin');

    // Verify login success with longer timeout
    await expect(page.locator('#authHint')).toContainText('Signed in', { timeout: 15000 });
    await expect(page.locator('#authModal')).not.toHaveClass(/open/);
    // Post-sign-in work can reset the phrase list or the unsaved-changes snapshot
    await waitForAppReady(page);
  }
}

module.exports = { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin, trackedTestUsers, shareTestUser, sweepTestUsers };
