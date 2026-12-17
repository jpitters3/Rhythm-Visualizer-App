// SAVE / LOAD PATTERNS WITH SUPABASE
import { alert, confirm } from '../ui/alert.js';
import { supabase } from '../core/supabase-client.js';
import { isAuthed } from '../core/auth.js';
import { currentUser } from '../core/state.js';
import { gridA, gridB, cloneSections } from './grid-context.js';
import { start, stop, setBeats, setSubdivision } from './noteplayer.js';
import { migratePatternState } from './rhythm-core.js';
import { renderAllMeasures, clearSelection, setDualGrid } from './notegrid.js';
import { TransportRegistry } from './transport-ui.js';
import { Bus, BUS_EVENT } from '../core/bus.js';
import { MOBILE_MAX_WIDTH } from '../core/config.js';
import { trackAppWork } from '../core/app-ready.js';
import { byId } from '../core/dom.js';
import { get } from 'svelte/store';
import { openPhrase, getOpenPhraseName, nextVersionName } from './open-phrase.js';

export const STORAGE_KEY = 'groovepan_patterns';
export const LAST_USED_KEY = 'groovepan_last_pattern';

// When set, syncPhraseNameDisplay always shows this name regardless of patternSelect.
// Used when viewing a shared phrase (not in the user's saved list).
let phraseNameOverride = null;

export function setPhraseNameOverride(name) {
  phraseNameOverride = name || null;
}

export function getPhraseNameOverride() {
  return phraseNameOverride;
}

// Shows the open phrase's name, or a name for what's on screen (a composition
// section, a lesson phrase). Showing a name never opens that phrase.
/** @param {string | null} [name] */
export function syncPhraseNameDisplay(name) {
  const openName = getOpenPhraseName();
  const patternSelect = byId('patternSelect', HTMLSelectElement);
  if (patternSelect) patternSelect.value = openName;
  const label = phraseNameOverride || name || openName || 'Untitled';
  for (const id of ['currentProjectName', 'currentPhraseName', 'gridPhraseName']) {
    const el = document.getElementById(id);
    if (el) el.textContent = label;
  }
}

let lastSavedState = ''; // Snapshot for data loss prevention

export function hasUnsavedChanges() {
  if (!lastSavedState) return false;
  if (typeof serializePattern !== 'function') return false;
  const current = JSON.stringify(serializePattern());
  return current !== lastSavedState;
}

export function snapshotCurrentState() {
  if (typeof serializePattern === 'function') {
    lastSavedState = JSON.stringify(serializePattern());
  }
}

// currentUser can lag the live session just after sign-in; without a user id a
// query by user_id silently returns nothing
async function sessionUserId() {
  return currentUser?.id ?? (await supabase.auth.getUser()).data?.user?.id;
}

export async function dbListPatternNames() {
  const userId = await sessionUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from('patterns')
    .select('name')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (error) throw error;
  return (data || []).map(r => r.name);
}

