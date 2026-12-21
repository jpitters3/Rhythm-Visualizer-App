// ==== EVENTS FOR BUTTONS / CONTROLS ====
import { supabase } from '../../core/supabase-client.js';
import { gridA, gridB, activeGrid } from '../../engine/grid-context.js';
import { isAuthed, openAuthModal } from '../../core/auth.js';
import { start, stop, addTickObserver } from '../../engine/noteplayer.js';
import { renderAllMeasures, invertRange, invertFollowing, setDualGrid, clearGrid, resetGridToDefault } from '../../engine/notegrid.js';
import { TransportRegistry, TransportUI } from '../../engine/transport-ui.js';
import {
  dbSavePattern, dbKeepPatternCheckpoint, dbDeletePattern, dbRenamePattern, dbLoadPatternRow, dbListPatternNames,
  serializePattern, applyPattern, getSavedPatterns, setSavedPatterns,
  refreshPatternSelect, updatePatternButtons, ensureHasSelection,
  LAST_USED_KEY, hasUnsavedChanges, syncPhraseNameDisplay, detachOpenPhrase, showUnsavedPhrase
} from '../../engine/pattern-crud.js';
import { openPhrase, getOpenPhraseName, getOpenPhraseId } from '../../engine/open-phrase.js';
import { openVersionHistory } from './version-history.js';
import { setPresentation } from './presentation-mode.js';
import { getRange } from '../../engine/range-selection.js';
import { exportAudioWav } from '../../audio/audio-export.js';
import { editHandsMode, setEditHandsMode, labelNotation, setLabelNotation, currentUser, requireUser, userId } from '../../core/state.js';
import { onChange } from '../../core/stores.js';
import { updateUserGridLabelNotation } from '../../core/profile.js';
import { HistoryManager } from '../../engine/history.js';
import { canAccess, FEATURE } from '../../core/gated-feature.js';
import { guardBeforeReplacingGrid } from '../courses/lesson-settings.js';
import { alert, confirm, prompt, confirmCustom } from '../../ui/alert.js';
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { Modal } from '../../ui/modal.js';
import { escapeHtml } from '../../core/utils.js';
import { showProcess } from '../../ui/process-status.js';
import { autoSaveHandles, flushAutoSave } from '../../engine/autosave.js';
import { byId, qsa, targetEl, qs } from '../../core/dom.js';
import { getCurrentRoute } from '../../core/router.js';
import { trackAppWork } from '../../core/app-ready.js';
import { showToast } from '../../ui/toast.js';

// Global references assigned in initControls
/** @type {HTMLSelectElement} */
let patternSelect;
/** @type {HTMLElement} */
let handBtn;
let presentBtn;
let exitPresent;
/** @type {HTMLElement} */
let micBtn;
let saveBtn;
let renameBtn;
let deleteBtn;
let exportBtn;
let navDashboardBtn;
let importBtn;
let loadBtn;

/**
 * @deprecated Use alert, confirm, prompt from ./alert.js instead
 */
export async function showCustomModal({ title, message, mode = 'confirm', defaultValue = '' }) {
  if (mode === 'alert') return await alert(message, title);
  if (mode === 'prompt') return await prompt(message, defaultValue, title);
  return await confirm(message, title);
}

/**
 * Dropdown toggle helper
 */
function setupDropdown(btn, menu) {
  if (!btn || !menu) return;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    menu.classList.toggle('show');
  });

  // Auto-close when an item is clicked
  menu.addEventListener('click', (e) => {
    if (e.target.tagName === 'BUTTON' || e.target.closest('button')) {
      menu.classList.remove('show');
    }
  });
}

function setupGridControls(ctx) {
  const pBtn = document.getElementById(`playBtn-${ctx.id}`);
  const bInput = byId(`bpm-${ctx.id}`, HTMLInputElement);
  const bVal = document.getElementById(`bpmVal-${ctx.id}`);
  const mBtn = document.getElementById(`muteBtn-${ctx.id}`);

  if (pBtn) {
    pBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (ctx.playing) stop(ctx);
      else start(ctx);
    });
  }

  if (bInput) {
    bInput.addEventListener('mousedown', () => {
      if (HistoryManager) HistoryManager.pushState();
    });
    bInput.addEventListener('input', () => {
      ctx.bpm = parseInt(bInput.value);
      if (bVal) bVal.textContent = bInput.value;
      if (ctx.playing) {
        stop(ctx);
        start(ctx);
      }
    });
  }

  document.getElementById(`clearBtn-${ctx.id}`)?.addEventListener('click', async () => {
    if (await confirm('Are you sure you want to clear the grid?')) {
      clearGrid(ctx);
    }
  });

  if (mBtn) {
    mBtn.addEventListener('click', () => {
      ctx.isMuted = !ctx.isMuted;
      mBtn.classList.toggle('muted', ctx.isMuted);
      mBtn.textContent = ctx.isMuted ? '🔇' : '🔊';
    });
  }
}

