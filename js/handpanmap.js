import { setCaret } from './range-selection.js';
import { spellNote, escapeHtml, edgeFunctionError } from './utils.js';
import { Modal } from './modal.js';
import { Sidepanel, updateBodySidebarClass, setLastSidebarType, registerPanelOpener } from './sidepanel.js';
import { updateUserLabelPreference, currentProfile, loadCurrentProfile } from './profile.js';
import { writeToSession, clampIndex, getAutoAdvance, advanceSelection } from './compose-mode.js';
import { preloadScaleSamples, noteForLabel, isDownbeatStep, registerHighlighter, playNoteByLabel, intervalMs } from './noteplayer.js';
import { SCALES, SCALE_KEY_LOCAL, BASE_PATH } from './config.js';
import { currentUser, isAdminUser, getScale, getSelectedScaleName, setSelectedScaleName, setCurrentScale } from './state.js';
import { supabase } from './supabase-client.js';
import { enterCalibrationMode } from './calibration.js';
import { startGuidedCalibration } from './guided-calibration.js';
import { activeGrid } from './grid-context.js';
import { Bus, BUS_EVENT } from './bus.js';
import { setBeatToGhost, renderAllMeasures, updateGridLabels, assignChordToSelectedCell } from './notegrid.js';
import { isAuthed } from './auth.js';
import { canAccess, FEATURE } from './gated-feature.js';
import { alert, confirm } from './alert.js';
import { setChordShapeLayout } from './chord-shape-diagram.js';
import { preparePhoto, uploadHandpanPhoto, useThumbnail, UNREADABLE_PHOTO } from './handpan-photo.js';
import { importHandpanFromLink } from './handpan-import.js';
import { openHandpanShareDialog, showSharedHandpanPreview, addSharedHandpan, closeSharedHandpanPreview, rotateStyle } from './handpan-share.js';

// DOM Elements (previously globals)
let handpanImg, scaleSelect, scaleStatus, handpanColorSelect, showOctaveCheck, showOctaveRow, ghostBtn, ghostBackBtn, ghostFwdBtn, handpanSection, handpanOverlay;
let handpanWrapBottom, handpanImgBottom, handpanOverlayBottom;

/* Mapped to nine-note-handpan-numbered.png */
const HANDPAN_MAP_SKETCH = {
  "Ding": { x: 50.5, y: 47.8, r: 12 },
  "1": { x: 62.1, y: 76.2, r: 12 },
  "2": { x: 34.8, y: 74.5, r: 12 },
  "3": { x: 78.7, y: 57.5, r: 11 },
  "4": { x: 20.4, y: 54.8, r: 11 },
  "5": { x: 76.6, y: 35, r: 10 },
  "6": { x: 23.5, y: 32.3, r: 10 },
  "7": { x: 60.5, y: 18.5, r: 9 },
  "8": { x: 39.3, y: 18.2, r: 9 },
  "T_R": { x: 60.3, y: 56.9, r: 5 },
  "T_L": { x: 40.7, y: 56.9, r: 5 },
  "S_R": { x: 94.1, y: 45.7, r: 7 },
  "S_L": { x: 5.9,  y: 45.7, r: 7 },
};

const HANDPAN_MAP_BRONZE = {
  "Ding": { x: 48.1, y: 45.6, r: 12 },
  "1": { x: 58.9, y: 75.7, r: 10 },
  "2": { x: 34.4, y: 75.3, r: 10 },
  "3": { x: 77.9, y: 59.2, r: 10 },
  "4": { x: 17.9, y: 55.9, r: 10 },
  "5": { x: 77.5, y: 34.8, r: 9 },
  "6": { x: 21.1, y: 32.6, r: 9 },
  "7": { x: 60, y: 18.8, r: 8 },
  "8": { x: 38.3, y: 18.6, r: 8 },
  "T_R": { x: 61.1, y: 56.3, r: 7 },
  "T_L": { x: 38.9, y: 56.3, r: 7 },
  "S_R": { x: 93.3, y: 47.9, r: 6 },
  "S_L": { x: 6.7,  y: 47.9, r: 6 },
};

export let HANDPAN_MAP = HANDPAN_MAP_BRONZE;

// const HANDPAN_IMG_SKETCH = 'nine-note-handpan-numbered.png';
const HANDPAN_IMG_SKETCH_EMPTY = 'handpan-empty-notes.png';
const HANDPAN_IMG_BRONZE = 'handpan-for-groovepan.png';


const handpanDots = new Map();
let perimSvgEl = null; // reference to the active perimeter SVG for arc calibration

// Bottom notes rendered as perimeter arcs (currentHandpanSide === 'perimeter')
// sit at a computed point on the rim, not at their raw HANDPAN_MAP x/y — see
// buildPerimeterSvg(). Consumers outside this file (e.g. the virtual hands
// overlay) that need a note's actual ON-SCREEN position, not just its
// calibrated one, should go through getDisplayPosition() below rather than
// reading HANDPAN_MAP directly.
const perimeterPositions = new Map();
// .hp-perimeter-svg spans the *entire* .handpan-wrap box (padding included —
// see css/handpanmap.css), so its 0-100 viewBox maps to the full wrap, not
// just the image. .handpan-wrap's padding is a fixed pixel amount (22px),
// so "just past the image edge" is NOT a constant percentage of that 0-100
// space — it depends on the wrap's current pixel size. A single hardcoded
// radius can only be right at one particular wrap size, which is why
// bottom-note pucks/labels drifted out of alignment as the panel-resize
// divider shrinks or grows the pan. getPerimeterArcR() recomputes it live
// instead, mirroring the DOT_FONT_RATIO/updateDotFontSizes() approach below.
const HANDPAN_WRAP_PADDING_PX = 22; // keep in sync with .handpan-wrap padding
const PERIMETER_ARC_MARGIN_PX = 6;  // gap pushing pucks just outside the image edge

function getPerimeterArcR() {
  const wrap = document.getElementById('handpanWrap');
  const wrapSize = wrap?.getBoundingClientRect().width;
  if (!wrapSize) return 48.5; // fallback before layout is measurable

  const imageEdgePercent = 50 * (wrapSize - 2 * HANDPAN_WRAP_PADDING_PX) / wrapSize;
  const marginPercent = (PERIMETER_ARC_MARGIN_PX / wrapSize) * 100;
  return imageEdgePercent + marginPercent;
}

/** A note's current on-screen position — the perimeter-arc projection for a
 *  bottom note shown as a puck, or its plain HANDPAN_MAP x/y otherwise. */
export function getDisplayPosition(note) {
  return perimeterPositions.get(note) || HANDPAN_MAP[note];
}

/** True when `note` is currently rendered as a rim puck (perimeter arc). Its
 *  getDisplayPosition() is then in 0-100 units of .handpan-wrap (padding
 *  included), whereas a plain HANDPAN_MAP note is 0-100 of #handpanOverlay
 *  (the image area, inset from the wrap by its padding). */
export function isPerimeterNote(note) {
  return perimeterPositions.has(note);
}

/** 'top' | 'bottom' | 'perimeter' — which handpan face is currently drawn. */
export function getHandpanSide() {
  return currentHandpanSide;
}

/** A note's raw x position (0-100, left→right), or null if unknown — used
 *  to order exactly-two-note chords by physical left/right rather than
 *  assuming they share a hand. */
export function getNoteX(note) {
  const pos = HANDPAN_MAP[note];
  return pos ? pos.x : null;
}

let chordTestMode = false;
export function isChordTestMode() { return chordTestMode; }

let overlayPitches = false;
let overlayNumbers = false;
let hpMapSaveTimeout = null;
let currentHandpanSide = 'top'; // 'top' or 'bottom'
let mountedHandpanData = null; // Store current handpan data for flipping

// Custom Handpan Cache
let customHandpansCache = [];

let handpanLoadingOverlay = null;

function setHandpanLoading(on) {
  if (!handpanLoadingOverlay) handpanLoadingOverlay = document.getElementById('handpanLoading');
  if (handpanLoadingOverlay) {
    if (on) {
      handpanLoadingOverlay.classList.add('active');
      handpanImg?.classList.add('loading');
      handpanOverlay?.classList.add('loading');
    } else {
      handpanLoadingOverlay.classList.remove('active');
      handpanImg?.classList.remove('loading');
      handpanOverlay?.classList.remove('loading');
    }
  }
}

/**
 * Centralized helper to change handpan image with guaranteed synchronization.
 */
function changeHandpanImage(src, onDone) {
  setHandpanLoading(true);

  // Ensure we show the loading overlay for at least a brief moment for UX smoothness
  const minLoadingTime = 400;
  const startTime = Date.now();

  const finalize = () => {
    const elapsed = Date.now() - startTime;
    const remaining = Math.max(0, minLoadingTime - elapsed);

    // Double rAF to ensure browser has processed the layout of the new image
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        // Extra tiny timeout to be absolutely sure the layout engine has updated height
        setTimeout(() => {
          if (onDone) onDone();
          buildHandpanOverlay();
          setHandpanLoading(false);
          handpanImg.onload = null;
          handpanImg.onerror = null;
        }, Math.max(remaining, 50));
      });
    });
  };


  handpanImg.onload = finalize;
  handpanImg.onerror = finalize; // Fallback on error
  handpanImg.src = src;
}

/* ==== Save and load scales locally and in db ==== */

export function saveScaleLocal(name) {
  if (!name || name === '') return;
  localStorage.setItem(SCALE_KEY_LOCAL, name);
}

export function loadScaleLocal() {
  return localStorage.getItem(SCALE_KEY_LOCAL);
}

export async function saveScaleRemote(name) {
  if (!currentUser) return;
  if (!supabase) return;

  const { error } = await supabase.from('profiles').upsert(
    { user_id: currentUser.id, handpan_scale: name },
    { onConflict: 'user_id' }
  );
  if (!error && currentProfile?.user_id === currentUser.id) currentProfile.handpan_scale = name;
}

export async function loadScaleRemote() {
  if (!currentUser) return null;
  await loadCurrentProfile();
  return currentProfile?.handpan_scale || null;
}

export async function loadAllUserCustomHandpans() {
  console.log('LOADING CUSTOM HANDPANDS...');
  if (!currentUser) return;

  const { data, error } = await supabase
    .from('user_handpans')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });

  if (data) {
    customHandpansCache = data;
    console.log('Render custom handpan options:', customHandpansCache);
    renderCustomOptions();

    // Only apply if the currently selected scale (from init/profile) is a custom one we just loaded.
    // This prevents overriding the user's choice on background refreshes,
    // while ensuring Custom Scales load correctly on initial startup.
    const currentSelection = getSelectedScaleName();
    if (currentSelection && currentSelection.startsWith('custom:')) {
      const id = currentSelection.split(':')[1];
      const target = data.find(h => h.id === id);
      if (target && currentSelection === `custom:${id}`) {
        applyCustomHandpan(target);
      }
    }
  }
}

async function renderCustomOptions() {
  // REORDER: Custom Scales First, then System Scales
  if (typeof SCALES === 'undefined') return;

  if (!scaleSelect || scaleSelect === 'undefined') {
    scaleSelect = document.getElementById('scaleSelect');
  }

  scaleSelect.innerHTML = '';

  // 1. My Scales
  if (customHandpansCache.length > 0) {
    const header = document.createElement('option');
    header.disabled = true;
    header.textContent = '── MY HANDPANS ──';
    scaleSelect.appendChild(header);

    customHandpansCache.forEach(hp => {
      const opt = document.createElement('option');
      opt.value = `custom:${hp.id}`;
      opt.textContent = hp.name;
      scaleSelect.appendChild(opt);
    });

    const divider = document.createElement('option');
    divider.disabled = true;
    divider.textContent = '── SYSTEM SCALES ──';
    scaleSelect.appendChild(divider);
  }

  // 2. System Scales
  for (const name of Object.keys(SCALES)) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    scaleSelect.appendChild(opt);
  }

  // Update scaleSelect with user's preference
  scaleSelect.value = getSelectedScaleName();
}

// #flipSideBtn (mobile controls tile) and #flipSideBtnDesktop (desktop tab
// row) mirror the same flip state.
function getFlipButtons() {
  return document.querySelectorAll('#flipSideBtn, #flipSideBtnDesktop');
}

// The custom handpan in use, or null on a system scale
export function getActiveCustomHandpan() {
  const name = getSelectedScaleName() || '';
  if (!name.startsWith('custom:')) return null;
  const id = name.slice('custom:'.length);
  return customHandpansCache.find(hp => String(hp.id) === id) || null;
}

// A note's recording changed (js/note-audio.js setNoteAudio): keep the cache and
// the live scale's audio overrides in step, without rebuilding the whole pan
export function updateCustomHandpanNoteMap(id, noteMap) {
  const hp = customHandpansCache.find(h => String(h.id) === String(id));
  if (hp) hp.note_map = noteMap;
  if (getActiveCustomHandpan()?.id !== hp?.id) return;
  const audioOverrides = {};
  noteMap.forEach((tf) => {
    if (!tf.audio_url) return;
    const isDing = tf.assignedNumber === 'Ding' || tf.assignedNumber === 'D';
    if (isDing) { audioOverrides.Ding = tf.audio_url; audioOverrides.D = tf.audio_url; }
    else audioOverrides[tf.assignedNumber || `${tf.note}${tf.octave}`] = tf.audio_url;
  });
  setCurrentScale({ ...getScale(), audioOverrides });
}

