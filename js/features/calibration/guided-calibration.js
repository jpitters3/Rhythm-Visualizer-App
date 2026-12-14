// guided-calibration.js
// Guides the user through mapping their handpan notes via mic pitch detection + tap-to-place.
// Called for new handpans immediately after the image is uploaded.
//
// Two modes, chosen at the start:
//  - 'system' (default, unchanged from before): map notes to the app's
//    shared, built-in pitch-named samples.
//  - 'record': also capture the handpan's own real sound per note, trimmed
//    and uploaded, so it plays back with its own timbre (see
//    js/engine/noteplayer.js's resolveSampleKey() for the playback side).
//
// Progress autosaves after every confirmed note, so closing partway through
// and reopening later resumes instead of restarting.

import { openMic } from '../../audio/ios-audio.js';
import { supabase } from '../../core/supabase-client.js';
import { openHandpanShareDialog, startSharingFields } from '../handpan/handpan-share.js';
import { uploadNoteAudio } from '../handpan/note-audio.js';
import { startNoteTake, TAKE_MS } from '../handpan/note-take.js';
import { applyStudioFrame } from './studio-frame.js';
import { drawPerimeterNotes } from './perimeter-arc.js';
import { show, hide, byId } from '../../core/dom.js';
import { stripNotes, stripHtml, recordedCount } from './calibration-strip.js';

// ── State ──────────────────────────────────────────────────────────────────────
let handpanData    = null;
let onComplete     = null;
let onCancel       = null;
let placedNotes    = [];   // [{ id, freq, note, octave, x, y, isDing, side, audio_url? }]
let currentDetected = null;
let isListeningForDing = true;
let currentSide    = 'top'; // 'bottom' while placing bottom notes
let watchingResize = false;
let refreshForSide = null; // redraws the current screen's side-specific text after a flip

let recordingMode = 'system'; // 'system' | 'record'
let tipsShown     = false;
let pendingClip   = null;     // trimmed WAV Blob awaiting confirm, for the note currently in flight

// Audio
/** @type {MediaStream | null} */
let micStream     = null;
/** @type {AudioContext | null} */
let audioCtx      = null;
/** @type {AnalyserNode} */
let analyser      = /** @type {any} */ (null);
/** @type {number | null} */
let rafId         = null;

// Recording (record mode only): js/features/handpan/note-take.js
let take = null;

// Detection stability
/** @type {string | null} */
let stableKey   = null;
/** @type {number | null} */
let stableStart = null;
/** @type {number | null} */
let lastSeenAt  = null; // last frame stableKey was actually read (even a frame late)
const STABLE_MS = 700;  // total ms of (mostly) the same note before confirming
const GRACE_MS  = 220;  // brief dropouts/blips shorter than this don't reset the streak —
                         // a real note's natural volume decay and harmonic wobble means a
                         // perfectly unbroken reading is unrealistic to ever require


// DOM refs
/** @type {HTMLElement} */
let overlay;
/** @type {HTMLElement} */
let imageEl;
/** @type {HTMLElement} */
let dotsLayer;
/** @type {HTMLElement} */
let statusEl;
/** @type {HTMLElement} */
let pitchEl;
/** @type {HTMLElement} */
let actionsEl;
/** @type {HTMLElement} */
let canvasContainer;
/** @type {HTMLElement} */
let closeBtn;
/** @type {HTMLElement} */
let flipBtn;

// ── Public API ─────────────────────────────────────────────────────────────────

export function startGuidedCalibration(data, onCompleteCallback, onCancelCallback) {
  handpanData   = data;
  onComplete    = onCompleteCallback;
  onCancel      = onCancelCallback;
  recordingMode = 'system';
  tipsShown     = false;
  pendingClip   = null;
  currentDetected = null;

  // Resume: seed already-placed notes from a previous session, if any.
  // Only real tonefields (a note + octave) placed by THIS flow — the fixed
  // tap/slap overlay positions (T_R/T_L/S_R/S_L) come from the separate
  // manual fine-tune screen, not here.
  placedNotes = (data.note_map || [])
    .filter(tf => tf.note && typeof tf.octave === 'number' && !['T_R', 'T_L', 'S_R', 'S_L'].includes(tf.assignedNumber))
    .map(tf => ({
      id: tf.id,
      note: tf.note,
      octave: tf.octave,
      x: tf.x,
      y: tf.y,
      isDing: tf.assignedNumber === 'Ding' || tf.assignedNumber === 'D',
      side: tf.side || 'top',
      audio_url: tf.audio_url || null,
    }));
  isListeningForDing = !placedNotes.some(n => n.isDing);
  currentSide = 'top';

  grabDOM();

  // Lock the container to the image's own aspect ratio — identical technique
  // to calibration.js's loadCalibrationImage(), so this is the same fixed
  // box (not a stretch-to-fill area) as the Save & Fine-tune screen, and
  // tap coordinates never need letterbox-offset correction.
  imageEl.onload = () => {
    if (imageEl.naturalWidth) {
      canvasContainer.style.setProperty('--cal-aspect', String(imageEl.naturalWidth / imageEl.naturalHeight));
      requestAnimationFrame(() => {
        applyStudioFrame(canvasContainer, imageEl);
        renderSideNotes(); // rim arcs depend on the frame
      });
    }
  };
  if (!watchingResize) {
    watchingResize = true;
    // The pan's room changes with the window and the panel: refit the frame and the rim
    new ResizeObserver(() => {
      if (overlay.hidden) return;
      applyStudioFrame(canvasContainer, imageEl);
      renderSideNotes();
    }).observe(byId('guidedCalStage'));
  }
  showSide('top');

  byId('guidedCalName').textContent = data.name || 'Your handpan';
  show(overlay);

  // Direct assignment (not addEventListener) so re-starting calibration
  // doesn't stack duplicate handlers on this persistent button. Progress is
  // already autosaved per note, so closing here never loses anything.
  closeBtn.onclick = () => {
    closeOverlay();
    onCancel?.();
  };
  // Any time after the Ding: the next note heard, or the one being placed, goes on the side showing
  flipBtn.onclick = () => {
    showSide(onBottom() ? 'top' : 'bottom');
    refreshForSide?.();
  };

  showModeChoice();
}

