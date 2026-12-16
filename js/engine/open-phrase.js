// The saved phrase the Studio grid holds. Only loading or saving a phrase opens
// it: refreshing the phrase list or showing a name never does, so auto-save and
// Save can't write the grid over a phrase it doesn't hold.
import { writable, get } from 'svelte/store';
/** @import { OpenPhrase } from '../types/app' */

/** @type {import('svelte/store').Writable<OpenPhrase | null>} */
export const openPhrase = writable(null);

export function getOpenPhraseName() {
  return get(openPhrase)?.name ?? '';
}