function applyCustomHandpan(handpanData) {
  console.log('Applying custom handpan:', handpanData);
  mountedHandpanData = handpanData; // Store for flipping
  currentHandpanSide = 'top'; // Reset to top

  changeHandpanImage(handpanData.top_image_url, () => {
    // Apply Image Rotation
    const rot = handpanData.image_rotation || 0;
    handpanImg.style.transform = `rotate(${rot}deg)`;
  });

  // Show/Hide Flip Button(s) — position is fixed via CSS (.flip-btn, in the
  // ghost-note row) now, so this only toggles visibility.
  getFlipButtons().forEach((flipBtn) => {
    flipBtn.style.display = availableSides(handpanData).length > 1 ? '' : 'none';
    flipBtn.onclick = () => toggleHandpanSide();
  });

  // Update Map
  const newMap = {};
  const musicalMap = {};
  const audioOverrides = {}; // { [label]: audio_url } — user-recorded notes (guided calibration's "record my own" mode) take priority over the shared built-in pitch samples, see noteplayer.js's resolveSampleKey()
  let dingPitch = "D3"; // Default

  handpanData.note_map.forEach(tf => {
    const key = `${tf.note}${tf.octave}`;
    const r = tf.r || 8;

    // Determine the label (Assigned Number OR "D" OR fallback to Pitch)
    let label = tf.assignedNumber;
    if (!label || label === "") {
      // Fallback: If it's a ding, call it D? Or just use the pitch as label?
      // Let's use the pitch as the label if no number assigned.
      label = key;
    }

    // Visual Map (Label -> Visuals) -- FILTER BY SIDE
    // Default side is 'top'
    const side = tf.side || 'top';

    if (side === currentHandpanSide) {
      newMap[label] = {
        x: (typeof tf.x === 'number') ? tf.x : 50,
        y: (typeof tf.y === 'number') ? tf.y : 50,
        r: r,
        width: tf.width || (r * 2),
        height: tf.height || (r * 2),
        rotation: tf.rotation || 0,
        id: tf.id,
        side: side
      };

      if (label === 'Ding' || label === 'D') {
        newMap['D'] = newMap[label];
      }
    }

    // Musical Map (Label -> Pitch) -- INCLUDE ALL
    if (label === 'Ding' || label === 'D') {
      dingPitch = key;
      if (tf.audio_url) {
        audioOverrides['Ding'] = tf.audio_url;
        audioOverrides['D'] = tf.audio_url;
      }
    } else {
      musicalMap[label] = key;
      if (tf.audio_url) audioOverrides[label] = tf.audio_url;
    }
  });

  const overlayDefaults = {
    'T_R': { x: 61.1, y: 56.3, r: 7 }, 'T_L': { x: 38.9, y: 56.3, r: 7 },
    'S_R': { x: 93.3, y: 47.9, r: 6 }, 'S_L': { x: 6.7,  y: 47.9, r: 6 },
  };
  for (const [key, def] of Object.entries(overlayDefaults)) {
    const saved = handpanData.note_map.find(t => t.assignedNumber === key);
    newMap[key] = { x: saved?.x ?? def.x, y: saved?.y ?? def.y, r: saved?.r ?? def.r, width: (saved?.r ?? def.r) * 2, height: (saved?.r ?? def.r) * 2, rotation: 0 };
  }
  HANDPAN_MAP = newMap;

  // Update Global Current Scale
  setCurrentScale({
    ding: dingPitch,
    map: musicalMap,
    audioOverrides
  });

  setSelectedScaleName(`custom:${handpanData.id}`);

  if (preloadScaleSamples) preloadScaleSamples();

  // Update UI Selectors
  // Set Scale Select to this custom one
  scaleSelect.value = `custom:${handpanData.id}`;
  updateScalePill();
  scaleStatus.textContent = `Custom Scale: ${handpanData.name}`;

  // Force Handpan Select to 'Custom' visual
  // Hide the entire Color/Image dropdown when using a custom scale
  const row = handpanColorSelect.closest('.setting-row');
  if (row) row.style.display = 'none';

  // Ensure we don't leave a "Custom" option sticking around if we switch back
  const customOpt = document.querySelector('#handpanColorSelect option[value="Custom"]');
  if (customOpt) customOpt.remove();

  if (handpanOverlay) handpanOverlay.dataset.model = 'Bronze';
  dispatchEvent(new Event('handpan-loaded'));

  // Restore saved view or default to perimeter (merged view)
  if (availableSides(handpanData).length > 1) {
    let preferred = localStorage.getItem('gp_handpanSide') || 'perimeter';
    if (preferred === 'dual') preferred = 'perimeter'; // dual no longer exists
    if (preferred !== 'top') setHandpanSide(preferred); // falls back to top if unavailable
  }
}

function hasBottomNotes(data = mountedHandpanData) {
  return !!data && Array.isArray(data.note_map) &&
    data.note_map.some(tf => (tf.side || 'top') === 'bottom');
}

// The faces a custom handpan can show: the bottom needs its photo; the merged
// view (bottom notes as arcs around the top photo) only needs bottom notes.
function availableSides(data = mountedHandpanData) {
  if (!data) return ['top'];
  return ['top',
    ...(data.bottom_image_url ? ['bottom'] : []),
    ...(hasBottomNotes(data) ? ['perimeter'] : [])];
}

// The mobile tile has icon + label spans; the desktop button is icon-only.
function updateFlipButtonLabel(icon, label, isFlipped) {
  getFlipButtons().forEach((flipBtn) => {
    flipBtn.title = label;
    flipBtn.classList.toggle('flipped', !!isFlipped);
    const iconEl = flipBtn.querySelector('.hp-flip-icon');
    const labelEl = flipBtn.querySelector('.hp-flip-label');
    // Desktop button is icon-only (no child spans) — write textContent directly.
    if (iconEl) iconEl.textContent = icon;
    else flipBtn.textContent = icon;
    if (labelEl) labelEl.textContent = label;
  });
}

export function toggleHandpanSide() {
  const sides = availableSides();
  if (sides.length < 2) return;

  // Cycle through what this handpan has: Top → Bottom → Merged (perimeter) → Top
  currentHandpanSide = sides[(sides.indexOf(currentHandpanSide) + 1) % sides.length];
  applyHandpanSide();
}

/**
 * Switch directly to a named face ('top' | 'bottom' | 'perimeter'), with the
 * same downgrade rules toggleHandpanSide() applies (no bottom image / no
 * bottom notes → 'top'). Returns the face actually selected. Used by Pan Hero
 * to force 'perimeter' while open and restore the prior face on close.
 */
export function setHandpanSide(side) {
  let target = ['top', 'bottom', 'perimeter'].includes(side) ? side : 'top';
  if (!availableSides().includes(target)) target = 'top';
  if (target === currentHandpanSide) return currentHandpanSide;
  // Nothing to re-parse without a mounted custom handpan (standard scales are
  // always 'top').
  if (!mountedHandpanData || !Array.isArray(mountedHandpanData.note_map)) {
    return currentHandpanSide;
  }
  currentHandpanSide = target;
  applyHandpanSide();
  return currentHandpanSide;
}

// Rebuild the visual map + overlay for the current `currentHandpanSide`.
// Callers set currentHandpanSide first.
function applyHandpanSide() {
  localStorage.setItem('gp_handpanSide', currentHandpanSide);

  // The toggle names the face it flips to next
  const sides = availableSides();
  const next = sides[(sides.indexOf(currentHandpanSide) + 1) % sides.length];
  const NEXT_LABEL = { top: 'Flip to Top', bottom: 'Flip to Bottom', perimeter: 'Flip to Merged View' };
  updateFlipButtonLabel(currentHandpanSide === 'perimeter' ? '◎' : '🔄', NEXT_LABEL[next], currentHandpanSide === 'bottom');

  // Visuals — always single image, bottom wrap never shown
  if (handpanWrapBottom) handpanWrapBottom.style.display = 'none';
  if (handpanImgBottom) handpanImgBottom.src = "";

  const imgSide = (currentHandpanSide === 'bottom') ? 'bottom' : 'top';
  const targetSrc = (imgSide === 'top') ? mountedHandpanData.top_image_url : mountedHandpanData.bottom_image_url;
  const rot = imgSide === 'bottom'
    ? (mountedHandpanData.bottom_image_rotation || 0)
    : (mountedHandpanData.image_rotation || 0);

  // Re-run the visual map logic
  // We need to re-parse the note map but only keep notes for this side
  const newMap = {};

  mountedHandpanData.note_map.forEach(tf => {
    // Default to 'top' if undefined
    const noteSide = tf.side || 'top';

    // Filtering Logic
    let include = false;
    let isGhost = false;

    if (currentHandpanSide === 'perimeter') {
      include = true; // all notes: top as dots, bottom as perimeter arcs
    } else {
      if (noteSide === currentHandpanSide) include = true;
    }

    if (!include) return;

    const key = `${tf.note}${tf.octave}`;
    const r = tf.r || 8;

    let label = tf.assignedNumber;
    if (!label || label === "") label = key;

    newMap[label] = {
      x: (typeof tf.x === 'number') ? tf.x : 50,
      y: (typeof tf.y === 'number') ? tf.y : 50,
      r: r,
      width: tf.width || (r * 2),
      height: tf.height || (r * 2),
      rotation: tf.rotation || 0,
      id: tf.id,
      side: noteSide,
      isGhost: isGhost
    };

    // Ensure D exists if it's visible
    if ((label === 'Ding' || label === 'D') && include) {
      newMap['D'] = newMap[label];
    }
  });

  // Inject tak/slap overlay dots, preferring saved positions from note_map
  const overlayDefaults2 = {
    'T_R': { x: 61.1, y: 56.3, r: 7 }, 'T_L': { x: 38.9, y: 56.3, r: 7 },
    'S_R': { x: 93.3, y: 47.9, r: 6 }, 'S_L': { x: 6.7,  y: 47.9, r: 6 },
  };
  for (const [key, def] of Object.entries(overlayDefaults2)) {
    if (!newMap[key]) {
      const saved = mountedHandpanData.note_map.find(t => t.assignedNumber === key);
      newMap[key] = { x: saved?.x ?? def.x, y: saved?.y ?? def.y, r: saved?.r ?? def.r, width: (saved?.r ?? def.r) * 2, height: (saved?.r ?? def.r) * 2, rotation: 0 };
    }
  }

  // Update Visual Map ONLY.
  // We must NOT nuke the Musical Map in `currentScale` because notes on the other side should still make sound if triggered by MIDI/Keyboard.
  // However, HANDPAN_MAP determines what is drawn.
  HANDPAN_MAP = newMap;

  const applyRotation = () => {
    if (handpanImg) handpanImg.style.transform = rot ? `rotate(${rot}deg)` : '';
  };

  // Swap the image only when the source actually changes (top ↔ perimeter
  // reuse the same top image). changeHandpanImage() rebuilds the overlay in
  // its onload finalize; when the src is unchanged onload never fires, so
  // rebuild directly.
  const resolvedTarget = targetSrc ? new URL(targetSrc, document.baseURI).href : null;
  if (resolvedTarget && handpanImg && handpanImg.src !== resolvedTarget) {
    changeHandpanImage(targetSrc, applyRotation);
  } else {
    applyRotation();
    buildHandpanOverlay();
  }
}

// === MY SCALES MANAGEMENT ===
let myScalesBtn, myScalesModal, myScalesPanel, closeMyScalesBtn, myScalesList;

function closeMyScalesModal() {
  myScalesPanel.close();
  updateBodySidebarClass();
}

async function openMyScalesModal(view = 'list') {
  // One sidepanel at a time (same as Courses, Chords…)
  setLastSidebarType('handpans');
  Sidepanel.closeAll({ except: ['myScalesModal'] });
  Bus.emit(BUS_EVENT.SIDEBAR_CLOSE_ALL, { reason: 'handpans-open', source: 'handpans' });
  myScalesPanel.open();
  updateBodySidebarClass();

  // View Switching
  if (view === 'form') {
    // We assume openHandpanForm(null) is called separately or here
    // But openHandpanForm handles form visibility now.
    // Let's ensure list is hidden
    if (myScalesList) myScalesList.style.display = 'none';
    if (hpCreationForm) hpCreationForm.style.display = 'flex';
  } else {
    // List Mode
    if (hpCreationForm) hpCreationForm.style.display = 'none';
    if (myScalesList) myScalesList.style.display = 'block';

    // Refresh Data
    await loadAllUserCustomHandpans();
    renderMyScalesList();
  }

  document.getElementById('accountDropdownMenu')?.classList.remove('show');
}


let editingHandpanId = null;


