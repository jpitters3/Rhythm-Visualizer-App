import { supabase } from './supabase-client.js';
import { Bus, BUS_EVENT } from './bus.js';
import { currentUser, setCurrentUser, isAdminUser, requireUser } from './state.js';
import { loadCurrentProfile } from './profile.js';
import { Modal } from '../ui/modal.js';
import { open as openAccountSettings } from '../features/account/account-settings.js';
import { trackAppWork } from './app-ready.js';
import { show, hide, qsa, byId, targetEl } from './dom.js';
import { markSignInReturn } from './router.js';
import { passkeysSupported, signInWithPasskey, stopPasskeyAutofill, passkeyAutofillAvailable, passkeyUsedHere } from './passkeys.js';

export async function isAuthed() {
  if (currentUser) return true; // Fast path: trust already-resolved auth state
  if (typeof supabase === 'undefined' || !supabase.auth) return false;
  try {
    const { data } = await supabase.auth.getUser();
    return !!(data?.user);
  } catch (e) {
    console.warn('Auth check failed:', e);
    return false;
  }
}

export function updateAdminUI() {
  const show = isAdminUser(currentUser);

  // Toggle all admin-only elements
  qsa('.admin-only').forEach(el => {
    // Force specific display type for buttons if needed, or just let CSS/default handle it
    el.style.display = show ? "" : "none";
  });

  // if they were calibrating and lost admin (logout), force it off
  if (!show && document.body.classList.contains("calibrating")) {
    document.body.classList.remove("calibrating");
  }
}

// Elements (Globals previously, now local resolution if possible, or assume global ID access)
/** @type {HTMLDialogElement} */
let authModal = /** @type {any} */ (null);
let authPanel = null;
/** @type {HTMLElement} */
let authEmail = /** @type {any} */ (null);
/** @type {HTMLElement} */
let authPass = /** @type {any} */ (null);
/** @type {HTMLElement} */
let authHint = /** @type {any} */ (null);
/** @type {HTMLElement} */
let accountStatus = /** @type {any} */ (null);
/** @type {HTMLElement} */
let accountBtn = /** @type {any} */ (null);
/** @type {HTMLElement} */
let authLogin = /** @type {any} */ (null);
/** @type {HTMLElement} */
let authRegister = /** @type {any} */ (null);
/** @type {HTMLElement} */
let authLogout = /** @type {any} */ (null);
/** @type {HTMLElement} */
let authOtp = /** @type {any} */ (null);
/** @type {HTMLElement} */
let authOtpRow = /** @type {any} */ (null);

/** @type {HTMLElement} */
let accountDropdownMenu = /** @type {any} */ (null);
let authLogoutDropdown = null;
/** @type {HTMLElement} */
let authVerifyOtp = /** @type {any} */ (null);

// Stores the email confirmed at step 1 — not re-read from the DOM to prevent autofill corruption
let confirmedEmail = '';
let otpPurpose = 'recovery'; // what the code in #authOtp is for: 'recovery' | 'email' (sign-in)

// ── Waiting between code emails ─────────────────────────────────────────────
// Supabase allows one email per address per minute, plus a project-wide hourly
// cap. Kept in localStorage so reopening the modal doesn't reset the wait.
const CODE_WAIT_KEY = 'panafide_code_wait';
const CODE_WAIT_SECS = 60;
const CODE_BUTTON_LABELS = {
  authEmailCodeBtn: 'Email me a code instead',
  authResendCodeBtn: 'Send a new code',
  authForgotPassword: 'Forgot password?',
};
/** @type {number | null} */
let codeWaitTimer = null;

function codeWaitLeft(email) {
  try {
    const { email: waitEmail, until } = JSON.parse(localStorage.getItem(CODE_WAIT_KEY)) || {};
    return waitEmail === email ? Math.max(0, Math.ceil((until - Date.now()) / 1000)) : 0;
  } catch { return 0; }
}

