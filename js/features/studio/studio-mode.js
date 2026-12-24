// The Studio's Read / Edit switch. Read (the default, every visit): the notation,
// nothing to arrange. Edit: measures pick up by their number column, section names show.
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { activeGrid } from '../../core/state.js';
import { clearRange } from '../../engine/range-selection.js';

// Tests (and later, maybe, a setting) can open the Studio in Edit
const START_KEY = 'gp_studioStartMode';

/** @returns {HTMLButtonElement[]} */
const modeButtons = () => [.../** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll('button[data-studio-mode]'))];

/** @param {boolean} on */
export function setStudioEditing(on) {
  document.body.classList.toggle('studio-edit', on);
  modeButtons().forEach((b) => {
    const pressed = (b.dataset.studioMode === 'edit') === on;
    b.classList.toggle('active', pressed);
    b.setAttribute('aria-pressed', String(pressed));
  });
  document.querySelector('[data-studio-toggle]')?.setAttribute('aria-pressed', String(on));
  if (!on && activeGrid) clearRange(activeGrid);
  Bus.emit(BUS_EVENT.STUDIO_MODE_CHANGED, { editing: on });
}

export const studioEditing = () => document.body.classList.contains('studio-edit');

/** Read mode freezes the Studio's own grid; a grid lent to a game keeps working.
 * @param {Element} el */
export const studioReading = (el) => !studioEditing() && !!el.closest('#view-studio');

export function initStudioMode() {
  modeButtons().forEach(b => b.addEventListener('click', () => setStudioEditing(b.dataset.studioMode === 'edit')));
  document.querySelector('[data-studio-toggle]')?.addEventListener('click', () => setStudioEditing(!studioEditing()));
  setStudioEditing(localStorage.getItem(START_KEY) === 'edit');
}