function openHandpanForm(data = null) {
  // Switch to Form View within the Modal
  openMyScalesModal('form');

  // Reset or Fill
  if (!data) {
    // Create Mode
    editingHandpanId = null;
    document.getElementById('hpCreationTitle').textContent = 'Create New Handpan';
    document.getElementById('hpBuilderName').value = '';
    document.getElementById('hpScaleName').value = '';

    // Clear file inputs and reset "Current" text
    document.getElementById('hpTopImage').value = '';
    document.getElementById('hpBottomImage').value = '';
    document.getElementById('hpTopFileName').textContent = 'No file chosen';
    document.getElementById('hpBottomFileName').textContent = 'No file chosen';
    document.getElementById('hpTopCurrent').style.display = 'none';
    document.getElementById('hpBottomCurrent').style.display = 'none';

    saveNewHandpanBtn.textContent = 'Next: Calibrate';
  } else {
    // Edit Mode
    editingHandpanId = data.id;
    document.getElementById('hpCreationTitle').textContent = 'Edit Handpan Details';
    document.getElementById('hpBuilderName').value = data.builder || '';
    document.getElementById('hpScaleName').value = data.scale_name || '';

    // Reset file inputs for edit mode
    document.getElementById('hpTopImage').value = '';
    document.getElementById('hpBottomImage').value = '';
    document.getElementById('hpTopFileName').textContent = 'No file chosen';
    document.getElementById('hpBottomFileName').textContent = 'No file chosen';

    showFormPhoto('hpTopCurrent', data.top_image_url, data.image_rotation);
    showFormPhoto('hpBottomCurrent', data.bottom_image_url, data.bottom_image_rotation);

    saveNewHandpanBtn.textContent = 'Save Changes';
  }
}


// The edit form's current photo, as a thumbnail (or a note when there's none)
function showFormPhoto(id, url, rotation = 0, caption = 'Current photo. Choose a file to replace it.') {
  const el = document.getElementById(id);
  if (!el) return;
  el.style.display = 'flex';
  el.classList.add('hp-form-photo');
  el.innerHTML = url
    ? `<img alt=""${rotateStyle(rotation)}><span>${escapeHtml(caption)}</span>`
    : '<span>No photo yet</span>';
  useThumbnail(el.querySelector('img'), url);
}

// Preview a newly chosen photo in place of the current one
['Top', 'Bottom'].forEach(side => {
  document.getElementById(`hp${side}Image`)?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) showFormPhoto(`hp${side}Current`, URL.createObjectURL(file), 0, 'New photo, saved when you save.');
  });
});

// My Handpans: one card per handpan, with its photo, details and actions.
function renderMyScalesList() {
  myScalesList.innerHTML = '';

  const createBtn = document.createElement('button');
  createBtn.id = 'createHandpanBtn';
  createBtn.className = 'primary-btn small-btn hp-create-btn';
  createBtn.textContent = '+ Create new handpan';
  createBtn.onclick = () => {
    if (!canAccess(FEATURE.CUSTOM_SCALES, { count: customHandpansCache.length })) {
      Bus.emit(BUS_EVENT.SHOW_UPGRADE_MODAL, { feature: FEATURE.CUSTOM_SCALES, featureId: 'feat-scales' });
      return;
    }
    openHandpanForm(null);
  };
  myScalesList.appendChild(createBtn);
  if (isAdminUser(currentUser)) myScalesList.appendChild(addFromLinkRow());

  if (customHandpansCache.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'hp-list-empty';
    empty.textContent = 'No custom handpans yet. Photograph your pan and map its notes to play it in the Studio.';
    myScalesList.appendChild(empty);
    return;
  }

  const activeId = getActiveCustomHandpan()?.id;
  customHandpansCache.forEach((hp, index) => {
    myScalesList.appendChild(handpanCard(hp, index, String(hp.id) === String(activeId)));
  });
}