/** @param {number} secs */
function formatWait(secs) {
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

function showCodeWait(email) {
  clearInterval(codeWaitTimer);
  const tick = () => {
    const left = codeWaitLeft(email);
    for (const [id, label] of Object.entries(CODE_BUTTON_LABELS)) {
      const btn = byId(id, HTMLButtonElement);
      if (!btn) continue;
      btn.disabled = left > 0;
      btn.textContent = left ? `${label} (${formatWait(left)})` : label;
    }
    if (!left) clearInterval(codeWaitTimer);
  };
  tick();
  codeWaitTimer = setInterval(tick, 1000);
}

function startCodeWait(email, secs = CODE_WAIT_SECS) {
  localStorage.setItem(CODE_WAIT_KEY, JSON.stringify({ email, until: Date.now() + secs * 1000 }));
  showCodeWait(email);
}

// Plain words for a failed send; a rate limit starts the wait instead
/** @param {import("@supabase/auth-js").AuthError} error */
function codeSendErrorText(email, error) {
  if (error.status !== 429) return `Error: ${error.message}`;
  // The per-address limit says how long ("…after 42 seconds"); the hourly cap doesn't
  const secs = Number(error.message.match(/after (\d+) seconds?/)?.[1]) || 5 * 60;
  startCodeWait(email, secs);
  return 'Too many emails have been sent just now. You can ask for another code when the timer runs out.';
}

// Auth modal
export function openAuthModal() {
  if (!authPanel) return;
  authPanel.open();

  if (currentUser) {
    // PRE-FILL if signed in
    hide(document.getElementById('authSocial'));
    hide(document.getElementById('authLegal'));
    hide(document.getElementById('authEmailCodeBtn'));
    hide(document.getElementById('authResendCodeBtn'));
    if (authEmail) authEmail.value = currentUser.email;
    if (authEmail) authEmail.readOnly = false;
    if (authPass) {
      authPass.value = '';
      authPass.placeholder = 'New password';
    }
  } else {
    // Reset to email-first step
    if (authEmail) { authEmail.value = ''; authEmail.readOnly = false; }
    if (authPass) { authPass.value = ''; authPass.placeholder = 'Password'; }
    resetToEmailStep();
    setTimeout(() => authEmail?.focus(), 0);
  }

  // Refresh user state in background to catch email updates/verifications
  (async () => {
    if (!supabase) return;
    const { data } = await supabase.auth.getUser();
    if (data?.user) {
      const oldEmail = currentUser?.email;
      setCurrentUser(data.user);

      if (oldEmail !== data.user.email) {
        updateAccountUI();
        updateAdminUI();
      }
    }
  })();
}

export function closeAuthModal() {
  authPanel?.close();
}

// Dropdown
// Dropdown

export function updateAccountUI() {
  if (!accountStatus) return;
  if (currentUser) {
    const isAdmin = isAdminUser(currentUser);

    if (accountStatus) accountStatus.textContent = ''; // Clear "Not signed in"
    // Set button text to first letter of email
    if (accountBtn) accountBtn.textContent = currentUser.email?.charAt(0).toUpperCase() || '?';
    const accountMenuEmail = document.getElementById('accountMenuEmail');
    if (accountMenuEmail) accountMenuEmail.textContent = currentUser.email;

    // Signed In Mode
    if (authLogout) authLogout.style.display = 'none';

    // Auth Modal buttons
    if (authLogin) authLogin.style.display = 'none';
    if (authRegister) authRegister.style.display = 'none';

    // Hide ToS checkbox when logged in
    const tosRow = document.getElementById('authTosRow');
    if (tosRow) tosRow.style.display = 'none';

    // Dropdown Links
    const profileBtn = document.getElementById('openProfileBtn');
    if (profileBtn) profileBtn.style.display = '';

    const myScalesBtn = document.getElementById('myScalesBtn');
    if (myScalesBtn) myScalesBtn.style.display = '';

    const coachModeBtn = document.getElementById('coachModeBtn');
    if (coachModeBtn && isAdmin) coachModeBtn.style.display = ''; // WIP: admin-only until ready, then Panafide+

    const freeRecordBtn = document.getElementById('freeRecordBtn');
    if (freeRecordBtn && isAdmin) freeRecordBtn.style.display = 'block';

    const signOutBtn = document.getElementById('signOutBtn') || document.getElementById('authLogoutDropdown');
    if (signOutBtn) signOutBtn.style.display = '';

    const authBtnLink = document.getElementById('authBtn');
    if (authBtnLink) authBtnLink.style.display = 'none';
    const navAccountWrapper = document.getElementById('navAccountWrapper');
    if (navAccountWrapper) navAccountWrapper.style.display = '';

    // Default state: Hidden password update
    const upPass = document.getElementById('authUpdatePassword');
    if (upPass) upPass.style.display = 'none';
    const upEmail = document.getElementById('authUpdateEmail');
    if (upEmail) upEmail.style.display = 'none';
    const forgot = document.getElementById('authForgotPassword');
    if (forgot) forgot.style.display = 'none';

    // Ensure "Account Settings" is visible when logged in
    const accSetBtn = document.getElementById('openAccountAuthBtn');
    if (accSetBtn) accSetBtn.style.display = '';


    const pr = document.getElementById('authPasswordRow');
    if (pr) pr.style.display = 'none';
    const pcr = document.getElementById('authPasswordConfirmRow');
    if (pcr) pcr.style.display = 'none';
    const cpr = document.getElementById('authCurrentPassRow');
    if (cpr) cpr.style.display = 'none';
    const tpb = document.getElementById('authTogglePasswordBtn');
    if (tpb) tpb.style.display = '';

    if (authOtpRow) authOtpRow.style.display = 'none';
    if (authVerifyOtp) authVerifyOtp.style.display = 'none';

    // Update hint only if it's the default or signed-out message
    const hint = document.getElementById('authHint');
    if (hint && (hint.textContent.includes('Tip:') || hint.textContent === 'Signed out.' || hint.textContent === 'Not signed in')) {
      hint.textContent = `Signed in as ${currentUser.email} `;
    }

  } else {
    // Signed Out

    accountStatus.textContent = '';
    // Reset button text
    if (accountBtn) accountBtn.textContent = 'Sign In / Register';

    // Close dropdown if open
    if (accountDropdownMenu) accountDropdownMenu.classList.remove('show');

    // Signed Out Mode
    const profileBtn = document.getElementById('openProfileBtn');
    if (profileBtn) profileBtn.style.display = 'none';

    const myScalesBtn = document.getElementById('myScalesBtn');
    if (myScalesBtn) myScalesBtn.style.display = 'none';

    const coachModeBtn = document.getElementById('coachModeBtn');
    if (coachModeBtn) coachModeBtn.style.display = 'none';

    const signOutBtn = document.getElementById('signOutBtn') || document.getElementById('authLogoutDropdown');
    if (signOutBtn) signOutBtn.style.display = 'none';

    // Hide Account Settings when logged out (redundant with Sign In)
    const accSetBtn = document.getElementById('openAccountAuthBtn');
    if (accSetBtn) accSetBtn.style.display = 'none';

    // Hide Courses/Practice/etc on mobile potentially? 
    // User requested "should not be showing Edit Profile, Account Settings, Courses, Practice Plans" on mobile.
    // Simplifying logic: we just rely on hiding items.
    const coursesBtn = document.getElementById('toggleSidebarBtn');
    // if (coursesBtn) coursesBtn.style.display = 'none'; // Maybe not hide everywhere if user wants to see free courses? 
    // User said "On mobile... we should not be showing". 
    // Let's assume hiding them when logged out is cleaner for now.

    const authBtnLink = document.getElementById('authBtn');
    if (authBtnLink) authBtnLink.style.display = 'block';
    const navAccountWrapper = document.getElementById('navAccountWrapper');
    if (navAccountWrapper) navAccountWrapper.style.display = 'none';

    if (authLogout) authLogout.style.display = 'none';
    // Reset auth modal to email step — the step helpers control form rows
    if (authLogin) authLogin.style.display = 'none';
    if (authRegister) authRegister.style.display = 'none';

    const upPass = document.getElementById('authUpdatePassword');
    if (upPass) upPass.style.display = 'none';
    const upEmail = document.getElementById('authUpdateEmail');
    if (upEmail) upEmail.style.display = 'none';

    if (authOtpRow) authOtpRow.style.display = 'none';
    if (authVerifyOtp) authVerifyOtp.style.display = 'none';

    // Reset inputs
    if (authPass) authPass.placeholder = 'Password';
  }
}

async function logout() {
  await supabase.auth.signOut();
  Bus.emit(BUS_EVENT.AUTH_LOGOUT);
  window.location.reload();
}

let authInitDone = false;

export async function initAuthSession() {
  if (authInitDone) return;
  authInitDone = true;

  if (!supabase) return;

  // 1. Fast path: read session from localStorage (no network round-trip).
  //    If the JWT is expired, getSession() uses the refresh token automatically.
  const { data: sessionData } = await supabase.auth.getSession();
  setCurrentUser(sessionData?.session?.user ?? null);
  await loadCurrentProfile();
  updateAccountUI();
  updateAdminUI();

  if (currentUser) {
    Bus.emit(BUS_EVENT.AUTH_LOGIN, { user: currentUser });
  }

  // 2. Background: validate token server-side without blocking init.
  //    onAuthStateChange will fire and correct state if the token is revoked.
  supabase.auth.getUser().then(({ data }) => {
    if (!data?.user && currentUser) {
      setCurrentUser(null);
      updateAccountUI();
      updateAdminUI();
      logout();
    }
  });

  // 2. Subscribe for future changes
  supabase.auth.onAuthStateChange(async (event, session) => {
    // Ensure accurate global state
    const prevUser = currentUser;
    setCurrentUser(session?.user ?? null);
    updateAccountUI();
    updateAdminUI();

    if (currentUser && !prevUser) {
      Bus.emit(BUS_EVENT.AUTH_LOGIN, { user: currentUser });
    } else if (!currentUser && prevUser) {
      logout();
    }

    // IMPORTANT: never await Supabase calls inside this callback directly to avoid blocking.
    // Tracked from now, not from the timeout, so the app isn't "ready" in between
    trackAppWork(new Promise(resolve => setTimeout(() => {
      try {
        // Emit events instead of dynamic imports
        Bus.emit(BUS_EVENT.PATTERN_REFRESH_NEEDED);
        Bus.emit(BUS_EVENT.PROFILE_LOAD_NEEDED);
      } catch (e) {
        console.warn('Post-auth refresh failed:', e);
      }
      resolve();
    }, 500)));
  });
}

export async function initAuth() {
  // Elements
  authModal = document.getElementById('authModal');
  authPanel = new Modal(authModal, {
    onClose: () => {
      stopPasskeyAutofill();
      authModal.querySelectorAll('.auth-eye-btn').forEach(btn => setPasswordShown(btn, false));
      ['authPass', 'authPassConfirm', 'authCurrentPass'].forEach(id => {
        const el = byId(id, HTMLInputElement);
        if (el) el.value = '';
      });
    }
  });
  authEmail = document.getElementById('authEmail');
  authPass = document.getElementById('authPass');
  authHint = document.getElementById('authHint');
  accountStatus = document.getElementById('accountStatus');
  accountBtn = document.getElementById('accountBtn');
  authLogin = document.getElementById('authLogin');
  authRegister = document.getElementById('authRegister');
  authLogout = document.getElementById('authLogout');
  authOtp = document.getElementById('authOtp');

  accountDropdownMenu = document.getElementById('accountDropdownMenu');
  authLogoutDropdown = document.getElementById('authLogoutDropdown');

  const authCancel = document.getElementById('authCancel');
  const closeAuthBtn = document.getElementById('closeAuthBtn');
  const authUpdatePasswordBtn = document.getElementById('authUpdatePassword');
  const authPassConfirm = byId('authPassConfirm', HTMLInputElement);
  const openAccountAuthBtn = document.getElementById('openAccountAuthBtn');
  const authForgotPassword = byId('authForgotPassword', HTMLButtonElement);
  const authTogglePasswordBtn = document.getElementById('authTogglePasswordBtn');
  const authUpdateEmailBtn = document.getElementById('authUpdateEmail');
  const authCurrentPass = byId('authCurrentPass', HTMLInputElement);
  authOtpRow = document.getElementById('authOtpRow');
  authVerifyOtp = document.getElementById('authVerifyOtp');
  const authContinueBtn = byId('authContinueBtn', HTMLButtonElement);
  const authBackBtn = document.getElementById('authBackBtn');
  const authEmailCodeBtn = document.getElementById('authEmailCodeBtn');

  // Read before the router replaces the hash: a cancelled or failed Google
  // sign-in comes back as #error=…&error_description=…
  const oauthError = new URLSearchParams(location.hash.slice(1)).get('error_description');

  Bus.on(BUS_EVENT.OPEN_AUTH_MODAL, openAuthModal);

  // ── Show password (eye in each password field) ─────────────────────────────
  authModal.querySelectorAll('.auth-eye-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      setPasswordShown(btn, btn.getAttribute('aria-pressed') !== 'true');
      btn.parentElement?.querySelector('input')?.focus();
    });
  });

  // ── Sign in with a passkey (no email needed: the device knows the account) ──
  const passkeyHelp = document.getElementById('authPasskeyHelp');
  const askForPasskey = async () => {
    hide(passkeyHelp);
    authHint.textContent = 'Follow the prompt on your device…';
    const result = await signInWithPasskey();
    if (result.user) finishPasskeySignIn(result.user);
    else authHint.textContent = result.error || '';
  };
  // A device that has never used a passkey most likely has none: explain how to add one
  document.getElementById('authPasskeyBtn')?.addEventListener('click', () => {
    if (passkeyUsedHere()) askForPasskey();
    else show(passkeyHelp);
  });
  document.getElementById('authPasskeyAnywayBtn')?.addEventListener('click', askForPasskey);
  document.getElementById('authPasskeyHelpClose')?.addEventListener('click', () => hide(passkeyHelp));

  // ── Continue with Google ─────────────────────────────────────────────────
  // Back to this page; js/core/router.js lets Supabase read the #access_token
  document.getElementById('authGoogleBtn')?.addEventListener('click', async () => {
    authHint.textContent = 'Opening Google…';
    markSignInReturn();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: location.origin + location.pathname },
    });
    if (error) authHint.textContent = error.message;
  });

  // ── Email me a code (existing accounts) ──────────────────────────────────
  async function sendSignInCode() {
    const email = confirmedEmail || authEmail.value.trim();
    if (codeWaitLeft(email)) return;
    authHint.textContent = 'Sending a sign-in code…';
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (error) { authHint.textContent = codeSendErrorText(email, error); return; }
    startCodeWait(email);
    otpPurpose = 'email';
    authHint.textContent = 'Code sent! Check your email and enter it below.';
    hide(authEmailCodeBtn);
    show(document.getElementById('authResendCodeBtn'));
    byId('authForgotPassword', HTMLButtonElement).style.display = 'none';
    byId('authPasswordRow').style.display = 'none';
    authLogin.style.display = 'none';
    authOtpRow.style.display = '';
    authVerifyOtp.style.display = '';
    authOtp.value = '';
    authOtp.focus();
  }
  authEmailCodeBtn?.addEventListener('click', sendSignInCode);
  document.getElementById('authResendCodeBtn')?.addEventListener('click', () =>
    (otpPurpose === 'email' ? sendSignInCode : sendResetCode)());

  // Account button behaviour
  accountBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (currentUser) {
      accountDropdownMenu?.classList.toggle('show');
    } else {
      openAuthModal();
    }
  });

  document.getElementById('authBtn')?.addEventListener('click', () => {
    accountDropdownMenu?.classList.remove('show');
    openAuthModal();
  });

  accountDropdownMenu?.addEventListener('click', (e) => {
    if (targetEl(e).tagName === 'BUTTON' || targetEl(e).closest('button')) {
      accountDropdownMenu.classList.remove('show');
    }
  });

  openAccountAuthBtn?.addEventListener('click', () => {
    accountDropdownMenu?.classList.remove('show');
    if (currentUser) {
      openAccountSettings();
    } else {
      openAuthModal();
    }
  });

  authCancel?.addEventListener('click', closeAuthModal);
  closeAuthBtn?.addEventListener('click', closeAuthModal);

  window.addEventListener('click', (e) => {
    if (accountBtn && accountDropdownMenu && !accountBtn.contains(e.target) && !accountDropdownMenu.contains(e.target)) {
      accountDropdownMenu.classList.remove('show');
    }
  });

  authLogoutDropdown?.addEventListener('click', async () => { logout(); });

  // Every button inside #authForm is explicitly type="button" (see
  // index.html), so a click never submits it — this is just a safety net
  // for the Enter key, which can still trigger a native 'submit' event
  // (e.g. a step with only one visible field). The existing Enter-key
  // handler below (keydown → authContinueBtn.click()) is what actually
  // drives step advancement; this only stops the browser from attempting a
  // real page navigation.
  document.getElementById('authForm')?.addEventListener('submit', (e) => e.preventDefault());

  // ── STEP 1: Continue (email check) ──────────────────────────────────────
  authContinueBtn?.addEventListener('click', async () => {
    const email = authEmail.value.trim();
    if (!email || !email.includes('@')) {
      authHint.textContent = 'Please enter a valid email address.';
      authEmail.focus();
      return;
    }

    authHint.textContent = 'Checking…';
    authContinueBtn.disabled = true;

    try {
      const { data, error } = await supabase.functions.invoke('check-email-exists', {
        body: { email }
      });

      if (error) throw error;

      if (data?.exists) {
        confirmedEmail = email;
        showLoginStep(email);
      } else {
        confirmedEmail = email;
        showSignupStep(email);
      }
    } catch (err) {
      console.warn('Email check failed:', err);
      // Edge Function unreachable (offline, CORS, ServiceWorker) — fall through
      // to the login step. Wrong-password error will surface if they're new.
      confirmedEmail = email;
      showLoginStep(email);
    } finally {
      authContinueBtn.disabled = false;
      authContinueBtn.textContent = 'Continue';
    }
  });

  // Allow pressing Enter on email to continue
  authEmail?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !currentUser) authContinueBtn?.click();
  });

  // ── Back button ──────────────────────────────────────────────────────────
  authBackBtn?.addEventListener('click', () => {
    resetToEmailStep();
  });

  // ── STEP 2a: Login ───────────────────────────────────────────────────────
  authLogin?.addEventListener('click', async () => {
    const email = confirmedEmail || authEmail.value.trim();
    const password = authPass.value;
    authHint.textContent = 'Signing in…';
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) { authHint.textContent = error.message; return; }
    setCurrentUser(data.user);
    authHint.textContent = 'Signed in!';
    updateAccountUI();
    updateAdminUI();
    closeAuthModal();
    // No AUTH_LOGIN / PATTERN_REFRESH_NEEDED here: signInWithPassword() already
    // ran the onAuthStateChange listener in initAuthSession(), which emits both.
    // Emitting again made every sign-in reaction (and its Supabase calls) run twice.
  });

  // Allow Enter on password to log in
  authPass?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') authLogin?.click();
  });

  // ── STEP 2b: Register ────────────────────────────────────────────────────
  authRegister?.addEventListener('click', async () => {
    const tosCheckbox = byId('authTosCheckbox', HTMLInputElement);
    if (!tosCheckbox?.checked) {
      authHint.textContent = 'Please agree to the Terms of Service and Privacy Policy to create an account.';
      tosCheckbox?.focus();
      return;
    }
    const firstName = byId('authFirstName', HTMLInputElement)?.value.trim();
    if (!firstName) {
      authHint.textContent = 'Please enter your first name.';
      document.getElementById('authFirstName')?.focus();
      return;
    }
    const lastName = byId('authLastName', HTMLInputElement)?.value.trim() || null;
    const email = confirmedEmail || authEmail.value.trim();
    const password = authPass.value;
    const confirm = authPassConfirm?.value;
    if (password !== confirm) {
      authHint.textContent = 'Passwords do not match.';
      authPassConfirm?.focus();
      return;
    }
    authHint.textContent = 'Creating account…';
    // Names go in user metadata: there's no session until the email is
    // confirmed, so a direct profiles write here is rejected by RLS.
    // createDefaultProfile() copies them over on first login.
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { first_name: firstName, last_name: lastName } },
    });
    if (error) { authHint.textContent = error.message; return; }

    authHint.textContent = 'Account created! Please check your email to confirm, then log in.';
    authPass.value = '';
    if (authPassConfirm) authPassConfirm.value = '';
    byId('authFirstName', HTMLInputElement).value = '';
    if (document.getElementById('authLastName')) byId('authLastName', HTMLInputElement).value = '';
  });

  // ── Forgot password ──────────────────────────────────────────────────────
  async function sendResetCode() {
    const email = confirmedEmail || authEmail.value.trim();
    if (!email) {
      authHint.textContent = 'Please enter your email above first.';
      authEmail.focus();
      return;
    }
    if (codeWaitLeft(email)) return;
    authHint.textContent = 'Sending reset code…';
    otpPurpose = 'recovery';
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) {
      authHint.textContent = codeSendErrorText(email, error);
    } else {
      startCodeWait(email);
      authHint.textContent = 'Reset code sent! Check your email and enter it below.';
      authForgotPassword.style.display = 'none';
      hide(authEmailCodeBtn);
      show(document.getElementById('authResendCodeBtn'));
      authLogin.style.display = 'none';
      authRegister.style.display = 'none';
      byId('authPasswordRow').style.display = 'none';
      authOtpRow.style.display = '';
      authVerifyOtp.style.display = '';
      authOtp.focus();
    }
  }
  authForgotPassword?.addEventListener('click', sendResetCode);

  // ── Verify OTP ───────────────────────────────────────────────────────────
  authVerifyOtp?.addEventListener('click', async () => {
    const email = confirmedEmail || authEmail.value.trim();
    const token = authOtp.value.trim();
    if (!token || token.length < 6 || token.length > 8) {
      authHint.textContent = 'Please enter the verification code correctly.';
      authOtp.focus();
      return;
    }
    authHint.textContent = 'Verifying code…';
    if (otpPurpose === 'email') {
      const { data, error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
      if (error) { authHint.textContent = `Error: ${error.message}`; return; }
      setCurrentUser(data.user);
      updateAccountUI();
      updateAdminUI();
      closeAuthModal(); // onAuthStateChange emits AUTH_LOGIN, as for a password sign-in
      return;
    }
    const { error } = await supabase.auth.verifyOtp({ email, token, type: 'recovery' });
    if (error) {
      authHint.textContent = `Error: ${error.message}`;
    } else {
      authHint.textContent = 'Code verified! Please enter your new password.';
      authOtpRow.style.display = 'none';
      authVerifyOtp.style.display = 'none';
      byId('authPasswordRow').style.display = '';
      byId('authPasswordConfirmRow').style.display = '';
      byId('authUpdatePassword', HTMLButtonElement).style.display = '';
      authPass.value = '';
      authPassConfirm.value = '';
      authPass.focus();
    }
  });

  // ── Change password (logged-in) ──────────────────────────────────────────
  authTogglePasswordBtn?.addEventListener('click', () => {
    byId('authUpdatePassword', HTMLButtonElement).style.display = '';
    byId('authPasswordConfirmRow').style.display = '';
    byId('authPasswordRow').style.display = '';
    authTogglePasswordBtn.style.display = 'none';
    byId('authCurrentPassRow').style.display = 'none';
    byId('authUpdateEmail', HTMLButtonElement).style.display = 'none';
    authPass.focus();
  });

  authUpdatePasswordBtn?.addEventListener('click', async () => {
    const newPassword = authPass.value;
    const confirm = authPassConfirm.value;
    if (!newPassword) { authHint.textContent = 'Please enter a new password.'; authPass.focus(); return; }
    if (newPassword !== confirm) { authHint.textContent = 'Passwords do not match.'; authPassConfirm.focus(); return; }
    authHint.textContent = 'Updating password…';
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      authHint.textContent = `Error: ${error.message}`;
    } else {
      authHint.textContent = 'Password updated successfully!';
      authPass.value = '';
      authPassConfirm.value = '';
      setTimeout(() => closeAuthModal(), 1500);
    }
  });

  // ── Email change (logged-in) ─────────────────────────────────────────────
  authEmail?.addEventListener('input', () => {
    if (!currentUser) return;
    const val = authEmail.value.trim();
    if (val !== currentUser.email) {
      byId('authCurrentPassRow').style.display = '';
      byId('authUpdateEmail', HTMLButtonElement).style.display = '';
      byId('authPasswordRow').style.display = 'none';
      byId('authPasswordConfirmRow').style.display = 'none';
      byId('authUpdatePassword', HTMLButtonElement).style.display = 'none';
      byId('authTogglePasswordBtn', HTMLButtonElement).style.display = 'none';
    } else {
      byId('authCurrentPassRow').style.display = 'none';
      byId('authUpdateEmail', HTMLButtonElement).style.display = 'none';
      byId('authTogglePasswordBtn', HTMLButtonElement).style.display = '';
    }
  });

  authUpdateEmailBtn?.addEventListener('click', async () => {
    const newEmail = authEmail.value.trim();
    const password = authCurrentPass.value;
    if (!password) { authHint.textContent = 'Please enter your current password.'; authCurrentPass.focus(); return; }
    authHint.textContent = 'Verifying…';
    const { error: loginErr } = await supabase.auth.signInWithPassword({ email: requireUser().email, password });
    if (loginErr) { authHint.textContent = 'Incorrect password.'; return; }
    authHint.textContent = 'Updating email…';
    const { error } = await supabase.auth.updateUser({ email: newEmail }, { emailRedirectTo: window.location.href });
    if (error) {
      authHint.textContent = `Error: ${error.message}`;
    } else {
      authHint.textContent = 'Please check BOTH your old and new email inboxes to complete the change.';
      authCurrentPass.value = '';
    }
  });

  authLogout?.addEventListener('click', async () => { logout(); });

  authOtp?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') authVerifyOtp?.click();
  });

  await initAuthSession();

  if (oauthError && !currentUser) {
    openAuthModal();
    authHint.textContent = `Google sign-in didn't finish: ${oauthError}`;
  }
}

