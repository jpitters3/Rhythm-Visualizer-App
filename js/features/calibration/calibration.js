// Calibrate Handpan: the full note editor (plan/calibrate-redesign.md).
// Handles and pinch: js/features/calibration/calibration-handles.js; the note strip:
// js/features/calibration/calibration-strip.js; a note's sound: js/features/calibration/calibration-sound.js.
import { supabase } from '../../core/supabase-client.js';
import { alert, confirmCustom } from '../../ui/alert.js';
import { applyStudioFrame } from './studio-frame.js';
import { edgeFunctionError } from '../../core/utils.js';
import { updateNoteMap, withSavedSounds } from '../handpan/note-map.js';
import { showTonefieldSound, stopTonefieldSound, onSoundAction } from './calibration-sound.js';
import { drawPerimeterNotes, dragAroundPerimeter, turnAroundPerimeter, moveToOtherSide, freeRimPoint } from './perimeter-arc.js';
import { show, hide, byId, qsa, qs, targetEl, closestEl, context2d } from '../../core/dom.js';
import { trackPointer } from './pointer-drag.js';
import { addHandles, dragHandle, startNoteGesture, noteSize, clampSize, RATIO_LIMITS } from './calibration-handles.js';
import { noteLabel, stripNotes, renderStrip as drawStrip, markStripSelection, nextNoteId } from './calibration-strip.js';

const CAL_PITCHES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

let currentHandpanId = null;
let currentHandpanData = null; // Store full record to access image_rotation
let currentNoteMap = []; // [{ id, x, y, note, octave, width, height, rotation, side, assignedNumber, audio_url? }]
let selectedTonefieldId = null;

/** @type {number | null} */
let saveTimeout = null;
let pendingSave = null;
let saveInFlight = Promise.resolve();
let onCalibrationDone = null; // Callback for when "Done" is clicked

// DOM Elements
/** @type {HTMLElement} */
let calOverlay = /** @type {any} */ (null);
/** @type {HTMLElement} */
let calHandpanName = /** @type {any} */ (null);
/** @type {HTMLElement} */
let calHandpanImage = /** @type {any} */ (null);
/** @type {HTMLElement} */
let calTonefieldsLayer = /** @type {any} */ (null);
/** @type {HTMLElement} */
let calPropertiesPanel = /** @type {any} */ (null);
/** @type {HTMLElement} */
let calNumberSelect = /** @type {any} */ (null);
/** @type {HTMLElement} */
let calSaveStatus = /** @type {any} */ (null);
/** @type {HTMLElement} */
let calImgRotInput = /** @type {any} */ (null);
/** @type {HTMLElement} */
let valImgRot = /** @type {any} */ (null);
/** @type {HTMLElement} */
let calNoteProps = /** @type {any} */ (null);
/** @type {HTMLElement} */
let calGlobalProps = /** @type {any} */ (null);
/** @type {HTMLElement} */
let calSizeInput = /** @type {any} */ (null);
/** @type {HTMLElement} */
let valSize = /** @type {any} */ (null);
/** @type {HTMLInputElement | null} */
let calShapeInput = null;
/** @type {HTMLElement} */
let valShape = /** @type {any} */ (null);
/** @type {HTMLElement} */
let calRotInput = /** @type {any} */ (null);
/** @type {HTMLElement} */
let valRot = /** @type {any} */ (null);
/** @type {HTMLElement} */
let addTonefieldBtn = /** @type {any} */ (null);
/** @type {HTMLElement} */
let autoDetectBtn = /** @type {any} */ (null);
let deleteTonefieldBtn = null;
let calDoneBtn = null;

// Note numbers: Ding, 1..20
function fillNumberSelect() {
  if (!calNumberSelect || calNumberSelect.options.length) return;
  const opts = ['Ding'];
  for (let i = 1; i <= 20; i++) opts.push(String(i));
  calNumberSelect.innerHTML = opts.map(n => `<option value="${n}">${n}</option>`).join('');
}

// `selectUnrecorded`: open on the first note (strip order) without its own
// sound, ready to record (after the setup wizard)
export async function enterCalibrationMode(handpanData, onDone = null, { selectUnrecorded = false } = {}) {
  if (!handpanData) return;
  fillNumberSelect();

  onCalibrationDone = onDone;

  currentHandpanData = handpanData;
  currentHandpanId = handpanData.id;
  currentNoteMap = handpanData.note_map || [];
  currentCalibrationSide = 'merged';
  closePopovers();

  // Reset UI
  if (calHandpanName) calHandpanName.textContent = handpanData.name;
  setSaveStatus('');

  loadCalibrationImage(handpanData.top_image_url);
  updateSideUI();
  const first = selectUnrecorded && viewNotes().find(tf => !tf.audio_url);
  if (first) selectTonefield(first.id);
}

