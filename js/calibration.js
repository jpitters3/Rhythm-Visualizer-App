/* Handpan Calibration Logic */
import { supabase } from './supabase-client.js';
import { alert } from './alert.js';
import { applyStudioFrame } from './studio-frame.js';
import { edgeFunctionError, escapeHtml } from './utils.js';
import { updateNoteMap, withSavedSounds } from './note-map.js';
import { showTonefieldSound, stopTonefieldSound, onSoundAction } from './calibration-sound.js';
import { drawPerimeterNotes, dragAroundPerimeter, freeRimPoint } from './perimeter-arc.js';
import { show, hide } from './dom.js';

const CAL_PITCHES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

let currentHandpanId = null;
let currentHandpanData = null; // Store full record to access image_rotation
let currentNoteMap = []; // Array of objects { id, x, y, r, note, octave, width, height, rotation }
let selectedTonefieldId = null;
let lastAssignedPitchIndex = 2; // Default starting at D (Index 2)
let lastAssignedOctave = 3;     // Default starting at 3

let saveTimeout = null;
let pendingSave = null;
let saveInFlight = Promise.resolve();
let onCalibrationDone = null; // Callback for when "Done" is clicked

// DOM Elements
let calOverlay = null;
let calHandpanName = null;
let calHandpanImage = null;
let calTonefieldsLayer = null;
let calPropertiesPanel = null;
let calNumberSelect = null;
let calSaveStatus = null;
let calImgRotInput = null;
let valImgRot = null;
let calNoteProps = null;
let calGlobalProps = null;
let calSizeInput = null;
let valSize = null;
let calShapeInput = null;
let valShape = null;
let calRotInput = null;
let valRot = null;
let addTonefieldBtn = null;
let autoDetectBtn = null;
let deleteTonefieldBtn = null;
let calDoneBtn = null;

// Note numbers: Ding, 1..20
function initCalDropdowns() {
  if (!calNumberSelect || calNumberSelect.options.length) return;
  const opts = ['Ding'];
  for (let i = 1; i <= 20; i++) opts.push(String(i));
  calNumberSelect.innerHTML = opts.map(n => `<option value="${n}">${n}</option>`).join('');
}

// === ENTRY POINT ===
export async function enterCalibrationMode(handpanData, onDone = null) {
  if (!handpanData) return;
  initCalDropdowns();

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
  document.querySelectorAll('#calViewSwitch [data-cal-side]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.calSide === currentCalibrationSide));
  });
  const container = document.getElementById('calCanvasContainer');
  const stage = document.getElementById('calStage');
  if (!container || !stage) return;
  container.classList.toggle('cal-mirrored', bottomPhotoMissing());
  let hint = stage.querySelector('.cal-side-hint');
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

      // The box takes the photo's exact shape (css/calibration.css)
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
// (js/perimeter-arc.js); drag one to move it around the edge
function renderPerimeter() {
  calTonefieldsLayer?.querySelector(':scope > .cal-perimeter')?.remove();
  if (currentCalibrationSide !== 'merged' || !calTonefieldsLayer) return;
  const notes = currentNoteMap.filter(tf => tf.side === 'bottom').map(tf => ({ ...tf, label: `${tf.note}${tf.octave}` }));
  const drawing = drawPerimeterNotes(calTonefieldsLayer, notes, { selectedId: selectedTonefieldId });
  if (!drawing) {
    requestAnimationFrame(renderPerimeter); // not on screen yet
    return;
  }
  drawing.addEventListener('pointerdown', onArcPointerDown);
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
  const onMove = (ev) => {
    const x = ((ev.clientX - layer.left) / layer.width) * 100;
    const y = ((ev.clientY - layer.top) / layer.height) * 100;
    Object.assign(tf, dragAroundPerimeter(tf, x, y));
    moved = true;
    renderPerimeter();
  };
  const onUp = () => {
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    if (moved) triggerAutoSave();
  };
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
}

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

  // Top notes get stretch/rotate handles (shown when selected); a bottom note's size is its Size slider
  if ((tf.side || 'top') === 'top') {
    for (const kind of ['across', 'down', 'rotate']) {
      const handle = document.createElement('span');
      handle.className = `tf-handle tf-handle-${kind}`;
      handle.dataset.handle = kind;
      handle.setAttribute('aria-hidden', 'true'); // the panel's sliders are the keyboard path
      handle.addEventListener('pointerdown', (e) => onHandlePointerDown(e, tf, kind, el));
      el.appendChild(handle);
    }
  }

  calTonefieldsLayer.appendChild(el);
}

