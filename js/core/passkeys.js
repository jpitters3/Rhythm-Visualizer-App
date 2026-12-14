/**
 * js/core/passkeys.js
 * Passkeys (Face ID, fingerprint, device PIN) through Supabase Auth: signing in
 * (js/core/auth.js) and the Passkeys section of account settings.
 */
import { supabase } from './supabase-client.js';
import { escapeHtml } from './utils.js';
import { confirmCustom } from '../ui/alert.js';

export const passkeysSupported = typeof window.PublicKeyCredential === 'function';

// The person closed the device prompt, or the app stopped it: nothing to report
export function isPasskeyCancel(error) {
  const cause = error?.cause?.name;
  return error?.code === 'ERROR_CEREMONY_ABORTED' || cause === 'NotAllowedError' || cause === 'AbortError';
}

function passkeyErrorText(error) {
  if (error?.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') return 'This device already has a passkey for your account.';
  return `The passkey didn't work: ${error?.message || 'unknown error'}`;
}

// ── Signing in ────────────────────────────────────────────────────────────────

/** @type {AbortController | null} */
let autofillController = null;

/**
 * Asks the device for a passkey. `autofill` offers passkeys in the email
 * field's suggestions instead of opening a prompt, and waits until one is picked.
 * Resolves { user } on success, { cancelled: true }, or { error: message }.
 */
export async function signInWithPasskey({ autofill = false } = {}) {
  stopPasskeyAutofill(); // the browser allows one passkey request at a time
  const controller = new AbortController();
  if (autofill) autofillController = controller;
  let data, error;
  try {
    ({ data, error } = await supabase.auth.signInWithPasskey({
      options: { signal: controller.signal, ...(autofill && { mediation: 'conditional' }) },
    }));
  } catch (err) {
    error = err; // never leave "Follow the prompt…" up with nothing happening
  }
  if (autofillController === controller) autofillController = null;
  if (error) {
    if (isPasskeyCancel(error)) return { cancelled: true };
    // An autofill offer outlives its 5-minute challenge; offer again
    if (autofill && error.code === 'webauthn_challenge_expired') return { expired: true };
    return { error: passkeyErrorText(error) };
  }
  markPasskeyUsed();
  return { user: data?.user };
}

export function stopPasskeyAutofill() {
  autofillController?.abort();
  autofillController = null;
}

// Each autofill offer costs a server challenge (rate-limited per IP), so only
// devices that have used a passkey get one; the button works everywhere
const PASSKEY_USED_KEY = 'panafide_passkey_used';

function markPasskeyUsed() {
  localStorage.setItem(PASSKEY_USED_KEY, '1');
}

// Browsers can't say whether a passkey exists; this device having used one is the best hint
export function passkeyUsedHere() {
  return localStorage.getItem(PASSKEY_USED_KEY) === '1';
}

export async function passkeyAutofillAvailable() {
  return passkeysSupported && passkeyUsedHere()
    && !!(await window.PublicKeyCredential.isConditionalMediationAvailable?.());
}

// ── Account settings ──────────────────────────────────────────────────────────

/** @param {string | number | Date} iso */
function formatDate(iso) {
  return iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
}

/** Fills the Passkeys section; removes the section where passkeys aren't supported */
export function renderPasskeySection(container) {
  if (!passkeysSupported) {
    container.closest('.acct-section')?.remove();
    return;
  }
  container.innerHTML = `
    <p class="acct-row-hint">Sign in with Face ID, a fingerprint or your device's PIN, no password needed.</p>
    <ul class="acct-passkey-list" id="acctPasskeyList"></ul>
    <button class="acct-pill-btn" id="acctAddPasskeyBtn">Add a passkey on this device</button>
    <p class="acct-row-hint acct-passkey-status" id="acctPasskeyStatus" role="status"></p>
  `;
  const list = container.querySelector('#acctPasskeyList');
  const status = container.querySelector('#acctPasskeyStatus');
  const addBtn = container.querySelector('#acctAddPasskeyBtn');

  async function refresh() {
    const { data, error } = await supabase.auth.passkey.list();
    if (error) { status.textContent = `Couldn't load your passkeys: ${error.message}`; return; }
    list.innerHTML = data.map(p => `
      <li class="acct-passkey-item">
        <div>
          <div class="acct-row-label">${escapeHtml(p.friendly_name || 'Passkey')}</div>
          <div class="acct-passkey-meta">Added ${formatDate(p.created_at)}${p.last_used_at ? ` · Last used ${formatDate(p.last_used_at)}` : ''}</div>
        </div>
        <button class="acct-link-btn" data-remove-passkey="${escapeHtml(p.id)}">Remove</button>
      </li>
    `).join('');
  }

  addBtn.addEventListener('click', async () => {
    addBtn.disabled = true;
    status.textContent = 'Follow the prompt on your device…';
    let error;
    try {
      ({ error } = await supabase.auth.registerPasskey());
    } catch (err) {
      error = err;
    }
    addBtn.disabled = false;
    if (error) {
      status.textContent = isPasskeyCancel(error) ? '' : passkeyErrorText(error);
      return;
    }
    markPasskeyUsed();
    status.textContent = 'Passkey added. You can sign in with it next time.';
    await refresh();
  });

  list.addEventListener('click', async (e) => {
    const id = e.target.closest('[data-remove-passkey]')?.dataset.removePasskey;
    if (!id) return;
    const ok = await confirmCustom("You won't be able to sign in with this passkey any more. Your device may still list it until you delete it there too.",
      'Remove this passkey?', 'Remove', 'Cancel');
    if (!ok) return;
    const { error } = await supabase.auth.passkey.delete({ passkeyId: id });
    status.textContent = error ? `Couldn't remove it: ${error.message}` : 'Passkey removed.';
    await refresh();
  });

  refresh();
}