export async function dbListPatternsWithData() {
  const { data, error } = await supabase
    .from('patterns')
    .select('name, data')
    .eq('user_id', currentUser?.id)
    .order('updated_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

/** @param {string} name The user's own phrase, for opening it; null if there's none */
export async function dbLoadPatternRow(name) {
  const { data, error } = await supabase
    .from('patterns')
    .select('id, data, updated_at')
    .eq('user_id', await sessionUserId() ?? '')
    .eq('name', name)
    .maybeSingle();

  if (error) throw error;
  return data;
}

// Version history (pattern_versions: kept by a database trigger, and on Save).
// The list has no notes; a version's notes load when it's shown.
/** @param {string} patternId Newest first */
export async function dbListPatternVersions(patternId) {
  const { data, error } = await supabase
    .from('pattern_versions')
    .select('id, saved_at, kind')
    .eq('pattern_id', patternId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** @param {string} id */
export async function dbLoadPatternVersion(id) {
  const { data, error } = await supabase.from('pattern_versions').select('data').eq('id', id).single();
  if (error) throw error;
  return /** @type {import('../types/app').PhraseState} */ (data.data);
}

// A manual Save keeps the phrase as saved, labelled "Saved"
/** @param {string} patternId @returns {Promise<boolean>} false: no change since the newest version */
export async function dbKeepPatternCheckpoint(patternId) {
  const { data, error } = await supabase.rpc('keep_pattern_checkpoint', { p_pattern_id: patternId });
  if (error) throw error;
  return data;
}

// Puts a version back; the phrase as it was is kept as a version first
/** @param {string} id */
export async function dbRestorePatternVersion(id) {
  const { error } = await supabase.rpc('restore_pattern_version', { p_version_id: id });
  if (error) throw error;
}

/** @returns {Promise<import('../types/app').PhraseState | null>} */
export async function dbLoadPatternByName(name) {
  const { data, error } = await supabase
    .from('patterns')
    .select('data')
    .eq('name', name)
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return /** @type {import('../types/app').PhraseState | null} */ (data?.data || null);
}

/**
 * @param {string} name
 * @param {import('../types/app').PhraseState} stateObj
 * @returns {Promise<false | SavedPhrase>} false if an overwrite was declined; a copy's
 *   name differs from `name` (the open phrase had changed elsewhere)
 */
export async function dbSavePattern(name, stateObj, source = 'manual', { replace = false } = {}) {
  const open = get(openPhrase);
  if (replace && open?.updatedAt && open.name === name) return saveOpenPhrase(stateObj, source);

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  // replace: the caller is re-saving the phrase it has open, so don't ask.
  // Otherwise warn before an existing phrase with this name is overwritten.
  const { data: existing } = replace ? { data: null } : await supabase
    .from('patterns')
    .select('name')
    .eq('user_id', user.id)
    .eq('name', name)
    .maybeSingle();

  if (existing) {
    const ok = await confirm(`A phrase named "${name}" already exists. Overwrite it?`);
    if (!ok) return false;
  }

  const row = {
    user_id: user.id,
    name,
    data: stateObj,
    source,
    updated_at: new Date().toISOString(),
  };

  const { data: saved, error } = await supabase
    .from('patterns')
    .upsert(row, { onConflict: 'user_id,name' })
    .select('id, name, updated_at')
    .single();

  if (error) throw error;
  lastSavedState = JSON.stringify(stateObj);
  if (name === getOpenPhraseName()) {
    openPhrase.set({ name, id: saved.id, updatedAt: saved.updated_at });
  }
  return saved;
}

/** @typedef {{ id: string, name: string, updated_at: string }} SavedPhrase */

// Saves of the open phrase run one at a time, so each sees the last one's
// save time and the tab never mistakes its own save for a change elsewhere
/** @type {Promise<unknown>} */
let openPhraseWrites = Promise.resolve();
/** @type {Map<string, string>} a phrase's id → the copy its edits went to */
const copiedTo = new Map();

/** @param {import('../types/app').PhraseState} stateObj @param {string} source */
function saveOpenPhrase(stateObj, source) {
  const asCalled = /** @type {import('../types/app').OpenPhrase} */ (get(openPhrase));
  /** @type {Promise<SavedPhrase>} */
  const write = openPhraseWrites.then(() => writeUnlessChanged(asCalled, stateObj, source));
  openPhraseWrites = write.catch(() => {});
  return write;
}

// Writes only if the phrase is as this tab last saw it. If it changed elsewhere
// (another tab or device, or was renamed or deleted), the edits go to a copy.
/** @param {import('../types/app').OpenPhrase} asCalled @param {import('../types/app').PhraseState} stateObj @param {string} source */
async function writeUnlessChanged(asCalled, stateObj, source) {
  const now = get(openPhrase);
  // Still open (maybe as the copy an earlier save made): use its latest save time
  const isOpen = !!now && (now.id === asCalled.id || now.id === copiedTo.get(asCalled.id ?? ''));
  const phrase = isOpen && now ? now : asCalled;

  const { data: saved, error } = await supabase
    .from('patterns')
    .update({ data: stateObj, source, updated_at: new Date().toISOString() })
    .eq('id', phrase.id ?? '')
    .eq('updated_at', phrase.updatedAt ?? '')
    .select('id, name, updated_at')
    .maybeSingle();
  if (error) throw error;
  if (!saved) return keepAsCopy(phrase, stateObj, source, isOpen);

  lastSavedState = JSON.stringify(stateObj);
  if (isOpen) openPhrase.set({ name: saved.name, id: saved.id, updatedAt: saved.updated_at });
  return saved;
}

/**
 * @param {import('../types/app').OpenPhrase} from
 * @param {import('../types/app').PhraseState} stateObj
 * @param {string} source
 * @param {boolean} isOpen
 */
async function keepAsCopy(from, stateObj, source, isOpen) {
  const name = nextVersionName(from.name, await dbListPatternNames());
  const { data: saved, error } = await supabase
    .from('patterns')
    .insert({ user_id: await sessionUserId() ?? '', name, data: stateObj, source, updated_at: new Date().toISOString() })
    .select('id, name, updated_at')
    .single();
  if (error) throw error;

  copiedTo.set(from.id ?? '', saved.id);
  if (isOpen) {
    lastSavedState = JSON.stringify(stateObj);
    openPhrase.set({ name: saved.name, id: saved.id, updatedAt: saved.updated_at });
    localStorage.setItem(LAST_USED_KEY, saved.name);
  }
  Bus.emit(BUS_EVENT.PHRASE_KEPT_AS_COPY, { from: from.name, to: saved.name });
  trackAppWork(refreshPatternSelect());
  return saved;
}

/** @param {Promise<boolean> | Promise<string[]>} promise */
function withTimeout(promise, ms = 3000, label = 'timeout') {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(label)), ms)),
  ]);
}


