// Transcribe → Follow, as in the Studio (js/features/studio/grid-autoscroll.js):
// on, the t-grid scrolls with playback, a bar reaching the bottom going to the
// top; scrolling it yourself while it plays switches Follow off for that run.
import { els } from './listen-view.js';

const FOLLOW_KEY = 'gp_txFollow';
const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'];

let following = true;
try { following = localStorage.getItem(FOLLOW_KEY) !== 'off'; } catch { /* private mode */ }

/** @param {boolean} on @param {{ remember?: boolean }} [opts] remember: kept for next time */
function setFollowing(on, { remember = true } = {}) {
  following = on;
  if (remember) {
    try { localStorage.setItem(FOLLOW_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
  }
  els.txFollow.classList.toggle('active', on);
  els.txFollow.setAttribute('aria-pressed', String(on));
}

/** The playing step, kept in view @param {number} step */
export function followStep(step) {
  if (!following) return;
  const phrase = els.txPhrase;
  const cell = /** @type {HTMLElement | undefined} */ (phrase.querySelectorAll('.cl-tx-cell')[step]);
  const bar = /** @type {HTMLElement | null | undefined} */ (cell?.closest('.cl-tx-bar'));
  if (!cell || !bar) return;
  const counts = /** @type {HTMLElement | null} */ (phrase.querySelector('.cl-tx-count-row'));
  const top = phrase.scrollTop + (counts?.offsetHeight ?? 0); // under the sticky count row
  const bottom = phrase.scrollTop + phrase.clientHeight;
  if (bar.offsetTop < top || bar.offsetTop + bar.offsetHeight > bottom) {
    phrase.scrollTo({ top: bar.offsetTop - (counts?.offsetHeight ?? 0) - 4, behavior: 'smooth' });
  }
  // A bar wider than a phone: its playing cell in view too
  const left = cell.offsetLeft;
  if (left < phrase.scrollLeft || left + cell.offsetWidth > phrase.scrollLeft + phrase.clientWidth) {
    phrase.scrollTo({ left: left - phrase.clientWidth / 2, behavior: 'smooth' });
  }
}

/** @param {() => boolean} playing whether the t-grid is playing (its own playback or the recording's) */
export function wireFollow(playing) {
  els.txFollow.addEventListener('click', () => setFollowing(!following));
  // Only people make these events, never the scrolling above
  const userScrolled = () => { if (following && playing()) setFollowing(false, { remember: false }); };
  els.txPhrase.addEventListener('wheel', userScrolled, { passive: true });
  els.txPhrase.addEventListener('touchmove', userScrolled, { passive: true });
  /** @param {KeyboardEvent} e */
  const onKey = (e) => { if (SCROLL_KEYS.includes(e.key)) userScrolled(); };
  els.txPhrase.addEventListener('keydown', onKey);
  setFollowing(following, { remember: false });
}