/**
 * @param {Element} btn
 * @param {boolean} shown
 */
function setPasswordShown(btn, shown) {
  const input = btn.parentElement?.querySelector('input');
  if (input) input.type = shown ? 'text' : 'password';
  btn.setAttribute('aria-pressed', String(shown));
  btn.setAttribute('aria-label', shown ? 'Hide password' : 'Show password');
}

// ── Passkeys ─────────────────────────────────────────────────────────────────

function finishPasskeySignIn(user) {
  setCurrentUser(user);
  updateAccountUI();
  updateAdminUI();
  closeAuthModal(); // onAuthStateChange emits AUTH_LOGIN, as for a password sign-in
}

// Offers this device's passkeys in the email field's suggestions while the
// email step is open; stopped by Continue, the passkey button or closing
async function offerPasskeyAutofill() {
  if (!(await passkeyAutofillAvailable())) return;
  for (;;) {
    if (confirmedEmail || !authModal.classList.contains('open')) return; // left the email step meanwhile
    const result = await signInWithPasskey({ autofill: true });
    if (result.user) { finishPasskeySignIn(result.user); return; }
    // A quiet offer: its failures mustn't replace what the modal is saying
    if (result.error) { console.warn('[passkeys] autofill offer stopped:', result.error); return; }
    if (!result.expired) return;
  }
}