// Without a bottom photo the bottom side shows the top photo mirrored (as seen
// from below): the Studio draws bottom notes as arcs around the rim, so only
// where a note sits around the edge matters.
const bottomPhotoMissing = () => currentCalibrationSide === 'bottom' && !currentHandpanData?.bottom_image_url;

// The photo shown: the bottom one only in the Bottom view (Pan shows the top)
const photoSide = () => (currentCalibrationSide === 'bottom' ? 'bottom' : 'top');

const hasBottomNotes = () => currentNoteMap.some(t => t.side === 'bottom');

const SIDE_HINTS = {
  merged: 'Bottom notes sit around the edge. Drag one to turn it around the pan.',
  bottom: 'Bottom notes',
  bottomNoPhoto: 'Bottom notes · no bottom photo, so this is the top seen from below. Place each note where it sits around the edge.',
};

function updateSideUI() {
  addTonefieldBtn?.setAttribute('aria-haspopup', currentCalibrationSide === 'merged' ? 'menu' : 'false');
  qsa('#calViewSwitch [data-cal-side]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.calSide === currentCalibrationSide));
  });
  const container = document.getElementById('calCanvasContainer');
  const stage = document.getElementById('calStage');
  if (!container || !stage) return;
  container.classList.toggle('cal-mirrored', bottomPhotoMissing());
  let hint = qs('.cal-side-hint', stage);
  if (!hint) {
    hint = document.createElement('p');
    hint.className = 'cal-side-hint';
    stage.appendChild(hint);
  }
  hint.hidden = currentCalibrationSide === 'merged' && !hasBottomNotes();
  hint.textContent = bottomPhotoMissing() ? SIDE_HINTS.bottomNoPhoto : SIDE_HINTS[currentCalibrationSide] || '';
  if (autoDetectBtn) autoDetectBtn.disabled = bottomPhotoMissing();
  if (calImgRotInput) calImgRotInput.disabled = bottomPhotoMissing();
}

let currentCalibrationSide = 'merged'; // 'merged' (the Pan view) | 'bottom'

/** @param {string} side */
function setCalibrationSide(side) {
  closePopovers();
  if (!currentHandpanData || side === currentCalibrationSide) return;
  selectTonefield(null);
  const photoChanges = (side === 'bottom') !== (currentCalibrationSide === 'bottom');
  currentCalibrationSide = side;
  updateSideUI();
  if (photoChanges) {
    const imgUrl = photoSide() === 'top' || !currentHandpanData.bottom_image_url
      ? currentHandpanData.top_image_url
      : currentHandpanData.bottom_image_url;
    loadCalibrationImage(imgUrl);
  } else {
    renderTonefields();
  }
}

function loadCalibrationImage(src) {
  if (calHandpanImage) {
    calHandpanImage.crossOrigin = 'anonymous';
    calHandpanImage.onload = function () {
      if (!this.naturalWidth || !this.naturalHeight) return;

      const container = document.getElementById('calCanvasContainer');
      if (!container) return;

      // The box takes the photo's exact shape (js/features/calibration/calibration.css)
      container.style.setProperty('--cal-aspect', String(this.naturalWidth / this.naturalHeight));
      requestAnimationFrame(() => {
        applyStudioFrame(container, this);
        renderPerimeter(); // its radius depends on the frame
      });
    };

    calHandpanImage.src = src;

    // Apply Image Rotation (separate per side; the mirrored stand-in uses the top's)
    const imgRot = photoSide() === 'bottom' && currentHandpanData.bottom_image_url
      ? (currentHandpanData.bottom_image_rotation || 0)
      : (currentHandpanData.image_rotation || 0);
    calHandpanImage.style.transform = bottomPhotoMissing()
      ? `scaleX(-1) rotate(${imgRot}deg)`
      : `rotate(${imgRot}deg)`;
    if (calImgRotInput) calImgRotInput.value = imgRot;
    if (valImgRot) valImgRot.textContent = imgRot + '°';
  }

  // Render existing dots
  renderTonefields();

  // Show Overlay
  show(calOverlay);

  // Reset selection (Show Global Props by default)
  selectTonefield(null);
}

function renderTonefields() {
  if (!calTonefieldsLayer) return;
  calTonefieldsLayer.innerHTML = '';
  currentNoteMap.forEach((tf, index) => {
    if ((tf.side || 'top') === photoSide()) createTonefieldDOM(tf, index);
  });
  renderPerimeter();
  renderStrip();
  updateSideUI(); // the Pan hint shows only with bottom notes
}