const SIZE_LIMITS = [5, 50]; // % of the photo, as pinch
const clampSize = (v) => Math.round(Math.max(SIZE_LIMITS[0], Math.min(SIZE_LIMITS[1], v)) * 10) / 10;

// A handle drag, measured in the note's own (rotated) frame so stretching
// works at any rotation. Width is % of the layer's width, height of its height.
function onHandlePointerDown(e, tf, kind, el) {
  e.stopPropagation();
  e.preventDefault();
  const handle = e.currentTarget;
  handle.setPointerCapture(e.pointerId);
  const layer = calTonefieldsLayer.getBoundingClientRect();
  const cx = layer.left + (tf.x / 100) * layer.width;
  const cy = layer.top + (tf.y / 100) * layer.height;
  const a = ((tf.rotation || 0) * Math.PI) / 180;
  // The pointer in the note's frame: x along its width, y along its height
  const local = (ev) => {
    const dx = ev.clientX - cx;
    const dy = ev.clientY - cy;
    return { x: dx * Math.cos(a) + dy * Math.sin(a), y: -dx * Math.sin(a) + dy * Math.cos(a) };
  };
  // Relative to the grab point: handles sit just outside the edge, and grabbing mustn't jump
  const start = { ...local(e), width: tf.width, height: tf.height };
  el.classList.add('dragging');

  const onMove = (ev) => {
    const p = local(ev);
    if (kind === 'across') {
      tf.width = clampSize(start.width + ((2 * (p.x - start.x)) / layer.width) * 100);
    } else if (kind === 'down') {
      tf.height = clampSize(start.height + ((2 * (p.y - start.y)) / layer.height) * 100);
    } else {
      const dx = ev.clientX - cx;
      const dy = ev.clientY - cy;
      const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360; // 0 = handle straight up
      const snap = Math.round(deg / 15) * 15; // within 3° of a multiple of 15°, snap to it
      tf.rotation = (Math.abs(deg - snap) <= 3 ? snap : Math.round(deg)) % 360;
    }
    updateTonefieldVisuals(el, tf);
    renderNoteProps(tf); // the sliders follow
  };
  const onUp = () => {
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onUp);
    handle.removeEventListener('pointercancel', onUp);
    el.classList.remove('dragging');
    triggerAutoSave();
  };
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onUp);
  handle.addEventListener('pointercancel', onUp);
}

function updateTonefieldVisuals(el, tf) {
  el.style.left = `${tf.x}%`;
  el.style.top = `${tf.y}%`;

  let w = tf.width || (tf.r * 2) || 12;
  let h = tf.height || (tf.r * 2) || 12;
  let rot = tf.rotation || 0;

  // Same as the Studio (handpanmap.js buildHandpanOverlay): width is % of the
  // photo's width, height % of its height, so both screens show the same shape.
  el.style.width = `${w}%`;
  el.style.height = `${h}%`;
  el.style.transform = `translate(-50%, -50%) rotate(${rot}deg)`;
}

// === INTERACTION ===

let activePointers = new Map();
let initialPinchDist = 0;
let initialPinchAngle = 0;
let initialTfState = null;

