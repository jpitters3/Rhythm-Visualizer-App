// The Composer's code loads on first use: its button, share links, the Library and assignments open it through here
import { trackAppWork } from '../../core/app-ready.js';
import { registerPanelOpener } from '../../ui/sidepanel.js';
import { alert } from '../../ui/alert.js';

export const SHARED_COMP_KEY = 'pendingSharedComp';

/** @typedef {typeof import('./song-composer.js')} ComposerModule */

/** @type {Promise<ComposerModule> | null} */
let composerLoad = null;

/** Loads the Composer once and wires it up; a failed load is retried next time */
export function loadComposer() {
  composerLoad ??= trackAppWork(import('./song-composer.js').then(m => { m.initComposer(); return m; }));
  composerLoad.catch(() => { composerLoad = null; });
  return composerLoad;
}

/**
 * @template T
 * @param {(composer: ComposerModule) => T} use
 */
async function withComposer(use) {
  let composer;
  try {
    composer = await loadComposer();
  } catch (err) {
    console.error('Could not load the Composer', err);
    await alert('The Composer could not load. Check your connection and try again.');
    return undefined;
  }
  return use(composer);
}

export function wireComposerEntry() {
  document.getElementById('toggleComposerBtn')?.addEventListener('click', () => {
    document.getElementById('accountDropdownMenu')?.classList.remove('show');
    withComposer(c => c.toggleComposer());
  });
  registerPanelOpener('composer', () => withComposer(c => c.openComposer()));
}

/** @param {string} id */
export function openComposerToComposition(id) {
  return withComposer(c => c.openComposerToComposition(id));
}

/** @param {string} id */
export function openCompositionById(id) {
  return withComposer(c => c.openCompositionById(id));
}

/** @param {string} id @returns {Promise<string | null>} */
export async function copyCompositionAsSnapshot(id) {
  const composer = await loadComposer().catch(() => null);
  return composer ? composer.copyCompositionAsSnapshot(id) : null;
}

/** Opens a ?comp= share link, if the URL has one */
export async function loadSharedCompositionFromURL() {
  if (!new URLSearchParams(location.search).has('comp')) return false;
  return withComposer(c => c.loadSharedCompositionFromURL());
}

/** After sign-in, opens the share link the user followed before signing in */
export async function resumePendingSharedComp() {
  if (!sessionStorage.getItem(SHARED_COMP_KEY)) return;
  await withComposer(c => c.resumePendingSharedComp());
}