// Merged view: bottom notes as arcs around the rim, as in the Studio
// (js/features/calibration/perimeter-arc.js); drag one to move it around the edge
function renderPerimeter() {
  const focusedId = closestEl(document.activeElement, '.cal-arc-label')?.dataset.id; // kept across the redraw
  calTonefieldsLayer?.querySelector(':scope > .cal-perimeter')?.remove();
  if (currentCalibrationSide !== 'merged' || !calTonefieldsLayer) return;
  const notes = currentNoteMap.filter(tf => tf.side === 'bottom').map(tf => ({ ...tf, label: `${tf.note}${tf.octave}` }));
  const drawing = drawPerimeterNotes(calTonefieldsLayer, notes, { selectedId: selectedTonefieldId });
  if (!drawing) {
    requestAnimationFrame(renderPerimeter); // not on screen yet
    return;
  }
  drawing.addEventListener('pointerdown', onArcPointerDown);
  drawing.addEventListener('keydown', onArcKeyDown);
  if (focusedId) qs(`.cal-arc-label[data-id="${focusedId}"]`, drawing)?.focus();
}

function onArcPointerDown(e) {
  const id = Number(e.target.closest('[data-id]')?.dataset.id);
  const tf = currentNoteMap.find(t => t.id === id);
  if (!tf) return;
  e.preventDefault();
  e.stopPropagation();
  selectTonefield(id);
  const layer = calTonefieldsLayer.getBoundingClientRect();
  let moved = false;
  trackPointer(e, {
    move: (ev) => {
      const x = ((ev.clientX - layer.left) / layer.width) * 100;
      const y = ((ev.clientY - layer.top) / layer.height) * 100;
      Object.assign(tf, dragAroundPerimeter(tf, x, y));
      moved = true;
      renderPerimeter();
    },
    end: () => {
      if (moved) triggerAutoSave();
    },
  });
}

// Keyboard: arrows turn the focused puck around the rim (Shift: 1°)
function onArcKeyDown(e) {
  const id = Number(e.target.closest('.cal-arc-label')?.dataset.id);
  const tf = currentNoteMap.find(t => t.id === id);
  const turn = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!tf || !turn) return;
  e.preventDefault();
  selectTonefield(id);
  Object.assign(tf, turnAroundPerimeter(tf, turn * (e.shiftKey ? 1 : 5)));
  renderPerimeter();
  triggerAutoSave();
}

/** @param {number} index */
function createTonefieldDOM(tf, index) {
  if (!calTonefieldsLayer) return;
  const el = document.createElement('div');
  el.className = 'tonefield';
  el.id = `tf-${tf.id}`;

  updateTonefieldVisuals(el, tf);

  // Label
  const label = document.createElement('span');
  label.className = 'tf-label';
  label.textContent = `${tf.note}${tf.octave}`;
  el.appendChild(label);

  // Events
  el.addEventListener('pointerdown', (e) => onTonefieldPointerDown(e, tf.id));

  // Top notes get stretch/rotate handles; a bottom note's size is its Size slider
  if ((tf.side || 'top') === 'top') {
    addHandles(el, (e, kind) => {
      el.classList.add('dragging');
      dragHandle(e, {
        tf, kind, layer: calTonefieldsLayer,
        onChange: () => {
          updateTonefieldVisuals(el, tf);
          renderNoteProps(tf); // the sliders follow
        },
        onEnd: () => {
          el.classList.remove('dragging');
          triggerAutoSave();
        },
      });
    });
  }

  calTonefieldsLayer.appendChild(el);
}

/** @param {HTMLElement} el */
function updateTonefieldVisuals(el, tf) {
  const { width, height } = noteSize(tf);
  el.style.left = `${tf.x}%`;
  el.style.top = `${tf.y}%`;
  // As the Studio (handpanmap.js buildHandpanOverlay): width is % of the
  // frame's width, height % of its height, so both screens show the same shape
  el.style.width = `${width}%`;
  el.style.height = `${height}%`;
  el.style.transform = `translate(-50%, -50%) rotate(${tf.rotation || 0}deg)`;
}

let noteGesture = null; // { tf, el, gesture } while fingers are on a note

/** @param {PointerEvent} e */
function onTonefieldPointerDown(e, id) {
  e.stopPropagation();
  e.preventDefault();
  const tf = currentNoteMap.find(t => t.id === id);
  if (!tf || (noteGesture && noteGesture.tf !== tf)) return; // one note at a time
  if (!noteGesture) {
    selectTonefield(id);
    const el = /** @type {HTMLElement} */ (e.currentTarget);
    el.classList.add('dragging');
    noteGesture = { tf, el, gesture: startNoteGesture(tf, calTonefieldsLayer) };
  }
  const { el, gesture } = noteGesture;
  gesture.add(e);
  trackPointer(e, {
    move: (ev) => {
      gesture.move(ev);
      updateTonefieldVisuals(el, tf);
      renderNoteProps(tf);
    },
    end: (ev) => {
      gesture.remove(ev);
      if (gesture.size) return;
      el.classList.remove('dragging');
      noteGesture = null;
      triggerAutoSave();
    },
  });
}