// ── DOM ────────────────────────────────────────────────────────────────────────

function grabDOM() {
  overlay         = document.getElementById('guidedCalOverlay');
  imageEl         = document.getElementById('guidedCalImage');
  dotsLayer       = document.getElementById('guidedCalDotsLayer');
  statusEl        = document.getElementById('guidedCalStatus');
  pitchEl         = document.getElementById('guidedCalPitchDisplay');
  actionsEl       = document.getElementById('guidedCalActions');
  canvasContainer = document.getElementById('guidedCalCanvasContainer');
  closeBtn        = document.getElementById('guidedCalCloseBtn');
  flipBtn         = document.getElementById('guidedCalFlipBtn');

}

// The photo and dots for one side. Bottom notes without a bottom photo use
// the merged view, as in the Studio: the top photo, with each bottom note as
// an arc on the rim where it sits underneath (js/features/calibration/perimeter-arc.js).
/** @param {string} side */
function showSide(side) {
  currentSide = side;
  const src = side === 'bottom' && handpanData.bottom_image_url ? handpanData.bottom_image_url : handpanData.top_image_url;
  if (imageEl.getAttribute('src') !== src) imageEl.src = src;
  renderSideNotes();
  updateFlipBtn();
}

// The Ding is always on top, so Flip shows once it's placed
function updateFlipBtn() {
  flipBtn.hidden = isListeningForDing;
  flipBtn.textContent = onBottom() ? 'Flip to top' : 'Flip to bottom';
}

function renderSideNotes() {
  if (!dotsLayer) return;
  dotsLayer.innerHTML = '';
  if (!onRim()) {
    placedNotes.filter(n => (n.side || 'top') === currentSide).forEach((n, i) => renderDot(n, i));
    return;
  }
  placedNotes.filter(n => (n.side || 'top') === 'top').forEach((n, i) => renderDot(n, i, { context: true }));
  const bottom = placedNotes.filter(n => n.side === 'bottom').map(n => ({ ...n, label: `${n.note}${n.octave}` }));
  if (!drawPerimeterNotes(dotsLayer, bottom)) requestAnimationFrame(renderSideNotes); // not on screen yet
}

const onBottom = () => currentSide === 'bottom';
const onRim = () => onBottom() && !handpanData.bottom_image_url; // placing bottom notes on the merged view
const sideNotes = () => placedNotes.filter(n => !n.isDing && (n.side || 'top') === currentSide);

function startBottomNotes() {
  showSide('bottom');
  isListeningForDing = false;
  goToNextPrompt();
}

function nextNoteHeading(extra = '') {
  const count = sideNotes().length;
  const noBottomPhoto = onBottom() && !handpanData.bottom_image_url;
  return onBottom()
    ? `<h2>Play a bottom note</h2>
       <p>${count === 0 ? 'Turn your handpan over and play any note on the bottom.' : `${count} bottom note${count > 1 ? 's' : ''} added — keep going!`}${extra}</p>
       ${noBottomPhoto ? '<p class="gcal-hint">No bottom photo, so here’s the top: tap the rim where this note sits underneath.</p>' : ''}`
    : `<h2>Play another note</h2>
       <p>${count === 0 ? 'Play any other note on your handpan.' : `${count} note${count > 1 ? 's' : ''} added — keep going!`}${extra}</p>`;
}

function closeOverlay() {
  stopMic();
  stopRecordingIfActive();
  hide(overlay);
  dotsLayer.innerHTML = '';
  stableKey = null;
  stableStart = null;
}

// ── Screens: mode choice + tips ──────────────────────────────────────────────────

function showModeChoice() {
  setStatus(
    `<h2>How do you want to map your notes?</h2>
     <p>Use the app's built-in sounds, or record your own handpan actually making them — you can always come back and do the other one later.</p>`
  );
  pitchEl.innerHTML = '';
  setActions(`
    <button class="gcal-btn-secondary" id="gcalModeSystemBtn">Use system notes</button>
    <button class="gcal-btn-primary" id="gcalModeRecordBtn">Record my own handpan sounds</button>
  `);
  byId('gcalModeSystemBtn', HTMLButtonElement).addEventListener('click', () => {
    recordingMode = 'system';
    showWelcome();
  });
  byId('gcalModeRecordBtn', HTMLButtonElement).addEventListener('click', () => {
    recordingMode = 'record';
    showTipCards();
  });
}