/** @param {string} name */
export async function dbDeletePattern(name) {
  // Since RLS is on, we don't strictly need user_id in .eq() if calling delete() on own rows,
  // but it's safer to rely on RLS + name logic.
  const { error } = await supabase
    .from('patterns')
    .delete()
    .eq('name', name);

  if (error) throw error;
}

/**
 * @param {string} oldName
 * @param {string} newName
 */
export async function dbRenamePattern(oldName, newName) {
  // rename = update name (unique per user enforced)
  const { error } = await supabase
    .from('patterns')
    .update({ name: newName, updated_at: new Date().toISOString() })
    .eq('name', oldName);

  if (error) throw error;
}


// ===== SAVE / LOAD =====
export function getSavedPatterns() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function setSavedPatterns(obj) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
}

// Let go of the open phrase before replacing the grid with something else, so
// nothing (auto-save, Save) can write the new content under the old name
export function detachOpenPhrase() {
  openPhrase.set(null);
  syncPhraseNameDisplay();
}

// Names content that isn't a saved phrase, letting go of the open one
/** @param {string | null} [name] */
export function showUnsavedPhrase(name) {
  openPhrase.set(null);
  syncPhraseNameDisplay(name);
}

export function updatePatternButtons() {
  const patternSelect = byId('patternSelect', HTMLSelectElement);
  const renameBtn = byId('renameBtn', HTMLButtonElement);
  const deleteBtn = byId('deleteBtn', HTMLButtonElement);

  if (!patternSelect) return;

  const hasSelection = !!patternSelect.value;
  if (renameBtn) renameBtn.disabled = !hasSelection;
  if (deleteBtn) deleteBtn.disabled = !hasSelection;
}