// The panel's note settings: a docked column, or on ≤900px a sheet whose
// pitch/shape part opens from its handle (kept open or shut for the session)
let sheetOpen = false;

/** @param {boolean | undefined} open */
function setSheetOpen(open) {
  sheetOpen = open;
  calPropertiesPanel?.classList.toggle('cal-sheet-open', open);
  const handle = byId('calSheetHandle');
  handle?.setAttribute('aria-expanded', String(open));
  handle?.setAttribute('aria-label', open ? 'Show fewer note settings' : 'Show pitch, size and shape');
}

// Fill the panel from the selected note (pitch, number, shape)
function renderNoteProps(tf) {
  const name = `${tf.note}${tf.octave}`;
  byId('calNoteName').textContent = name;
  byId('calNoteMeta').textContent = noteLabel(tf);
  byId('calPitchValue').textContent = name;
  const index = pitchIndex(tf);
  byId('calPitchDown', HTMLButtonElement).disabled = index <= 0;
  byId('calPitchUp', HTMLButtonElement).disabled = index >= PITCH_RANGE - 1;
  if (calNumberSelect) calNumberSelect.value = tf.assignedNumber || '1';
  const flipTo = tf.side === 'bottom' ? 'Flip to top' : 'Flip to bottom';
  byId('calFlipNote')?.setAttribute('aria-label', flipTo);
  const flipLabel = document.querySelector('#calFlipNote .cal-flip-label');
  if (flipLabel) flipLabel.textContent = flipTo;

  // A bottom note on Pan is a puck: only its place around the rim changes here
  const isPuck = tf.side === 'bottom' && currentCalibrationSide === 'merged';
  const hint = byId('calShapeHint');
  hint.textContent = 'On the rim: drag it around the edge. Its size, shape and distance from the centre are set in the Bottom view.';
  hint.hidden = !isPuck;
  byId('calShapeFields').hidden = isPuck;

  const { width: w, height: h } = noteSize(tf);
  const ratio = h / w;
  const rot = tf.rotation || 0;
  if (calSizeInput) calSizeInput.value = w;
  if (valSize) valSize.textContent = Math.round(w);
  if (calShapeInput) calShapeInput.value = Math.log2(ratio); // log scale: 1 in the middle
  if (valShape) valShape.textContent = ratio.toFixed(2);
  if (calRotInput) calRotInput.value = rot;
  if (valRot) valRot.textContent = `${Math.round(rot)}°`;
}

// The note strip (js/features/calibration/calibration-strip.js)
const viewNotes = () => stripNotes(currentNoteMap, currentCalibrationSide);

function renderStrip() {
  drawStrip({ strip: byId('calNoteStrip'), count: byId('calRecordedCount') }, viewNotes(),
    { view: currentCalibrationSide, selectedId: selectedTonefieldId });
}

function selectNextNote() {
  const id = nextNoteId(viewNotes(), selectedTonefieldId);
  if (id != null) selectTonefield(id);
}

const soundContext = (tf) => ({ handpan: currentHandpanData, tf, beforeSave: flushAutoSave, onSaved: renderStrip });

function selectTonefield(id) {
  selectedTonefieldId = id;
  document.querySelectorAll('.tonefield').forEach(el => el.classList.remove('selected'));
  calTonefieldsLayer?.querySelectorAll('.cal-perimeter [data-id]').forEach(el => {
    el.classList.toggle('selected', Number(el.dataset.id) === id);
  });
  markStripSelection(byId('calNoteStrip'), id);

  const tf = id ? currentNoteMap.find(t => t.id === id) : null;
  // Phones: no sheet without a note
  calPropertiesPanel?.classList.toggle('cal-has-note', !!tf);
  setSheetOpen(sheetOpen);
  showTonefieldSound(tf ? soundContext(tf) : null); // a new note cancels any take
  if (tf) {
    show(calNoteProps);
    hide(calGlobalProps);
    byId(`tf-${id}`)?.classList.add('selected');
    renderNoteProps(tf);
  } else {
    hide(calNoteProps);
    show(calGlobalProps);
    byId('calPanelName').textContent = currentHandpanData?.name || '';
    const imgRot = currentHandpanData?.image_rotation || 0;
    if (calImgRotInput) calImgRotInput.value = imgRot;
    if (valImgRot) valImgRot.textContent = imgRot + '°';
  }
}

// Pitches C2–B5, the range the old note/octave selects offered
const LOWEST_OCTAVE = 2;
const PITCH_RANGE = 4 * CAL_PITCHES.length;
const pitchIndex = (tf) => (Number(tf.octave) - LOWEST_OCTAVE) * CAL_PITCHES.length + CAL_PITCHES.indexOf(tf.note);
const pitchAt = (/** @type {number} */ index) => ({ note: CAL_PITCHES[index % CAL_PITCHES.length], octave: LOWEST_OCTAVE + Math.floor(index / CAL_PITCHES.length) });
const DING_INDEX = pitchIndex({ note: 'D', octave: 3 });