function updateNotationUI() {
  const btn = document.getElementById('labelNotationBtn');
  if (!btn) return;
  const glyph = btn.querySelector('.ctl-glyph') || btn;
  glyph.textContent = (labelNotation === 'musical') ? '1 2 3' : '1 & 2';
  btn.title = (labelNotation === 'musical') ? 'Switch to Numeric Notation' : 'Switch to Musical Notation';
}

export async function createNewPhrase() {
  if (!await guardBeforeReplacingGrid('You have unsaved changes. Discard and start a new phrase?')) return false;
  const existing = new Set(await dbListPatternNames());
  let defaultName = 'New Phrase';
  let n = 2;
  while (existing.has(defaultName)) defaultName = `New Phrase ${n++}`;
  const name = await prompt('Name your new phrase:', defaultName);
  if (!name?.trim()) return null;
  detachOpenPhrase();
  resetGridToDefault(gridA);
  await saveCurrentPatternAs(name.trim());
  return name.trim();
}

// Content sent to the Studio from elsewhere must never land in, or auto-save
// over, the phrase that's open. Call before filling the grid: it's let go at
// once, and its pending edits (a copy taken earlier) are saved.
export function releaseOpenPhrase() {
  const saved = flushAutoSave();
  detachOpenPhrase();
  return saved;
}