function onTonefieldPointerDown(e, id) {
  e.stopPropagation();
  e.preventDefault();

  const el = e.currentTarget;
  el.setPointerCapture(e.pointerId);

  selectTonefield(id);
  activePointers.set(e.pointerId, e);

  const tf = currentNoteMap.find(t => t.id === id);
  if (!tf) return;

  // Positions are % of the tonefield layer (the Studio's frame), not the photo
  const rect = calTonefieldsLayer.getBoundingClientRect();

  // Initial State for Dragging
  const startX = e.clientX;
  const startY = e.clientY;
  const startLeft = tf.x;
  const startTop = tf.y;

  if (activePointers.size === 2) {
    const pts = Array.from(activePointers.values());
    initialPinchDist = Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY);
    initialPinchAngle = Math.atan2(pts[1].clientY - pts[0].clientY, pts[1].clientX - pts[0].clientX);
    initialTfState = { width: tf.width, height: tf.height, rotation: tf.rotation };
  }

  el.classList.add('dragging');

  function onMove(ev) {
    if (!activePointers.has(ev.pointerId)) return;
    activePointers.set(ev.pointerId, ev);

    if (activePointers.size === 1) {
      // DRAG LOGIC
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const w = rect.width || 1;
      const h = rect.height || 1;

      tf.x = Math.max(0, Math.min(100, startLeft + (dx / w) * 100));
      tf.y = Math.max(0, Math.min(100, startTop + (dy / h) * 100));

      updateTonefieldVisuals(el, tf);
    }
    else if (activePointers.size === 2 && initialTfState) {
      // PINCH & ROTATE LOGIC
      const pts = Array.from(activePointers.values());
      const currentDist = Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY);
      const currentAngle = Math.atan2(pts[1].clientY - pts[0].clientY, pts[1].clientX - pts[0].clientX);

      const distRatio = currentDist / (initialPinchDist || 1);
      const angleDiff = (currentAngle - initialPinchAngle) * (180 / Math.PI);

      tf.width = Math.max(5, Math.min(50, initialTfState.width * distRatio));
      tf.height = Math.max(5, Math.min(50, initialTfState.height * distRatio));
      tf.rotation = (initialTfState.rotation + angleDiff) % 360;

      updateTonefieldVisuals(el, tf);
    }
  }

  function onUp(ev) {
    activePointers.delete(ev.pointerId);
    if (activePointers.size < 2) {
      initialTfState = null;
    }
    if (activePointers.size === 0) {
      el.releasePointerCapture(ev.pointerId);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.classList.remove('dragging');
      triggerAutoSave();
    }
  }

  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
}

const byId = (id) => document.getElementById(id);

// The panel's note settings: a docked column, or on ≤900px a sheet whose
// pitch/shape part opens from its handle (kept open or shut for the session)
let sheetOpen = false;

function setSheetOpen(open) {
  sheetOpen = open;
  calPropertiesPanel?.classList.toggle('cal-sheet-open', open);
  const handle = byId('calSheetHandle');
  handle?.setAttribute('aria-expanded', String(open));
  handle?.setAttribute('aria-label', open ? 'Show fewer note settings' : 'Show pitch, size and shape');
}

const noteLabel = (tf) => {
  const side = tf.side === 'bottom' ? 'bottom' : 'top';
  if (tf.assignedNumber === 'Ding') return `Ding · ${side}`;
  return /^\d+$/.test(tf.assignedNumber || '') ? `Note ${tf.assignedNumber} · ${side}` : `${tf.assignedNumber || 'Note'} · ${side}`;
};

// Fill the panel from the selected note (pitch, number, shape)
function renderNoteProps(tf) {
  const name = `${tf.note}${tf.octave}`;
  byId('calNoteName').textContent = name;
  byId('calNoteMeta').textContent = noteLabel(tf);
  byId('calPitchValue').textContent = name;
  const index = pitchIndex(tf);
  byId('calPitchDown').disabled = index <= 0;
  byId('calPitchUp').disabled = index >= PITCH_RANGE - 1;
  if (calNumberSelect) calNumberSelect.value = tf.assignedNumber || '1';

  // A bottom note on Pan is a puck: only its place around the rim changes here
  const isPuck = tf.side === 'bottom' && currentCalibrationSide === 'merged';
  const hint = byId('calShapeHint');
  hint.textContent = 'On the rim: drag it around the edge. Its size, shape and distance from the centre are set in the Bottom view.';
  hint.hidden = !isPuck;
  byId('calShapeFields').hidden = isPuck;

  const r = tf.r || 6;
  const w = tf.width || (r * 2);
  const h = tf.height || (r * 2);
  const ratio = w > 0 ? (h / w) : 1;
  const rot = tf.rotation || 0;
  if (calSizeInput) calSizeInput.value = w;
  if (valSize) valSize.textContent = Math.round(w);
  if (calShapeInput) calShapeInput.value = ratio;
  if (valShape) valShape.textContent = ratio.toFixed(2);
  if (calRotInput) calRotInput.value = rot;
  if (valRot) valRot.textContent = `${Math.round(rot)}°`;
}

