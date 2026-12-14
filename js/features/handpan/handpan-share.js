// Sharing a custom handpan by link (?handpan=<token>): the owner's share
// dialog, and the preview someone sees when they open a link. Adding makes a
// copy in their account (add_shared_handpan in
// supabase/migrations/20261204000000_handpan_share_links.sql).

import { supabase } from '../../core/supabase-client.js';
import { Modal } from '../../ui/modal.js';
import { alert, confirm } from '../../ui/alert.js';
import { escapeHtml } from '../../core/utils.js';
import { useThumbnail } from './handpan-photo.js';
import { qs, qsa, targetEl } from '../../core/dom.js';

const TAP_LABELS = ['T_R', 'T_L', 'S_R', 'S_L'];
const COPY_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

export function playedNotes(noteMap) {
  return (noteMap || []).filter(t => t.note && !TAP_LABELS.includes(t.assignedNumber));
}

// Only when rotated: Safari can skip painting a clipped photo that has its own layer
export function rotateStyle(deg) {
  const n = Number(deg) || 0;
  return n ? ` style="rotate: ${n}deg"` : '';
}

export function handpanShareUrl(token) {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('handpan', token);
  return url.toString();
}

function newShareToken() {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, b => chars[b % chars.length]).join('');
}

// The columns that turn sharing on
export function startSharingFields(includeSounds) {
  return { share_token: newShareToken(), shared_at: new Date().toISOString(), is_scale_shared: true, is_audio_shared: !!includeSounds };
}

let shareModal;
let previewModal;
function modals() {
  shareModal ??= new Modal(document.getElementById('handpanShareModal'));
  previewModal ??= new Modal(document.getElementById('sharedHandpanModal'));
}

// ── Owner: share dialog ────────────────────────────────────────────────────

// onChange(updatedFields) lets the caller keep its cached row in step.
export async function openHandpanShareDialog(hp, { onChange } = {}) {
  modals();
  document.getElementById('hpShareTitle').textContent = `Share ${hp.name || 'handpan'}`;
  // add_count may have moved since the list loaded
  const { data: fresh } = await supabase.from('user_handpans')
    .select('share_token, is_audio_shared, add_count').eq('id', hp.id).maybeSingle();
  const state = { ...hp, ...(fresh || {}) };
  const save = async (fields) => {
    const { error } = await supabase.from('user_handpans').update(fields).eq('id', hp.id);
    if (error) { await alert(`Couldn't update sharing: ${error.message}`); return false; }
    Object.assign(state, fields);
    onChange?.(fields);
    return true;
  };
  renderShareBody(state, save);
  shareModal.open();
}

function renderShareBody(state, save) {
  const body = document.getElementById('hpShareBody');
  const recorded = playedNotes(state.note_map).filter(t => t.audio_url).length;
  const soundsRow = `
    <label class="hp-share-option">
      <input type="checkbox" id="hpShareSounds" ${state.is_audio_shared && recorded ? 'checked' : ''} ${recorded ? '' : 'disabled'}>
      <span>Include my recorded sounds${recorded ? ` (${recorded})` : ' (none recorded)'}</span>
    </label>`;

  if (!state.share_token) {
    body.innerHTML = `
      <p class="modal-subtitle">Anyone with the link can add a copy of this handpan (photo, note layout${recorded ? ' and, if you choose, your recordings' : ''}) to their own handpans. Their copy is theirs: your handpan doesn't change.</p>
      ${soundsRow}
      <div class="modal-actions">
        <button type="button" class="secondary-btn" data-close>Cancel</button>
        <button type="button" class="primary-btn active" id="hpShareCreateBtn">Create link</button>
      </div>`;
    qs('#hpShareCreateBtn', body, HTMLButtonElement).onclick = async () => {
      const ok = await save(startSharingFields(qs('#hpShareSounds', body, HTMLInputElement)?.checked));
      if (ok) {
        renderShareBody(state, save);
        navigator.clipboard?.writeText(handpanShareUrl(state.share_token)).catch(() => {});
      }
    };
  } else {
    const added = state.add_count || 0;
    body.innerHTML = `
      <p class="modal-subtitle">Anyone with this link can add a copy to their handpans.</p>
      <div class="share-link-row">
        <input id="hpShareLinkInput" type="text" readonly value="${escapeHtml(handpanShareUrl(state.share_token))}" aria-label="Share link">
        <button type="button" id="hpShareCopyBtn" class="share-link-copy-btn" title="Copy link" aria-label="Copy link">${COPY_ICON}</button>
      </div>
      ${soundsRow}
      <p class="hp-share-count">${added ? `${added} ${added === 1 ? 'person has' : 'people have'} added this handpan.` : 'No one has added it yet.'}</p>
      <div class="modal-actions">
        <button type="button" class="secondary-btn danger-text" id="hpShareStopBtn">Stop sharing</button>
        <button type="button" class="primary-btn active" data-close>Done</button>
      </div>`;
    const input = qs('#hpShareLinkInput', body, HTMLInputElement);
    input.onfocus = () => input.select();
    qs('#hpShareCopyBtn', body, HTMLButtonElement).onclick = (e) => {
      navigator.clipboard?.writeText(input.value).catch(() => {});
      /** @type {HTMLElement} */ (e.currentTarget).classList.add('copied');
    };
    qs('#hpShareSounds', body, HTMLInputElement).onchange = (e) => save({ is_audio_shared: targetEl(e, HTMLInputElement).checked });
    qs('#hpShareStopBtn', body, HTMLButtonElement).onclick = async () => {
      const warning = added
        ? `${added} ${added === 1 ? 'person has' : 'people have'} already added this handpan. They keep their copies.\n\nThe link will stop working.`
        : 'The link will stop working.';
      if (!await confirm(`Stop sharing? ${warning}`)) return;
      if (await save({ share_token: null, shared_at: null, is_scale_shared: false })) renderShareBody(state, save);
    };
  }
  qsa('[data-close]', body).forEach(b => { b.onclick = () => shareModal.close(); });
}