// Then keep what was sent as a new phrase under an unused name ("Name (2)"…).
// Signed out, or at the plan's phrase limit, it stays on screen unsaved.
export async function saveAsNewPhrase(baseName) {
  const base = String(baseName || 'Untitled').trim();
  if (!currentUser) {
    showUnsavedPhrase(base);
    return null;
  }
  const taken = new Set(await dbListPatternNames().catch(() => []));
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base} (${n})`;
  if (await saveCurrentPatternAs(name)) return name;
  showUnsavedPhrase(base);
  return null;
}

// Shared by #deleteBtn and the phrase title dropdown (which must not go through the
// button: it stays disabled until the phrase list refreshes after a save).
export async function deleteCurrentPhrase() {
  if (!await ensureHasSelection()) return;

  const name = getOpenPhraseName();
  const ok = await showCustomModal({
    title: 'Delete Pattern',
    message: `Are you sure you want to delete "${name}"? This cannot be undone.`,
    mode: 'confirm'
  });
  if (!ok) return;

  try {
    if (await isAuthed()) {
      await dbDeletePattern(name);
    } else {
      const saved = getSavedPatterns();
      if (!saved[name]) return;
      delete saved[name];
      setSavedPatterns(saved);
    }
    if (localStorage.getItem(LAST_USED_KEY) === name) localStorage.removeItem(LAST_USED_KEY);
    if (name === getOpenPhraseName()) detachOpenPhrase();
    await refreshPatternSelect();
  } catch (err) {
    console.error(err);
    await showCustomModal({
      title: 'Delete Failed',
      message: err.message || err,
      mode: 'alert'
    });
  }
}

export async function renameCurrentPhrase() {
  if (!await ensureHasSelection()) return;

  const oldName = document.getElementById('currentPhraseName')?.textContent?.trim() || getOpenPhraseName();
  const nextName = await showCustomModal({
    title: 'Rename Pattern',
    message: `Enter new name for "${oldName}":`,
    mode: 'prompt',
    defaultValue: oldName
  });

  if (!nextName) return;

  const trimmed = nextName.trim();
  if (!trimmed || trimmed === oldName) return;

  try {
    if (await isAuthed()) {
      await dbRenamePattern(oldName, trimmed);
      localStorage.setItem(LAST_USED_KEY, trimmed);
      openPhrase.update(p => p && { ...p, name: trimmed });
      await refreshPatternSelect();
    } else {
      // local
      const saved = getSavedPatterns();
      if (!saved[oldName]) return;

      if (saved[trimmed]) {
        const ok = await showCustomModal({
          title: 'Overwrite?',
          message: 'A pattern with that name already exists. Overwrite it?',
          mode: 'confirm'
        });
        if (!ok) return;
      }

      saved[trimmed] = saved[oldName];
      delete saved[oldName];
      localStorage.setItem(LAST_USED_KEY, trimmed);
      setSavedPatterns(saved);
      openPhrase.update(p => p && { ...p, name: trimmed });
      await refreshPatternSelect();
    }
  } catch (err) {
    console.error(err);
    await showCustomModal({
      title: 'Rename Failed',
      message: err.message || err,
      mode: 'alert'
    });
  }
}

export async function moveCurrentPhrase() {
  if (!await ensureHasSelection()) return;

  const name = document.getElementById('currentPhraseName')?.textContent?.trim() || getOpenPhraseName();
  if (!name) return;

  const { showFolderPicker } = await import('../library/library.js');
  await showFolderPicker('phrases', async (folderId) => {
    const { error } = await supabase
      .from('patterns')
      .update({ folder_id: folderId })
      .eq('name', name)
      .eq('user_id', requireUser().id);
    if (error) await alert('Could not move phrase.');
  });
}

/**
 * Main Save Logic with Gating
 */
export async function saveCurrentPatternAs(name, source = 'manual') {
  if (!name) return false;

  const trimmed = String(name || '').trim();
  if (!trimmed) return false;

  // Snapshot the grid NOW, before any awaits — this is what's being saved
  // "as of the moment Save was clicked/confirmed." Calling serializePattern()
  // later (e.g. inline in the dbSavePattern call below) meant it only ran
  // after isAuthed()/dbListPatternNames() had already resolved; if the user
  // (or a fast automated test) changed the grid again during that network
  // round-trip, the save would silently capture the *new* state under the
  // *old* name instead of what was actually on screen when they saved.
  const patternSnapshot = serializePattern();

  try {
    // Check auth
    if (!(await isAuthed())) {
      await showCustomModal({
        title: 'Sign In Required',
        message: 'Please sign in or create an account to save patterns.',
        mode: 'alert'
      });
      openAuthModal();
      return false;
    }

    // PRO Gating: check count for NEW patterns
    const existingNames = await dbListPatternNames();
    const isNew = !existingNames.includes(trimmed);

    if (isNew && !canAccess(FEATURE.UNLIMITED_PATTERNS, { count: existingNames.length })) {
      Bus.emit(BUS_EVENT.SHOW_UPGRADE_MODAL, {
        feature: FEATURE.UNLIMITED_PATTERNS,
        featureId: 'feat-storage'
      });
      return false;
    }

    const saved = await dbSavePattern(trimmed, patternSnapshot, source, { replace: trimmed === getOpenPhraseName() });
    if (!saved) return false; // an overwrite was declined
    openPhrase.set({ name: saved.name, id: saved.id, updatedAt: saved.updated_at });
    localStorage.setItem(LAST_USED_KEY, saved.name);
    // A checkpoint in version history; the save stands even if this fails
    /** @type {'new' | 'unchanged' | undefined} */
    const checkpoint = source === 'manual'
      ? await dbKeepPatternCheckpoint(saved.id).then(kept => (kept ? 'new' : 'unchanged'),
        (err) => { console.error('Checkpoint failed', err); return undefined; })
      : undefined;
    await refreshPatternSelect();
    Bus.emit(BUS_EVENT.PATTERN_SAVED, { name: saved.name, fromSave: true, checkpoint });
    Bus.emit(BUS_EVENT.GRID_CHANGED);
    return true;
  } catch (err) {
    console.error(err);
    await showCustomModal({
      title: 'Save Failed',
      message: err?.message || err,
      mode: 'alert'
    });
    return false;
  }
}

/**
 * Main Load Logic
 */
export async function loadPatternByName(pattern) {
  await flushAutoSave(); // keep the outgoing phrase's last edits
  try {
    // CLOUD MODE
    if (await isAuthed()) {
      if (!pattern) return;
      const row = await dbLoadPatternRow(pattern);
      if (!row) {
        await showCustomModal({
          title: 'Load Failed',
          message: 'Could not load that pattern.',
          mode: 'alert'
        });
        return;
      }
      if (!await applyPattern(/** @type {import('../../types/app').PhraseState} */ (row.data))) return;
      openPhrase.set({ name: pattern, id: row.id, updatedAt: row.updated_at });
      syncPhraseNameDisplay();
      localStorage.setItem(LAST_USED_KEY, pattern);
      Bus.emit(BUS_EVENT.PATTERN_SAVED, { name: pattern });
      return;
    }

    // LOCAL MODE (Fallback)
    const saved = getSavedPatterns();
    const names = Object.keys(saved);
    if (names.length === 0) return;

    if (!pattern || !saved[pattern]) return;
    if (!await applyPattern(saved[pattern])) return;
    openPhrase.set({ name: pattern, id: null, updatedAt: null });
    syncPhraseNameDisplay();
    localStorage.setItem(LAST_USED_KEY, pattern);
  } catch (err) {
    console.error(err);
    await showCustomModal({
      title: 'Load Failed',
      message: err?.message || err,
      mode: 'alert'
    });
  }
}

/**
 * Sync function (Legacy compatibility or triggered broadcast)
 */
export function syncVirtualHandpanControls() {
  TransportRegistry.updateAll(gridA);
}

function closeAccountDropdown() {
  document.getElementById('accountDropdownMenu')?.classList.remove('show');
  document.getElementById('adminSubmenu')?.classList.remove('open');
  document.getElementById('adminMenuBtn')?.setAttribute('aria-expanded', 'false');
}

const COPY_EXPLAINED_KEY = 'panafide_copy_explained';

/** @param {string} name */
async function openOriginal(name) {
  if (!await guardBeforeReplacingGrid('You have unsaved changes. Discard them and open the original?')) return;
  await loadPatternByName(name);
  updatePatternButtons();
}

// Opens the phrase used last (or the first listed) when none is open and the
// grid holds no unsaved work, since it replaces the grid
/** @param {string[]} names */
export async function openLastUsedPhrase(names) {
  if (!names.length || getOpenPhraseName() || hasUnsavedChanges()) return;
  const last = localStorage.getItem(LAST_USED_KEY);
  await loadPatternByName(last && names.includes(last) ? last : names[0]);
}

// ── Phrase name context menu ────────────────────────────────────────────────
// Reuses the same .lib-context-menu/.lib-context-item look as the Library's
// card menus (js/features/library/library.css) so small dropdown menus stay visually
// consistent across the app.

/** @type {HTMLDivElement} */
let phraseContextMenuEl;

function getOrCreatePhraseContextMenu() {
  if (!phraseContextMenuEl) {
    phraseContextMenuEl = document.createElement('div');
    phraseContextMenuEl.id = 'gridPhraseContextMenu';
    phraseContextMenuEl.className = 'lib-context-menu phrase-menu';
    document.body.appendChild(phraseContextMenuEl);
  }
  return phraseContextMenuEl;
}

// Fades out (css/layout.css); its items stay until the next open rebuilds them
function hidePhraseContextMenu() {
  phraseContextMenuEl?.classList.remove('open');
}

// Save: the open phrase under its name, no prompt, kept as a version.
// Nothing open yet: ask for a name, as Save As does.
function saveOpenPhraseNow() {
  const name = getOpenPhraseName();
  if (name) saveCurrentPatternAs(name);
  else document.getElementById('saveBtn')?.click();
}

function showPhraseContextMenu(anchorEl) {
  const menu = getOrCreatePhraseContextMenu();
  menu.innerHTML = '';

  const items = [
    { label: 'Save', action: saveOpenPhraseNow },
    { label: 'Save As…', action: () => document.getElementById('saveBtn')?.click() },
    { label: 'Rename phrase', action: renameCurrentPhrase },
    { label: 'Share phrase', action: () => document.getElementById('shareBtn')?.click() },
    { label: 'Move phrase', action: moveCurrentPhrase },
    ...(getOpenPhraseId() ? [{ label: 'Version history', action: openVersionHistory }] : []),
    { label: 'Delete phrase', action: deleteCurrentPhrase },
    { divider: true },
    { label: 'New phrase', action: createNewPhrase },
    { label: 'Open Phrase', action: showOpenPhraseModal },
    { label: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
                      stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                      <polyline points="7 10 12 15 17 10"></polyline>
                      <line x1="12" y1="15" x2="12" y2="3"></line>
                    </svg>&nbsp;` + 'Download', action: exportAudio, 
    }
  ];

  items.forEach(({ label, action, divider }) => {
    if (divider) {
      const hr = document.createElement('div');
      hr.className = 'lib-context-divider';
      menu.appendChild(hr);
      return;
    }
    const btn = document.createElement('button');
    btn.className = 'lib-context-item';
    btn.innerHTML = label;
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      hidePhraseContextMenu();
      await action();
    });
    menu.appendChild(btn);
  });

  menu.classList.add('open');
  menu.style.visibility = 'hidden';
  const rect = anchorEl.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  menu.style.visibility = '';

  let top = rect.bottom + 6;
  // Right-align: menu's right edge lines up with the button's right edge
  let left = rect.right - menuRect.width;
  if (left < 8) left = 8;
  if (left + menuRect.width > window.innerWidth - 8) left = window.innerWidth - menuRect.width - 8;
  if (top + menuRect.height > window.innerHeight - 8) top = rect.top - menuRect.height - 6;

  menu.style.position = 'fixed';
  menu.style.top = `${top}px`;
  menu.style.left = `${left}px`;
}