const TIP_CARDS = [
  {
    title: 'Find a quiet room',
    body: 'Background noise makes it much harder to hear your note clearly — a quiet indoor space works best.',
    icon: `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M6 18h8l12-9v30l-12-9H6z"/>
      <path d="M32 16a8 8 0 0 1 0 16" opacity="0.35"/>
      <path d="M36 30l8 8M44 30l-8 8" opacity="0.9"/>
    </svg>`,
  },
  {
    title: 'Hold your phone steady',
    body: 'Keep it about 8–10 inches (≈20–25 cm) from the tonefield you’re playing — close enough to hear it clearly, not so close it distorts.',
    icon: `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="17" y="4" width="14" height="24" rx="3"/>
      <circle cx="24" cy="40" r="6"/>
      <path d="M24 34v-4" opacity="0.6"/>
      <path d="M8 34h4M36 34h4" opacity="0.6"/>
    </svg>`,
  },
  {
    title: 'Play once, then stay silent',
    body: 'Strike the note a single time, then hold still and quiet for about 8 seconds so the full, natural decay gets captured cleanly.',
    icon: `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="24" cy="24" r="18"/>
      <path d="M24 14v10l7 4" />
    </svg>`,
  },
];

let tipIndex = 0;

function showTipCards() {
  tipIndex = 0;
  renderTipCard();
}

function renderTipCard() {
  const tip = TIP_CARDS[tipIndex];
  setStatus(`
    <div class="gcal-tip-card">
      <div class="gcal-tip-icon">${tip.icon}</div>
      <div class="gcal-tip-step">${tipIndex + 1} / ${TIP_CARDS.length}</div>
      <h2>${tip.title}</h2>
      <p>${tip.body}</p>
    </div>
  `);
  pitchEl.innerHTML = '';

  const isLast = tipIndex === TIP_CARDS.length - 1;
  setActions(`
    ${tipIndex > 0 ? '<button class="gcal-btn-secondary" id="gcalTipBackBtn">← Back</button>' : '<div></div>'}
    <button class="gcal-btn-primary" id="gcalTipNextBtn">${isLast ? "I'm ready →" : 'Next →'}</button>
  `);

  document.getElementById('gcalTipBackBtn')?.addEventListener('click', () => {
    tipIndex--;
    renderTipCard();
  });
  byId('gcalTipNextBtn', HTMLButtonElement).addEventListener('click', () => {
    if (isLast) {
      tipsShown = true;
      showWelcome();
    } else {
      tipIndex++;
      renderTipCard();
    }
  });
}

// ── Screens: main flow ────────────────────────────────────────────────────────────

function showWelcome() {
  setStatus(
    `<h2>Let's map your handpan!</h2>
     <p>We'll listen to each note you play and place it right on your instrument.<br>It only takes a minute — let's do this!</p>`
  );
  pitchEl.innerHTML = '';
  setActions(`<button class="gcal-btn-primary" id="gcalStartBtn">Let's go! →</button>`);
  byId('gcalStartBtn', HTMLButtonElement).addEventListener('click', async () => {
    const ok = await startMic();
    if (!ok) return;
    goToNextPrompt();
  });
}

// Routes to the right prompt for the current mode + resume state.
function goToNextPrompt() {
  updateFlipBtn();
  if (isListeningForDing) {
    recordingMode === 'record' ? promptDingRecord() : promptDing();
  } else {
    recordingMode === 'record' ? promptNextNoteRecord() : promptNextNote();
  }
}

function promptDing() {
  isListeningForDing = true;
  setStatus(
    `<h2>Play your Ding</h2>
     <p>This is the big center note — the deepest, richest note on your handpan.</p>`
  );
  pitchEl.innerHTML = `<span class="gcal-listening">Listening…</span>`;
  renderManualEntry();
  startDetection(onNoteDetected);
}

function promptNextNote() {
  setStatus(nextNoteHeading());
  pitchEl.innerHTML = `<span class="gcal-listening">Listening…</span>`;
  renderManualEntry(`<button class="gcal-btn-secondary" id="gcalDoneBtn">All done →</button>`);
  byId('gcalDoneBtn', HTMLButtonElement).addEventListener('click', showSummary);
  refreshForSide = () => setStatus(nextNoteHeading());
  startDetection(onNoteDetected);
}

