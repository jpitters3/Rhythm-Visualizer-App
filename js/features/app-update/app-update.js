/* A newer Panafide: open tabs poll /version.json (vite-plugins/build-version.js)
   and offer a refresh. The first load of a new build opens Release notes, once,
   when they hold a week this person hasn't seen; until seen, the menu marks them new. */
import { showToast } from '../../ui/toast.js';
import { flushAutoSave } from '../../engine/autosave.js';
import { gridA } from '../../engine/grid-context.js';
import './app-update.css';

const BUILD = __PANAFIDE_BUILD__;
const NOTES = __PANAFIDE_NOTES__;
const LAST_BUILD_KEY = 'gp_lastBuild';
const SEEN_NOTES_KEY = 'gp_releaseNotesSeen';
const CHECK_MS = 10 * 60 * 1000;
const MIN_GAP_MS = 60 * 1000; // coming back to the tab checks, but not more than this often

let lastCheck = 0;
let offered = '';

const notesUnseen = (notes = NOTES) => !!notes && (localStorage.getItem(SEEN_NOTES_KEY) || '') < notes;

// A link to somewhere in particular (?course=…, a sign-in return) goes where it points
const isDeepLink = () => !!location.search || location.hash.includes('=');

/**
 * Call before the router reads the URL. The arguments are for tests (dev runs as build "dev").
 * @returns {boolean} true: opening Release notes
 */
export function routeAfterUpdate(build = BUILD, notes = NOTES) {
  const last = localStorage.getItem(LAST_BUILD_KEY);
  localStorage.setItem(LAST_BUILD_KEY, build);
  // First visit (or the first since this shipped): nothing to catch up on
  if (!last && notes && !localStorage.getItem(SEEN_NOTES_KEY)) localStorage.setItem(SEEN_NOTES_KEY, notes);
  if (!last || last === build || build === 'dev' || !notesUnseen(notes) || isDeepLink()) return false;
  history.replaceState(null, '', '#release-notes');
  return true;
}

function markNew() {
  document.body.classList.toggle('release-notes-new', notesUnseen());
}

/** @param {string} [running] the build on screen; for tests */
export async function checkForUpdate(running = BUILD) {
  if (document.visibilityState !== 'visible' || Date.now() - lastCheck < MIN_GAP_MS) return;
  lastCheck = Date.now();
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const { build } = await res.json();
    if (build && build !== running && build !== 'dev') offer(build);
  } catch { /* offline: try again later */ }
}

// Not over a class in Present mode or a playing phrase: the next check offers it
/** @param {string} build */
function offer(build) {
  if (offered === build || document.body.classList.contains('present') || gridA.playing) return;
  offered = build;
  showToast('A new version of Panafide is available.', {
    duration: 24 * 60 * 60 * 1000,
    action: { label: 'Refresh', onClick: refresh },
  });
}

async function refresh() {
  await flushAutoSave().catch(() => {});
  location.reload();
}

export function initAppUpdate() {
  markNew();
  window.addEventListener('routeChanged', (e) => {
    if (e.detail?.route !== 'release-notes' || !NOTES) return;
    localStorage.setItem(SEEN_NOTES_KEY, NOTES);
    markNew();
  });
  if (BUILD === 'dev') return;
  setInterval(checkForUpdate, CHECK_MS);
  document.addEventListener('visibilitychange', () => checkForUpdate());
}
