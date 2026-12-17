// <html data-app-ready> is present only while no startup or post-sign-in work
// is pending: edits made before then can be overwritten. Tests wait for it.
let pending = 0;

/**
 * @template T
 * @param {Promise<T>} promise
 * @returns {Promise<T>}
 */
export function trackAppWork(promise) {
  pending++;
  delete document.documentElement.dataset.appReady;
  Promise.resolve(promise).catch(() => {}).finally(() => {
    pending--;
    if (pending === 0) document.documentElement.dataset.appReady = 'true';
  });
  return promise;
}