// Fallback for when the mic can't get a stable read (background noise,
// sustain/decay confusing the detector, etc.) — lets the user pick the note
// they know they just played instead of being stuck re-playing it forever.
// System-mode only: record-mode always needs a real recorded take, so
// there's no manual-entry escape hatch there.
function renderManualEntry(extraActionsHtml = '') {
  const noteOptions = NOTE_NAMES.map(n => `<option value="${n}">${n}</option>`).join('');
  const octaveOptions = [1, 2, 3, 4, 5, 6].map(o => `<option value="${o}" ${o === 3 ? 'selected' : ''}>${o}</option>`).join('');

  setActions(`
    <button type="button" class="gcal-manual-toggle" id="gcalManualToggle">Can't hear it? Enter manually</button>
    <div class="gcal-manual-entry" id="gcalManualEntry" hidden>
      <select id="gcalManualNote" aria-label="Note">${noteOptions}</select>
      <select id="gcalManualOctave" aria-label="Octave">${octaveOptions}</select>
      <button type="button" class="gcal-btn-primary" id="gcalManualUseBtn">Use this note</button>
    </div>
    ${extraActionsHtml}
  `);

  byId('gcalManualToggle', HTMLButtonElement).addEventListener('click', () => {
    byId('gcalManualEntry').hidden = false;
    byId('gcalManualToggle', HTMLButtonElement).hidden = true;
  });

  byId('gcalManualUseBtn', HTMLButtonElement).addEventListener('click', () => {
    const note = byId('gcalManualNote', HTMLSelectElement).value;
    const octave = Number(byId('gcalManualOctave', HTMLSelectElement).value);
    stopDetection();
    onNoteDetected({ freq: noteToFreq(note, octave), note, octave });
  });
}

function onNoteDetected(detected) {
  currentDetected = detected;
  const { note, octave } = currentDetected;

  pitchEl.innerHTML = `<span class="gcal-note-confirmed">${note}${octave}</span>`;
  showTapStep({
    heading: `<h2>Got it!</h2>
     <p>Your ${isListeningForDing ? 'Ding' : 'note'} is tuned to <strong>${note}${octave}</strong>.</p>`,
    actions: `<button class="gcal-btn-secondary" id="gcalRetryBtn">Try again</button>`,
    wire: () => byId('gcalRetryBtn', HTMLButtonElement).addEventListener('click', () => {
      if (isListeningForDing) promptDing(); else promptNextNote();
    }),
  });
}

// "Tap where it is": the note goes on whichever side is showing when it's tapped
function showTapStep({ heading, actions = '', wire = () => {} }) {
  const rimHint = onRim() ? '<p class="gcal-hint">No bottom photo, so here’s the top: tap the rim where this note sits underneath.</p>' : '';
  setStatus(`${heading}
     <p>Now <strong>tap where it is</strong> on ${onBottom() ? 'the bottom of ' : ''}your handpan.</p>${rimHint}`);
  setActions(actions);
  wire();
  refreshForSide = () => showTapStep({ heading, actions, wire });

  canvasContainer.classList.add('gcal-tappable');
  canvasContainer.addEventListener('pointerup', handleTap, { once: true });
}

/**
 * @param {number} x
 * @param {number} y
 */
async function onNotePlaced(x, y) {
  const note = {
    id: currentDetected.id ?? (Date.now() + Math.floor(Math.random() * 1000)),
    freq: currentDetected.freq,
    note: currentDetected.note,
    octave: currentDetected.octave,
    x, y,
    isDing: isListeningForDing,
    side: currentSide,
  };
  if (pendingClip) {
    note.audioBlob = pendingClip;
    pendingClip = null;
  }
  placedNotes.push(note);
  renderSideNotes();

  canvasContainer.classList.remove('gcal-tappable');

  const label = isListeningForDing ? 'Ding' : `${note.note}${note.octave}${onBottom() ? ' (bottom)' : ''}`;
  setStatus(`<h2>Saving…</h2>`);
  pitchEl.innerHTML = '';
  setActions('');

  await saveProgress();

  setStatus(`<h2>${isListeningForDing ? 'Ding placed!' : `${label} placed!`}</h2><p>Nice one!</p>`);

  setTimeout(() => {
    isListeningForDing = false;
    // Brief cooldown before next detection so the ringing note doesn't re-trigger
    setTimeout(goToNextPrompt, 400);
  }, 700);
}

function showSummary() {
  stopDetection();

  if (placedNotes.length === 0) {
    setStatus(`<h2>No notes added yet</h2><p>Play at least your Ding before finishing.</p>`);
    setActions(`<button class="gcal-btn-primary" id="gcalBackBtn">← Back</button>`);
    byId('gcalBackBtn', HTMLButtonElement).addEventListener('click', goToNextPrompt);
    return;
  }

  // Number non-Ding notes in the order they were placed (Ding = first tap,
  // 1/2/3/... = each subsequent tap in sequence) rather than by pitch —
  // matches the manual "Add Tonefield" button's Ding-then-max+1 numbering
  // in js/features/calibration/calibration.js, so nothing needs manual reordering afterward.
  // The same chips as Calibrate's note strip, so a pan looks the same on both screens
  const notes = stripNotes(buildNoteMap(placedNotes.find(n => n.isDing), numberedNotes()), 'merged');
  const anyRecorded = notes.some(tf => tf.audio_url);

  setStatus(
    `<h2>Looking great!</h2>
     <p>Here's what we found${anyRecorded ? ` (${recordedCount(notes)})` : ''}:</p>
     <div class="cal-strip gcal-summary-strip" role="list" aria-label="Your notes">${stripHtml(notes, { view: 'merged', interactive: false })}</div>
     <p class="gcal-hint">Next, Calibrate opens on ${notes.every(tf => tf.audio_url) ? 'your pan' : 'the first note without your own sound'}: fine-tune places and sizes${notes.every(tf => tf.audio_url) ? '' : ', and record each note with strike, Save, Next'}.</p>`
  );
  pitchEl.innerHTML = '';
  const hasBottom = placedNotes.some(n => n.side === 'bottom');
  setActions(`
    <button class="gcal-btn-secondary" id="gcalAddMoreBtn">← Add more ${onBottom() ? 'bottom ' : ''}notes</button>
    ${onBottom() ? '' : `<button class="gcal-btn-secondary" id="gcalBottomBtn">${hasBottom ? 'More bottom notes' : 'Add bottom notes'}</button>`}
    <button class="gcal-btn-primary" id="gcalSaveBtn">Save &amp; Fine-tune →</button>
  `);
  byId('gcalAddMoreBtn', HTMLButtonElement).addEventListener('click', goToNextPrompt);
  document.getElementById('gcalBottomBtn')?.addEventListener('click', startBottomNotes);
  byId('gcalSaveBtn', HTMLButtonElement).addEventListener('click', showSharePrompt);
  refreshForSide = showSummary;
}