// Admins: paste a share link from either environment (staging ↔ production)
function addFromLinkRow() {
  const row = document.createElement('form');
  row.className = 'hp-add-link';
  row.innerHTML = `
    <label for="hpAddLinkInput">Add from a link <span>(admin: works across staging and production)</span></label>
    <div class="share-link-row">
      <input id="hpAddLinkInput" type="text" placeholder="Paste a handpan share link" autocomplete="off" required>
      <button type="submit" class="secondary-btn small-btn" id="hpAddLinkBtn">Add</button>
    </div>`;
  row.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = row.querySelector('#hpAddLinkInput');
    const btn = row.querySelector('#hpAddLinkBtn');
    btn.disabled = true;
    btn.textContent = 'Adding…';
    try {
      const copy = await importHandpanFromLink(input.value, { userId: currentUser.id, sortOrder: customHandpansCache.length });
      await loadAllUserCustomHandpans();
      renderMyScalesList();
      useHandpan(copy);
    } catch (err) {
      if (!showUpgradeIfAtLimit(err)) await alert(`Couldn't add this handpan: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Add';
    }
  });
  return row;
}

function iconButton(label, html, onClick, extraClass = '') {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `icon-btn hp-card-icon ${extraClass}`.trim();
  btn.innerHTML = html;
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.onclick = onClick;
  return btn;
}

function handpanCard(hp, index, inUse) {
  const notes = (hp.note_map || []).filter(t => t.note && !['T_R', 'T_L', 'S_R', 'S_L'].includes(t.assignedNumber));
  const bottom = notes.filter(t => t.side === 'bottom').length;
  const recorded = notes.filter(t => t.audio_url).length;
  const badges = [
    `${notes.length} note${notes.length === 1 ? '' : 's'}`,
    bottom ? `${bottom} bottom` : '',
    recorded ? `🎙 ${recorded} recorded` : '',
    hp.share_token ? 'Shared' : '',
    hp.copied_from?.owner_name ? `From ${hp.copied_from.owner_name}` : (hp.copied_from ? 'Copy' : ''),
  ].filter(Boolean);

  const card = document.createElement('div');
  card.className = `scale-list-item hp-card${inUse ? ' in-use' : ''}`;
  card.innerHTML = `
    <div class="hp-card-photo" aria-hidden="true">
      <img alt="" loading="lazy"${rotateStyle(hp.image_rotation)}>
    </div>
    <div class="hp-card-body">
      <div class="hp-card-name">${escapeHtml(hp.name || 'Untitled handpan')}</div>
      <div class="hp-card-meta">${escapeHtml([hp.builder, hp.scale_name].filter(Boolean).join(' · '))}</div>
      <div class="hp-card-badges">${badges.map(b => `<span>${escapeHtml(b)}</span>`).join('')}</div>
    </div>`;
  useThumbnail(card.querySelector('.hp-card-photo img'), hp.top_image_url);

  const useBtn = document.createElement('button');
  useBtn.type = 'button';
  useBtn.className = inUse ? 'secondary-btn small-btn hp-card-use' : 'primary-btn small-btn hp-card-use';
  useBtn.textContent = inUse ? 'In use' : 'Use';
  useBtn.disabled = inUse;
  useBtn.onclick = () => useHandpan(hp);
  const calibrateBtn = document.createElement('button');
  calibrateBtn.type = 'button';
  calibrateBtn.className = 'secondary-btn small-btn hp-card-calibrate';
  calibrateBtn.textContent = 'Calibrate';
  calibrateBtn.onclick = () => {
    // Free members can calibrate their first handpan
    if (!canAccess(FEATURE.CUSTOM_SCALES, { count: index })) {
      Bus.emit(BUS_EVENT.SHOW_UPGRADE_MODAL, { feature: FEATURE.CUSTOM_SCALES, featureId: 'feat-scales' });
      return;
    }
    closeMyScalesModal();
    enterCalibrationMode(hp, () => {
      openMyScalesModal();
      loadAllUserCustomHandpans().then(renderMyScalesList);
    });
  };

  const buttons = document.createElement('div');
  buttons.className = 'hp-card-buttons';
  buttons.append(useBtn, calibrateBtn);
  card.querySelector('.hp-card-body').appendChild(buttons);

  const actions = document.createElement('div');
  actions.className = 'scale-actions hp-card-actions';
  const up = iconButton('Move up', '&#9650;', () => swapHandpanOrder(index, index - 1));
  up.disabled = index === 0;
  up.classList.add('hp-card-reorder');
  const down = iconButton('Move down', '&#9660;', () => swapHandpanOrder(index, index + 1));
  down.disabled = index === customHandpansCache.length - 1;
  actions.append(
    iconButton('Edit details', '✏️', () => openHandpanForm(hp)),
    iconButton(`Share ${hp.name || 'handpan'}`, SHARE_ICON, () => shareHandpan(hp)),
    iconButton(`Duplicate ${hp.name || 'handpan'}`, '⧉', () => duplicateHandpan(hp)),
    up,
    down,
    iconButton('Delete', '&times;', () => deleteUserHandpan(hp.id), 'danger-text'),
  );
  card.appendChild(actions);
  return card;
}

const SHARE_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>';

function shareHandpan(hp) {
  openHandpanShareDialog(hp, {
    onChange: (fields) => {
      // The list may have reloaded since this card was drawn
      const cached = customHandpansCache.find(h => String(h.id) === String(hp.id));
      Object.assign(cached || hp, fields);
      renderMyScalesList();
    },
  });
}

// ── Opening a ?handpan= link ──
const PENDING_SHARED_HANDPAN = 'pendingSharedHandpan';

// Shows the preview for a ?handpan= link, if there is one. True when shown.
export async function openSharedHandpanFromURL() {
  const url = new URL(location.href);
  const token = url.searchParams.get('handpan');
  if (!token) return false;
  url.searchParams.delete('handpan');
  history.replaceState(history.state, '', url.toString());
  return previewSharedHandpan(token);
}

function previewSharedHandpan(token) {
  return showSharedHandpanPreview(token, {
    onAdd: () => addFromLink(token),
    onUseOwn: (hp) => { useHandpan(hp); return true; },
  });
}

// Signed out: remember the link, sign in, then show it again (PROFILE_LOADED).
async function addFromLink(token) {
  if (!currentUser) {
    sessionStorage.setItem(PENDING_SHARED_HANDPAN, token);
    Bus.emit(BUS_EVENT.OPEN_AUTH_MODAL);
    return true;
  }
  sessionStorage.removeItem(PENDING_SHARED_HANDPAN);
  await loadAllUserCustomHandpans();
  if (!canAccess(FEATURE.CUSTOM_SCALES, { count: customHandpansCache.length })) {
    closeSharedHandpanPreview(); // so the upgrade prompt isn't hidden behind it
    Bus.emit(BUS_EVENT.SHOW_UPGRADE_MODAL, { feature: FEATURE.CUSTOM_SCALES, featureId: 'feat-scales' });
    return true;
  }
  let copy;
  try {
    copy = await addSharedHandpan(token);
  } catch (err) {
    if (showUpgradeIfAtLimit(err)) { closeSharedHandpanPreview(); return true; }
    await alert(`Couldn't add this handpan: ${err.message}`);
    return false;
  }
  await loadAllUserCustomHandpans();
  useHandpan(copy);
  return true;
}

function resumePendingSharedHandpan() {
  const token = sessionStorage.getItem(PENDING_SHARED_HANDPAN);
  if (!token || !currentUser) return;
  sessionStorage.removeItem(PENDING_SHARED_HANDPAN);
  previewSharedHandpan(token);
}

// A notification ("You can now share your handpan") opens its share dialog
async function openShareFromNotification({ handpanId } = {}) {
  await openMyScalesModal('list');
  const hp = customHandpansCache.find(h => String(h.id) === String(handpanId));
  if (hp) shareHandpan(hp);
}

// Switch the Studio to this handpan (the same path as picking it in the scale menu)
function useHandpan(hp) {
  const value = `custom:${hp.id}`;
  if (![...scaleSelect.options].some(o => o.value === value)) renderCustomOptions();
  scaleSelect.value = value;
  scaleSelect.dispatchEvent(new Event('change', { bubbles: true }));
  closeMyScalesModal();
}


// The database's free-plan check (user_handpans_free_limit) refused it: same prompt as the app's own check
function showUpgradeIfAtLimit(err) {
  if (err?.hint !== 'upgrade') return false;
  Bus.emit(BUS_EVENT.SHOW_UPGRADE_MODAL, { feature: FEATURE.CUSTOM_SCALES, featureId: 'feat-scales' });
  return true;
}

// A copy of one of your own handpans, to try changes on. Its photos and
// recorded sounds are shared with the original, not copied (the database
// links the sounds; see 20261203000000_sound_samples.sql).
async function duplicateHandpan(hp) {
  if (!canAccess(FEATURE.CUSTOM_SCALES, { count: customHandpansCache.length })) {
    Bus.emit(BUS_EVENT.SHOW_UPGRADE_MODAL, { feature: FEATURE.CUSTOM_SCALES, featureId: 'feat-scales' });
    return;
  }
  const scaleName = `${hp.scale_name || hp.name} (copy)`;
  const { data, error } = await supabase.from('user_handpans').insert({
    user_id: currentUser.id,
    name: hp.builder ? `${hp.builder} ${scaleName}` : scaleName,
    builder: hp.builder,
    scale_name: scaleName,
    top_image_url: hp.top_image_url,
    bottom_image_url: hp.bottom_image_url,
    image_rotation: hp.image_rotation || 0,
    bottom_image_rotation: hp.bottom_image_rotation || 0,
    note_map: structuredClone(hp.note_map || []),
    sort_order: customHandpansCache.length,
    is_active: true,
    copied_from: { env: 'self', id: hp.id },
  }).select().single();
  if (error) {
    if (showUpgradeIfAtLimit(error)) return;
    console.error('Duplicate failed:', error);
    await alert(`Couldn't duplicate this handpan: ${error.message}`);
    return;
  }
  customHandpansCache = [...customHandpansCache, data];
  renderCustomOptions();
  renderMyScalesList();
}

async function swapHandpanOrder(indexA, indexB) {
  if (indexA < 0 || indexB < 0 || indexA >= customHandpansCache.length || indexB >= customHandpansCache.length) return;

  const newCache = [...customHandpansCache];

  // Swap in array
  [newCache[indexA], newCache[indexB]] = [newCache[indexB], newCache[indexA]];

  // Update Optimistically
  customHandpansCache = newCache;
  renderMyScalesList();

  // Sync DB: Update everyone's sort_order to match new index
  // This is robust against nulls/misses
  for (let i = 0; i < newCache.length; i++) {
    await supabase.from('user_handpans').update({ sort_order: i }).eq('id', newCache[i].id);
  }
  // Also refresh dropdowns in background
  renderCustomOptions();
}

async function deleteUserHandpan(id) {
  if (!await confirm("Are you sure you want to delete this scale? This cannot be undone.")) return;

  const { error } = await supabase.from('user_handpans').delete().eq('id', id);
  if (error) {
    await alert("Error deleting: " + error.message);
  } else {
    // Refresh
    await loadAllUserCustomHandpans(); // Reloads cache and selects
    renderMyScalesList(); // Re-render modal list

    // Reset if we deleted the active one
    if (scaleSelect.value === `custom:${id}`) {
      location.reload(); // Simplest reset
    }
  }
}

// "D Kurd · 9 notes" (ding + tonefields)
function updateScalePill() {
  const nameEl = document.getElementById('scalePillName');
  if (!nameEl) return;
  const scale = getScale();
  const name = scaleSelect?.selectedOptions[0]?.textContent || getSelectedScaleName() || '';
  const count = Object.keys(scale?.map || {}).length + (scale?.ding ? 1 : 0);
  nameEl.textContent = name;
  document.getElementById('scalePillCount').textContent = count ? `${count} notes` : '';
}

export function buildHandpanOverlay() {
  if (!handpanOverlay) return;
  updateScalePill();

  handpanOverlay.innerHTML = '';
  handpanDots.clear();
  perimeterPositions.clear();

  if (handpanOverlayBottom) handpanOverlayBottom.innerHTML = '';

  // Remove any existing perimeter SVG
  const wrap = handpanOverlay.closest('.handpan-wrap');
  wrap?.querySelector('.hp-perimeter-svg')?.remove();

  // Collect bottom notes for perimeter mode
  const perimeterNotes = [];

  for (const [note, p] of Object.entries(HANDPAN_MAP)) {
    // Perimeter mode: bottom notes become SVG arcs, top notes render normally
    if (currentHandpanSide === 'perimeter' && p.side === 'bottom') {
      perimeterNotes.push({ note, p });
      continue;
    }

    let targetOverlay = handpanOverlay;
    if (currentHandpanSide === 'dual' && p.side === 'bottom' && handpanOverlayBottom) {
      targetOverlay = handpanOverlayBottom;
    }
    const dot = document.createElement('div');
    dot.className = 'hp-dot';
    dot.dataset.note = note; // This note key is used for playing sound

    dot.style.left = `${p.x}%`;
    dot.style.top = `${p.y}%`;

    let w, h, rot;
    if (p.width) {
      w = p.width;
      h = p.height;
      rot = p.rotation;
    } else {
      // Legacy / Standard maps
      w = p.r * 2;
      h = p.r * 2;
      rot = 0;
    }

    dot.style.width = `${w}%`;
    dot.style.height = `${h}%`;
    dot.style.transform = `translate(-50%, -50%) rotate(${rot}deg)`;

    if (p.isGhost) {
      dot.classList.add('other-side');
    }

    targetOverlay.appendChild(dot);

    // Create visual child to isolate pulse from label
    const visual = document.createElement('div');
    visual.className = 'hp-visual';
    dot.appendChild(visual);

    handpanDots.set(note, dot);
  }

  // Build perimeter arcs for bottom-shell notes
  perimSvgEl = null;
  if (perimeterNotes.length > 0 && wrap) {
    const svg = buildPerimeterSvg(perimeterNotes);
    wrap.appendChild(svg);
    perimSvgEl = svg;
  }
  // Arcs fill the pan's padding, so rows mustn't overlap it (css/handpanmap.css)
  wrap?.closest('.handpan-panel')?.classList.toggle('hp-perimeter', !!perimSvgEl);
  // Chord-shape diagrams follow this handpan's layout (incl. bottom notes)
  setChordShapeLayout(HANDPAN_MAP);

  if (overlayPitches || overlayNumbers)
    overlayNumberPitchNotes(); else removeNoteLabels();

  updateDotFontSizes();
  ensureDotSizeObserver();
}

// Tonefield labels used to be a fixed 24px regardless of how big the
// handpan itself was rendering — fine at the default size, but visibly
// wrong once the mobile panel-resize divider (js/panel-resize.js) shrinks
// or grows the pan, since the dots themselves already scale (their
// width/height are set as percentages) while the text stayed put. Ratio
// calibrated from the previous fixed-size look: 24px on a ~90.8px dot.
const DOT_FONT_RATIO = 24 / 90.8;
let dotSizeObserver = null;

function updateDotFontSizes() {
  handpanDots.forEach(dot => {
    if (dot.isArc) return; // perimeter arcs carry their own SVG text sizing
    const width = dot.getBoundingClientRect().width;
    if (width > 0) dot.style.fontSize = `${width * DOT_FONT_RATIO}px`;
  });
}

// Bottom-note pucks/labels rendered as perimeter arcs need their radius
// recomputed (not just re-scaled) whenever the wrap resizes — see
// getPerimeterArcR() above for why a fixed percentage can't work here.
function repositionPerimeterArcs() {
  if (!perimSvgEl) return;
  handpanDots.forEach((entry, note) => {
    if (entry?.isArc) updateArcPath(note);
  });
}

// Dots resize whenever #handpanWrap (or, in dual top/bottom view,
// #handpanWrapBottom) does (mobile divider drag, window resize, orientation
// change) — a live pixel measurement each time is what actually keeps the
// text and perimeter-arc pucks proportional, rather than trying to express
// it as a single static CSS rule. Set up once; safe to call repeatedly.
function ensureDotSizeObserver() {
  if (dotSizeObserver || !('ResizeObserver' in window)) return;
  const wrap = document.getElementById('handpanWrap');
  if (!wrap) return;
  dotSizeObserver = new ResizeObserver(() => {
    updateDotFontSizes();
    repositionPerimeterArcs();
  });
  dotSizeObserver.observe(wrap);

  const wrapBottom = document.getElementById('handpanWrapBottom');
  if (wrapBottom) dotSizeObserver.observe(wrapBottom);
}

function buildPerimeterSvg(perimeterNotes) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'hp-perimeter-svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

  const cx = 50, cy = 50;
  const arcR = getPerimeterArcR();
  const toRad = d => d * Math.PI / 180;

  perimeterNotes.forEach(({ note, p }, i) => {
    // Mirror x because the bottom image is viewed from below (horizontally flipped vs top view).
    // Angle is derived from the note's calibrated position, x-flipped.
    const dx = (100 - p.x) - 50;
    const dy = p.y - 50;
    const midAngle = Math.atan2(dy, dx) * (180 / Math.PI);

    // Arc length = note diameter → angle from chord-length formula: 2*arcsin(r/R)
    const noteR = p.r || 8;
    const arcDeg = (2 * Math.asin(Math.min(noteR / arcR, 1))) * (180 / Math.PI);

    const a0 = midAngle - arcDeg / 2;
    const a1 = midAngle + arcDeg / 2;

    const sx = cx + arcR * Math.cos(toRad(a0));
    const sy = cy + arcR * Math.sin(toRad(a0));
    const ex = cx + arcR * Math.cos(toRad(a1));
    const ey = cy + arcR * Math.sin(toRad(a1));
    const largeArc = arcDeg > 180 ? 1 : 0;
    const d = `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${arcR} ${arcR} 0 ${largeArc} 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`;

    // Invisible wide hit-area path (easier to tap)
    const hit = document.createElementNS(NS, 'path');
    hit.setAttribute('d', d);
    hit.setAttribute('class', 'hp-arc-hit');
    hit.dataset.note = note;
    svg.appendChild(hit);

    // Visible styled arc
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', 'hp-arc');
    path.dataset.note = note;
    svg.appendChild(path);

    // Label at arc midpoint
    const lx = cx + arcR * Math.cos(toRad(midAngle));
    const ly = cy + arcR * Math.sin(toRad(midAngle));
    perimeterPositions.set(note, { x: lx, y: ly });
    const text = document.createElementNS(NS, 'text');
    text.setAttribute('x', lx.toFixed(2));
    text.setAttribute('y', ly.toFixed(2));
    text.setAttribute('class', 'hp-arc-label');
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'middle');
    text.textContent = note;
    svg.appendChild(text);

    // Store proxy in handpanDots so highlightHandpan can find it
    handpanDots.set(note, { isArc: true, path, hitPath: hit, text });
  });

  // Click handler — play note (skip when calibrating; mousedown handles selection)
  svg.addEventListener('click', (e) => {
    if (calibrating) return;
    const arcNote = e.target.dataset?.note;
    if (!arcNote) return;
    playNoteByLabel(arcNote, null);
    highlightHandpan(arcNote, null);
    if (activeGrid.caretIndex !== null) writeToSession(arcNote, { advance: !e.altKey });
  });

  // Touch handler — play note (skip when calibrating; touchstart drag handler takes over)
  svg.addEventListener('touchstart', (e) => {
    if (calibrating) {
      e.preventDefault();
      const t = e.touches[0];
      const el = document.elementFromPoint(t.clientX, t.clientY);
      const arcNote = el?.dataset?.note;
      if (!arcNote || !HANDPAN_MAP[arcNote]) return;
      selectHpDot(arcNote);
      isHpDragging = true;
      hpDragStart = { x: t.clientX, y: t.clientY };
      hpNoteStart = { x: HANDPAN_MAP[arcNote].x, y: HANDPAN_MAP[arcNote].y };
      const dx = 50 - HANDPAN_MAP[arcNote].x;
      const dy = HANDPAN_MAP[arcNote].y - 50;
      bottomDragRadius = Math.sqrt(dx * dx + dy * dy);
      return;
    }
    e.preventDefault();
    for (const touch of e.changedTouches) {
      const el = document.elementFromPoint(touch.clientX, touch.clientY);
      const arcNote = el?.dataset?.note;
      if (!arcNote) continue;
      playNoteByLabel(arcNote, null);
      highlightHandpan(arcNote, null);
      if (activeGrid.caretIndex !== null) writeToSession(arcNote, { advance: true });
    }
  }, { passive: false });

  // Mousedown — start drag in calibration mode
  svg.addEventListener('mousedown', (e) => {
    if (!calibrating) return;
    const arcNote = e.target.dataset?.note;
    if (!arcNote || !HANDPAN_MAP[arcNote]) return;
    e.preventDefault();
    selectHpDot(arcNote);
    isHpDragging = true;
    hpDragStart = { x: e.clientX, y: e.clientY };
    hpNoteStart = { x: HANDPAN_MAP[arcNote].x, y: HANDPAN_MAP[arcNote].y };
    const dx = 50 - HANDPAN_MAP[arcNote].x;
    const dy = HANDPAN_MAP[arcNote].y - 50;
    bottomDragRadius = Math.sqrt(dx * dx + dy * dy);
  });

  return svg;
}

function updateArcPath(note) {
  const entry = handpanDots.get(note);
  if (!entry?.isArc || !perimSvgEl) return;
  const p = HANDPAN_MAP[note];
  if (!p) return;

  const cx = 50, cy = 50, arcR = getPerimeterArcR();
  const toRad = d => d * Math.PI / 180;
  const dx = (100 - p.x) - 50;
  const dy = p.y - 50;
  const midAngle = Math.atan2(dy, dx) * (180 / Math.PI);
  const noteR = p.r || 8;
  const arcDeg = (2 * Math.asin(Math.min(noteR / arcR, 1))) * (180 / Math.PI);
  const a0 = midAngle - arcDeg / 2;
  const a1 = midAngle + arcDeg / 2;
  const sx = cx + arcR * Math.cos(toRad(a0));
  const sy = cy + arcR * Math.sin(toRad(a0));
  const ex = cx + arcR * Math.cos(toRad(a1));
  const ey = cy + arcR * Math.sin(toRad(a1));
  const largeArc = arcDeg > 180 ? 1 : 0;
  const d = `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${arcR} ${arcR} 0 ${largeArc} 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`;

  entry.path.setAttribute('d', d);
  entry.hitPath?.setAttribute('d', d);

  const lx = cx + arcR * Math.cos(toRad(midAngle));
  const ly = cy + arcR * Math.sin(toRad(midAngle));
  entry.text.setAttribute('x', lx.toFixed(2));
  entry.text.setAttribute('y', ly.toFixed(2));
}