// ── Email-first step helpers ─────────────────────────────────────────────────

function resetToEmailStep() {
  confirmedEmail = '';
  const authContinueBtn = document.getElementById('authContinueBtn');
  const authBackBtn = document.getElementById('authBackBtn');
  const authForgotPassword = document.getElementById('authForgotPassword');
  const authModalTitle = document.getElementById('authModalTitle');
  const authModalSubtitle = document.getElementById('authModalSubtitle');

  authModalTitle && (authModalTitle.textContent = 'Log in or sign up');
  authModalSubtitle && (authModalSubtitle.textContent = '');
  authHint.textContent = '';
  show(document.getElementById('authSocial'));
  byId('authPasskeyBtn', HTMLButtonElement).hidden = !passkeysSupported;
  hide(document.getElementById('authPasskeyHelp'));
  offerPasskeyAutofill();
  show(document.getElementById('authLegal'));
  hide(document.getElementById('authEmailCodeBtn'));
  hide(document.getElementById('authResendCodeBtn'));
  clearInterval(codeWaitTimer);
  authOtpRow.style.display = 'none';
  authVerifyOtp.style.display = 'none';
  otpPurpose = 'recovery';

  // Show email row, hide rest
  const emailEl = byId('authEmail', HTMLInputElement);
  if (emailEl) { emailEl.readOnly = false; emailEl.style.opacity = ''; }
  byId('authEmailRow').style.display = '';
  byId('authPasswordRow').style.display = 'none';
  byId('authPasswordConfirmRow').style.display = 'none';
  byId('authFirstNameRow').style.display = 'none';
  byId('authLastNameRow').style.display = 'none';
  byId('authTosRow').style.display = 'none';
  if (authForgotPassword) authForgotPassword.style.display = 'none';
  if (authBackBtn) authBackBtn.style.display = 'none';

  // Buttons
  if (authContinueBtn) { authContinueBtn.style.display = ''; authContinueBtn.classList.add('active'); }
  if (authLogin) authLogin.style.display = 'none';
  if (authRegister) authRegister.style.display = 'none';

  authEmail?.focus();
}