// Rebuilds the phrase list. Never changes which phrase is open.
/** @returns {Promise<string[]>} the names listed */
export async function refreshPatternSelect() {
  const patternSelect = byId('patternSelect', HTMLSelectElement);
  if (!patternSelect) return [];

  try {
    /** @type {string[]} */
    let names = [];
    let loadLocal = true;

    // Try cloud first if supabase exists
    if (typeof supabase !== 'undefined') {
      let authed = false;
      try {
        authed = await withTimeout(isAuthed(), 3000, 'auth-check');
      } catch (e) {
        console.warn('Auth check failed or timed out, falling back to local patterns:', e);
      }
      if (authed) {
        loadLocal = false;
        try {
          const cloudNames = await withTimeout(dbListPatternNames(), 8000, 'list-patterns');
          names = cloudNames || [];
        } catch (e) {
          // A signed-in user's phrases live in the cloud, not localStorage —
          // keep what's already listed (plus the one just saved) rather than
          // showing an empty local list that looks like their saves vanished.
          console.warn('Cloud pattern list failed or timed out, keeping current list:', e);
          names = [...patternSelect.options].map(o => o.value).filter(Boolean);
          const openName = getOpenPhraseName();
          if (openName && !names.includes(openName)) names.push(openName);
        }
      }
    }

    if (loadLocal) {
      names = Object.keys(getSavedPatterns());
    }
    names.sort((a, b) => a.localeCompare(b));

    patternSelect.innerHTML = '';

    if (names.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '(no saved patterns)';
      patternSelect.appendChild(opt);
      updatePatternButtons();
      syncPhraseNameDisplay();
      return names;
    }

    for (const name of names) {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      patternSelect.appendChild(opt);
    }

    syncPhraseNameDisplay();
    updatePatternButtons();
    return names;
  } catch (err) {
    console.error('refreshPatternSelect error:', err);
    return [];
  }
}

/** @returns {import('../types/app').PhraseState} */
export function serializePattern(ctx = gridA) {
  // On mobile, the grid runs at subdivision=1 with a scaled-up BPM.
  // Reverse that normalization before persisting so saved data matches the
  // original phrase (subdivision restored, BPM divided back down).
  let subdivision = ctx.subdivision;
  let bpm = Number(ctx.bpm);
  if (window.innerWidth <= MOBILE_MAX_WIDTH && ctx.mobileOriginalSubdivision) {
    subdivision = ctx.mobileOriginalSubdivision;
    bpm = Math.round(bpm / ctx.mobileOriginalSubdivision);
  }

  // Deep-copy per-step values: a chord/multi cell's label (and per-slot hands)
  // is an array. A plain slice() would share those arrays with the live grid,
  // so a later in-place sub-note edit would silently mutate this snapshot too
  // (breaking undo/redo and the dirty check for chords).
  const cloneSteps = arr => (arr ? arr.map(v => (Array.isArray(v) ? v.slice() : v)) : []);

  const state = {
    version: 'v1.0',
    beats: ctx.beats,
    subdivision,
    bpm,
    handSplit: document.body.classList.contains('handSplit'),
    steps: ctx.stepsPerMeasure,
    measures: ctx.measures,
    labels: cloneSteps(ctx.innerLabels),
    hands: cloneSteps(ctx.innerHands),
    flams: cloneSteps(ctx.innerFlams),
    tags: ctx.tags ? ctx.tags.slice() : [],
  };
  addSections(state, ctx);

  // If serializing Grid A, check if Dual Mode is active to include Grid B
  if (ctx === gridA) {
    const isDual = document.getElementById('dualModeBtn')?.classList.contains('active');
    if (isDual && gridB) {
      state.gridB = {
        beats: gridB.beats,
        subdivision: gridB.subdivision,
        bpm: Number(gridB.bpm),
        measures: gridB.measures,
        labels: cloneSteps(gridB.innerLabels),
        hands: cloneSteps(gridB.innerHands),
        flams: cloneSteps(gridB.innerFlams),
      };
      addSections(state.gridB, gridB);
    }
  }

  return state;
}

// Omitted when no measure has a section, so older phrases serialize unchanged
/** @param {import("./grid-context.js").GridContext} ctx */
function addSections(state, ctx) {
  const list = (ctx.measureSections || []).slice(0, ctx.measures);
  if (list.some(Boolean)) state.measureSections = cloneSections(list);
}

// On mobile, force subdivision to 1 (quarter notes) regardless of what the
// pattern was saved with. The BPM is scaled up proportionally so every step
// plays at exactly the same duration as the original.
// e.g. subdivision=2, bpm=120 → subdivision=1, bpm=240
/** @param {Partial<import("../types/app").PhraseState>} state */
function normalizeMobileSubdivision(state) {
  if (window.innerWidth > MOBILE_MAX_WIDTH) return;
  const sub = state.subdivision ?? 2;
  if (sub <= 1) return;
  state.bpm = Math.round((state.bpm ?? 120) * sub);
  state.subdivision = 1;
}

