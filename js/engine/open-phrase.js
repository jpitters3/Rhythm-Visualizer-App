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

export function getOpenPhraseId() {
  return get(openPhrase)?.id ?? null;
}

// The name for a copy: "Groove" → "Groove v2", "Groove v2" → "Groove v3",
// skipping names already taken
/** @param {string} name @param {string[]} taken */
export function nextVersionName(name, taken) {
  const m = name.match(/^(.*) v(\d+)$/);
  const base = m ? m[1] : name;
  let n = m ? Number(m[2]) + 1 : 2;
  while (taken.includes(`${base} v${n}`)) n++;
  return `${base} v${n}`;
}