// ── Share prompt ───────────────────────────────────────────────────────────────

function showSharePrompt() {
  setStatus(
    `<h2>Share your handpan?</h2>
     <p>Other players could explore your tuning — and if you recorded your own sounds, hear your actual instrument instead of a generic sample. Sharing is optional, but it genuinely helps.</p>
     <label class="gcal-share-row">
       <input type="checkbox" id="gcalShareScale">
       Share this handpan's scale (tuning &amp; note layout)
     </label>
     <label class="gcal-share-row">
       <input type="checkbox" id="gcalShareAudio" ${recordingMode === 'record' ? 'checked' : 'disabled'}>
       Share my recorded note sounds${recordingMode === 'record' ? '' : ' (nothing recorded this session)'}
     </label>`
  );
  pitchEl.innerHTML = '';
  setActions(`<button class="gcal-btn-primary" id="gcalFinishBtn">Done →</button>`);
  byId('gcalFinishBtn', HTMLButtonElement).addEventListener('click', () => {
    const shareScale = byId('gcalShareScale', HTMLInputElement).checked;
    const shareAudio = byId('gcalShareAudio', HTMLInputElement).checked;
    finishAndSave(shareScale, shareAudio);
  });
}

// Sharing the scale makes its link and shows it; sounds alone just allow it later.
/**
 * @param {boolean} shareScale
 * @param {boolean} shareAudio
 */
async function finishAndSave(shareScale, shareAudio) {
  const fields = shareScale ? startSharingFields(shareAudio) : { is_scale_shared: false, is_audio_shared: shareAudio };
  const { error } = await supabase
    .from('user_handpans')
    .update(fields)
    .eq('id', handpanData.id);

  if (error) {
    setStatus(`<h2>Save failed</h2><p>${error.message}</p>`);
    return;
  }

  handpanData = { ...handpanData, ...fields };
  closeOverlay();
  onComplete?.(handpanData);
  if (shareScale) openHandpanShareDialog(handpanData);
}

const NOTE_SIZE = 11; // % of the frame, as placed notes are saved (and drawn here)

// ── Tonefield builder ──────────────────────────────────────────────────────────

// Top notes are numbered first, in the order placed, then bottom notes.
function numberedNotes() {
  const rest = placedNotes.filter(n => !n.isDing);
  return [...rest.filter(n => (n.side || 'top') === 'top'), ...rest.filter(n => n.side === 'bottom')];
}

function buildNoteMap(ding, rest) {
  const noteMap = [];
  const defaultSize = NOTE_SIZE;

  if (ding) {
    noteMap.push({
      id:             ding.id,
      x:              ding.x,
      y:              ding.y,
      width:          defaultSize,
      height:         defaultSize,
      rotation:       0,
      note:           ding.note,
      octave:         ding.octave,
      assignedNumber: 'Ding',
      side:           'top',
      ...(ding.audio_url ? { audio_url: ding.audio_url } : {}),
    });
  }

  rest.forEach((n, /** @type {number} */ i) => {
    noteMap.push({
      id:             n.id,
      x:              n.x,
      y:              n.y,
      width:          defaultSize,
      height:         defaultSize,
      rotation:       0,
      note:           n.note,
      octave:         n.octave,
      assignedNumber: String(i + 1),
      side:           n.side || 'top',
      ...(n.audio_url ? { audio_url: n.audio_url } : {}),
    });
  });

  return noteMap;
}

// Persists the current in-memory state after every confirmed note, so
// closing the overlay early never loses already-placed notes. Uploads any
// not-yet-uploaded recorded clip first.
async function saveProgress() {
  const ding = placedNotes.find(n => n.isDing);
  const rest = numberedNotes();

  for (const n of [ding, ...rest].filter(Boolean)) {
    if (n.audioBlob && !n.audio_url) {
      try {
        n.audio_url = await uploadNoteAudio(handpanData, n, n.audioBlob);
      } catch (err) {
        console.error('[GuidedCal] Audio upload failed:', err);
      } finally {
        delete n.audioBlob;
      }
    }
  }

  const noteMap = buildNoteMap(ding, rest);
  const { error } = await supabase.from('user_handpans').update({ note_map: noteMap }).eq('id', handpanData.id);
  if (error) {
    console.error('[GuidedCal] Autosave failed:', error);
  } else {
    handpanData = { ...handpanData, note_map: noteMap };
  }
}

