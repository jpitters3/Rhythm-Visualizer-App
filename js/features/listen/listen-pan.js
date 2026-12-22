// Transcribe: the Studio's handpan beside the t-grid, lighting each step's notes
// as it plays, and which sound plays: the recording or the handpan's samples.
import { borrowPan } from '../handpan/pinned-pan.js';
import { highlightHandpan } from '../handpan/handpanmap.js';
import { els } from './listen-view.js';
import { state } from './listen-state.js';

const SOUND_KEY = 'gp_txSound';

/** @type {(() => void) | null} */
let release = null;
/** @type {'recording' | 'handpan'} */
let sound = 'recording';
try { sound = localStorage.getItem(SOUND_KEY) === 'handpan' ? 'handpan' : 'recording'; } catch { /* private mode */ }

export const handpanSound = () => sound;

/** @returns {HTMLButtonElement[]} */
const soundButtons = () => els.txSoundBtns;

/** @param {string} value */
export function setSound(value) {
  sound = value === 'handpan' ? 'handpan' : 'recording';
  try { localStorage.setItem(SOUND_KEY, sound); } catch { /* private mode */ }
  renderSound();
}

/** @param {string[]} labels */
export function lightPan(labels) {
  if (release) labels.forEach(l => highlightHandpan(l, null));
}

// Puts the Studio's pan back (leaving the tab or the route)
export function releaseTranscribePan() {
  release?.();
  release = null;
}

function renderSound() {
  soundButtons().forEach(b => {
    b.classList.toggle('active', b.dataset.sound === sound);
    b.setAttribute('aria-pressed', String(b.dataset.sound === sound));
  });
}

function render() {
  const open = state.mode === 'transcribe' && document.body.classList.contains('route-listen');
  if (open && !release) release = borrowPan(els.txPanHost, 'cl-tx-pinned');
  else if (!open) releaseTranscribePan();
  renderSound();
}

export function wirePan() {
  soundButtons().forEach(b => b.addEventListener('click', () => setSound(b.dataset.sound || '')));
}

export const panFeature = { render };