/** @param {number} semitones */
function stepPitch(semitones) {
  const tf = currentNoteMap.find(t => t.id === selectedTonefieldId);
  if (!tf) return;
  const index = Math.max(0, Math.min(PITCH_RANGE - 1, pitchIndex(tf) + semitones));
  Object.assign(tf, pitchAt(index));
  updateTonefieldLabel(tf.id, tf);
  renderNoteProps(tf);
  showTonefieldSound(soundContext(tf)); // its status names the pitch
  triggerAutoSave();
}

// After a slider: redraw the note and the panel's numbers, then save
function updateSelectedShape(tf) {
  const el = byId(`tf-${tf.id}`);
  if (el) updateTonefieldVisuals(el, tf);
  renderNoteProps(tf);
  triggerAutoSave();
}

/**
 * @param {string} prop
 * @param {number} value
 */
function updateSelectedTf(prop, value) {
  if (!selectedTonefieldId) return;
  const tf = currentNoteMap.find(t => t.id === selectedTonefieldId);
  if (!tf) return;

  tf[prop] = value;
  if (prop === 'assignedNumber') {
    byId('calNoteMeta').textContent = noteLabel(tf);
    renderStrip();
  }

  // Re-calc dimensions if size/shape changed
  if (prop === 'width' || prop === 'height' || prop === 'rotation') {
    const el = byId(`tf-${selectedTonefieldId}`);
    if (el) updateTonefieldVisuals(el, tf);
  }

  triggerAutoSave();
}

// Header popovers: the Add menu and the ⋯ menu, as [button, popover] pairs
let popovers = [];

/** @param {boolean} open */
function setPopoverOpen(button, popover, open) {
  if (!popover) return;
  popover.hidden = !open;
  button?.setAttribute('aria-expanded', String(!!open));
  if (open) popover.querySelector('button:not([hidden]), input')?.focus();
}

function closePopovers() {
  popovers.forEach(([button, popover]) => setPopoverOpen(button, popover, false));
}

/** @param {HTMLElement} button */
function togglePopover(button, popover) {
  const open = popover.hidden;
  closePopovers();
  setPopoverOpen(button, popover, open);
}

// A new note's pitch (two semitones above the highest on its side of this pan)
// and number (the next free one)
function nextNoteDefaults(side) {
  if (currentNoteMap.length === 0) return { ...pitchAt(DING_INDEX), assignedNumber: 'Ding' };
  const sideNotes = currentNoteMap.filter(t => (t.side || 'top') === side);
  const pitches = (sideNotes.length ? sideNotes : currentNoteMap).map(pitchIndex).filter(i => i >= 0 && i < PITCH_RANGE);
  const highest = pitches.length ? Math.max(...pitches) : DING_INDEX;
  const numbers = currentNoteMap.map(t => parseInt(t.assignedNumber)).filter(n => !isNaN(n));
  return { ...pitchAt(Math.min(PITCH_RANGE - 1, highest + 2)), assignedNumber: String(Math.max(0, ...numbers) + 1) };
}

// Move the selected note to the other side of the pan (e.g. bottom notes first
// placed as top ones): same angle seen from above, same pitch, number and sound
/** @param {string} side */
function setNoteSide(side) {
  const tf = currentNoteMap.find(t => t.id === selectedTonefieldId);
  if (!tf || (tf.side || 'top') === side) return;
  const place = moveToOtherSide(tf)
    ?? (side === 'bottom' ? freeRimPoint(currentNoteMap.filter(t => t.side === 'bottom')) : { x: 50, y: 50 });
  Object.assign(tf, place, { side });
  if (currentCalibrationSide === 'bottom') setCalibrationSide('merged'); // the Bottom view has no top notes
  // With a bottom photo, show it, so the note can be dragged onto its tonefield
  else if (side === 'bottom' && currentHandpanData.bottom_image_url) setCalibrationSide('bottom');
  else renderTonefields();
  selectTonefield(tf.id);
  triggerAutoSave();
}

// A bottom note added from Pan goes on the rim, clear of the other bottom notes;
// anything else starts in the middle of the photo shown
/** @param {string} side */
function addNote(side) {
  closePopovers();
  const place = side === 'bottom' && currentCalibrationSide === 'merged'
    ? freeRimPoint(currentNoteMap.filter(t => t.side === 'bottom'))
    : { x: 50, y: 50 };
  const tf = { id: Date.now(), ...place, width: 12, height: 12, rotation: 0, ...nextNoteDefaults(side), side };
  currentNoteMap.push(tf);
  renderTonefields();
  selectTonefield(tf.id);
  triggerAutoSave();
}

let isInitialized = false;