function showLoginStep(email) {
  stopPasskeyAutofill();
  const authContinueBtn = document.getElementById('authContinueBtn');
  const authBackBtn = document.getElementById('authBackBtn');
  const authForgotPassword = document.getElementById('authForgotPassword');
  const authModalTitle = document.getElementById('authModalTitle');
  const authModalSubtitle = document.getElementById('authModalSubtitle');

  authModalTitle && (authModalTitle.textContent = 'Welcome back!');
  authModalSubtitle && (authModalSubtitle.textContent = email);
  authHint.textContent = '';
  hide(document.getElementById('authSocial'));
  show(document.getElementById('authEmailCodeBtn'));
  showCodeWait(email);

  // Lock email field
  if (authEmail) authEmail.readOnly = true;

  byId('authEmailRow').style.display = 'none';
  byId('authPasswordRow').style.display = '';
  byId('authPasswordConfirmRow').style.display = 'none';
  byId('authTosRow').style.display = 'none';
  if (authForgotPassword) authForgotPassword.style.display = '';
  if (authBackBtn) authBackBtn.style.display = '';

  // Buttons
  if (authContinueBtn) authContinueBtn.style.display = 'none';
  if (authLogin) { authLogin.style.display = ''; authLogin.classList.add('active'); }
  if (authRegister) authRegister.style.display = 'none';

  authPass?.focus();
}