/**
 * @param {Partial<import('../types/app').PhraseState>} state Stored phrase data, any version (validated and migrated here)
 * @returns {Promise<boolean>} false if the data wasn't a phrase (the grid is unchanged)
 */
export async function applyPattern(state, ctx = gridA) {
  if (!state || !Array.isArray(state.labels)) {
    console.error('Invalid pattern state:', state);
    await alert('That pattern JSON does not look valid.');
    return false;
  }

  // migratePatternState/normalizeMobileSubdivision mutate top-level fields
  // in place — clone first so a caller's own object (e.g. courses.js's
  // cached lesson.pattern_json, reused across every visit to that lesson)
  // doesn't get permanently corrupted by the first load's mobile BPM
  // doubling and subdivision collapse.
  const labels = state.labels;
  state = { ...state };

  // Migrate old format ({ mode, timeSignature }) to new ({ beats, subdivision })
  migratePatternState(state);
  // Mobile: collapse to quarter-note grid, scale BPM to compensate.
  // Store original subdivision from the phrase before normalization so we can
  // reverse it on save.
  if (window.innerWidth <= MOBILE_MAX_WIDTH && (state.subdivision ?? 2) > 1) {
    ctx.mobileOriginalSubdivision = state.subdivision ?? 2;
  } else {
    ctx.mobileOriginalSubdivision = null;
  }
  normalizeMobileSubdivision(state);

  const wasPlaying = ctx.playing;
  if (wasPlaying) stop(ctx);

  if (state.beats) setBeats(state.beats, ctx);
  if (state.subdivision) setSubdivision(state.subdivision, ctx);

  if (typeof state.handSplit === 'boolean') {
    document.body.classList.toggle('handSplit', state.handSplit);
    localStorage.setItem('handSplit', state.handSplit ? 'on' : 'off');
    const handBtn = document.getElementById('handBtn');
    if (handBtn) {
      handBtn.classList.add('active');
      handBtn.textContent = state.handSplit ? 'Left/Right: On' : 'Left/Right: Off';
    }
  }

  if (typeof state.bpm === 'number' && !Number.isNaN(state.bpm)) {
    ctx.bpm = Math.max(40, Math.min(400, Math.round(state.bpm)));
    if (TransportRegistry) {
      TransportRegistry.updateAll(ctx);
    }
  }

  // Apply labels across all steps
  // Migration: Convert legacy 'D' labels to 'Ding'
  ctx.innerLabels = labels.map(lbl => {
    if (Array.isArray(lbl)) {
      return lbl.map(sub => sub === 'D' ? 'Ding' : sub);
    }
    return lbl === 'D' ? 'Ding' : lbl;
  });

  // Copy (don't alias) — `state` may be a history snapshot that stays on the
  // undo/redo stack; a later in-place edit must not reach back into it.
  ctx.innerHands = Array.isArray(state.hands)
    ? state.hands.map(v => (Array.isArray(v) ? v.slice() : v))
    : Array(ctx.innerLabels.length).fill(null);
  ctx.innerFlams = Array.isArray(state.flams)
    ? state.flams.slice()
    : Array(ctx.innerLabels.length).fill('');

  ctx.measureSections = cloneSections(state.measureSections);

  // Apply Tags
  ctx.tags = Array.isArray(state.tags) ? state.tags.slice() : [];

  // Dual Grid Handling
  if (ctx === gridA) {
    if (state.gridB) {
      setDualGrid(true);
      await applyPattern(state.gridB, gridB);
    } else {
      setDualGrid(false);
    }
    // Snapshot before render so GRID_RENDERED listeners see a clean state
    lastSavedState = JSON.stringify(serializePattern());
    syncPhraseNameDisplay();
  }

  renderAllMeasures(ctx);

  clearSelection(ctx);

  if (wasPlaying) start(ctx);
  return true;
}

export async function ensureHasSelection() {
  const name = getOpenPhraseName();
  if (!name) {
    await alert('Select a saved pattern first.');
    return false;
  }
  return true;
}

// Event Bus Listener: Pattern Refresh
Bus.on(BUS_EVENT.PATTERN_REFRESH_NEEDED, () => trackAppWork(refreshPatternSelect()));