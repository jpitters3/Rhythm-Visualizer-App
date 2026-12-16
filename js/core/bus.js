// `as const` keeps each value a literal, so Bus.emit/on can look up its payload type
export const BUS_EVENT = /** @type {const} */ ({
  AUTH_LOGOUT: 'auth:logout',
  AUTH_LOGIN: 'auth:login',
  OPEN_COURSE: 'course:open',
  COURSE_UNLOCKED: 'course:unlocked',
  REQUEST_LOAD_LESSON: 'lesson:load',
  SIDEBAR_CLOSE_ALL: 'sidebar:close-all',
  NOTIFY_STATE_CHANGE: 'state:change',
  COURSE_DATA_CHANGED: 'course:data-changed',
  PLAYBACK_START: 'playback:start',
  PLAYBACK_STOP: 'playback:stop',
  PATTERN_REFRESH_NEEDED: 'pattern:refresh-needed',
  PROFILE_LOAD_NEEDED: 'profile:load-needed',
  PROFILE_LOADED: 'profile:loaded',
  COACHING_EVALUATE: 'coaching:evaluate',
  SET_ACCENT_SENSITIVITY: 'transcription:set-accent-sensitivity',
  NOTE_DETECTED: 'transcription:note-detected',
  ACCENT_DETECTED: 'transcription:accent-detected',
  GRID_RENDERED: 'grid:rendered',
  GRID_CHANGED: 'grid:changed',
  PATTERN_SAVED: 'pattern:saved',
  PHRASE_KEPT_AS_COPY: 'pattern:kept-as-copy', // the phrase changed elsewhere, so edits went to a copy
  AUTOSAVE_TOGGLED: 'pattern:autosave-toggled',
  AUTOSAVE_FAILED: 'pattern:autosave-failed',
  OPEN_LIBRARY_TAB: 'library:open-tab', // { tab: 'clips' | 'phrases' | … }
  OPEN_CLIP_IN_LISTEN: 'listen:open-clip', // { clip } from Library → Clips
  SCALE_APPLIED: 'scale:applied', // the active scale's notes changed (js/core/state.js setCurrentScale)
  CHALLENGE_CORRECTION: 'transcription:challenge-correction',
  SHOW_UPGRADE_MODAL: 'monetization:show-upgrade-modal',
  SHOW_CONGRATS_MODAL: 'monetization:show-congrats-modal',
  SHOW_MANAGE_SUBSCRIPTION: 'monetization:show-manage-subscription',
  OPEN_AUTH_MODAL: 'auth:open-modal',
  CARET_CHANGED: 'caret-changed',
  CELL_CLICKED: 'grid:cell-clicked',
  OPEN_STUDENT_ASSIGNMENTS: 'assignments:open-student',
  OPEN_ASSIGNMENTS: 'assignments:open',
  OPEN_HANDPAN_SHARE: 'handpans:open-share', // { handpanId }
  PRACTICE_ITEMS_CHANGED: 'practice:items-changed',
  GRID_ZOOM_CHANGED: 'grid:zoom-changed',
  FREE_PLAY_CHANGED: 'studio:free-play-changed',
  SET_LABEL_PREF: 'handpan:set-label-pref',
  CALIBRATION_DONE: 'transcription:calibration-done', // pitch calibration finished
});

/**
 * @typedef {import('../types/app').BusEvents} BusEvents
 * @typedef {import('../types/app').BusEventName} BusEventName
 */

/**
 * Lightweight wrapper around window.dispatchEvent for centralized event handling.
 * Payload types per event: js/types/app.d.ts (BusEvents).
 */
export const Bus = {
  /**
   * Emit a custom event.
   * @template {BusEventName} K
   * @param {K} event - Event name from BUS_EVENT constants.
   * @param {BusEvents[K]} [detail] - Optional payload.
   */
  emit: (event, detail) => {
    window.dispatchEvent(new CustomEvent(event, { detail }));
  },

  /**
   * Listen for an event.
   * @template {BusEventName} K
   * @param {K} event - Event name.
   * @param {(e: CustomEvent<BusEvents[K]>) => void} cb - Callback handler.
   */
  on: (event, cb) => {
    window.addEventListener(event, /** @type {EventListener} */ (cb));
  },

  /**
   * Listen for the next occurrence only.
   * @template {BusEventName} K
   * @param {K} event
   * @param {(e: CustomEvent<BusEvents[K]>) => void} cb
   */
  once: (event, cb) => {
    window.addEventListener(event, /** @type {EventListener} */ (cb), { once: true });
  },

  /**
   * Remove an event listener.
   * @template {BusEventName} K
   * @param {K} event
   * @param {(e: CustomEvent<BusEvents[K]>) => void} cb
   */
  off: (event, cb) => {
    window.removeEventListener(event, /** @type {EventListener} */ (cb));
  }
};