let hpPulseTimers = new Map();

function pulseDot(el, shadowColor, duration, latency) {
  if (el.isArc) {
    el.path.classList.add('active');
    setTimeout(() => el.path.classList.remove('active'), duration);
    el.path.animate([
      { stroke: shadowColor, strokeOpacity: 1, filter: `drop-shadow(0 0 3px ${shadowColor})` },
      { stroke: shadowColor, strokeOpacity: 0.35, filter: 'none' }
    ], { duration, easing: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)', delay: -latency * 1000 });
    return;
  }
  const visual = el.querySelector('.hp-visual');
  if (!visual) return;
  el.classList.add('active');
  setTimeout(() => el.classList.remove('active'), duration);
  visual.animate([
    {
      transform: 'scale(1)',
      backgroundColor: 'rgba(255, 255, 255, 0.4)',
      boxShadow: `0 0 20px 10px ${shadowColor}`,
      opacity: 1
    },
    {
      transform: 'scale(1.4)',
      backgroundColor: 'transparent',
      boxShadow: '0 0 0 0 transparent',
      opacity: 0
    }
  ], {
    duration,
    easing: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)',
    delay: -latency * 1000
  });
}

/** Taks/slaps are stored in the grid as the generic label "T" / "S" — there's
 *  a dot (and a HANDPAN_MAP key) per side, "T_L"/"T_R"/"S_L"/"S_R", chosen by
 *  which hand actually plays it. Anything that needs the note's real
 *  HANDPAN_MAP/handpanDots key (not just its display label) must resolve
 *  through here first. */
export function resolveTakSlapNote(note, hand) {
  if (note === 'T') return hand === 'L' ? 'T_L' : 'T_R';
  if (note === 'S') return hand === 'L' ? 'S_L' : 'S_R';
  return note;
}

// The pan dot a grid label plays (T/S resolve by hand)
function dotForLabel(note, sticking) {
  note = resolveTakSlapNote(note, sticking);
  const key = String(note || '').toUpperCase();
  return handpanDots.get(key) || handpanDots.get(note) || (key === 'DING' ? handpanDots.get('D') : null);
}

// Outline the selected step's notes on the pan (null clears)
export function markStepNotes(labels, stepIndex) {
  // Arcs (perimeter view) live in an SVG beside the overlay, so clear across the wrap
  const wrap = handpanOverlay?.closest('.handpan-wrap');
  wrap?.querySelectorAll('.step-note').forEach(d => d.classList.remove('step-note'));
  if (labels == null) return;
  const sticking = activeGrid.innerHands?.[stepIndex];
  (Array.isArray(labels) ? labels : [labels]).forEach(label => {
    const el = label && dotForLabel(label, sticking);
    // Perimeter notes are { isArc, path } proxies, not elements: ring the arc itself
    (el?.isArc ? el.path : el)?.classList?.add('step-note');
  });
}

export function highlightHandpan(note, stepIndex, forceHand = null, latency = 0) {
  const sticking = forceHand || (activeGrid.innerHands && activeGrid.innerHands[stepIndex]);
  const el = dotForLabel(note, sticking);
  if (!el) return;

  // Sticking Override
  let down;
  if (sticking === 'R') {
    down = true;
  } else if (sticking === 'L') {
    down = false;
  } else {
    down = isDownbeatStep(stepIndex);
  }

  const duration = Math.max(200, (intervalMs() * 4) * 0.8);
  const shadowColor = down ? 'var(--down-fill)' : 'var(--up-fill)';

  pulseDot(el, shadowColor, duration, latency);
}

/* Calibration */
let calBtn;
let calibrateHandpanBtn;
let calibrating = false;
let selectedHpNote = null;

// A bar over the pan while adjusting: the drawer with the toggle is closed
// by then, and phones have no Escape key.
let adjustBar = null;

function showAdjustBar(on) {
  if (on && !adjustBar) {
    adjustBar = document.createElement('div');
    adjustBar.className = 'hp-adjust-bar';
    adjustBar.setAttribute('role', 'status');
    adjustBar.innerHTML = `
      <span><strong>Adjusting tonefields</strong> · drag a note to move it</span>
      <button type="button" class="hp-adjust-done">Done</button>`;
    adjustBar.querySelector('.hp-adjust-done').addEventListener('click', () => setCalibrating(false));
  }
  // Above the scale/labels row, which overlaps the top of the pan itself
  const wrap = document.getElementById('handpanWrap');
  const anchor = wrap?.parentElement?.querySelector(':scope > .hp-top-row') || wrap;
  if (on && anchor && adjustBar.nextElementSibling !== anchor) anchor.before(adjustBar);
  if (adjustBar) adjustBar.hidden = !on;
}

function setCalibrating(on) {
  calibrating = on;
  document.body.classList.toggle('calibrating', on);
  if (calBtn) calBtn.classList.toggle('active', on);
  if (calBtn) calBtn.textContent = on ? 'Done adjusting' : 'Adjust Tonefields';
  showAdjustBar(on);

  if (!on) {
    // Clear selection
    selectedHpNote = null;
    for (const el of handpanDots.values()) {
      if (el?.isArc) { el.path?.classList?.remove('selected'); continue; }
      el?.classList?.remove('selected');
    }
    // Flush any pending debounced save immediately
    if (hpMapSaveTimeout) {
      clearTimeout(hpMapSaveTimeout);
      hpMapSaveTimeout = null;
    }
    saveHandpanPositions();
  }
}


function selectHpDot(note) {
  selectedHpNote = note;
  for (const [k, el] of handpanDots.entries()) {
    if (el.isArc) { el.path?.classList?.toggle('selected', k === note); continue; }
    el.classList.toggle('selected', k === note);
  }
}

/**
 * Returns a map of { pitchString → { x, y, side } } for every note currently
 * in HANDPAN_MAP, using the active scale to resolve label→pitch.
 * Used by chord-playability.js to measure inter-note distances.
 */
export function getPitchPositionMap() {
  const scale = getScale();
  if (!scale) return {};

  const posMap = {};

  const dingEntry = HANDPAN_MAP['Ding'] ?? HANDPAN_MAP['D'];
  if (dingEntry && scale.ding) {
    posMap[scale.ding] = { x: dingEntry.x, y: dingEntry.y, side: dingEntry.side || 'top' };
  }

  if (scale.map) {
    for (const [lbl, pitch] of Object.entries(scale.map)) {
      if (posMap[pitch]) continue;
      const entry = HANDPAN_MAP[lbl];
      if (entry) posMap[pitch] = { x: entry.x, y: entry.y, side: entry.side || 'top' };
    }
  }

  return posMap;
}

/**
 * Apply or remove the chord-highlight class on the dots that match the given
 * note labels.  Uses `handpanDots` directly — the same source as audio — so
 * the visual always stays in sync with what actually played.
 *
 * @param {string[]} labels  Note labels to highlight (e.g. ["D", "1", "5"])
 * @param {boolean}  active  true = add highlight, false = remove
 */
const CHORD_HL_COLOR     = 'rgba(99, 102, 241, 1)';
const CHORD_HL_GLOW      = 'drop-shadow(0 0 5px rgba(99, 102, 241, 0.75))';
const CHORD_HL_RED_COLOR = 'rgba(239, 68, 68, 1)';
const CHORD_HL_RED_GLOW  = 'drop-shadow(0 0 5px rgba(239, 68, 68, 0.75))';

export function setChordHighlight(labels, active, playable = true) {
  for (const el of handpanDots.values()) {
    if (el.isArc) {
      el.path.style.stroke = '';
      el.path.style.strokeOpacity = '';
      el.path.style.filter = '';
    } else {
      el.classList.remove('chord-highlight');
      el.classList.remove('chord-highlight-red');
    }
  }

  if (active) {
    const useRed   = !playable;
    const arcColor = useRed ? CHORD_HL_RED_COLOR : CHORD_HL_COLOR;
    const arcGlow  = useRed ? CHORD_HL_RED_GLOW  : CHORD_HL_GLOW;
    const divClass = useRed ? 'chord-highlight-red' : 'chord-highlight';

    for (const lbl of labels) {
      const el = handpanDots.get(lbl);
      if (!el) continue;
      if (el.isArc) {
        el.path.style.stroke = arcColor;
        el.path.style.strokeOpacity = '1';
        el.path.style.filter = arcGlow;
      } else {
        el.classList.add(divClass);
      }
    }
  }
}


// Nudge with arrow keys
let isHpDragging = false;
let hpDragStart = { x: 0, y: 0 }; // px
let hpNoteStart = { x: 0, y: 0 }; // %
let isBottomDrag = false;          // constrain to radial arc
let bottomDragRadius = 0;          // locked radius in % units









async function saveHandpanPositions() {
  const selName = getSelectedScaleName();
  if (!selName || !selName.startsWith('custom:')) return;
  const hpId = selName.split(':')[1];

  const customHp = customHandpansCache.find(hp => hp.id === hpId);
  if (!customHp) return;

  // Verify ownership? (RLS handles it, but good to check)
  if (!currentUser || customHp.user_id !== currentUser.id) return;

  let changed = false;

  // Update the data model from the Visual Map
  for (const [note, p] of Object.entries(HANDPAN_MAP)) {
    if (p.id) {
      // Standard custom tonefield — find by id and update position
      const tf = customHp.note_map.find(t => t.id === p.id);
      if (tf && (tf.x !== p.x || tf.y !== p.y)) {
        tf.x = p.x;
        tf.y = p.y;
        changed = true;
      }
    } else if (note === 'T_R' || note === 'T_L' || note === 'S_R' || note === 'S_L') {
      // Injected overlay dot — persist position as a special entry in note_map
      const existing = customHp.note_map.find(t => t.assignedNumber === note);
      if (existing) {
        if (existing.x !== p.x || existing.y !== p.y) {
          existing.x = p.x;
          existing.y = p.y;
          changed = true;
        }
      } else {
        customHp.note_map.push({ assignedNumber: note, note: note, octave: '', x: p.x, y: p.y, r: p.r || 7, side: 'top' });
        changed = true;
      }
    }
  }

  if (changed) {
    console.log('Saving handpan positions...', customHp.name);
    const { error } = await supabase
      .from('user_handpans')
      .update({ note_map: customHp.note_map })
      .eq('id', hpId);

    if (error) console.error('Failed to save handpan:', error);
    else console.log('Handpan saved.');
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function stringifyHandpanMap(map) {
  const keys = Object.keys(map).sort((a, b) => {
    if (a === 'D') return -1;
    if (b === 'D') return 1;
    return Number(a) - Number(b);
  });

  const lines = keys.map(k => {
    const p = map[k];
    // keep tidy rounding so your file stays clean
    const x = Number(p.x.toFixed(1));
    const y = Number(p.y.toFixed(1));
    const r = Number(p.r.toFixed(1));
    return `  ${JSON.stringify(k)}: { x: ${x}, y: ${y}, r: ${r} },`;
  });

  return `const HANDPAN_MAP = {\n${lines.join('\n')}\n};`;
}



let currentLabelPref = 'default';

export function syncStateFromStorage() {
  const val = localStorage.getItem('handpanLabelPref') || 'default';
  currentLabelPref = val;

  // Sync the numbers/pitches toggle
  document.querySelectorAll('#labelModeToggle button').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.label === (val === 'Pitches' ? 'Pitches' : 'Numbers')));
  });

  // Update internal flags
  if (val === 'Numbers') {
    overlayNumbers = true;
    overlayPitches = false;
  } else if (val === 'Pitches') {
    overlayNumbers = false;
    overlayPitches = true;
  } else {
    overlayNumbers = true;
    overlayPitches = false;
  }

  // Show/hide the octave checkbox row — only relevant when Pitches is selected
  if (showOctaveRow) showOctaveRow.style.display = (val === 'Pitches') ? '' : 'none';

  // Sync checkbox state
  if (showOctaveCheck) showOctaveCheck.checked = localStorage.getItem('handpanShowOctave') === 'true';
}

function updateLabelStyles() {
  if (!handpanOverlay) return;

  // Set data attribute on parent to let CSS handle styles
  // This avoids loop and setTimeout
  const color = handpanColorSelect ? handpanColorSelect.value : 'Bronze';
  handpanOverlay.dataset.model = color;
}

function removeNoteLabels() {
  // Only remove them if we really need a clean slate (e.g. scale change)
  document.querySelectorAll('.hp-label').forEach(el => el.remove());
}

