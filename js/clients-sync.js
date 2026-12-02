// "Sync with Tekmatix" dialog on the Clients page: Panafide accounts missing
// from Tekmatix, contacts not linked to their account, and Tekmatix contacts
// with no Panafide account. Runs through the tekmatix-sync edge function.

import { supabase } from './supabase-client.js';
import { escapeHtml } from './utils.js';
import { proposeName } from './name-guess.js';

let report = null; // the last 'check' result
let loading = false;
let error = '';
let status = '';
let clientsOnly = true;
let busy = false;
let confirmingInvite = false; // inline confirm: a modal <dialog> would cover the app's confirm popup
let review = null; // { verb, people: [{ userId, email, firstName, lastName, source }] } before a send
const chosen = { missing: new Set(), invite: new Set() };

export const syncButtonHtml = () =>
  '<button type="button" class="cl-refresh cl-sync-open">Sync with Tekmatix</button>';

export const syncDialogHtml = () => `
  <dialog class="cl-sync" aria-labelledby="clSyncTitle">
    <div class="cl-reader-head">
      <div>
        <p class="cl-eyebrow">Panafide ⇄ Tekmatix</p>
        <h2 class="cl-reader-title" id="clSyncTitle">Sync with Tekmatix</h2>
      </div>
      <button type="button" class="cl-reader-close" aria-label="Close">✕</button>
    </div>
    <div class="cl-sync-body"></div>
  </dialog>`;

