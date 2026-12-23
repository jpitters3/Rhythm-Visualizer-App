// Transcribe: the Studio's handpan beside the t-grid, lighting each step's notes
// as it plays, and which sound plays: the recording or the handpan's samples.
import { borrowPan } from '../handpan/pinned-pan.js';
import { highlightHandpan } from '../handpan/handpanmap.js';
import { els } from './listen-view.js';
import { session, state } from './listen-state.js';
import { playNoteByLabel } from '../../engine/noteplayer.js';

const SOUND_KEY = 'gp_txSound';
const SAMPLE_MUTE_MS = 700; // a tapped note must not reach the mic as a played one

/** @type {(() => void) | null} */
let release = null;
/** @type {HTMLElement | null} */
let wrap = null;
/** @type {import('../../types/app').PanTap} */
let onTap = () => {};
/** @type {'recording' | 'handpan'} */
let sound = 'recording';
try { sound = localStorage.getItem(SOUND_KEY) === 'handpan' ? 'handpan' : 'recording'; } catch { /* private mode */ }

export const handpanSound = () => sound;
/** @type {Array<() => void>} */
const soundListeners = [];
/** Told when the sound is switched @param {() => void} fn */
export const onSoundChange = fn => { soundListeners.push(fn); };

/** @returns {HTMLButtonElement[]} */
const soundButtons = () => els.txSoundBtns;

/** @param {string} value */
export function setSound(value) {
  sound = value === 'handpan' ? 'handpan' : 'recording';
  try { localStorage.setItem(SOUND_KEY, sound); } catch { /* private mode */ }
  renderSound();
  soundListeners.forEach(fn => fn());
}

/** @param {string[]} labels */
export function lightPan(labels) {
  if (release) labels.forEach(l => highlightHandpan(l, null));
}

// Puts the Studio's pan back (leaving the tab or the route)
export function releaseTranscribePan() {
  wrap?.removeEventListener('click', onPanClick, true);
  wrap?.removeEventListener('touchstart', onPanTouch, true);
  wrap = null;
  release?.();
  release = null;
}

// Taps on the borrowed pan play here and go to the t-grid, never to the
// Studio's selected cell (handpanmap.js would write there)
/** @param {EventTarget | null} target @returns {string | null} */
function tappedNote(target) {
  const raw = /** @type {HTMLElement | null} */ (target instanceof Element ? target.closest('[data-note]') : null)?.dataset.note;
  return raw ? raw.replace(/_[LR]$/, '') : null; // a rim puck's side
}

/** @param {string} note @param {Event} e @param {boolean} alt */
function tapped(note, e, alt) {
  e.stopImmediatePropagation();
  e.preventDefault();
  playNoteByLabel(note, null);
  highlightHandpan(note, null);
  session.muteUntil = performance.now() + SAMPLE_MUTE_MS;
  onTap(note, alt);
}

/** @param {MouseEvent} e */
function onPanClick(e) {
  const note = tappedNote(e.target);
  if (note) tapped(note, e, e.altKey);
}

/** @param {TouchEvent} e */
function onPanTouch(e) {
  const touch = e.changedTouches[0];
  const note = touch && tappedNote(document.elementFromPoint(touch.clientX, touch.clientY));
  if (note) tapped(note, e, false);
}

function renderSound() {
  soundButtons().forEach(b => {
    b.classList.toggle('active', b.dataset.sound === sound);
    b.setAttribute('aria-pressed', String(b.dataset.sound === sound));
  });
}

function render() {
  const open = state.mode === 'transcribe' && document.body.classList.contains('route-listen');
  if (open && !release) {
    release = borrowPan(els.txPanHost, 'cl-tx-pinned');
    wrap = document.getElementById('handpanWrap');
    wrap?.addEventListener('click', onPanClick, true);
    wrap?.addEventListener('touchstart', onPanTouch, { capture: true, passive: false });
  }
  else if (!open) releaseTranscribePan();
  renderSound();
}

/** @param {import('../../types/app').PanTap} onPanTap */
export function wirePan(onPanTap) {
  onTap = onPanTap;
  soundButtons().forEach(b => b.addEventListener('click', () => setSound(b.dataset.sound || '')));
}

export const panFeature = { render };