export function initCalibration() {
  if (isInitialized) return;

  calOverlay = document.getElementById('calibrationOverlay');
  if (!calOverlay) return; // Guard if DOM not ready

  isInitialized = true;
  // The pan's room changes with the window and the panel: refit the frame and the rim
  new ResizeObserver(() => {
    if (calOverlay.hidden) return;
    applyStudioFrame(document.getElementById('calCanvasContainer'), calHandpanImage);
    renderPerimeter();
  }).observe(byId('calStage'));

  calHandpanName = document.getElementById('calHandpanName');
  calHandpanImage = document.getElementById('calHandpanImage');
  calTonefieldsLayer = document.getElementById('calTonefieldsLayer');
  calPropertiesPanel = document.getElementById('calPropertiesPanel');
  calNumberSelect = document.getElementById('calNumberSelect');
  calSaveStatus = document.getElementById('calSaveStatus');
  calImgRotInput = document.getElementById('calImgRotInput');
  valImgRot = document.getElementById('valImgRot');
  calNoteProps = document.getElementById('calNoteProps');
  calGlobalProps = document.getElementById('calGlobalProps');
  calSizeInput = document.getElementById('calSizeInput');
  valSize = document.getElementById('valSize');
  calShapeInput = byId('calShapeInput', HTMLInputElement);
  // log2 of height ÷ width, so 1:1 sits in the middle (the limits handles and pinch keep)
  calShapeInput.min = String(Math.log2(RATIO_LIMITS[0]));
  calShapeInput.max = String(Math.log2(RATIO_LIMITS[1]));
  valShape = document.getElementById('valShape');
  calRotInput = document.getElementById('calRotInput');
  valRot = document.getElementById('valRot');
  addTonefieldBtn = document.getElementById('headerAddTonefieldBtn');
  const addMenu = document.getElementById('calAddMenu');
  const moreBtn = document.getElementById('calMoreBtn');
  const moreMenu = document.getElementById('calMoreMenu');
  popovers = [[addTonefieldBtn, addMenu], [moreBtn, moreMenu]];
  autoDetectBtn = document.getElementById('autoDetectBtn');
  deleteTonefieldBtn = document.getElementById('deleteTonefieldBtn');
  calDoneBtn = document.getElementById('calDoneBtn');
  document.getElementById('calSoundRow')?.addEventListener('click', onSoundAction);
  document.getElementById('calViewSwitch')?.addEventListener('click', (e) => {
    const side = closestEl(targetEl(e), '[data-cal-side]')?.dataset.calSide;
    if (side) setCalibrationSide(side);
  });

  byId('calPitchDown')?.addEventListener('click', () => stepPitch(-1));
  byId('calPitchUp')?.addEventListener('click', () => stepPitch(1));
  byId('calSheetHandle')?.addEventListener('click', () => setSheetOpen(!sheetOpen));
  byId('calNoteClose')?.addEventListener('click', () => selectTonefield(null));
  byId('calNextNote')?.addEventListener('click', selectNextNote);
  byId('calFlipNote')?.addEventListener('click', () => {
    const tf = currentNoteMap.find(t => t.id === selectedTonefieldId);
    if (tf) setNoteSide(tf.side === 'bottom' ? 'top' : 'bottom');
  });
  byId('calNoteStrip')?.addEventListener('click', (e) => {
    const chip = closestEl(targetEl(e), '.cal-chip');
    if (chip) selectTonefield(Number(chip.dataset.id));
  });

  // On phones the sheet opens on pointerdown and moves the pan, so a tap's
  // click can land on empty stage or a chip: drop it. Capture phase, since
  // note pointerdowns stop propagation; keydown clears it for keyboard clicks.
  const onNote = (target) => target.closest('.tonefield, .cal-perimeter [data-id]');
  let pressOnNote = false;
  calOverlay?.addEventListener('pointerdown', (e) => { pressOnNote = !!onNote(e.target); }, true);
  calOverlay?.addEventListener('keydown', () => { pressOnNote = false; }, true);
  calOverlay?.addEventListener('click', (e) => {
    if (pressOnNote && !onNote(e.target)) e.stopPropagation();
    pressOnNote = false;
  }, true);

  // Click away to deselect
  document.getElementById('calStage')?.addEventListener('click', (e) => {
    if (!onNote(e.target)) selectTonefield(null);
  });

  // Pan asks top or bottom; the Bottom view only has bottom notes
  addTonefieldBtn?.addEventListener('click', () => {
    if (currentCalibrationSide === 'bottom') addNote('bottom');
    else togglePopover(addTonefieldBtn, addMenu);
  });
  moreBtn?.addEventListener('click', () => togglePopover(moreBtn, moreMenu));
  addMenu?.addEventListener('click', (e) => {
    const side = closestEl(targetEl(e), '[data-cal-add]')?.dataset.calAdd;
    if (side) addNote(side);
  });
  calOverlay.addEventListener('keydown', (e) => {
    const open = popovers.find(([, popover]) => !popover.hidden);
    if (e.key !== 'Escape' || !open) return;
    closePopovers();
    open[0]?.focus();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!targetEl(e).closest('.cal-popover-anchor')) closePopovers();
  });

  deleteTonefieldBtn?.addEventListener('click', async () => {
    const tf = currentNoteMap.find(t => t.id === selectedTonefieldId);
    if (!tf) return;
    const sound = tf.audio_url ? ' Your recording of it goes too.' : '';
    const ok = await confirmCustom(`Delete ${noteLabel(tf)}, ${tf.note}${tf.octave}?${sound}`, 'Delete note', 'Delete', 'Cancel');
    if (!ok || tf.id !== selectedTonefieldId) return;
    currentNoteMap = currentNoteMap.filter(t => t.id !== selectedTonefieldId);
    renderTonefields();
    selectTonefield(null);
    triggerAutoSave();
  });

  calNumberSelect?.addEventListener('change', () => updateSelectedTf('assignedNumber', calNumberSelect.value));

  // Size keeps the note's shape; Shape (log scale) keeps its width
  calSizeInput?.addEventListener('input', () => {
    const tf = currentNoteMap.find(t => t.id === selectedTonefieldId);
    if (!tf) return;
    const { width, height } = noteSize(tf);
    tf.width = clampSize(parseFloat(calSizeInput.value));
    tf.height = clampSize(tf.width * (height / width));
    updateSelectedShape(tf);
  });

  calShapeInput?.addEventListener('input', (e) => {
    const tf = currentNoteMap.find(t => t.id === selectedTonefieldId);
    if (!tf) return;
    tf.width = noteSize(tf).width;
    tf.height = clampSize(tf.width * 2 ** parseFloat(targetEl(e, HTMLInputElement).value));
    updateSelectedShape(tf);
  });

  calRotInput?.addEventListener('input', () => {
    const rot = parseInt(calRotInput.value);
    if (valRot) valRot.textContent = rot + '°';
    updateSelectedTf('rotation', rot);
  });

  calImgRotInput?.addEventListener('input', () => {
    const rot = parseInt(calImgRotInput.value);
    if (valImgRot) valImgRot.textContent = rot + '°';

    if (calHandpanImage) calHandpanImage.style.transform = `rotate(${rot}deg)`;

    if (currentHandpanData) {
      if (photoSide() === 'bottom') {
        currentHandpanData.bottom_image_rotation = rot;
      } else {
        currentHandpanData.image_rotation = rot;
      }
      triggerAutoSave(true); // Save Handpan record
    }
  });

  calDoneBtn?.addEventListener('click', async () => {
    stopTonefieldSound();
    await flushAutoSave(); // a reload right after mustn't lose the last change
    hide(calOverlay);

    if (onCalibrationDone) {
      onCalibrationDone(); // Custom exit (e.g. return to My Scales)
    } else {
      // Default: Reload handpans list or select this one
      await alert("Setup Complete! Your custom handpan is ready.");
      location.reload();
    }
  });

  // Magic Auto-Detect
  document.getElementById('autoDetectBtn')?.addEventListener('click', () => {
    closePopovers();
    autoDetectTonefields();
  });
}