let openPhraseModal = null;
/** @type {AbortController | null} */
let openPhraseListeners = null; // aborted on the next open, so search listeners don't pile up

async function showOpenPhraseModal() {
  const overlayEl = document.getElementById('openPhraseModal');
  if (!overlayEl) return;

  if (!openPhraseModal) {
    openPhraseModal = new Modal(overlayEl);
    overlayEl.querySelector('.close-modal-btn')?.addEventListener('click', () => openPhraseModal.close());
  }
  const modal = openPhraseModal;
  openPhraseListeners?.abort();
  openPhraseListeners = new AbortController();
  const { signal } = openPhraseListeners;

  const listEl = byId('phraseList');
  const searchInput = byId('phraseSearchInput', HTMLInputElement);
  if (searchInput) searchInput.value = '';

  const createBtn = document.getElementById('openPhraseCreateBtn');
  if (createBtn) {
    const newCreateBtn = createBtn.cloneNode(true);
    createBtn.replaceWith(newCreateBtn);
    newCreateBtn.addEventListener('click', async () => {
      modal.close();
      const name = await createNewPhrase();
      if (name) updatePatternButtons();
    });
  }

  listEl.innerHTML = '<div class="phrase-list-loading">Loading…</div>';
  modal.open();
  if (searchInput) searchInput.focus();

  try {
    let names = [];
    if (await isAuthed()) {
      names = await dbListPatternNames();
    } else {
      const saved = getSavedPatterns();
      names = Object.keys(saved).sort((a, b) => a.localeCompare(b));
    }

    const current = getOpenPhraseName();

    function renderList(filter = '') {
      const filtered = filter
        ? names.filter(n => n.toLowerCase().includes(filter.toLowerCase()))
        : names;

      listEl.innerHTML = '';

      if (names.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'phrase-list-empty';
        empty.innerHTML = '<span>No saved phrases yet.</span>';
        listEl.appendChild(empty);
        return;
      }

      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'phrase-list-empty';
        empty.innerHTML = '<span>No matches.</span>';
        listEl.appendChild(empty);
        return;
      }

      filtered.forEach(name => {
        const isCurrent = name === current;
        const btn = document.createElement('button');
        btn.className = 'phrase-list-item' + (isCurrent ? ' current' : '');
        btn.innerHTML = `
          <svg class="phrase-item-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
          </svg>
          <span class="phrase-item-name">${escapeHtml(name)}</span>
          ${isCurrent ? '<span class="phrase-item-badge">open</span>' : ''}
        `;
        btn.addEventListener('click', async () => {
          modal.close();
          if (!await guardBeforeReplacingGrid('You have unsaved changes. Discard and open this phrase?')) return;
          await loadPatternByName(name);
          updatePatternButtons();
        });
        listEl.appendChild(btn);
      });
    }

    renderList();

    if (searchInput) {
      searchInput.addEventListener('input', () => renderList(searchInput.value), { signal });
    }

  } catch (err) {
    listEl.innerHTML = `<div class="phrase-list-empty" style="color:var(--danger,#e74c3c);">Failed to load: ${escapeHtml(err.message)}</div>`;
  }
}