// ── Anyone: preview from a link ────────────────────────────────────────────

export async function fetchSharedHandpan(token) {
  const { data, error } = await supabase.rpc('get_shared_handpan', { p_token: token });
  if (error) throw error;
  return data; // null when the link isn't (or is no longer) shared
}

export async function addSharedHandpan(token) {
  const { data, error } = await supabase.rpc('add_shared_handpan', { p_token: token });
  if (error) throw error;
  return data;
}

// onAdd() does the adding (sign-in, plan limit); it returns true once done.
export async function showSharedHandpanPreview(token, { onAdd, onUseOwn } = {}) {
  modals();
  let hp;
  try {
    hp = await fetchSharedHandpan(token);
  } catch (err) {
    await alert(`Couldn't open this handpan: ${err.message}`);
    return false;
  }
  if (!hp) {
    await alert('This handpan is no longer shared.');
    return false;
  }

  const notes = playedNotes(hp.note_map);
  const bottom = notes.filter(t => t.side === 'bottom').length;
  const recorded = notes.filter(t => t.audio_url).length;
  const badges = [
    `${notes.length} note${notes.length === 1 ? '' : 's'}`,
    bottom ? `${bottom} bottom` : '',
    recorded ? `🎙 ${recorded} recorded sounds` : '',
  ].filter(Boolean);

  const body = document.getElementById('sharedHpBody');
  body.innerHTML = `
    <div class="modal-title vibrant-text" id="sharedHpTitle">${escapeHtml(hp.name || 'Shared handpan')}</div>
    <div class="shared-hp-card">
      <div class="hp-card-photo"><img alt=""${rotateStyle(hp.image_rotation)}></div>
      <div>
        <div class="hp-card-meta">${escapeHtml([hp.builder, hp.scale_name].filter(Boolean).join(' · '))}</div>
        <div class="hp-card-badges">${badges.map(b => `<span>${escapeHtml(b)}</span>`).join('')}</div>
        <p class="shared-hp-owner">Shared by ${escapeHtml(hp.owner_name)}</p>
      </div>
    </div>
    <p class="modal-subtitle">${hp.is_own
      ? 'This is one of your handpans.'
      : 'Adding it puts a copy in My Handpans. You can recalibrate your copy to your own pan.'}</p>
    <div class="modal-actions">
      <button type="button" class="secondary-btn" data-close>Not now</button>
      <button type="button" class="primary-btn active" id="sharedHpAddBtn">${hp.is_own ? 'Use it' : 'Add to my handpans'}</button>
    </div>`;
  qs('[data-close]', body).onclick = () => previewModal.close();
  const addBtn = qs('#sharedHpAddBtn', body, HTMLButtonElement);
  addBtn.onclick = async () => {
    addBtn.disabled = true;
    try {
      const done = hp.is_own ? await onUseOwn?.(hp) : await onAdd?.();
      if (done !== false) previewModal.close();
    } finally {
      addBtn.disabled = false;
    }
  };
  // Open now, pulse until the photo arrives, then fade it in
  const photo = qs('.hp-card-photo img', body, HTMLImageElement);
  if (hp.top_image_url) {
    const frame = photo.parentElement;
    frame.classList.add('is-loading');
    const done = () => frame.classList.remove('is-loading');
    photo.addEventListener('load', done, { once: true });
    // Before useThumbnail's fallback: a missing thumbnail isn't the end, a missing photo is
    photo.addEventListener('error', () => { if (!photo.src.endsWith('_thumb.webp')) done(); });
    useThumbnail(photo, hp.top_image_url);
  }
  previewModal.open();
  return true;
}

export function closeSharedHandpanPreview() {
  modals();
  previewModal.close();
}