/**
 * The "Magic" Algorithm: 
 * Uses Computer Vision (CCL) to find note blobs in the image.
 */
async function autoDetectTonefields() {
  if (!calHandpanImage || !calHandpanImage.src) return;

  setSaveStatus('Detecting notes…', 'saving');

  try {
    // 1. Get Image Blob from Canvas
    const canvas = document.createElement('canvas');
    const ctx = context2d(canvas);
    canvas.width = calHandpanImage.naturalWidth;
    canvas.height = calHandpanImage.naturalHeight;
    ctx.drawImage(calHandpanImage, 0, 0);

    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));

    // 2. Invoke Backend AI Detect Function
    const { data, error: fnError } = await supabase.functions.invoke('detect-tonefields', {
      body: blob,
    });

    if (fnError) {
      if (fnError.message?.includes('GOOGLE_AI_API_KEY')) {
        throw new Error("AI Setup Required: Please set your GOOGLE_AI_API_KEY in Supabase secrets.");
      }
      throw new Error(await edgeFunctionError(fnError, 'Server AI failed'));
    }

    if (!data || !data.tonefields || data.tonefields.length === 0) {
      throw new Error("AI could not identify any tonefields in this image.");
    }

    const tfs = data.tonefields;

    // 3. Convert to internal format and sort
    const newNoteMap = [];

    // Separate Ding
    const ding = tfs.find(t => t.note?.toLowerCase() === 'ding') || tfs[0];
    const others = tfs.filter(t => t !== ding);

    // Add Ding
    const dId = Date.now();
    newNoteMap.push({
      id: dId,
      x: ding.x,
      y: ding.y,
      width: (ding.r * 2) || 12,
      height: (ding.r * 2) || 12,
      rotation: 0,
      note: 'D',
      octave: 3,
      assignedNumber: 'Ding',
      side: photoSide()
    });

    // Add Others
    others.forEach((n, /** @type {number} */ i) => {
      newNoteMap.push({
        id: Date.now() + i + 1,
        x: n.x,
        y: n.y,
        width: (n.r * 2) || 10,
        height: (n.r * 2) || 10,
        rotation: 0,
        note: n.note !== 'Ding' ? n.note : 'C',
        octave: n.octave || pitchAt(Math.min(PITCH_RANGE - 1, DING_INDEX + (i + 1) * 2)).octave,
        assignedNumber: String(i + 1),
        side: photoSide()
      });
    });

    // 4. Update UI: replaces this side's notes only
    currentNoteMap = [...currentNoteMap.filter(t => (t.side || 'top') !== photoSide()), ...newNoteMap];
    renderTonefields();
    selectTonefield(null);
    triggerAutoSave();


  } catch (err) {
    console.error("AI Detection error:", err);
    setSaveStatus('Auto-detect failed', 'error');
    alert(err.message);
  }
}