async function exportAudio() {
  if (!canAccess(FEATURE.DOWNLOAD_WAV)) {
      Bus.emit(BUS_EVENT.SHOW_UPGRADE_MODAL, {
        feature: FEATURE.DOWNLOAD_WAV,
        featureId: 'feat-audio'
      });
      return;
    }
    const status = showProcess('Rendering audio…');
    try {
      const blob = await exportAudioWav();
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const name = getOpenPhraseName() || 'Pattern';
        a.download = `${name}.wav`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
      status.done('Downloaded');
    } catch (err) {
      console.error(err);
      status.fail('Export failed');
      await showCustomModal({
        title: 'Export Error',
        message: err.message || err,
        mode: 'alert'
      });
    }
}

/**
 * Initialize all controls and listeners
 */
export function initControls() {
  // 1. Get Elements
  patternSelect = byId('patternSelect', HTMLSelectElement);

  handBtn = byId('handBtn', HTMLButtonElement);
  presentBtn = document.getElementById('presentBtn');
  exitPresent = document.getElementById('exitPresent');
  micBtn = byId('micBtn', HTMLButtonElement);
  saveBtn = document.getElementById('saveBtn');
  renameBtn = document.getElementById('renameBtn');
  deleteBtn = document.getElementById('deleteBtn');
  exportBtn = document.getElementById('exportBtn');
  navDashboardBtn = document.getElementById('navDashboardBtn');
  importBtn = document.getElementById('importBtn');
  loadBtn = document.getElementById('loadBtn');

  setupGridControls(gridA);
  setupGridControls(gridB);

  // Quick-save button
  const quickSaveBtn = document.getElementById('quickSaveBtn');
  if (quickSaveBtn) {
    const updateQuickSave = () => {
      quickSaveBtn.classList.toggle('visible',
        hasUnsavedChanges() && !!getOpenPhraseName() && !autoSaveHandles());
    };
    Bus.on(BUS_EVENT.GRID_CHANGED, updateQuickSave);
    Bus.on(BUS_EVENT.GRID_RENDERED, updateQuickSave);
    Bus.on(BUS_EVENT.AUTOSAVE_TOGGLED, updateQuickSave);
    Bus.on(BUS_EVENT.PATTERN_SAVED, () => requestAnimationFrame(updateQuickSave));
    quickSaveBtn.addEventListener('click', saveOpenPhraseNow);
  }

  // Guest notice - Create an account to save phrases
  {
    let shown = false;
    const gridHasNotes = () => {
      if (!activeGrid?.innerLabels) return false;
      return activeGrid.innerLabels.some(l => {
        if (Array.isArray(l)) return l.some(sub => sub !== '');
        return l !== '';
      });
    };
    Bus.on(BUS_EVENT.GRID_CHANGED, async () => {
      const onStudio = document.body.classList.contains('route-studio');
      if (shown || currentUser || !onStudio || !gridHasNotes()) return;
      shown = true;
      const wantsToSignIn = await confirmCustom(
        "You can keep creating, but to save your creations, you'll need to create a free account otherwise it'll be lost when you leave.",
        "Let's make sure your creation isn't lost",
        'Sign Up / Sign In 👤',
        'Got it 👍'
      );
      if (wantsToSignIn) openAuthModal();
    });
  }

  // 2. Dropdown Setup
  const micDropdownMenu = document.getElementById('micDropdownMenu');
  setupDropdown(micBtn, micDropdownMenu);

  // Close dropdowns on outside click
  window.addEventListener('click', (e) => {
    if (micBtn && micDropdownMenu && !micBtn.contains(/** @type {Node} */ (e.target)) && !micDropdownMenu.contains(/** @type {Node} */ (e.target))) {
      micDropdownMenu.classList.remove('show');
    }
  });

  micBtn?.addEventListener('mouseover', () => {
    if (micDropdownMenu) {
      const rect = micBtn.getBoundingClientRect();
      micDropdownMenu.style.top = `${rect.bottom + 8}px`;
      micDropdownMenu.style.left = `${rect.left}px`;
      micDropdownMenu.classList.add('show');
    }
  });

  // 3. Grid Controls
  setupGridControls(gridA);
  setupGridControls(gridB);

  // Light/dark toggles (controls bar, account menu); same storage as Account Settings' switch.
  // Icon and label name the mode each one switches to.
  const themeToggles = qsa('[data-theme-toggle]');
  if (themeToggles.length) {
    const syncThemeToggles = () => {
      const dark = document.body.classList.contains('dark');
      themeToggles.forEach(btn => {
        qs('.theme-icon-moon', btn).toggleAttribute('hidden', dark);
        qs('.theme-icon-sun', btn).toggleAttribute('hidden', !dark);
        qs('.ctl-label', btn).textContent = dark ? 'Light mode' : 'Dark mode';
        btn.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
      });
    };
    themeToggles.forEach(btn => btn.addEventListener('click', () => {
      const on = !document.body.classList.contains('dark');
      document.body.classList.toggle('dark', on);
      localStorage.setItem('theme', on ? 'dark' : 'light');
    }));
    // Follows the theme however it changes (these toggles or Account Settings)
    new MutationObserver(syncThemeToggles).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    syncThemeToggles();
  }

  document.getElementById('dualModeBtn')?.addEventListener('click', () => {
    const visible = byId('measures-B').style.display !== 'none';
    setDualGrid(!visible);
  });

  // 4. Pattern Select
  patternSelect?.addEventListener('change', async () => {
    const picked = patternSelect.value;
    if (picked && picked !== getOpenPhraseName()
      && await guardBeforeReplacingGrid('You have unsaved changes. Discard them and load the new pattern?')) {
      await loadPatternByName(picked);
    }
    syncPhraseNameDisplay(); // back to the open phrase if it wasn't loaded
    updatePatternButtons();
  });

  // The phrase changed elsewhere, so edits were saved as a copy: explain the
  // first time, then just a short notice
  Bus.on(BUS_EVENT.PHRASE_KEPT_AS_COPY, ({ detail: { from, to } }) => {
    if (!localStorage.getItem(COPY_EXPLAINED_KEY)) {
      localStorage.setItem(COPY_EXPLAINED_KEY, '1');
      alert(`"${from}" was changed in another tab or on another device since you opened it here. `
        + `So that neither version is lost, your edits were saved as a copy: "${to}".\n\n`
        + 'If it happens again, you\'ll just see a short notice.', 'Saved as a copy');
      return;
    }
    showToast(`Saved as "${to}": "${from}" was changed elsewhere`, {
      duration: 8000,
      action: { label: 'Open original', onClick: () => openOriginal(from) },
    });
  });

  // Signing in: open the last-used phrase if the Studio grid is untouched
  onChange(userId, id => {
    if (id && getCurrentRoute() === 'studio') trackAppWork(refreshPatternSelect().then(openLastUsedPhrase));
  });

  // 5. Save / Load / Rename / Delete
  saveBtn?.addEventListener('click', async (e) => {
    if (e) e.stopPropagation();

    // Auth Check BEFORE prompt
    if (!(await isAuthed())) {
      await showCustomModal({
        title: 'Sign In Required',
        message: 'Please sign in or create an account to save patterns.',
        mode: 'alert'
      });
      openAuthModal();
      return;
    }

    const defaultName = `Phrase ${new Date().toLocaleString()}`;
    // Prefer the name actually showing (e.g. set by Chord Wheel's Send to
    // Studio, not yet a real saved option) over the backing select's value —
    // same precedence renameCurrentPhrase() already uses.
    const displayedName = document.getElementById('currentPhraseName')?.textContent?.trim();
    const name = await showCustomModal({
      title: 'Save As',
      message: 'Enter a name for your pattern:',
      mode: 'prompt',
      defaultValue: (displayedName && displayedName !== 'Untitled') ? displayedName : (getOpenPhraseName() || defaultName)
    });

    if (name) {
      await saveCurrentPatternAs(name);
    }
  });

  loadBtn?.addEventListener('click', async (e) => {
    if (e) e.stopPropagation();

    const selected = patternSelect?.value;
    if (!selected) {
      await showCustomModal({
        title: 'Notice',
        message: 'Please select a pattern to load.',
        mode: 'alert'
      });
      return;
    }

    if (!await guardBeforeReplacingGrid('You have unsaved changes. Discard them and load the new pattern?')) return;
    await loadPatternByName(selected);
    updatePatternButtons();
  });

  // New Phrase
  document.getElementById('newPhraseBtn')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    closeAccountDropdown();
    await createNewPhrase();
  });


  // Open Phrase
  document.getElementById('openPhraseBtn')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    closeAccountDropdown();
    await showOpenPhraseModal();
  });

  document.getElementById('gridPhraseNameBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = !!phraseContextMenuEl?.classList.contains('open');
    hidePhraseContextMenu();
    if (!isOpen) showPhraseContextMenu(e.currentTarget);
  });

  // Dismiss the phrase name context menu on outside click
  document.addEventListener('click', (e) => {
    if (
      phraseContextMenuEl &&
      phraseContextMenuEl.classList.contains('open') &&
      !targetEl(e).closest('#gridPhraseContextMenu') &&
      !targetEl(e).closest('#gridPhraseNameBtn')
    ) {
      hidePhraseContextMenu();
    }
  });

  // Close submenus when account dropdown is closed (outside click)
  document.addEventListener('click', (e) => {
    const dropdown = document.getElementById('accountDropdownMenu');
    if (!dropdown?.classList.contains('show')) {
      document.getElementById('adminSubmenu')?.classList.remove('open');
      document.getElementById('adminMenuBtn')?.setAttribute('aria-expanded', 'false');
    }
  });

  renameBtn?.addEventListener('click', async (e) => {
    if (e) e.stopPropagation();
    await renameCurrentPhrase();
  });

  deleteBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    deleteCurrentPhrase();
  });

  exportBtn?.addEventListener('click', async (e) => {
    if (e) e.stopPropagation();

    const data = JSON.stringify(serializePattern(), null, 2);
    try {
      await navigator.clipboard.writeText(data);
      await showCustomModal({
        title: 'Exported',
        message: 'Pattern JSON copied to clipboard.',
        mode: 'alert'
      });
    } catch {
      await showCustomModal({
        title: 'Copy JSON',
        message: 'Manually copy the following text:',
        mode: 'prompt',
        defaultValue: data
      });
    }
  });

  importBtn?.addEventListener('click', async (e) => {
    if (e) e.stopPropagation();

    if (!await guardBeforeReplacingGrid('You have unsaved changes. Discard them and proceed with import?')) return;

    const raw = await showCustomModal({
      title: 'Import Pattern',
      message: 'Paste pattern JSON here:',
      mode: 'prompt'
    });

    if (!raw) return;

    try {
      const obj = JSON.parse(raw);
      await releaseOpenPhrase(); // opens unsaved: never into (or over) the open phrase
      await applyPattern(obj);
      showUnsavedPhrase(obj.name || 'Imported');

      const wantSave = await showCustomModal({
        title: 'Import Success',
        message: 'Loaded! Save this pattern to your cloud list?',
        mode: 'confirm'
      });

      if (wantSave) {
        if (!(await isAuthed())) {
          await showCustomModal({
            title: 'Sign In Required',
            message: 'Please sign in or create an account to save patterns.',
            mode: 'alert'
          });
          openAuthModal();
          return;
        }
        const suggested = obj.name || `Imported ${new Date().toLocaleString()}`;
        const name = await showCustomModal({
          title: 'Save Imported Pattern',
          message: 'Enter a name for this pattern:',
          mode: 'prompt',
          defaultValue: suggested
        });

        if (name) await saveCurrentPatternAs(name);
      }
    } catch {
      await showCustomModal({
        title: 'Error',
        message: 'That did not parse as valid JSON.',
        mode: 'alert'
      });
    }
  });

  // 6. Generic Controls — tsBeats / tsSub listeners are wired in initNotePlayer

  handBtn?.addEventListener('click', () => {
    const on = !document.body.classList.contains('handSplit');
    document.body.classList.toggle('handSplit', on);
    localStorage.setItem('handSplit', on ? 'on' : 'off');
    handBtn.classList.toggle('active', on);
    handBtn.textContent = on ? 'Left/Right: On' : 'Left/Right: Off';
  });

  presentBtn?.addEventListener('click', async () => {
    const on = !document.body.classList.contains('present');
    await setPresentation(on);
  });

  exitPresent?.addEventListener('click', async () => await setPresentation(false));

  const labelNotationBtn = document.getElementById('labelNotationBtn');
  labelNotationBtn?.addEventListener('click', () => {
    const newVal = (labelNotation === 'musical') ? 'numeric' : 'musical';
    setLabelNotation(newVal);
    updateNotationUI();
    renderAllMeasures(gridA);
    renderAllMeasures(gridB);
    if (typeof updateUserGridLabelNotation === 'function') {
      updateUserGridLabelNotation(newVal);
    }
  });

  document.addEventListener('labelNotationChanged', (e) => {
    const newVal = e.detail;
    if (newVal && newVal !== labelNotation) {
      setLabelNotation(newVal);
      updateNotationUI();
      renderAllMeasures(gridA);
      renderAllMeasures(gridB);
    }
  });

  // navDashboardBtn is now an <a data-route="dashboard"> — navigation handled by router

  // eslint-disable-next-line no-unused-vars
  async function openLegacyDashboard() {
    if (hasUnsavedChanges()) {
      const ok = await showCustomModal({
        title: 'Unsaved Changes',
        message: 'Discard changes and return to dashboard?',
        mode: 'confirm'
      });
      if (ok) window.location.hash = '#dashboard';
    } else {
      window.location.hash = '#dashboard';
    }
  }

  // 7. Sticking Mode
  const stickingBtn = document.getElementById('stickingBtn');
  const flipHandsBtn = document.getElementById('flipHandsBtn');
  stickingBtn?.addEventListener('click', () => {
    setEditHandsMode(!editHandsMode);
    stickingBtn.classList.toggle('active', editHandsMode);
    if (editHandsMode) {
      document.body.dataset.cursor = 'hand';
      if (flipHandsBtn) flipHandsBtn.style.display = 'inline-block';
    } else {
      delete document.body.dataset.cursor;
      if (flipHandsBtn) flipHandsBtn.style.display = 'none';
    }
  });

  flipHandsBtn?.addEventListener('click', () => {
    const r = getRange();
    if (HistoryManager) HistoryManager.pushState();
    if (r) invertRange(r.start, r.end);
    else invertFollowing(activeGrid.caretIndex || 0);
  });

  // 8. Transports Logic
  const setupAllTransports = () => {
    const containers = qsa('.transport-container');
    const template = byId('transport-template', HTMLTemplateElement);
    if (!template) return;
    containers.forEach(container => {
      if (container.querySelector('.t-play-btn')) return;
      const clone = template.content.cloneNode(true);
      container.appendChild(clone);
      const gridId = container.dataset.grid || 'A';
      const ctx = (gridId === 'B') ? gridB : gridA;
      new TransportUI(ctx, container);
    });
  };

  setupAllTransports();

  addTickObserver((ctx) => {
    TransportRegistry.updateAll(ctx || gridA);
  });

  document.addEventListener('playbackStateChange', (e) => {
    const ctx = e.detail?.grid || gridA;
    TransportRegistry.updateAll(ctx);
  });

  updateNotationUI();
  updatePatternButtons();
}