// ── Tap handling ───────────────────────────────────────────────────────────────

function handleTap(e) {
  e.preventDefault();
  const coords = tapToContainerPercent(e, dotsLayer);
  if (!coords) {
    // Tapped outside container bounds — re-attach listener
    canvasContainer.addEventListener('pointerup', handleTap, { once: true });
    return;
  }
  // On the rim, a bottom note is stored as seen from below (x mirrored), as the Studio expects
  onNotePlaced(onRim() ? 100 - coords.x : coords.x, coords.y);
}

// Taps are measured against the dots layer: the photo plus the Studio's
// padding around it (js/features/calibration/studio-frame.js), the frame the Studio places notes in.
/** @param {HTMLElement} container */
function tapToContainerPercent(e, container) {
  const rect = container.getBoundingClientRect();
  const clientX = e.changedTouches ? e.changedTouches[0].clientX : e.clientX;
  const clientY = e.changedTouches ? e.changedTouches[0].clientY : e.clientY;

  const x = ((clientX - rect.left) / rect.width) * 100;
  const y = ((clientY - rect.top) / rect.height) * 100;

  if (x < 0 || x > 100 || y < 0 || y > 100) return null;
  return { x, y };
}

// ── Dot rendering ──────────────────────────────────────────────────────────────

// Drawn as Calibrate draws tonefields (js/features/calibration/calibration.css), at the size they're
// saved with, so notes look the same after Save & Fine-tune.
// context: a top note shown only for orientation while placing bottom notes
/** @param {number} index */
function renderDot(note, index, { context = false } = {}) {
  const el = document.createElement('div');
  el.className = `tonefield gcal-note${context ? ' gcal-note-context' : ''}`;
  el.style.left = `${note.x}%`;
  el.style.top = `${note.y}%`;
  el.style.width = `${NOTE_SIZE}%`;
  el.style.height = `${NOTE_SIZE}%`;
  const label = document.createElement('span');
  label.className = 'tf-label';
  label.textContent = `${note.note}${note.octave}`;
  el.appendChild(label);
  dotsLayer.appendChild(el);
}

// ── Recording (record mode) ──────────────────────────────────────────────────────

function promptDingRecord() {
  isListeningForDing = true;
  setStatus(
    `<h2>Play your Ding</h2>
     <p>This is the big center note — the deepest, richest note on your handpan. Tap Ready, then play it.</p>`
  );
  pitchEl.innerHTML = '';
  setActions(`<button class="gcal-btn-primary" id="gcalReadyBtn">Ready →</button>`);
  byId('gcalReadyBtn', HTMLButtonElement).addEventListener('click', startNoteRecording);
}

function promptNextNoteRecord() {
  isListeningForDing = false;
  setStatus(nextNoteHeading(' Tap Ready, then play it.'));
  pitchEl.innerHTML = '';
  setActions(`
    <button class="gcal-btn-primary" id="gcalReadyBtn">Ready →</button>
    <button class="gcal-btn-secondary" id="gcalDoneBtn">All done →</button>
  `);
  byId('gcalReadyBtn', HTMLButtonElement).addEventListener('click', startNoteRecording);
  byId('gcalDoneBtn', HTMLButtonElement).addEventListener('click', showSummary);
  refreshForSide = () => setStatus(nextNoteHeading(' Tap Ready, then play it.'));
}

function startNoteRecording() {
  setStatus(`<h2>Listening…</h2><p>Play the note now.</p>`);
  pitchEl.innerHTML = `<span class="gcal-listening">Waiting for your note…</span>`;
  // Pitch detection can't always get a confident read from a single tap;
  // this splits pitch ID and recording into two steps instead of leaving
  // the player stuck on "Listening…"
  setActions(`<button class="gcal-btn-secondary" id="gcalRetryBtn">It's not detecting the note</button>`);
  byId('gcalRetryBtn', HTMLButtonElement).addEventListener('click', () => {
    abortCurrentAttempt();
    promptPhaseOneDetectPitch();
  });
  take = startNoteTake(micStream, { audioCtx, waitMs: Infinity, onChange: onTakeChange });
  startDetection(onNoteConfirmedForRecording);
}

function onNoteConfirmedForRecording(detected) {
  currentDetected = detected;
  showCountdownUI();
  take?.strike();
}

function showCountdownUI() {
  const { note, octave } = currentDetected;
  pitchEl.innerHTML = `
    <div class="gcal-record-note">${note}${octave}</div>
    <div class="gcal-countdown" id="gcalCountdown">${Math.ceil(TAKE_MS / 1000)}</div>
    <div class="gcal-countdown-label">stay quiet for a moment…</div>
  `;
  setActions('');
}