function updateTonefieldLabel(id, tf) {
  if (tf.side === 'bottom' && currentCalibrationSide === 'merged') renderPerimeter();
  renderStrip();
  const el = document.getElementById(`tf-${id}`);
  if (!el) return;
  const label = el.querySelector('.tf-label');
  if (label) label.textContent = `${tf.note}${tf.octave}`;
}

// The quiet line under the handpan's name: '' | 'saving' | 'error'
function setSaveStatus(text, state = '') {
  if (!calSaveStatus) return;
  calSaveStatus.textContent = text;
  calSaveStatus.className = `cal-status${state ? ` ${state}` : ''}`;
}

let rotationUnsaved = false; // a photo rotation change not saved yet: any later save takes it

const photoRotations = () => ({
  image_rotation: currentHandpanData.image_rotation || 0,
  bottom_image_rotation: currentHandpanData.bottom_image_rotation || 0,
});

// One save: the photo rotations if changed, then the note map. Resolves with an error or null.
async function saveOnce() {
  try {
    if (rotationUnsaved) {
      const rotations = photoRotations();
      const { error } = await supabase.from('user_handpans').update(rotations).eq('id', currentHandpanId);
      if (error) throw error;
      const now = photoRotations();
      if (now.image_rotation === rotations.image_rotation && now.bottom_image_rotation === rotations.bottom_image_rotation) rotationUnsaved = false;
    }
    // Keeps sounds recorded elsewhere since this opened
    const saved = await updateNoteMap(currentHandpanId, (savedMap) => withSavedSounds(currentNoteMap, savedMap));
    currentNoteMap.forEach(tf => {
      const audio = tf.id != null && saved.find(s => s.id === tf.id)?.audio_url;
      if (audio) tf.audio_url = audio; else delete tf.audio_url;
    });
    renderStrip(); // mic icons: a sound may have been saved elsewhere
    return null;
  } catch (err) {
    return err;
  }
}

const SAVE_RETRY_MS = [1000, 3000]; // waits before each retry of a failed save

let saveGeneration = 0; // the latest edit's save; older ones step aside

// Retries a failed save; stops as soon as a newer edit's save takes over
/** @param {number} generation */
async function saveWithRetries(generation) {
  const superseded = () => generation !== saveGeneration;
  for (let attempt = 0; ; attempt++) {
    const error = await saveOnce();
    if (superseded()) return;
    if (!error) {
      setSaveStatus('All changes saved');
      return;
    }
    console.error(error);
    if (attempt >= SAVE_RETRY_MS.length) {
      setSaveStatus('Error saving', 'error');
      return;
    }
    setSaveStatus('Retrying...', 'saving');
    await new Promise(resolve => setTimeout(resolve, SAVE_RETRY_MS[attempt]));
    if (superseded()) return;
  }
}

function triggerAutoSave(rotationChanged = false) {
  if (!currentHandpanId) return;
  const generation = ++saveGeneration;
  setSaveStatus('Saving...', 'saving');
  if (saveTimeout) clearTimeout(saveTimeout);
  if (rotationChanged) rotationUnsaved = true;
  const run = () => saveWithRetries(generation);
  pendingSave = run;
  saveTimeout = setTimeout(() => {
    saveTimeout = null;
    pendingSave = null;
    saveInFlight = run();
  }, 1000); // 1 sec debounce
}

// Save now instead of after the debounce, and wait for any save in flight
async function flushAutoSave() {
  if (saveTimeout) {
    clearTimeout(saveTimeout);
    saveTimeout = null;
    const run = pendingSave;
    pendingSave = null;
    saveInFlight = run();
  }
  await saveInFlight;
}