// The label a note shows: its number or its pitch, per the labels setting
function noteLabelText(note) {
  let text = '';
  if (overlayNumbers) {
    if (note === 'T_R' || note === 'T_L') text = 'T';
    else if (note === 'S_R' || note === 'S_L') text = 'S';
    else text = note;
  } else if (overlayPitches) {
    if (typeof noteForLabel === 'function') {
      const pitch = noteForLabel(note);
      if (note === 'T_R' || note === 'T_L') { text = 'T'; }
      else if (note === 'S_R' || note === 'S_L') { text = 'S'; }
      else if (pitch) {
        const scale = typeof getScale === 'function' ? getScale() : null;
        const allPitches = scale?.map ? Object.values(scale.map) : [];
        const spelled = spellNote(pitch, allPitches);
        text = localStorage.getItem('handpanShowOctave') === 'true'
          ? spelled + (pitch.match(/\d+$/)?.[0] ?? '')
          : spelled;
      }
    } else {
      text = note;
    }
  }

  const scale = typeof getScale === 'function' ? getScale() : null;
  const dingPitch = scale ? scale.ding : 'D3';
  if (note === 'D' || note === 'Ding' || text.includes('_ding') || text === dingPitch) {
    text = '';
  }
  return text;
}

function overlayNumberPitchNotes() {
  const isCustom = scaleSelect.value.startsWith('custom:');

  for (const [note, el] of handpanDots.entries()) {
    // Perimeter arcs (bottom notes) carry an SVG text label
    if (el.isArc) {
      const arcText = noteLabelText(note);
      if (el.text && el.text.textContent !== arcText) el.text.textContent = arcText;
      continue;
    }

    const p = HANDPAN_MAP[note];
    if (!p) continue;

    // Check if label already exists
    let label = el.querySelector('.hp-label');
    if (!label) {
      label = document.createElement('div');
      label.className = 'hp-label';
      el.appendChild(label);
    }

    const text = noteLabelText(note);

    // Only update if text actually changed to avoid unnecessary churn
    if (label.textContent !== text) {
      label.textContent = text;
    }
  }
}

// Ensure buildHandpanOverlay calls this
const originalBuild = buildHandpanOverlay;




// Settings Toggle
let hpSettingsToggle, hpSettingsPanel, hpSettingsInitial, hpCreationForm, buildScaleBtn, cancelBuildBtn, saveNewHandpanBtn;

// Camera & AI State
let cameraStream = null;
let currentCaptureType = null; // 'top' or 'bottom'
let capturedTopBlob = null;
let capturedBottomBlob = null;
let isFrontCamera = false;


function attachCreationListeners() {
  saveNewHandpanBtn?.addEventListener('click', async () => {
    const builder = document.getElementById('hpBuilderName').value.trim();
    const scaleName = document.getElementById('hpScaleName').value.trim();
    const topImageFile = document.getElementById('hpTopImage').files[0];
    const bottomImageFile = document.getElementById('hpBottomImage').files[0];

    // Read file buffers immediately — before any awaits — because some browsers
    // invalidate File objects after the event loop yields (especially on mobile).
    // Wrapped in its own try/catch: a stale/still-syncing (e.g. cloud photo
    // library) file throws NotReadableError here, which must not surface as
    // an uncaught rejection — that trips the app's fatal-error screen instead
    // of a recoverable "please try again" message.
    let topFileBuffer, bottomFileBuffer;
    try {
      topFileBuffer    = topImageFile    ? await topImageFile.arrayBuffer()    : null;
      bottomFileBuffer = bottomImageFile ? await bottomImageFile.arrayBuffer() : null;
    } catch (err) {
      console.error('Error reading selected image:', err);
      await alert(
        err.name === 'NotReadableError'
          ? "Couldn't read the selected image — this can happen right after picking a photo from cloud storage on mobile. Please try selecting it again."
          : 'Error reading the selected image: ' + err.message
      );
      return;
    }

    // Validation:
    // If creating new (no ID), need Top Image.
    // If editing (has ID), Top Image is optional (keep existing).
    if (!builder || !scaleName) {
      await alert('Please fill in Builder and Scale Name.');
      return;
    }
    if (!editingHandpanId && !topFileBuffer && !capturedTopBlob) {
      await alert('Please select a Top Image for a new handpan.');
      return;
    }

    if (!currentUser) {
      await alert('You must be signed in.');
      return;
    }

    saveNewHandpanBtn.textContent = editingHandpanId ? 'Saving Changes...' : 'Uploading...';
    saveNewHandpanBtn.disabled = true;

    try {
      let topUrl = null;
      let bottomUrl = null;
      let backgroundProblem = null; // why a photo kept its background, if one did

      // Background removal, then upload with a thumbnail. Camera captures already had
      // their background removed. Files are re-encoded first (never HEIC, ≤2000px);
      // if removal fails the re-encoded photo is used: a background never blocks a handpan.
      async function processAndUpload(bufferOrBlob, isCamera, suffix, fileType) {
        let blobToUpload;
        if (isCamera) {
          blobToUpload = bufferOrBlob;
        } else {
          const original = new Blob([bufferOrBlob], { type: fileType || 'application/octet-stream' });
          const prepared = await preparePhoto(original); // null if this browser can't read it
          try {
            // Must send as ArrayBuffer — SDK serializes Blob/File as JSON otherwise.
            const { data: result, error: fnError } = await supabase.functions.invoke('remove-background', {
              body: prepared ? await prepared.arrayBuffer() : bufferOrBlob,
              headers: { 'Content-Type': 'application/octet-stream' },
            });
            if (fnError) throw new Error(await edgeFunctionError(fnError, 'Background removal failed'));
            if (result?.error) throw new Error(result.error);
            if (!result?.image) throw new Error('Unexpected response from background removal service');
            const res = await fetch(result.image);
            blobToUpload = await res.blob();
          } catch (err) {
            if (!prepared) throw new Error(UNREADABLE_PHOTO);
            console.warn('Background removal failed; using the original photo:', err);
            backgroundProblem = err.message;
            blobToUpload = prepared;
          }
        }
        return uploadHandpanPhoto(blobToUpload, currentUser.id, suffix);
      }

      // 1. Upload Top Image (prioritize camera capture)
      if (capturedTopBlob || topFileBuffer) {
        saveNewHandpanBtn.textContent = 'Removing background...';
        topUrl = await processAndUpload(capturedTopBlob || topFileBuffer, !!capturedTopBlob, 'top', topImageFile?.type);
      }

      // 2. Upload Bottom Image (prioritize camera capture)
      if (capturedBottomBlob || bottomFileBuffer) {
        saveNewHandpanBtn.textContent = 'Removing background...';
        bottomUrl = await processAndUpload(capturedBottomBlob || bottomFileBuffer, !!capturedBottomBlob, 'bottom', bottomImageFile?.type);
      }

      if (backgroundProblem) {
        await alert(`We couldn't remove your photo's background, so it's saved as taken. Your handpan works the same.\n\n(${backgroundProblem})`);
      }

      if (editingHandpanId) {
        // --- UPDATE ---
        const updates = {
          name: `${builder} ${scaleName}`,
          builder: builder,
          scale_name: scaleName
        };
        if (topUrl) updates.top_image_url = topUrl;
        if (bottomUrl) updates.bottom_image_url = bottomUrl;

        const { error: updateError } = await supabase
          .from('user_handpans')
          .update(updates)
          .eq('id', editingHandpanId);

        if (updateError) throw updateError;

        await alert('Handpan updated successfully!');
        // Refresh list
        await loadAllUserCustomHandpans();

        // If this handpan was active, reload page to see changes
        if (scaleSelect.value === `custom:${editingHandpanId}`) {
          location.reload();
        } else {
          // Return to List View
          openMyScalesModal('list');
        }

      } else {
        // --- INSERT ---
        const { data: insertData, error: insertError } = await supabase
          .from('user_handpans')
          .insert([{
            user_id: currentUser.id,
            name: `${builder} ${scaleName}`,
            builder: builder,
            scale_name: scaleName,
            top_image_url: topUrl, // Must exist
            bottom_image_url: bottomUrl,
            note_map: [],
            is_active: true
          }])
          .select()
          .single();

        if (insertError) throw insertError;

        closeMyScalesModal();
        startGuidedCalibration(insertData, (updatedData) => {
          enterCalibrationMode(updatedData);
        }, () => {
          openMyScalesModal('list');
          loadAllUserCustomHandpans().then(renderMyScalesList);
        });
      }

    } catch (err) {
      if (showUpgradeIfAtLimit(err)) return;
      console.error('Error saving handpan:', err);
      await alert('Error: ' + err.message);
    } finally {
      saveNewHandpanBtn.textContent = editingHandpanId ? 'Save Changes' : 'Next: Calibrate';
      saveNewHandpanBtn.disabled = false;
    }
  });
}

let lastStandardModel = 'Bronze';

