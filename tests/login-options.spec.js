// @ts-check
// Sign-in options besides a password (js/core/auth.js, plan/login-options.md):
// Continue with Google, and an emailed code for existing accounts.
const { test, expect } = require('./fixtures');
const { createClient } = require('@supabase/supabase-js');
const { createTestUser, deleteTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { gotoStudio, navigateTo } = require('./helpers');
const { waitForAppReady } = require('./utils/page-helper');

async function openSignIn(page) {
  await gotoStudio(page);
  await waitForAppReady(page);
  await page.evaluate(() => document.getElementById('authBtn')?.click());
  await expect(page.locator('#authEmail')).toBeVisible();
}

test('an existing account signs in with a code emailed to it', { tag: '@core' }, async ({ page }) => {
  const user = await createTestUser();
  try {
    // Staging's mailer can't reach test addresses: stand in for the send, then
    // make a real code with the admin API (it's the code the email would carry)
    let sent = null;
    await page.route('**/auth/v1/otp**', async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await openSignIn(page);
    await expect(page.locator('#authGoogleBtn')).toBeVisible();
    await page.locator('#authEmail').fill(user.email);
    await page.click('#authContinueBtn');
    await expect(page.locator('#authPasswordRow')).toBeVisible();
    await expect(page.locator('#authGoogleBtn')).toBeHidden(); // the email step only

    await page.locator('#authEmailCodeBtn').click();
    await expect(page.locator('#authOtpRow')).toBeVisible();
    await expect(page.locator('#authPasswordRow')).toBeHidden();
    expect(sent).toMatchObject({ email: user.email, create_user: false });

    const { data, error } = await supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email: user.email });
    if (error) throw error;
    await page.locator('#authOtp').fill(data.properties.email_otp);
    await page.click('#authVerifyOtp');
    await expect(page.locator('#accountBtn')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#authModal')).not.toHaveClass(/open/);
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('a wrong code says so and stays on the code step', async ({ page }) => {
  const user = await createTestUser();
  try {
    await page.route('**/auth/v1/otp**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await openSignIn(page);
    await page.locator('#authEmail').fill(user.email);
    await page.click('#authContinueBtn');
    await page.locator('#authEmailCodeBtn').click();
    await page.locator('#authOtp').fill('00000000');
    await page.click('#authVerifyOtp');
    await expect(page.locator('#authHint')).toContainText('Error');
    await expect(page.locator('#authOtpRow')).toBeVisible();
  } finally {
    await deleteTestUser(user.user.id);
  }
});

// To the password step for an existing account, with code sends stubbed
async function toPasswordStep(page, user, otpResponse = { status: 200, body: '{}' }) {
  await page.route(/\/auth\/v1\/(otp|recover)/, route =>
    route.fulfill({ status: otpResponse.status, contentType: 'application/json', body: otpResponse.body }));
  await openSignIn(page);
  await page.locator('#authEmail').fill(user.email);
  await page.click('#authContinueBtn');
  await expect(page.locator('#authPasswordRow')).toBeVisible();
}

test('after a code is sent, asking for another waits a minute, even after going back', async ({ page }) => {
  const user = await createTestUser();
  try {
    await toPasswordStep(page, user);
    await page.locator('#authEmailCodeBtn').click();
    const resend = page.locator('#authResendCodeBtn');
    await expect(resend).toBeVisible();
    await expect(resend).toBeDisabled();
    await expect(resend).toHaveText(/^Send a new code \(0:(60|5\d)\)$/);

    await page.click('#authBackBtn');
    await page.locator('#authEmail').fill(user.email);
    await page.click('#authContinueBtn');
    await expect(page.locator('#authEmailCodeBtn')).toBeDisabled();
    await expect(page.locator('#authEmailCodeBtn')).toHaveText(/\(0:5\d\)$/);
    await expect(page.locator('#authForgotPassword')).toBeDisabled();

    // When the time is up the buttons come back
    await page.evaluate(() => {
      const wait = JSON.parse(localStorage.getItem('panafide_code_wait'));
      localStorage.setItem('panafide_code_wait', JSON.stringify({ ...wait, until: Date.now() + 500 }));
    });
    await expect(page.locator('#authEmailCodeBtn')).toBeEnabled({ timeout: 5000 });
    await expect(page.locator('#authEmailCodeBtn')).toHaveText('Email me a code instead');
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('the hourly email limit gets plain words and a countdown, not "Email rate limit exceeded"', async ({ page }) => {
  const user = await createTestUser();
  try {
    await toPasswordStep(page, user, { status: 429,
      body: JSON.stringify({ code: 429, error_code: 'over_email_send_rate_limit', msg: 'Email rate limit exceeded' }) });
    await page.locator('#authEmailCodeBtn').click();
    await expect(page.locator('#authHint')).toHaveText(/^Too many emails have been sent just now/);
    await expect(page.locator('#authEmailCodeBtn')).toBeDisabled();
    await expect(page.locator('#authEmailCodeBtn')).toHaveText(/\((5:00|4:5\d)\)$/);
    await expect(page.locator('#authOtpRow')).toBeHidden();
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('the once-a-minute limit counts down the seconds Supabase gives', async ({ page }) => {
  const user = await createTestUser();
  try {
    await toPasswordStep(page, user, { status: 429, body: JSON.stringify({ code: 429,
      error_code: 'over_email_send_rate_limit', msg: 'For security purposes, you can only request this after 42 seconds.' }) });
    await page.locator('#authForgotPassword').click();
    await expect(page.locator('#authHint')).toHaveText(/^Too many emails have been sent just now/);
    await expect(page.locator('#authForgotPassword')).toHaveText(/^Forgot password\? \(0:(42|41|40)\)$/);
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('Continue with Google goes to Supabase\'s Google sign-in and comes back to this page', { tag: '@core' }, async ({ page }) => {
  let authorize = null;
  await page.route('**/auth/v1/authorize**', async (route) => {
    authorize = new URL(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Google</p>' });
  });
  await openSignIn(page);
  const origin = new URL(page.url()).origin;
  await page.locator('#authGoogleBtn').click();
  await expect.poll(() => authorize?.searchParams.get('provider')).toBe('google');
  expect(authorize.searchParams.get('redirect_to')).toBe(`${origin}/`);
});

test('a cancelled Google sign-in reopens sign-in with the reason', async ({ page }) => {
  await gotoStudio(page);
  // Same URL with a new hash doesn't reload; Google's return is a fresh load
  await page.goto('/#error=access_denied&error_code=access_denied&error_description=The+user+denied+access');
  await page.reload();
  await expect(page.locator('#authModal')).toHaveClass(/open/, { timeout: 15000 });
  await expect(page.locator('#authHint')).toHaveText("Google sign-in didn't finish: The user denied access");
  await expect(page.locator('#authGoogleBtn')).toBeVisible();
});

test('signing in from another page lands in the Studio', async ({ page }) => {
  const user = await createTestUser();
  try {
    await gotoStudio(page);
    await page.goto('/#courses');
    await waitForAppReady(page);
    await expect(page).not.toHaveURL(/#studio/);
    await page.evaluate(() => document.getElementById('authBtn')?.click());
    await page.locator('#authEmail').fill(user.email);
    await page.click('#authContinueBtn');
    await page.locator('#authPass').fill(user.password);
    await page.click('#authLogin');
    await expect(page.locator('#accountBtn')).toBeVisible({ timeout: 15000 });
    await expect(page).toHaveURL(/#studio$/);
    await expect(page.locator('#view-studio')).toBeVisible();
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('coming back from Google (or an email link) lands in the Studio', async ({ page }) => {
  const user = await createTestUser();
  try {
    // A real session, delivered the way Supabase hands it back: in the URL hash
    const anon = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY,
      { auth: { persistSession: false } });
    const { data, error } = await anon.auth.signInWithPassword({ email: user.email, password: user.password });
    if (error) throw error;
    const s = data.session;
    await gotoStudio(page);
    await page.goto('/#courses'); // the last page, which a plain reload would reopen
    await waitForAppReady(page);
    await page.goto(`/#access_token=${s.access_token}&expires_at=${s.expires_at}&expires_in=${s.expires_in}&refresh_token=${s.refresh_token}&token_type=bearer&type=magiclink`);
    await page.reload();
    await expect(page.locator('#accountBtn')).toBeVisible({ timeout: 15000 });
    await expect(page).toHaveURL(/#studio$/);
    await expect(page.locator('#view-studio')).toBeVisible();
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('back from Google after Supabase already cleared the URL still lands in the Studio', async ({ page }) => {
  // Supabase may wipe #access_token before the router starts; the flag the
  // Google button leaves behind is what's left to go on
  const user = await createTestUser();
  try {
    // The app's own load uses the flag up, so keep a note of it being set
    await page.addInitScript(() => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'panafide_sign_in_return') setItem.call(localStorage, 'test_sign_in_return_set', value);
        return setItem.call(this, key, value);
      };
    });
    await page.route('**/auth/v1/authorize**', route =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Google</p>' }));
    await openSignIn(page);
    await page.locator('#authGoogleBtn').click();
    await page.waitForURL('**/authorize**');

    await openSignIn(page); // a fresh load, which uses up the flag
    expect(await page.evaluate(() => localStorage.getItem('test_sign_in_return_set'))).toBe('1');
    await page.locator('#authEmail').fill(user.email);
    await page.click('#authContinueBtn');
    await page.locator('#authPass').fill(user.password);
    await page.click('#authLogin'); // a session, as Google's return would leave
    await expect(page.locator('#accountBtn')).toBeVisible({ timeout: 15000 });
    await navigateTo(page, 'library');
    await waitForAppReady(page);

    await page.evaluate(() => sessionStorage.setItem('panafide_sign_in_return', '1'));
    await page.goto('/');
    await expect(page).toHaveURL(/#studio$/, { timeout: 15000 });
    await expect(page.locator('#view-studio')).toBeVisible();
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('reloading while signed in stays on the page you were on', async ({ page }) => {
  const user = await createTestUser();
  try {
    await openSignIn(page);
    await page.locator('#authEmail').fill(user.email);
    await page.click('#authContinueBtn');
    await page.locator('#authPass').fill(user.password);
    await page.click('#authLogin');
    await expect(page.locator('#accountBtn')).toBeVisible({ timeout: 15000 });
    await navigateTo(page, 'library');
    await waitForAppReady(page);
    await page.goto('/');
    await waitForAppReady(page);
    await expect(page).toHaveURL(/#library$/);
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('the eye shows the password, and it\'s hidden again next time', async ({ page }) => {
  const user = await createTestUser();
  try {
    await openSignIn(page);
    await page.locator('#authEmail').fill(user.email);
    await page.click('#authContinueBtn');
    const pass = page.locator('#authPass');
    const eye = page.locator('#authPasswordRow .auth-eye-btn');
    await pass.fill('secret words');
    await expect(pass).toHaveAttribute('type', 'password');

    await eye.click();
    await expect(pass).toHaveAttribute('type', 'text');
    await expect(pass).toHaveValue('secret words');
    await expect(eye).toHaveAttribute('aria-label', 'Hide password');
    await expect(pass).toBeFocused();

    await eye.click();
    await expect(pass).toHaveAttribute('type', 'password');
    await expect(eye).toHaveAttribute('aria-label', 'Show password');

    await eye.click();
    await page.locator('#closeAuthBtn').click();
    await page.evaluate(() => document.getElementById('authBtn')?.click());
    await expect(pass).toHaveAttribute('type', 'password');
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('a new Google account gets its first and last name from Google', async ({ page }) => {
  // As Google sign-up leaves it: a full name, no first/last fields, no profile yet
  const email = `test.user.${Date.now()}.${Math.floor(Math.random() * 10000)}@example.com`;
  const password = `TestPass${Date.now()}!`;
  const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: 'Ada King Lovelace' },
  });
  if (error) throw error;
  try {
    await openSignIn(page);
    await page.locator('#authEmail').fill(email);
    await page.click('#authContinueBtn');
    await page.locator('#authPass').fill(password);
    await page.click('#authLogin');
    await expect(page.locator('#accountBtn')).toBeVisible({ timeout: 15000 });
    await expect.poll(async () => {
      const { data } = await supabaseAdmin.from('profiles').select('first_name, last_name').eq('user_id', created.user.id).maybeSingle();
      return data;
    }, { timeout: 15000 }).toEqual({ first_name: 'Ada', last_name: 'King Lovelace' });
  } finally {
    await deleteTestUser(created.user.id);
  }
});
