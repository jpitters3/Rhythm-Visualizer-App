// Version history: step back and forward through a phrase's earlier versions
// in the grid, then restore one or close. While a version shows, the phrase is
// let go, so nothing (auto-save, Save) can write the preview over it.
// Free members see the last few versions; Panafide+ sees them all.
// Desktop: a slim ◀ ▶ bar under the title. Mobile: a sheet listing the versions.
import { get } from 'svelte/store';
import { applyPattern, serializePattern, showUnsavedPhrase, syncPhraseNameDisplay } from '../../engine/pattern-crud.js';
import { listPhraseVersions, loadPhraseVersion, restorePhraseVersion } from '../../data/phrases.js';
import { openPhrase } from '../../engine/open-phrase.js';
import { loadPatternByName } from './controls.js';
import { guardBeforeReplacingGrid } from '../courses/lesson-settings.js';
import { canAccess, FEATURE } from '../../core/gated-feature.js';
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { MOBILE_MAX_WIDTH } from '../../core/config.js';
import { showToast } from '../../ui/toast.js';
import { alert } from '../../ui/alert.js';
import { qs } from '../../core/dom.js';
/** @import { OpenPhrase, PhraseState } from '../../types/app' */

/**
 * @typedef {object} HistorySession
 * @property {OpenPhrase} phrase
 * @property {PhraseState} current the phrase as it is now (index 0)
 * @property {{ id: string, saved_at: string, kind: string }[]} versions newest first (index 1…)
 * @property {number} index
 * @property {Map<string, PhraseState>} loaded
 */

/** @type {HistorySession | null} */
let session = null;
/** @type {HTMLDivElement | null} */
let panel = null;

const mobile = window.matchMedia(`(max-width: ${MOBILE_MAX_WIDTH}px)`);
mobile.addEventListener('change', () => {
  panel?.remove();
  panel = null;
  render();
});

// Another phrase opened meanwhile (Open Phrase, a game…): the versions no longer apply
openPhrase.subscribe((open) => {
  if (session && open) endSession();
});

export async function openVersionHistory() {
  const phrase = get(openPhrase);
  if (!phrase?.id || session) return;
  if (!await guardBeforeReplacingGrid('You have unsaved changes. Discard them and look through earlier versions?')) return;

  // A checkpoint of the phrase as it is now is the same as "Now"
  const savedNow = new Date(phrase.updatedAt ?? 0).getTime();
  const versions = (await listPhraseVersions(phrase.id))
    .filter(v => new Date(v.saved_at).getTime() !== savedNow);
  if (!versions.length) {
    await alert('No earlier versions yet. Each time you press Save, the phrase as saved is kept here. Auto-save also keeps the version before each editing session.', 'Version history');
    return;
  }
  session = { phrase, current: serializePattern(), versions, index: 0, loaded: new Map() };
  showUnsavedPhrase(phrase.name); // let go of it while versions show
  render();
}

// Free members past their last few versions get the upgrade offer instead
/** @param {number} index 0 = now, 1… = earlier versions */
function isLocked(index) {
  return index > 0 && !canAccess(FEATURE.VERSION_HISTORY, { count: index - 1 });
}

/** @param {number} index */
async function show(index) {
  if (!session || index === session.index || index < 0 || index > session.versions.length) return;
  if (isLocked(index)) {
    Bus.emit(BUS_EVENT.SHOW_UPGRADE_MODAL, { feature: FEATURE.VERSION_HISTORY, featureId: 'feat-history' });
    return;
  }
  session.index = index;
  render();
  const state = await stateAt(index);
  if (session?.index !== index) return; // another was tapped meanwhile
  await applyPattern(state);
  syncPhraseNameDisplay(session.phrase.name); // applying shows "Untitled" while no phrase is open
}

/** @param {number} index */
async function stateAt(index) {
  const s = /** @type {HistorySession} */ (session);
  if (!index) return s.current;
  const { id } = s.versions[index - 1];
  let state = s.loaded.get(id);
  if (!state) {
    state = await loadPhraseVersion(id);
    s.loaded.set(id, state);
  }
  return state;
}