// Always the full TAKE_MS: a pan's decay and room noise make "silent yet?" unreliable
function onTakeChange(t) {
  if (t !== take) return;
  if (t.phase === 'recording') {
    const countdownEl = document.getElementById('gcalCountdown');
    if (countdownEl) countdownEl.textContent = String(Math.ceil(t.remainingMs() / 1000));
  } else if (t.phase === 'processing') {
    stopDetection();
    setStatus(`<h2>Processing… ⏳</h2>`);
    pitchEl.innerHTML = '';
    setActions('');
  } else if (t.phase === 'review') {
    const blob = t.blob;
    t.release();
    take = null;
    showConfirmScreen(blob);
  } else if (t.phase === 'failed') {
    console.error('[GuidedCal] Trim/process failed:', t.error);
    take = null;
    setStatus(`<h2>Recording didn't come through</h2><p>${t.error?.message || 'Please try again.'}</p>`);
    setActions(`<button class="gcal-btn-secondary" id="gcalRetryRecordBtn">Try again</button>`);
    byId('gcalRetryRecordBtn', HTMLButtonElement).addEventListener('click', () => {
      isListeningForDing ? promptDingRecord() : promptNextNoteRecord();
    });
  }
}

// Discards the attempt in flight (recording and/or pitch detection)
function abortCurrentAttempt() {
  stopDetection();
  take?.cancel();
  take = null;
}

// ── Recovery flow (after Retry): pitch ID and recording split into two
// separate steps, instead of one combined tap-and-hope-it-detects attempt.

function promptPhaseOneDetectPitch() {
  setStatus(
    `<h2>Let's find the pitch first</h2>
     <p>Go ahead and tap the note a few times — we just need a confident read before we record anything.</p>`
  );
  pitchEl.innerHTML = `<span class="gcal-listening">Listening…</span>`;
  setActions(`<button class="gcal-btn-secondary" id="gcalBackBtn">← Back</button>`);
  byId('gcalBackBtn', HTMLButtonElement).addEventListener('click', () => {
    abortCurrentAttempt();
    isListeningForDing ? promptDingRecord() : promptNextNoteRecord();
  });
  startDetection(onPitchConfirmedPhaseOne);
}

function onPitchConfirmedPhaseOne(detected) {
  currentDetected = detected;
  promptPhaseTwoRecord();
}

function promptPhaseTwoRecord() {
  const { note, octave } = currentDetected;
  setStatus(
    `<h2>Got it — ${note}${octave}</h2>
     <p>Now play it once more, then stay quiet — we'll record for 8 seconds.</p>`
  );
  pitchEl.innerHTML = '';
  setActions(`<button class="gcal-btn-primary" id="gcalReadyBtn">Ready →</button>`);
  byId('gcalReadyBtn', HTMLButtonElement).addEventListener('click', startFixedRecording);
}

// Phase two of the recovery flow: the pitch is known, so record straight away
function startFixedRecording() {
  setStatus(`<h2>Recording…</h2><p>Play the note now.</p>`);
  showCountdownUI();
  take = startNoteTake(micStream, { audioCtx, waitMs: Infinity, onChange: onTakeChange });
  take.strike();
}

/** @param {Blob | MediaSource} trimmedBlob */
function showConfirmScreen(trimmedBlob) {
  pendingClip = trimmedBlob;
  const url = URL.createObjectURL(trimmedBlob);
  const { note, octave } = currentDetected;

  setStatus(
    `<h2>Sounds right?</h2>
     <p>Your ${isListeningForDing ? 'Ding' : 'note'} is tuned to <strong>${note}${octave}</strong>.</p>
     <audio controls src="${url}" class="gcal-audio-preview"></audio>`
  );
  pitchEl.innerHTML = '';
  setActions(`
    <button class="gcal-btn-secondary" id="gcalRerecordBtn">Re-record</button>
    <button class="gcal-btn-primary" id="gcalConfirmRecordBtn">Yes, sounds right →</button>
  `);

  byId('gcalRerecordBtn', HTMLButtonElement).addEventListener('click', () => {
    URL.revokeObjectURL(url);
    pendingClip = null;
    isListeningForDing ? promptDingRecord() : promptNextNoteRecord();
  });

  byId('gcalConfirmRecordBtn', HTMLButtonElement).addEventListener('click', () => {
    showTapStep({ heading: '<h2>Great!</h2>' });
  });
}

function stopRecordingIfActive() {
  take?.cancel(); // nobody's waiting on its clip
  take = null;
}

// ── Pitch detection ────────────────────────────────────────────────────────────

async function startMic() {
  try {
    // Disable voice-call-oriented processing that distorts an instrument's
    // real timbre — but NOT autoGainControl: a phone mic picking up a
    // handpan from ~8-10 inches away often needs that boost just to cross
    // detectDominantFreq()'s "is anything even playing" threshold at all.
    // Without it, pitch detection can go quiet-signal-blind entirely
    // (looks exactly like "not listening"), even though it's fine for a
    // synthetic/fixed-level test signal that doesn't depend on real gain
    // staging the way an actual microphone does.
    micStream = await openMic({
      audio: { echoCancellation: false, autoGainControl: true, noiseSuppression: false },
      video: false,
    });
    audioCtx  = new AudioContext();
    const source = audioCtx.createMediaStreamSource(micStream);
    analyser  = audioCtx.createAnalyser();
    analyser.fftSize = 4096; // More bins = better frequency resolution
    source.connect(analyser);
    return true;
  } catch (err) {
    alert('Could not access microphone: ' + err.message);
    return false;
  }
}