export function initHandpanMap() {
  scaleSelect = document.getElementById('scaleSelect');
  handpanImg = document.getElementById('handpanImg');
  scaleStatus = document.getElementById('scaleStatus');
  handpanColorSelect = document.getElementById('handpanColorSelect');
  showOctaveCheck = document.getElementById('showOctaveCheck');
  showOctaveRow = document.getElementById('showOctaveRow');
  ghostBtn = document.getElementById('ghostBtn');
  ghostBackBtn = document.getElementById('ghostBackBtn');
  ghostFwdBtn = document.getElementById('ghostFwdBtn');
  handpanSection = document.getElementById('handpanSection');
  handpanOverlay = document.getElementById('handpanOverlay');
  myScalesBtn = document.getElementById('myScalesBtn');
  myScalesModal = document.getElementById('myScalesModal');
  // My Handpans: a left sidepanel, like Courses (one sidepanel open at a time)
  myScalesPanel = new Sidepanel(myScalesModal, { onClose: updateBodySidebarClass });
  registerPanelOpener('handpans', () => openMyScalesModal('list'));
  Bus.on(BUS_EVENT.OPEN_HANDPAN_SHARE, (e) => openShareFromNotification(e.detail));
  Bus.on(BUS_EVENT.PROFILE_LOADED, resumePendingSharedHandpan);
  closeMyScalesBtn = document.getElementById('closeMyScalesBtn');
  myScalesList = document.getElementById('myScalesList');
  calBtn = document.getElementById('calBtn');
  calibrateHandpanBtn = document.getElementById('calibrateHandpanBtn');
  hpSettingsToggle = document.getElementById('hpSettingsToggle');
  hpSettingsPanel = document.getElementById('hpSettingsPanel');
  hpSettingsInitial = document.getElementById('hpSettingsInitial') || document.getElementById('hpCustomizeControls');
  hpCreationForm = document.getElementById('hpCreationForm');
  buildScaleBtn = document.getElementById('buildScaleBtn');
  cancelBuildBtn = document.getElementById('cancelBuildBtn');
  saveNewHandpanBtn = document.getElementById('saveNewHandpanBtn');

  // Dual View Elements
  handpanWrapBottom = document.getElementById('handpanWrapBottom');
  handpanImgBottom = document.getElementById('handpanImgBottom');
  handpanOverlayBottom = document.getElementById('handpanOverlayBottom');

  if (!handpanOverlay) return;

  // Double-click / double-tap on the handpan image toggles chord-test mode
  function toggleChordTestMode() {
    chordTestMode = !chordTestMode;
    const wrap = handpanImg?.closest('.handpan-wrap');
    wrap?.classList.toggle('chord-test-mode', chordTestMode);
    setChordHighlight([], false); // clear any active highlight
    window.dispatchEvent(new CustomEvent('chord-test-mode-changed', { detail: { active: chordTestMode } }));
  }
  handpanImg?.addEventListener('dblclick', toggleChordTestMode);
  handpanImgBottom?.addEventListener('dblclick', toggleChordTestMode);

  // Listeners
  myScalesBtn?.addEventListener('click', openMyScalesModal);
  closeMyScalesBtn?.addEventListener('click', closeMyScalesModal);

  function handleHandpanTap(e) {
    if (calibrating) {
      const dot = e.target.closest('.hp-dot');
      if (!dot) return;
      const note = dot.dataset.note;
      if (!note || !HANDPAN_MAP[note]) return;
      selectHpDot(note);
      return;
    }

    const dot = e.target.closest('.hp-dot');
    if (!dot) return;
    const rawNote = dot.dataset.note;
    if (!rawNote) return;
    const note = (rawNote === 'T_R' || rawNote === 'T_L') ? 'T'
               : (rawNote === 'S_R' || rawNote === 'S_L') ? 'S'
               : rawNote;

    playNoteByLabel(note, null);
    highlightHandpan(rawNote, null);

    const selIdx = activeGrid.caretIndex;
    if (selIdx === null) return;

    writeToSession(note, { advance: !e.altKey });
  }

  handpanOverlay?.addEventListener('click', handleHandpanTap);
  handpanOverlayBottom?.addEventListener('click', handleHandpanTap);

  // Real multi-finger taps often land a few ms apart rather than inside the
  // exact same touchstart event, so notes are buffered for a short window
  // and written as one chord (via assignChordToSelectedCell, which already
  // implements the lower-note→thumb / higher-note→index / third-note→
  // opposite-index assignment) if more than one arrived together —
  // otherwise it falls back to the normal single-note write + advance.
  const CHORD_TAP_WINDOW_MS = 70;
  let chordTapBuffer = [];
  let chordTapTimer = null;

  function flushChordTapBuffer() {
    chordTapTimer = null;
    const notes = chordTapBuffer;
    chordTapBuffer = [];
    if (notes.length === 0 || activeGrid.caretIndex === null) return;

    if (notes.length === 1) {
      writeToSession(notes[0], { advance: true });
    } else {
      assignChordToSelectedCell(notes);
      if (getAutoAdvance()) advanceSelection(1, activeGrid);
    }
  }

  function queueChordTap(note) {
    chordTapBuffer.push(note);
    if (chordTapTimer) clearTimeout(chordTapTimer);
    chordTapTimer = setTimeout(flushChordTapBuffer, CHORD_TAP_WINDOW_MS);
  }

  function handleHandpanTouch(e) {
    if (calibrating) return;
    e.preventDefault(); // suppress follow-up click so single taps don't double-fire
    for (const touch of e.changedTouches) {
      const el = document.elementFromPoint(touch.clientX, touch.clientY);
      const dot = el?.closest('.hp-dot');
      if (!dot) continue;
      const rawNote = dot.dataset.note;
      if (!rawNote) continue;
      const note = (rawNote === 'T_R' || rawNote === 'T_L') ? 'T'
                 : (rawNote === 'S_R' || rawNote === 'S_L') ? 'S'
                 : rawNote;
      playNoteByLabel(note, null);
      highlightHandpan(rawNote, null);
      if (activeGrid.caretIndex !== null) queueChordTap(note);
    }
  }

  handpanOverlay?.addEventListener('touchstart', handleHandpanTouch, { passive: false });
  handpanOverlayBottom?.addEventListener('touchstart', handleHandpanTouch, { passive: false });

  handpanOverlayBottom?.addEventListener('mousedown', (e) => {
    if (!calibrating) return;
    const dot = e.target.closest('.hp-dot');
    if (!dot) return;
    e.preventDefault();
    const note = dot.dataset.note;
    if (!HANDPAN_MAP[note]) return;
    selectHpDot(note);
    isHpDragging = true;
    isBottomDrag = true;
    hpDragStart = { x: e.clientX, y: e.clientY };
    hpNoteStart = { x: HANDPAN_MAP[note].x, y: HANDPAN_MAP[note].y };
    const dx = hpNoteStart.x - 50, dy = hpNoteStart.y - 50;
    bottomDragRadius = Math.sqrt(dx * dx + dy * dy);
  });

  handpanOverlay?.addEventListener('mousedown', (e) => {
    if (!calibrating) return;
    const dot = e.target.closest('.hp-dot');
    if (!dot) return;
    e.preventDefault();
    const note = dot.dataset.note;
    if (!HANDPAN_MAP[note]) return;
    selectHpDot(note);
    isHpDragging = true;
    isBottomDrag = false;
    hpDragStart = { x: e.clientX, y: e.clientY };
    hpNoteStart = { x: HANDPAN_MAP[note].x, y: HANDPAN_MAP[note].y };
  });

  function applyHpDragMove(clientX, clientY) {
    const p = HANDPAN_MAP[selectedHpNote];
    const el = handpanDots.get(selectedHpNote);

    if (el?.isArc && perimSvgEl) {
      // Arc drag: radial-constrained along the perimeter circle, mirrored x
      const svgRect = perimSvgEl.getBoundingClientRect();
      if (svgRect.width === 0) return;
      const cursorXPct = ((clientX - svgRect.left) / svgRect.width) * 100;
      const cursorYPct = ((clientY - svgRect.top) / svgRect.height) * 100;
      const angle = Math.atan2(cursorYPct - 50, cursorXPct - 50);
      p.x = 50 - bottomDragRadius * Math.cos(angle);
      p.y = 50 + bottomDragRadius * Math.sin(angle);
      updateArcPath(selectedHpNote);
      return;
    }

    const overlayEl = isBottomDrag && handpanOverlayBottom ? handpanOverlayBottom : handpanOverlay;
    const overlay = overlayEl.getBoundingClientRect();
    if (overlay.width === 0 || overlay.height === 0) return;

    if (isBottomDrag) {
      const cursorXPct = ((clientX - overlay.left) / overlay.width) * 100;
      const cursorYPct = ((clientY - overlay.top) / overlay.height) * 100;
      const angle = Math.atan2(cursorYPct - 50, cursorXPct - 50);
      p.x = 50 + bottomDragRadius * Math.cos(angle);
      p.y = 50 + bottomDragRadius * Math.sin(angle);
    } else {
      p.x = clamp(hpNoteStart.x + ((clientX - hpDragStart.x) / overlay.width)  * 100, 0, 100);
      p.y = clamp(hpNoteStart.y + ((clientY - hpDragStart.y) / overlay.height) * 100, 0, 100);
    }

    if (el) { el.style.left = `${p.x}%`; el.style.top = `${p.y}%`; }
  }

  function endHpDrag() {
    if (!isHpDragging) return;
    isHpDragging = false;
    isBottomDrag = false;
    if (hpMapSaveTimeout) clearTimeout(hpMapSaveTimeout);
    hpMapSaveTimeout = setTimeout(saveHandpanPositions, 1000);
  }

  window.addEventListener('mousemove', (e) => {
    if (!isHpDragging || !calibrating || !selectedHpNote) return;
    applyHpDragMove(e.clientX, e.clientY);
  });

  window.addEventListener('mouseup', endHpDrag);

  handpanOverlay?.addEventListener('touchstart', (e) => {
    if (!calibrating) return;
    const dot = e.target.closest('.hp-dot');
    if (!dot) return;
    e.preventDefault();
    const note = dot.dataset.note;
    if (!HANDPAN_MAP[note]) return;
    selectHpDot(note);
    isHpDragging = true;
    isBottomDrag = false;
    const t = e.touches[0];
    hpDragStart = { x: t.clientX, y: t.clientY };
    hpNoteStart = { x: HANDPAN_MAP[note].x, y: HANDPAN_MAP[note].y };
  }, { passive: false });

  handpanOverlayBottom?.addEventListener('touchstart', (e) => {
    if (!calibrating) return;
    const dot = e.target.closest('.hp-dot');
    if (!dot) return;
    e.preventDefault();
    const note = dot.dataset.note;
    if (!HANDPAN_MAP[note]) return;
    selectHpDot(note);
    isHpDragging = true;
    isBottomDrag = true;
    const t = e.touches[0];
    hpDragStart = { x: t.clientX, y: t.clientY };
    hpNoteStart = { x: HANDPAN_MAP[note].x, y: HANDPAN_MAP[note].y };
    const dx = HANDPAN_MAP[note].x - 50, dy = HANDPAN_MAP[note].y - 50;
    bottomDragRadius = Math.sqrt(dx * dx + dy * dy);
  }, { passive: false });

  window.addEventListener('touchmove', (e) => {
    if (!isHpDragging || !calibrating || !selectedHpNote) return;
    e.preventDefault();
    const t = e.touches[0];
    applyHpDragMove(t.clientX, t.clientY);
  }, { passive: false });

  window.addEventListener('touchend', endHpDrag);

  document.addEventListener('keydown', (e) => {
    if (!calibrating) return;
    if (e.key === 'Escape') {
      setCalibrating(false);
      return;
    }
    if (e.key.toLowerCase() === 'c') {
      e.preventDefault();
      console.log('HANDPAN_MAP =', JSON.parse(JSON.stringify(HANDPAN_MAP)));
      console.log('Copy/paste version:\n' + stringifyHandpanMap(HANDPAN_MAP));
      return;
    }
    if (!selectedHpNote) return;
    const step = e.shiftKey ? 0.5 : 0.2;
    let dx = 0, dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    if (e.key === 'ArrowRight') dx = step;
    if (e.key === 'ArrowUp') dy = -step;
    if (e.key === 'ArrowDown') dy = step;
    if (!dx && !dy) return;
    e.preventDefault();
    const p = HANDPAN_MAP[selectedHpNote];
    p.x = clamp(p.x + dx, 0, 100);
    p.y = clamp(p.y + dy, 0, 100);
    const el = handpanDots.get(selectedHpNote);
    if (el) {
      el.style.left = `${p.x}%`;
      el.style.top = `${p.y}%`;
    }
    if (hpMapSaveTimeout) clearTimeout(hpMapSaveTimeout);
    hpMapSaveTimeout = setTimeout(saveHandpanPositions, 1000);
  });

  calBtn?.addEventListener('click', () => {
    const on = !calibrating;
    setCalibrating(on);
    // Out of the way, so the pan can be adjusted straight away
    if (on) drawerModals['handpanSettingsDrawer']?.close();
  });

  calibrateHandpanBtn?.addEventListener('click', async () => {
    const val = scaleSelect.value;
    if (val.startsWith('custom:')) {
      const id = val.split(':')[1];
      const customHp = customHandpansCache.find(hp => hp.id === id);
      if (customHp) {
        drawerModals['handpanSettingsDrawer']?.close();
        if (hpSettingsPanel) hpSettingsPanel.style.display = 'none';
        hpSettingsToggle?.classList.remove('active');
        if (enterCalibrationMode) {
          enterCalibrationMode(customHp, () => {
            location.reload();
          });
        }
      } else {
        await alert('Custom handpan not found in cache.');
      }
    } else {
      await alert("You can only calibrate your own custom handpans. Create a custom handpan to customize it.");
    }
  });

  scaleSelect?.addEventListener('change', async () => {
    const val = scaleSelect.value;
    setSelectedScaleName(val);
    saveScaleLocal(val);
    if (isAuthed() && saveScaleRemote) saveScaleRemote(val);

    if (val.startsWith('custom:')) {
      const id = val.split(':')[1];
      const customHp = customHandpansCache.find(hp => hp.id === id);
      if (customHp) {
        applyCustomHandpan(customHp);
        updateGridLabels();
        if (currentUser) {
          await supabase.from('user_handpans').update({ is_active: false }).eq('user_id', currentUser.id);
          await supabase.from('user_handpans').update({ is_active: true }).eq('id', id);
        }
      }
      return;
    }

    scaleStatus.textContent = `Scale: ${val}`;

    // Explicitly hide flip button(s) when switching to standard scales
    getFlipButtons().forEach((flipBtn) => { flipBtn.style.display = 'none'; });

    let currentModel = handpanColorSelect.value;
    const row = handpanColorSelect.closest('.setting-row');
    if (row) row.style.display = 'flex';

    if (currentModel.startsWith('custom:') || currentModel === 'Custom') {
      currentModel = lastStandardModel;
      handpanColorSelect.value = currentModel;
    }

    if (currentModel === 'Bronze') {
      changeHandpanImage(`${BASE_PATH}assets/images/${HANDPAN_IMG_BRONZE}`, () => {
        handpanImg.style.transform = '';
      });
      HANDPAN_MAP = HANDPAN_MAP_BRONZE;
    } else if (currentModel === 'Sketch') {
      changeHandpanImage(`${BASE_PATH}assets/images/${HANDPAN_IMG_SKETCH_EMPTY}`, () => {
        handpanImg.style.transform = '';
      });
      HANDPAN_MAP = HANDPAN_MAP_SKETCH;
    } else {
      // Rebuild overlay to ensure alignment even if model/image didn't change
      buildHandpanOverlay();
      setHandpanLoading(true);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setTimeout(() => setHandpanLoading(false), 400);
        });
      });
    }

    if (setCurrentScale && SCALES) setCurrentScale(SCALES[val]);
    updateScalePill();
    updateGridLabels();
    await preloadScaleSamples();
  });

  handpanColorSelect?.addEventListener('change', async () => {
    const val = handpanColorSelect.value;
    if (val === 'Bronze') {
      lastStandardModel = 'Bronze';
      changeHandpanImage(`${BASE_PATH}assets/images/${HANDPAN_IMG_BRONZE}`, () => {
        handpanImg.style.transform = '';
      });
      HANDPAN_MAP = HANDPAN_MAP_BRONZE;
    } else if (val === 'Sketch') {
      lastStandardModel = 'Sketch';
      changeHandpanImage(`${BASE_PATH}assets/images/${HANDPAN_IMG_SKETCH_EMPTY}`, () => {
        handpanImg.style.transform = '';
      });
      HANDPAN_MAP = HANDPAN_MAP_SKETCH;
    }
    updateLabelStyles();
  });

  let numberPitchTimer = null;
  const applyLabelPref = (val, fromUser) => {
    localStorage.setItem('handpanLabelPref', val);
    if (fromUser) updateUserLabelPreference(val);
    syncStateFromStorage();
    buildHandpanOverlay();

    // Debounce grid update as it's the heaviest operation
    clearTimeout(numberPitchTimer);
    numberPitchTimer = setTimeout(() => {
      updateGridLabels();
    }, 50);
  };
  // Set from elsewhere (the profile on sign-in, a song import): applied, not saved back
  Bus.on(BUS_EVENT.SET_LABEL_PREF, (e) => { if (e.detail?.value) applyLabelPref(e.detail.value, false); });
  document.getElementById('labelModeToggle')?.addEventListener('click', (e) => {
    const val = e.target.closest('button[data-label]')?.dataset.label;
    if (val) applyLabelPref(val, true);
  });

  const CHORD_SHAPE_KEY = 'handpanChordShapeView';
  const chordShapeToggle = document.getElementById('chordShapeToggle');
  if (chordShapeToggle) {
    const savedChordShape = localStorage.getItem(CHORD_SHAPE_KEY) === 'true';
    chordShapeToggle.checked = savedChordShape;
    document.body.classList.toggle('chord-shape-view', savedChordShape);
    chordShapeToggle.addEventListener('change', () => {
      localStorage.setItem(CHORD_SHAPE_KEY, String(chordShapeToggle.checked));
      document.body.classList.toggle('chord-shape-view', chordShapeToggle.checked);
    });
  }

  showOctaveCheck?.addEventListener('change', () => {
    localStorage.setItem('handpanShowOctave', String(showOctaveCheck.checked));
    overlayNumberPitchNotes();
  });

  ghostBtn?.addEventListener('click', () => {
    writeToSession('', { advance: getAutoAdvance?.() ?? false });
  });

  ghostBackBtn?.addEventListener('click', () => {
    const idx = activeGrid.caretIndex;
    if (idx === null) return;
    setCaret(clampIndex(idx - 1));
  });

  ghostFwdBtn?.addEventListener('click', () => {
    const idx = activeGrid.caretIndex;
    if (idx === null) return;
    setCaret(clampIndex(idx + 1));
  });

  Bus.on(BUS_EVENT.CARET_CHANGED, () => {
    const hasCaret = activeGrid && activeGrid.caretIndex !== null;
    if (ghostBtn) ghostBtn.disabled = !hasCaret;
    if (ghostBackBtn) ghostBackBtn.disabled = !hasCaret;
    if (ghostFwdBtn) ghostFwdBtn.disabled = !hasCaret;
  });

  hpSettingsToggle?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = hpSettingsPanel.style.display === 'none';
    hpSettingsPanel.style.display = isHidden ? 'block' : 'none';
    hpSettingsToggle.classList.toggle('active', isHidden);
  });

  cancelBuildBtn?.addEventListener('click', () => {
    // Return to list view within modal
    openMyScalesModal('list');
  });

  attachCreationListeners();
  initCameraUI();





  // Modal Manager for handpan drawers
  const drawerModals = {};
  ['handpanSettingsDrawer'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const modal = new Modal(el, {
      onClose: () => document.querySelectorAll(`.tab-btn[data-tab="${id}"]`).forEach(b => b.classList.remove('active'))
    });
    drawerModals[id] = modal;
    el.querySelector('.close-modal-btn')?.addEventListener('click', () => modal.close());
  });

  document.getElementById('settingsMyHandpansBtn')?.addEventListener('click', () => {
    drawerModals['handpanSettingsDrawer'].close();
    if (!currentUser) { Bus.emit(BUS_EVENT.OPEN_AUTH_MODAL); return; }
    openMyScalesModal('list');
  });

  // Straight to the new-handpan builder
  buildScaleBtn?.addEventListener('click', async () => {
    drawerModals['handpanSettingsDrawer'].close();
    if (!currentUser) { Bus.emit(BUS_EVENT.OPEN_AUTH_MODAL); return; }
    await loadAllUserCustomHandpans();
    if (!canAccess(FEATURE.CUSTOM_SCALES, { count: customHandpansCache.length })) {
      Bus.emit(BUS_EVENT.SHOW_UPGRADE_MODAL, { feature: FEATURE.CUSTOM_SCALES, featureId: 'feat-scales' });
      return;
    }
    openHandpanForm(null);
  });

  document.getElementById('scalePillBtn')?.addEventListener('click', () => {
    drawerModals['handpanSettingsDrawer'].open();
  });

  document.querySelectorAll('.tab-btn[data-tab]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const targetId = btn.getAttribute('data-tab');
      const modal = drawerModals[targetId];
      if (!modal) return;
      const wasOpen = modal.isOpen;
      Object.values(drawerModals).forEach(m => m.close());
      if (!wasOpen) {
        modal.open();
        btn.classList.add('active');
      }
    });
  });

  // Final initial calls
  registerHighlighter(highlightHandpan);

  // Build scale selection dropdown
  if (currentUser) {
    loadAllUserCustomHandpans();
  } else {
    buildScaleSelect();
  }

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      buildHandpanOverlay();
    });
  });

  // Load handpan side preference
  const savedHandpanSide = localStorage.getItem('gp_handpanSide');
  if (savedHandpanSide) {
    currentHandpanSide = savedHandpanSide;
    toggleHandpanSide();
  }

  // Load label preference
  syncStateFromStorage();

  if (loadScaleLocal && scaleSelect) {
    let saved = loadScaleLocal();
    if (saved) {
      const exists = Array.from(scaleSelect.options).some(o => o.value === saved);
      if (exists || saved.startsWith('custom:')) {
        if (saved.startsWith('custom:')) {
          const id = saved.split(':')[1];
          const customHp = customHandpansCache.find(hp => hp.id === id);
          if (customHp) {
            saved = customHp.name;
          }
        }
        scaleSelect.value = saved;
        // scaleSelect.dispatchEvent(new Event('change'));
        console.log('Selected scale:', saved);
      }
    }
  }

  window.dispatchEvent(new Event('handpan-loaded'));

  // ResizeObserver for automatic realignment
  let lastWidth = 0;
  let lastHeight = 0;
  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const { width, height } = entry.contentRect;

      // On mobile, minor layout shifts (address bar, scrolling) can cause sub-pixel or tiny shifts.
      // We use a 2px threshold to avoid flickering during animations or minor scrolling.
      const threshold = 2;

      if (Math.abs(width - lastWidth) > threshold || Math.abs(height - lastHeight) > threshold) {
        lastWidth = width;
        lastHeight = height;

        if (handpanImg && handpanImg.complete && handpanImg.naturalHeight !== 0 && !handpanLoadingOverlay?.classList.contains('active')) {
          console.log('[Handpan] Stabilized Rebuild Triggered');
          buildHandpanOverlay();
        }
      }
    }
  });
  if (handpanSection) resizeObserver.observe(handpanSection);
}

