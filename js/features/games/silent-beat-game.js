// Silent Beat — entry point. The game itself lives in the Svelte component
// ./SilentBeatGame.svelte (view + scheduler logic, mounted below); this file
// exists so the games hub can lazy-load the game the same way as its siblings
// (see js/features/games/handpan-games.js launchGame).
import { mount } from 'svelte';
import SilentBeatGame from './SilentBeatGame.svelte';
import './silent-beat-game.css';

// The hub swaps games by replacing the view's innerHTML, which orphans a
// mounted component without running its destroy hooks. Clean the previous
// instance up before mounting a new one so timers, the mic and the grid
// snapshot are always released.
/** @type {{ cleanup: () => void } | null} */
let active = null;

/**
 * @param {HTMLElement} view
 * @param {{ onBack?: () => void }} [options]
 */
export function renderSilentBeatGame(view, { onBack } = {}) {
  active?.cleanup();
  // mount() appends to its target; the hub's own markup (domain list) is
  // still in the view, so clear it the way the innerHTML-based games do.
  view.innerHTML = '';
  active = /** @type {{ cleanup: () => void }} */ (mount(SilentBeatGame, { target: view, props: { onBack } }));
  return active;
}