export function wireSync(view) {
  const dialog = view.querySelector('.cl-sync');
  if (!dialog) return;
  view.querySelector('.cl-sync-open')?.addEventListener('click', () => {
    dialog.showModal();
    if (!report && !loading) check(dialog);
    else draw(dialog);
  });
  dialog.querySelector('.cl-reader-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => onClick(dialog, e));
  dialog.addEventListener('change', (e) => onChange(dialog, e));
  dialog.addEventListener('input', onReviewInput);
}

async function call(body) {
  const { data, error: fnError } = await supabase.functions.invoke('tekmatix-sync', { body });
  if (fnError || data?.error) {
    let message = data?.error;
    try { message ??= (await fnError?.context?.json())?.error; } catch { /* not JSON */ }
    throw new Error(message || 'Couldn’t reach Tekmatix. Try again.');
  }
  return data;
}

async function check(dialog) {
  loading = true;
  error = '';
  draw(dialog);
  try {
    report = await call({ action: 'check' });
    const ids = (list, key) => new Set(list.map(x => x[key]));
    const missingIds = ids(report.missing, 'userId');
    const inviteIds = ids(report.tekmatixOnly, 'contactId');
    chosen.missing = new Set([...chosen.missing].filter(id => missingIds.has(id)));
    chosen.invite = new Set([...chosen.invite].filter(id => inviteIds.has(id)));
  } catch (err) {
    error = err.message;
  }
  loading = false;
  draw(dialog);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const shortDate = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';

function person(name, email, extra = '') {
  return `<span class="cl-sync-who"><strong>${escapeHtml(name || email || 'Unnamed')}</strong>
    ${name && email ? `<span class="cl-sync-email">${escapeHtml(email)}</span>` : ''}${extra}</span>`;
}

function section(title, hint, rows, actions, after = '') {
  return `
    <section class="cl-sync-section">
      <div class="cl-sync-section-head">
        <h3>${title}</h3>
        <div class="cl-sync-actions">${actions}</div>
      </div>
      <p class="cl-hint">${hint}</p>
      ${after}
      ${rows.length ? `<ul class="cl-sync-list">${rows.join('')}</ul>` : '<p class="cl-sync-none">Nothing here. ✓</p>'}
    </section>`;
}

// Redraws keep the dialog's and each list's scroll position.
function draw(dialog) {
  const lists = [...dialog.querySelectorAll('.cl-sync-list')].map(l => l.scrollTop);
  const top = dialog.scrollTop;
  drawBody(dialog);
  dialog.querySelectorAll('.cl-sync-list').forEach((l, i) => { l.scrollTop = lists[i] ?? 0; });
  dialog.scrollTop = top;
}

function drawBody(dialog) {
  const body = dialog.querySelector('.cl-sync-body');
  if (!body) return;
  if (!report) {
    body.innerHTML = error
      ? `<p class="cl-error">${escapeHtml(error)}</p><button type="button" class="cl-btn" data-sync="check">Try again</button>`
      : '<p class="cl-empty">Comparing Panafide with Tekmatix…</p>';
    return;
  }

  if (review) {
    drawReview(body);
    return;
  }

  const { missing, unlinked, tekmatixOnly, counts, canWrite, checkedAt } = report;
  const off = (canWrite && !busy) ? '' : 'disabled';
  const idle = busy ? 'disabled' : ''; // opening the review is safe anywhere; its Send is prod-only
  const invitable = tekmatixOnly.filter(c => (!clientsOnly || c.isClient));

  const missingRows = missing.map(u => `
    <li><label class="cl-sync-row">
      <input type="checkbox" data-pick="missing" value="${escapeHtml(u.userId)}" ${chosen.missing.has(u.userId) ? 'checked' : ''} ${idle}>
      ${person(u.name, u.email, u.signedUpAt ? `<span class="cl-sync-email">Joined ${shortDate(u.signedUpAt)}</span>` : '')}
    </label></li>`);
  const unlinkedRows = unlinked.map(u => `<li class="cl-sync-row">${person(u.name, u.email)}</li>`);
  const inviteRows = invitable.map(c => `
    <li><label class="cl-sync-row">
      <input type="checkbox" data-pick="invite" value="${escapeHtml(c.contactId)}" ${chosen.invite.has(c.contactId) ? 'checked' : ''} ${c.email ? off : 'disabled'}>
      ${person(c.name, c.email, c.email ? '' : '<span class="cl-sync-email">No email, can’t invite</span>')}
      ${c.isClient ? '<span class="cl-badge">Client</span>' : ''}
    </label></li>`);

  body.innerHTML = `
    <div class="cl-sync-summary">
      <span>${plural(counts.panafide, 'Panafide account')} · ${plural(counts.tekmatix, 'Tekmatix contact')}${checkedAt ? ` · checked ${new Date(checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}</span>
      <button type="button" class="cl-btn" data-sync="check" ${loading || busy ? 'disabled' : ''}>${loading ? 'Checking…' : '↻ Check again'}</button>
    </div>
    ${canWrite ? '' : '<p class="cl-sync-note">Read-only here. Staging shares your real Tekmatix account, so sending and inviting only work on panafide.com.</p>'}
    <p class="cl-sync-status" role="status">${status}</p>
    ${error ? `<p class="cl-error">${escapeHtml(error)}</p>` : ''}

    ${section(`Missing from Tekmatix <span class="cl-sync-count">${missing.length}</span>`,
      'Panafide accounts with no Tekmatix contact. Sending creates the contact with their Panafide details.',
      missingRows,
      `<button type="button" class="cl-btn" data-sync="push-chosen" ${chosen.missing.size ? idle : 'disabled'}>Send selected (${chosen.missing.size})</button>
       <button type="button" class="cl-btn cl-btn-primary" data-sync="push-all" ${missing.length ? idle : 'disabled'}>Send all</button>`)}

    ${section(`Not linked <span class="cl-sync-count">${unlinked.length}</span>`,
      'Same email on both sides, but the contact doesn’t carry the Panafide User ID yet. Linking fills it in.',
      unlinkedRows,
      `<button type="button" class="cl-btn cl-btn-primary" data-sync="link-all" ${unlinked.length ? idle : 'disabled'}>Link all</button>`)}

    ${section(`In Tekmatix, no Panafide account <span class="cl-sync-count">${tekmatixOnly.length}</span>`,
      'Inviting creates their Panafide account and emails them a link to sign in.',
      inviteRows,
      `<label class="cl-sync-filter"><input type="checkbox" data-sync-filter ${clientsOnly ? 'checked' : ''}> Clients only</label>
       <button type="button" class="cl-btn cl-btn-primary" data-sync="invite" ${chosen.invite.size ? off : 'disabled'}>Invite selected (${chosen.invite.size})</button>`,
      confirmingInvite ? `
        <div class="cl-sync-confirm" role="alert">
          <span>Create Panafide accounts for ${plural(chosen.invite.size, 'contact')} and email each an invite to sign in?</span>
          <button type="button" class="cl-btn" data-sync="invite-cancel">Cancel</button>
          <button type="button" class="cl-btn cl-btn-primary" data-sync="invite-send" ${off}>Send invites</button>
        </div>` : '')}
  `;
}

// --- Review names before sending ---------------------------------------------

const SOURCE_LABELS = {
  profile: 'From profile',
  mixed: 'Profile + email',
  guess: 'Guessed from email',
  tekmatix: 'Already in Tekmatix',
  edited: 'Edited',
  none: 'No guess',
};

// Contacts already in Tekmatix keep the names they have there.
function reviewPerson(row) {
  if (row.tekmatixFirstName || row.tekmatixLastName) {
    return { firstName: row.tekmatixFirstName ?? '', lastName: row.tekmatixLastName ?? '', source: 'tekmatix' };
  }
  return proposeName(row);
}

function openReview(dialog, rows, verb) {
  if (!rows.length) return;
  review = {
    verb,
    people: rows.map(row => ({ userId: row.userId, email: row.email, ...reviewPerson(row) })),
  };
  draw(dialog);
  dialog.querySelector('.cl-sync-review input')?.focus();
}

function drawReview(body) {
  const off = (report.canWrite && !busy) ? '' : 'disabled';
  const guesses = review.people.filter(p => p.source === 'guess' || p.source === 'mixed').length;
  const rows = review.people.map((p, i) => `
    <li class="cl-review-row">
      <div class="cl-review-email">${escapeHtml(p.email)}
        <span class="cl-review-source" data-source="${p.source}">${SOURCE_LABELS[p.source]}</span>
      </div>
      <label class="cl-review-field">First name
        <input type="text" data-review="${i}" data-name="firstName" value="${escapeHtml(p.firstName)}" autocomplete="off">
      </label>
      <label class="cl-review-field">Last name
        <input type="text" data-review="${i}" data-name="lastName" value="${escapeHtml(p.lastName)}" autocomplete="off">
      </label>
    </li>`).join('');

  body.innerHTML = `
    <div class="cl-sync-review">
      <h3>Check names before sending</h3>
      <p class="cl-hint">${guesses
        ? `${plural(guesses, 'name')} ${guesses === 1 ? 'was' : 'were'} guessed from the email address. Fix anything that’s off; blank fields leave Tekmatix as it is.`
        : 'Fix anything that’s off; blank fields leave Tekmatix as it is.'}</p>
      ${error ? `<p class="cl-error">${escapeHtml(error)}</p>` : ''}
      <ul class="cl-review-list">${rows}</ul>
      <div class="cl-review-foot">
        <button type="button" class="cl-btn" data-sync="review-back" ${busy ? 'disabled' : ''}>Back</button>
        <button type="button" class="cl-btn cl-btn-primary" data-sync="review-send" ${off}>${busy ? 'Sending…' : `${review.verb === 'Linked' ? 'Link' : 'Send'} ${plural(review.people.length, 'account')}`}</button>
      </div>
    </div>`;
}

// Typing updates the review in place (no redraw, so focus stays put).
function onReviewInput(e) {
  const input = e.target.closest('[data-review]');
  if (!input || !review) return;
  const person = review.people[Number(input.dataset.review)];
  person[input.dataset.name] = input.value;
  person.source = 'edited';
  const label = input.closest('.cl-review-row')?.querySelector('.cl-review-source');
  if (label) {
    label.dataset.source = 'edited';
    label.textContent = SOURCE_LABELS.edited;
  }
}

// Ticking a box only touches the buttons that count the selection.
function updateSelectionButtons(dialog) {
  const writable = report?.canWrite && !busy;
  const send = dialog.querySelector('[data-sync="push-chosen"]');
  if (send) {
    send.textContent = `Send selected (${chosen.missing.size})`;
    send.disabled = busy || !chosen.missing.size;
  }
  const invite = dialog.querySelector('[data-sync="invite"]');
  if (invite) {
    invite.textContent = `Invite selected (${chosen.invite.size})`;
    invite.disabled = !writable || !chosen.invite.size;
  }
  if (confirmingInvite && !chosen.invite.size) {
    confirmingInvite = false;
    draw(dialog);
  } else if (confirmingInvite) {
    const question = dialog.querySelector('.cl-sync-confirm span');
    if (question) question.textContent = `Create Panafide accounts for ${plural(chosen.invite.size, 'contact')} and email each an invite to sign in?`;
  }
}

function onChange(dialog, e) {
  const pick = e.target.closest('[data-pick]');
  if (pick) {
    const set = chosen[pick.dataset.pick];
    if (pick.checked) set.add(pick.value); else set.delete(pick.value);
    updateSelectionButtons(dialog);
  } else if (e.target.matches('[data-sync-filter]')) {
    clientsOnly = e.target.checked;
    draw(dialog);
  }
}

function onClick(dialog, e) {
  if (e.target === dialog) { dialog.close(); return; } // backdrop
  const action = e.target.closest('[data-sync]')?.dataset.sync;
  if (!action || !report) {
    if (action === 'check') check(dialog);
    return;
  }
  if (action === 'check') check(dialog);
  else if (action === 'push-chosen') openReview(dialog, report.missing.filter(u => chosen.missing.has(u.userId)), 'Sent');
  else if (action === 'push-all') openReview(dialog, report.missing, 'Sent');
  else if (action === 'link-all') openReview(dialog, report.unlinked, 'Linked');
  else if (action === 'review-back') { review = null; error = ''; draw(dialog); }
  else if (action === 'review-send') push(dialog, review.people, review.verb);
  else if (action === 'invite') { confirmingInvite = true; draw(dialog); }
  else if (action === 'invite-cancel') { confirmingInvite = false; draw(dialog); }
  else if (action === 'invite-send') invite(dialog, [...chosen.invite]);
}

async function run(dialog, work) {
  busy = true;
  error = '';
  status = 'Working…';
  draw(dialog);
  try {
    status = await work();
  } catch (err) {
    status = '';
    error = err.message;
  }
  busy = false;
  await check(dialog);
}

const BATCH = 50; // tekmatix-sync's per-call limit

async function push(dialog, people, verb) {
  if (!people.length) return;
  await run(dialog, async () => {
    let sent = 0;
    let failed = 0;
    for (let i = 0; i < people.length; i += BATCH) {
      const batch = people.slice(i, i + BATCH)
        .map(({ userId, firstName, lastName }) => ({ userId, firstName: firstName.trim(), lastName: lastName.trim() }));
      const result = await call({ action: 'push', people: batch });
      sent += result.sent;
      failed += result.failed.length;
    }
    people.forEach(p => chosen.missing.delete(p.userId));
    review = null;
    return `${verb} ${plural(sent, 'account')} to Tekmatix.${failed ? ` ${failed} failed; try again.` : ''}`;
  });
}

async function invite(dialog, contactIds) {
  confirmingInvite = false;
  if (!contactIds.length) return;
  await run(dialog, async () => {
    const { invited, failed } = await call({ action: 'invite', contactIds, redirectTo: location.origin + location.pathname });
    contactIds.forEach(id => chosen.invite.delete(id));
    const problems = failed.map(f => escapeHtml(f.reason)).join('; ');
    return `Invited ${plural(invited, 'person')}.${failed.length ? ` ${failed.length} not invited: ${problems}` : ''}`;
  });
}