function buildScaleSelect() {
  console.log('Building scale select');
  if (!scaleSelect) return;
  scaleSelect.innerHTML = '';
  for (const name of Object.keys(SCALES)) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    scaleSelect.appendChild(opt);
  }
}

function initCameraUI() {
  const cameraModal = document.getElementById('cameraModal');
  const video = document.getElementById('cameraVideo');
  const shutterBtn = document.getElementById('shutterBtn');
  const closeCameraBtn = document.getElementById('closeCameraBtn');
  const flipCameraBtn = document.getElementById('flipCameraBtn');
  const processingOverlay = document.getElementById('processingOverlay');

  // Find all "Take Photo" buttons


  document.querySelectorAll('[data-action="take-photo"]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      currentCaptureType = btn.dataset.type;
      openCamera();
    });
  });

  // Clear camera captured blobs if user manually selects a file
  document.getElementById('hpTopImage')?.addEventListener('change', () => {
    capturedTopBlob = null;
  });
  document.getElementById('hpBottomImage')?.addEventListener('change', () => {
    capturedBottomBlob = null;
  });

  async function openCamera() {
    try {
      const constraints = {
        video: {
          facingMode: isFrontCamera ? 'user' : 'environment',
          width: { ideal: 1920 },
          height: { ideal: 1920 }
        }
      };
      cameraStream = await navigator.mediaDevices.getUserMedia(constraints);
      video.srcObject = cameraStream;
      // Camera renders below the modal overlay stack (z-index 5000 vs
      // 10000) — hide the modal underneath rather than fight z-index, so
      // the camera view is fully unobstructed while it's open.
      if (myScalesModal) myScalesModal.style.visibility = 'hidden';
      cameraModal.classList.add('active');
    } catch (err) {
      console.error('Camera error:', err);
      alert('Could not access camera: ' + err.message);
    }
  }

  function stopCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach(track => track.stop());
      cameraStream = null;
    }
    cameraModal.classList.remove('active');
    if (myScalesModal) myScalesModal.style.visibility = '';
  }

  closeCameraBtn?.addEventListener('click', stopCamera);

  flipCameraBtn?.addEventListener('click', () => {
    isFrontCamera = !isFrontCamera;
    stopCamera();
    openCamera();
  });

  shutterBtn?.addEventListener('click', async () => {
    // 1. Capture and Crop to the UI Guide (340px — must match .camera-guide in css/camera-crop.css)
    const canvas = document.createElement('canvas');

    const videoWidth = video.videoWidth;
    const videoHeight = video.videoHeight;
    const viewWidth = video.clientWidth;
    const viewHeight = video.clientHeight;

    // #cameraVideo uses object-fit:cover, which scales by whichever of
    // width/height is the binding dimension and crops the other — using
    // only the width ratio here (as before) is wrong whenever height is
    // actually the binding one (common on tall phone viewports), which
    // silently inflates the crop well past what the guide circle shows.
    // The true raw-pixels-per-displayed-pixel ratio is always the smaller
    // of the two.
    //
    // Measured live (not a hardcoded constant) since .camera-guide clamps
    // to max-width:85vw on narrow screens — a fixed guess would drift out
    // of sync with the actual rendered circle exactly like before.
    const guideSizeUI = document.querySelector('.camera-guide')?.getBoundingClientRect().width || 340;
    const ratio = Math.min(videoWidth / viewWidth, videoHeight / viewHeight);
    const cropSize = guideSizeUI * ratio;

    // Center of the video
    const sourceX = (videoWidth - cropSize) / 2;
    const sourceY = (videoHeight - cropSize) / 2;

    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');

    // Draw the square crop from the center
    ctx.drawImage(video, sourceX, sourceY, cropSize, cropSize, 0, 0, 1024, 1024);

    stopCamera();

    // Reset Progress UI
    const statusEl = document.getElementById('aiStatus');
    const progressEl = document.getElementById('aiProgressBar');
    if (statusEl) statusEl.textContent = 'Initializing AI...';
    if (progressEl) progressEl.style.width = '0%';

    processingOverlay.classList.add('active');

    try {
      // 2. Call Server-Side AI (Supabase Edge Function)
      if (statusEl) statusEl.textContent = 'Uploading to AI Server...';
      if (progressEl) progressEl.style.width = '30%';

      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));

      const { data: result, error: fnError } = await supabase.functions.invoke('remove-background', {
        body: await blob.arrayBuffer(),
        headers: { 'Content-Type': 'application/octet-stream' },
      });
      if (fnError) throw new Error(await edgeFunctionError(fnError, 'Server AI failed'));
      if (result?.error) throw new Error(result.error);
      if (!result?.image) throw new Error('Server returned invalid data format.');
      const dataUrlToUse = result.image;

      if (statusEl) statusEl.textContent = 'Finishing...';
      if (progressEl) progressEl.style.width = '90%';

      // 3. Final Polish: Force a circular clip to remove any remaining artifacts
      const finalCanvas = document.createElement('canvas');
      finalCanvas.width = 1024;
      finalCanvas.height = 1024;
      const fCtx = finalCanvas.getContext('2d');

      const resultImg = new Image();
      resultImg.src = dataUrlToUse;
      await new Promise(r => resultImg.onload = r);



      fCtx.beginPath();
      fCtx.arc(512, 512, 510, 0, Math.PI * 2);
      fCtx.clip();
      fCtx.drawImage(resultImg, 0, 0, 1024, 1024);

      const finalBlob = await new Promise(resolve => finalCanvas.toBlob(resolve, 'image/png'));

      // 4. Store result
      if (currentCaptureType === 'top') {
        capturedTopBlob = finalBlob;
        document.getElementById('hpTopCameraIndicator').classList.add('active');
        document.getElementById('hpTopFileName').textContent = 'Camera Capture (Server-Cleaned)';
      } else {
        capturedBottomBlob = finalBlob;
        document.getElementById('hpBottomCameraIndicator').classList.add('active');
        document.getElementById('hpBottomFileName').textContent = 'Camera Capture (Server-Cleaned)';
      }

    } catch (err) {
      console.error('AI Processing error:', err);
      alert('Background removal failed: ' + err.message + '\n\nMake sure your Edge Function is deployed and CLOUDINARY secrets are set!');


      const rawBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (currentCaptureType === 'top') {
        capturedTopBlob = rawBlob;
        document.getElementById('hpTopCameraIndicator').classList.add('active');
      } else {
        capturedBottomBlob = rawBlob;
        document.getElementById('hpBottomCameraIndicator').classList.add('active');
      }
    } finally {
      processingOverlay.classList.remove('active');
    }
  });
}



export async function initScale() {
  let name = null;

  if (currentUser) name = await loadScaleRemote();
  if (!name) name = loadScaleLocal();
  if (!name) name = Object.keys(SCALES)[0];

  setSelectedScaleName(name);
  if (SCALES[name]) setCurrentScale(SCALES[name]);

  await preloadScaleSamples();

  // Re-apply the user's saved scale after login resolves (auth may not have
  // been ready when initScale() first ran).
  Bus.on(BUS_EVENT.AUTH_LOGIN, async () => {
    const remoteScaleName = await loadScaleRemote();
    // Always load custom handpans so they appear in the dropdown for signed-in users.
    await loadAllUserCustomHandpans();
    if (remoteScaleName) {
      setSelectedScaleName(remoteScaleName);
      if (SCALES[remoteScaleName]) setCurrentScale(SCALES[remoteScaleName]);
      await preloadScaleSamples();
    }
  });
}