function showSignupStep(email) {
  stopPasskeyAutofill();
  const authContinueBtn = document.getElementById('authContinueBtn');
  const authBackBtn = document.getElementById('authBackBtn');
  const authForgotPassword = document.getElementById('authForgotPassword');
  const authModalTitle = document.getElementById('authModalTitle');
  const authModalSubtitle = document.getElementById('authModalSubtitle');
  const tosRow = document.getElementById('authTosRow');
  const tosCheckbox = byId('authTosCheckbox', HTMLInputElement);

  authModalTitle && (authModalTitle.textContent = 'Create an account');
  authModalSubtitle && (authModalSubtitle.textContent = email);
  authHint.textContent = '';
  hide(document.getElementById('authSocial'));
  hide(document.getElementById('authLegal')); // signup has its own Terms checkbox
  hide(document.getElementById('authEmailCodeBtn'));
  hide(document.getElementById('authResendCodeBtn'));

  // Lock email field
  if (authEmail) authEmail.readOnly = true;

  byId('authEmailRow').style.display = 'none';
  byId('authPasswordRow').style.display = '';
  byId('authPasswordConfirmRow').style.display = '';
  byId('authFirstNameRow').style.display = '';
  byId('authLastNameRow').style.display = '';
  if (tosRow) { tosRow.style.display = 'flex'; }
  if (tosCheckbox) tosCheckbox.checked = false;
  if (authForgotPassword) authForgotPassword.style.display = 'none';
  if (authBackBtn) authBackBtn.style.display = '';

  // Buttons
  if (authContinueBtn) authContinueBtn.style.display = 'none';
  if (authLogin) authLogin.style.display = 'none';
  if (authRegister) { authRegister.style.display = ''; authRegister.classList.add('active'); }

  authPass?.focus();
}