function stopMic() {
  stopDetection();
  micStream?.getTracks().forEach(t => t.stop());
  audioCtx?.close();
  micStream = null;
  audioCtx  = null;
  analyser  = null;
}

// onConfirmed(detected) is called once a note reads as stable for STABLE_MS.
// Three different callers: system mode goes straight to tap-to-place
// (onNoteDetected); record mode's combined tap-and-record path starts the
// countdown (onNoteConfirmedForRecording); the post-Retry recovery flow's
// pitch-only phase just captures the pitch before recording separately
// (onPitchConfirmedPhaseOne).
function startDetection(onConfirmed) {
  stopDetection();
  stableKey   = null;
  stableStart = null;
  lastSeenAt  = null;

  if (!audioCtx) return;
  const sampleRate = audioCtx.sampleRate;
  const freqBuf = new Float32Array(analyser.frequencyBinCount);

  function frame() {
    analyser.getFloatFrequencyData(freqBuf);
    const freq = detectDominantFreq(freqBuf, sampleRate, analyser.fftSize);
    const now = Date.now();
    const withinGrace = stableKey && lastSeenAt && (now - lastSeenAt) <= GRACE_MS;

    if (freq) {
      const { note, octave } = freqToNote(freq);
      const key = `${note}${octave}`;

      if (key === stableKey) {
        lastSeenAt = now;
        if (stableStart != null && now - stableStart >= STABLE_MS) {
          stopDetection();
          onConfirmed({ freq, note, octave });
          return;
        }
      } else if (withinGrace) {
        // Brief blip to a different reading — most likely a harmonic/
        // octave misread, not a real note change. Ignore this frame and
        // keep the existing streak going rather than resetting it.
      } else {
        // Either the first reading, or the mismatch has lasted longer than
        // the grace window — treat it as a genuine new note and start over.
        stableKey   = key;
        stableStart = now;
        lastSeenAt  = now;
        if (pitchEl.querySelector('.gcal-listening, .gcal-note-live')) {
          pitchEl.innerHTML = `<span class="gcal-note-live">${key}</span>`;
        }
      }
    } else if (!withinGrace) {
      // Too quiet for longer than the grace window — actually gone silent.
      stableKey   = null;
      stableStart = null;
      lastSeenAt  = null;
      if (pitchEl.querySelector('.gcal-listening, .gcal-note-live')) {
        pitchEl.innerHTML = `<span class="gcal-listening">Listening…</span>`;
      }
    }
    // else: a brief quiet frame within grace — wait it out without resetting.

    rafId = requestAnimationFrame(frame);
  }

  rafId = requestAnimationFrame(frame);
}

function stopDetection() {
  if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
}

// ── Pitch maths ────────────────────────────────────────────────────────────────

const NOTE_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];

/** @param {number} freq */
function freqToNote(freq) {
  const semitones = Math.round(12 * Math.log2(freq / 440));
  const midi      = 69 + semitones;
  return {
    note:   NOTE_NAMES[((midi % 12) + 12) % 12],
    octave: Math.floor(midi / 12) - 1,
  };
}

// Inverse of freqToNote — used for manually-entered notes, so they still
// sort correctly alongside mic-detected ones (showSummary sorts by freq).
/**
 * @param {string} note
 * @param {number} octave
 */
function noteToFreq(note, octave) {
  const midi = NOTE_NAMES.indexOf(note) + (octave + 1) * 12;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const MIN_DETECT_FREQ = 60;   // Hz, very low Ding
const MAX_DETECT_FREQ = 1400; // Hz, high notes

/**
 * @param {number} sampleRate
 * @param {number} fftSize
 */
function detectDominantFreq(freqData, sampleRate, fftSize) {
  const binWidth = sampleRate / fftSize;
  const minBin   = Math.floor(MIN_DETECT_FREQ / binWidth);
  const maxBin   = Math.ceil(MAX_DETECT_FREQ / binWidth);

  let maxDb = -Infinity, peakBin = -1;
  for (let i = minBin; i <= maxBin && i < freqData.length; i++) {
    if (freqData[i] > maxDb) { maxDb = freqData[i]; peakBin = i; }
  }

  if (peakBin < 0 || maxDb < -45) return null; // too quiet

  // Quadratic interpolation for sub-bin accuracy
  const prev = freqData[peakBin - 1] ?? maxDb;
  const next = freqData[peakBin + 1] ?? maxDb;
  const denom = prev - 2 * maxDb + next;
  const delta = denom !== 0 ? 0.5 * (prev - next) / denom : 0;

  return (peakBin + delta) * binWidth;
}

// Peak dB across the same range detectDominantFreq scans, but without
// requiring a clean single-note read — used during recording to track
// overall loudness decay, independent of pitch stability.
// ── Helpers ────────────────────────────────────────────────────────────────────

/** @param {string} html */
function setStatus(html)  { statusEl.innerHTML  = html; }
/** @param {string} html */
function setActions(html) { actionsEl.innerHTML = html; refreshForSide = null; } // a new screen: no stale redraw