// The note strip: the notes in this view, top then bottom, Ding first then by number
const MIC_ICON = '<svg class="cal-chip-mic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';

function stripNotes() {
  const rank = (tf) => (tf.assignedNumber === 'Ding' ? -1 : parseInt(tf.assignedNumber) || Infinity);
  const sideNotes = (side) => currentNoteMap
    .filter(tf => (tf.side || 'top') === side)
    .sort((a, b) => rank(a) - rank(b));
  return currentCalibrationSide === 'bottom' ? sideNotes('bottom') : [...sideNotes('top'), ...sideNotes('bottom')];
}

function renderStrip() {
  const strip = byId('calNoteStrip');
  if (!strip) return;
  const notes = stripNotes();
  strip.innerHTML = notes.map((tf, i) => {
    const divider = currentCalibrationSide === 'merged' && tf.side === 'bottom' && notes[i - 1]?.side !== 'bottom'
      ? '<span class="cal-strip-divider cal-wide-only">Bottom</span>' : '';
    const pitch = `${tf.note}${tf.octave}`;
    const label = `${noteLabel(tf)}, ${pitch}${tf.audio_url ? ', your own recording' : ''}`;
    return `${divider}<button type="button" class="cal-chip" data-id="${tf.id}" aria-pressed="${tf.id === selectedTonefieldId}" aria-label="${escapeHtml(label)}">`
      + `<span class="cal-chip-number">${escapeHtml(tf.assignedNumber || '')}</span>${pitch}${tf.audio_url ? MIC_ICON : ''}</button>`;
  }).join('');
  const recorded = notes.filter(tf => tf.audio_url).length;
  byId('calRecordedCount').textContent = notes.length ? `${recorded} of ${notes.length} recorded` : '';
}