async function restore() {
  if (!session?.index) return;
  const version = session.versions[session.index - 1];
  try {
    await restorePhraseVersion(version.id);
  } catch (err) {
    console.error('Restore failed', err);
    await alert('Could not restore that version. Please try again.', 'Version history');
    return;
  }
  await close();
  showToast(`Restored the version from ${whenSaved(version.saved_at)}. The one it replaced is kept in history.`, { type: 'success' });
}

// Back to the phrase as saved, opened again
async function close() {
  if (!session) return;
  const { phrase } = session;
  endSession();
  await loadPatternByName(phrase.name);
}

function endSession() {
  session = null;
  panel?.remove();
  panel = null;
}

function render() {
  if (!session) return;
  if (mobile.matches) renderSheet();
  else renderBar();
}

function renderBar() {
  if (!session) return;
  if (!panel) {
    panel = document.createElement('div');
    panel.className = 'version-history-bar';
    panel.setAttribute('role', 'toolbar');
    panel.setAttribute('aria-label', 'Version history');
    panel.innerHTML = `
      <button type="button" class="vh-older" aria-label="Older version">◀</button>
      <span class="vh-label" aria-live="polite"></span>
      <button type="button" class="vh-newer" aria-label="Newer version">▶</button>
      <button type="button" class="vh-restore">Restore this version</button>
      <button type="button" class="vh-close">Close</button>`;
    qs('.vh-older', panel, HTMLButtonElement).addEventListener('click', () => session && show(session.index + 1));
    qs('.vh-newer', panel, HTMLButtonElement).addEventListener('click', () => session && show(session.index - 1));
    wireActions(panel);
    qs('.grid-phrase-name-row').after(panel);
  }
  const { index, versions } = session;
  qs('.vh-label', panel).textContent = index
    ? `${versionLabel(versions[index - 1])} · ${index} of ${versions.length} earlier`
    : `Now · ${versions.length} earlier version${versions.length === 1 ? '' : 's'}`;
  qs('.vh-older', panel, HTMLButtonElement).disabled = index === versions.length;
  qs('.vh-newer', panel, HTMLButtonElement).disabled = index === 0;
  qs('.vh-restore', panel, HTMLButtonElement).hidden = index === 0;
}

// Mobile: a sheet over the handpan and transport; the grid above shows the
// version tapped
function renderSheet() {
  if (!session) return;
  if (!panel) {
    panel = document.createElement('div');
    panel.className = 'version-history-sheet';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Version history');
    panel.innerHTML = `
      <div class="vh-sheet-head">
        <strong>Version history</strong>
        <button type="button" class="vh-close">Close</button>
      </div>
      <ul class="vh-list" role="listbox" aria-label="Versions"></ul>
      <button type="button" class="vh-restore">Restore this version</button>`;
    qs('.vh-list', panel).addEventListener('click', (e) => {
      const row = /** @type {HTMLElement} */ (e.target).closest('[data-index]');
      if (row instanceof HTMLElement) show(Number(row.dataset.index));
    });
    wireActions(panel);
    document.body.append(panel);
  }
  const { index, versions } = session;
  const rows = [{ label: 'Now', index: 0 }, ...versions.map((v, i) => ({ label: versionLabel(v), index: i + 1 }))];
  qs('.vh-list', panel).replaceChildren(...rows.map((row) => {
    const li = document.createElement('li');
    li.className = 'vh-row';
    li.dataset.index = String(row.index);
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', String(row.index === index));
    li.textContent = row.label;
    if (isLocked(row.index)) {
      const badge = document.createElement('span');
      badge.className = 'vh-plus';
      badge.textContent = 'Panafide+';
      li.append(badge);
    }
    return li;
  }));
  qs('.vh-restore', panel, HTMLButtonElement).disabled = index === 0;
}

/** @param {HTMLElement} el */
function wireActions(el) {
  qs('.vh-restore', el, HTMLButtonElement).addEventListener('click', restore);
  qs('.vh-close', el, HTMLButtonElement).addEventListener('click', close);
}

/** @param {{ saved_at: string, kind: string }} version */
function versionLabel(version) {
  return version.kind === 'saved' ? `Saved · ${whenSaved(version.saved_at)}` : whenSaved(version.saved_at);
}

// "Today 2:32 pm", "Yesterday 9:10 am", "Dec 3, 2:32 pm"
/** @param {string} iso */
function whenSaved(iso) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Yesterday ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
}

/** @param {Date} d */
function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
