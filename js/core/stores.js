// Helpers for svelte/store stores shared with plain JS.

/**
 * Like store.subscribe, but only for later values: fn doesn't run for the current one.
 * @template T
 * @param {import('svelte/store').Readable<T>} store
 * @param {(value: T) => void} fn
 * @returns {() => void} unsubscribe
 */
export function onChange(store, fn) {
  let current = true;
  const unsubscribe = store.subscribe(value => { if (!current) fn(value); });
  current = false;
  return unsubscribe;
}