function markStripSelection() {
  byId('calNoteStrip')?.querySelectorAll('.cal-chip').forEach(chip => {
    const on = Number(chip.dataset.id) === selectedTonefieldId;
    chip.setAttribute('aria-pressed', String(on));
    if (on) chip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}

// Next in the strip, wrapping round; the first note when none is selected
function selectNextNote() {
  const notes = stripNotes();
  if (!notes.length) return;
  const at = notes.findIndex(tf => tf.id === selectedTonefieldId);
  selectTonefield(notes[(at + 1) % notes.length].id);
}

const soundContext = (tf) => ({ handpan: currentHandpanData, tf, beforeSave: flushAutoSave, onSaved: renderStrip });

function selectTonefield(id) {
  selectedTonefieldId = id;
  document.querySelectorAll('.tonefield').forEach(el => el.classList.remove('selected'));
  calTonefieldsLayer?.querySelectorAll('.cal-perimeter [data-id]').forEach(el => {
    el.classList.toggle('selected', Number(el.dataset.id) === id);
  });
  markStripSelection();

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

function stepPitch(semitones) {
  const tf = currentNoteMap.find(t => t.id === selectedTonefieldId);
  if (!tf) return;
  const index = Math.max(0, Math.min(PITCH_RANGE - 1, pitchIndex(tf) + semitones));
  tf.note = CAL_PITCHES[index % CAL_PITCHES.length];
  tf.octave = LOWEST_OCTAVE + Math.floor(index / CAL_PITCHES.length);
  lastAssignedPitchIndex = index % CAL_PITCHES.length;
  lastAssignedOctave = tf.octave;
  updateTonefieldLabel(tf.id, tf);
  renderNoteProps(tf);
  showTonefieldSound(soundContext(tf)); // its status names the pitch
  triggerAutoSave();
}

// Update Note Prop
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

function setPopoverOpen(button, popover, open) {
  if (!popover) return;
  popover.hidden = !open;
  button?.setAttribute('aria-expanded', String(!!open));
  if (open) popover.querySelector('button:not([hidden]), input')?.focus();
}

function closePopovers() {
  popovers.forEach(([button, popover]) => setPopoverOpen(button, popover, false));
}

function togglePopover(button, popover) {
  const open = popover.hidden;
  closePopovers();
  setPopoverOpen(button, popover, open);
}

// A new note's pitch (two semitones above the last one) and number (the next free one)
function nextNoteDefaults() {
  if (currentNoteMap.length === 0) {
    lastAssignedPitchIndex = CAL_PITCHES.indexOf('D');
    lastAssignedOctave = 3;
    return { note: 'D', octave: 3, assignedNumber: 'Ding' };
  }
  lastAssignedPitchIndex += 2;
  if (lastAssignedPitchIndex >= CAL_PITCHES.length) {
    lastAssignedPitchIndex -= CAL_PITCHES.length;
    lastAssignedOctave++;
  }
  const numbers = currentNoteMap.map(t => parseInt(t.assignedNumber)).filter(n => !isNaN(n));
  return {
    note: CAL_PITCHES[lastAssignedPitchIndex],
    octave: lastAssignedOctave,
    assignedNumber: String(Math.max(0, ...numbers) + 1),
  };
}

// A bottom note added from Pan goes on the rim, clear of the other bottom notes;
// anything else starts in the middle of the photo shown
function addNote(side) {
  closePopovers();
  const place = side === 'bottom' && currentCalibrationSide === 'merged'
    ? freeRimPoint(currentNoteMap.filter(t => t.side === 'bottom'))
    : { x: 50, y: 50 };
  const tf = { id: Date.now(), ...place, width: 12, height: 12, rotation: 0, ...nextNoteDefaults(), side };
  currentNoteMap.push(tf);
  renderTonefields();
  selectTonefield(tf.id);
  triggerAutoSave();
}

// === ACTIONS ===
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
  }).observe(document.getElementById('calStage'));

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
  calShapeInput = document.getElementById('calShapeInput');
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
    const side = e.target.closest('[data-cal-side]')?.dataset.calSide;
    if (side) setCalibrationSide(side);
  });

  byId('calPitchDown')?.addEventListener('click', () => stepPitch(-1));
  byId('calPitchUp')?.addEventListener('click', () => stepPitch(1));
  byId('calSheetHandle')?.addEventListener('click', () => setSheetOpen(!sheetOpen));
  byId('calNoteClose')?.addEventListener('click', () => selectTonefield(null));
  byId('calNextNote')?.addEventListener('click', selectNextNote);
  byId('calNoteStrip')?.addEventListener('click', (e) => {
    const chip = e.target.closest('.cal-chip');
    if (chip) selectTonefield(Number(chip.dataset.id));
  });

  // Click away to deselect
  document.getElementById('calStage')?.addEventListener('click', (e) => {
    if (!e.target.closest('.tonefield, .cal-perimeter [data-id]')) {
      selectTonefield(null);
    }
  });

  // Pan asks top or bottom; the Bottom view only has bottom notes
  addTonefieldBtn?.addEventListener('click', () => {
    if (currentCalibrationSide === 'bottom') addNote('bottom');
    else togglePopover(addTonefieldBtn, addMenu);
  });
  moreBtn?.addEventListener('click', () => togglePopover(moreBtn, moreMenu));
  addMenu?.addEventListener('click', (e) => {
    const side = e.target.closest('[data-cal-add]')?.dataset.calAdd;
    if (side) addNote(side);
  });
  calOverlay.addEventListener('keydown', (e) => {
    const open = popovers.find(([, popover]) => !popover.hidden);
    if (e.key !== 'Escape' || !open) return;
    closePopovers();
    open[0]?.focus();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.cal-popover-anchor')) closePopovers();
  });

  deleteTonefieldBtn?.addEventListener('click', () => {
    if (!selectedTonefieldId) return;
    currentNoteMap = currentNoteMap.filter(t => t.id !== selectedTonefieldId);
    renderTonefields();
    selectTonefield(null);
    triggerAutoSave();
  });

  calNumberSelect?.addEventListener('change', () => updateSelectedTf('assignedNumber', calNumberSelect.value));

  calSizeInput?.addEventListener('input', () => {
    const size = parseFloat(calSizeInput.value);
    if (valSize) valSize.textContent = size;

    // Update Width/Height based on current ratio
    if (!selectedTonefieldId) return;
    const tf = currentNoteMap.find(t => t.id === selectedTonefieldId);
    if (!tf) return;

    // The note's own ratio: a handle may have stretched it past the Shape slider's range
    const currentRatio = tf.width ? tf.height / tf.width : parseFloat(calShapeInput.value);
    tf.width = size;
    tf.height = size * currentRatio;

    const el = document.getElementById(`tf-${selectedTonefieldId}`);
    if (el) updateTonefieldVisuals(el, tf);
    triggerAutoSave(); // Debounced
  });

  calShapeInput?.addEventListener('input', () => {
    const ratio = parseFloat(calShapeInput.value);
    if (valShape) valShape.textContent = ratio.toFixed(2);

    if (!selectedTonefieldId) return;
    const tf = currentNoteMap.find(t => t.id === selectedTonefieldId);
    if (!tf) return;

    // Keep width, update height
    tf.height = tf.width * ratio;

    const el = document.getElementById(`tf-${selectedTonefieldId}`);
    if (el) updateTonefieldVisuals(el, tf);
    triggerAutoSave();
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
    const ctx = canvas.getContext('2d');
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
    others.forEach((n, i) => {
      newNoteMap.push({
        id: Date.now() + i + 1,
        x: n.x,
        y: n.y,
        width: (n.r * 2) || 10,
        height: (n.r * 2) || 10,
        rotation: 0,
        note: n.note !== 'Ding' ? n.note : 'C',
        octave: n.octave || (lastAssignedOctave + Math.floor((lastAssignedPitchIndex + (i + 1) * 2) / CAL_PITCHES.length)),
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

// === PERSISTENCE ===

// The quiet line under the handpan's name: '' | 'saving' | 'error'
function setSaveStatus(text, state = '') {
  if (!calSaveStatus) return;
  calSaveStatus.textContent = text;
  calSaveStatus.className = `cal-status${state ? ` ${state}` : ''}`;
}

function triggerAutoSave(saveHandpanRecord = false) {
  setSaveStatus('Saving...', 'saving');

  if (saveTimeout) clearTimeout(saveTimeout);

  const run = async () => {
    if (!currentHandpanId) return;

    let error = null;

    if (saveHandpanRecord) {
      // Save Image Rotation to main record (both sides)
      const { error: hpErr } = await supabase
        .from('user_handpans')
        .update({
          image_rotation: currentHandpanData.image_rotation || 0,
          bottom_image_rotation: currentHandpanData.bottom_image_rotation || 0,
        })
        .eq('id', currentHandpanId);
      error = hpErr;
    } else {
      // Save Tonefields, keeping sounds recorded elsewhere since this opened
      try {
        const saved = await updateNoteMap(currentHandpanId, (savedMap) => withSavedSounds(currentNoteMap, savedMap));
        currentNoteMap.forEach(tf => {
          const audio = tf.id != null && saved.find(s => s.id === tf.id)?.audio_url;
          if (audio) tf.audio_url = audio; else delete tf.audio_url;
        });
        renderStrip(); // mic icons: a sound may have been saved elsewhere
      } catch (err) {
        error = err;
      }
    }

    if (error) {
      setSaveStatus('Error saving', 'error');
      console.error(error);
    } else {
      setSaveStatus('All changes saved');
    }
  };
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


