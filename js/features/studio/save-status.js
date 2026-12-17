/* Phrase save badge at the right end of the title row: a cloud, plus a few
   words. "Saved" only when the grid matches the last confirmed save
   (pattern-crud's snapshot), never optimistically. It flashes after a save and
   fades; unsaved states stay visible as a warning. */
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { hasUnsavedChanges } from '../../engine/pattern-crud.js';
import { getOpenPhraseName } from '../../engine/open-phrase.js';
import { autoSaveHandles } from '../../engine/autosave.js';
import { byId } from '../../core/dom.js';

const SAVED_SHOW_MS = 2500;
const FADE_MS = 600; // matches .phrase-save-status transition (css/layout.css)

/** @type {HTMLElement} */
let statusEl;
/** @type {number | undefined} */
let hideTimer;

// Lucide-style cloud, with a mark inside it
const CLOUD = 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z';
// Phones show the cloud alone, so the mark says what happened
const MARK = {
  saved: 'm9.5 14 2 2 3.5-3.5',
  newVersion: 'M12 11.5v5m-2.5-2.5h5',
  unchanged: 'M9.5 12.75h5m-5 3h5',
  pending: 'M12 17v-5m-2.5 2.5L12 12l2.5 2.5',
  failed: 'M12 11v3m0 2.5h.01',
};

/**
 * @param {string} state data-state, for colour
 * @param {keyof typeof MARK} mark
 * @param {string} label what a screen reader and the tooltip say
 * @param {string} [text] the words beside the cloud, if any
 */
function show(state, mark, label, text = '') {
  clearTimeout(hideTimer);
  statusEl.classList.remove('is-fading');
  // Already showing this (e.g. "Unsaved changes" on each edit): no fresh fade-in
  if (!statusEl.hidden && statusEl.dataset.state === state && statusEl.getAttribute('aria-label') === label) return;
  statusEl.dataset.state = state;
  statusEl.setAttribute('aria-label', label);
  statusEl.title = label;
  statusEl.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="${CLOUD}"/><path d="${MARK[mark]}"/></svg>`;
  if (text) statusEl.append(Object.assign(document.createElement('span'), { textContent: text }));
  statusEl.hidden = false;
  statusEl.classList.remove('is-entering');
  void statusEl.offsetWidth; // restart the fade-in
  statusEl.classList.add('is-entering');
}

function hide() {
  clearTimeout(hideTimer);
  statusEl.classList.remove('is-fading');
  statusEl.hidden = true;
}

// A manual Save also keeps a version, shown by its time (or says why it didn't);
// auto-save keeps none, so it shows the cloud alone
/** @param {'new' | 'unchanged'} [checkpoint] */
function flashSaved(checkpoint) {
  const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (checkpoint === 'new') show('saved', 'newVersion', `Saved · new version at ${time}`, time);
  else if (checkpoint === 'unchanged') show('saved', 'unchanged', 'Saved · no change since the last version', 'No change');
  else show('saved', 'saved', 'Saved');
  hideTimer = setTimeout(() => {
    statusEl.classList.add('is-fading');
    hideTimer = setTimeout(hide, FADE_MS);
  }, SAVED_SHOW_MS);
}

// Auto-save couldn't reach the server; the next edit retries (and clears this)
function showSaveFailed() {
  if (statusEl) show('failed', 'failed', 'Not saved: could not reach the server', 'Not saved');
}

/** @param {{ justSaved?: boolean, checkpoint?: 'new' | 'unchanged' }} [opts] */
function update({ justSaved = false, checkpoint } = {}) {
  if (!statusEl) return;
  const named = !!getOpenPhraseName();
  const changed = hasUnsavedChanges();
  if (changed && named && autoSaveHandles()) {
    if (statusEl.dataset.state !== 'saved') hide(); // auto-save will flash "Saved"
  } else if (changed) {
    // Named: the Save button beside it says the rest
    if (named) show('unsaved', 'pending', 'Unsaved changes');
    else show('new', 'pending', 'Not saved', 'Not saved');
  } else if (justSaved && named) {
    flashSaved(checkpoint);
  } else if (statusEl.dataset.state !== 'saved') {
    hide(); // clean and nothing just saved: say nothing (a running "Saved" flash finishes on its own)
  }
}

export function initSaveStatus() {
  statusEl = byId('phraseSaveStatus');
  if (!statusEl) return;
  // Next frame: let the save/load that fired these finish updating its snapshot first
  Bus.on(BUS_EVENT.GRID_CHANGED, () => requestAnimationFrame(() => update()));
  Bus.on(BUS_EVENT.AUTOSAVE_TOGGLED, () => update());
  Bus.on(BUS_EVENT.AUTOSAVE_FAILED, showSaveFailed);
  Bus.on(BUS_EVENT.PATTERN_SAVED, (e) => {
    const justSaved = !!e.detail?.fromSave;
    const checkpoint = e.detail?.checkpoint;
    requestAnimationFrame(() => update({ justSaved, checkpoint }));
  });
  requestAnimationFrame(() => update());
}
