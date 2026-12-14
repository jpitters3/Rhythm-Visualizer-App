// Calibrate's note strip under the pan: one chip per note in the view, a mic
// once it plays your own recording, and Next note walking it.
import { escapeHtml } from '../../core/utils.js';
/** @typedef {import('../../types/app').Tonefield} Tonefield */

const MIC_ICON = '<svg class="cal-chip-mic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';

// "Ding · top", "Note 4 · bottom"
/** @param {Tonefield} tf */
export function noteLabel(tf) {
  const side = tf.side === 'bottom' ? 'bottom' : 'top';
  if (tf.assignedNumber === 'Ding') return `Ding · ${side}`;
  return /^\d+$/.test(tf.assignedNumber || '') ? `Note ${tf.assignedNumber} · ${side}` : `${tf.assignedNumber || 'Note'} · ${side}`;
}

// The notes in the view: top then bottom (Bottom: bottom only), Ding first, then by number
/**
 * @param {Tonefield[]} noteMap
 * @param {string} view
 */
export function stripNotes(noteMap, view) {
  const rank = (tf) => (tf.assignedNumber === 'Ding' ? -1 : parseInt(tf.assignedNumber) || Infinity);
  /** @param {string} side */
  const sideNotes = (side) => noteMap.filter(tf => (tf.side || 'top') === side).sort((a, b) => rank(a) - rank(b));
  return view === 'bottom' ? sideNotes('bottom') : [...sideNotes('top'), ...sideNotes('bottom')];
}

// The chips as HTML. `interactive: false` gives a read-only list (the setup wizard's summary).
/** @param {Tonefield[]} notes */
export function stripHtml(notes, { view, selectedId = null, interactive = true }) {
  return notes.map((tf, i) => {
    const divider = view === 'merged' && tf.side === 'bottom' && notes[i - 1]?.side !== 'bottom'
      ? `<span class="cal-strip-divider cal-wide-only"${interactive ? '' : ' role="listitem"'}>Bottom</span>` : '';
    const pitch = `${tf.note}${tf.octave}`;
    const label = escapeHtml(`${noteLabel(tf)}, ${pitch}${tf.audio_url ? ', your own recording' : ''}`);
    const content = `<span class="cal-chip-number">${escapeHtml(tf.assignedNumber || '')}</span>${pitch}${tf.audio_url ? MIC_ICON : ''}`;
    return divider + (interactive
      ? `<button type="button" class="cal-chip" data-id="${tf.id}" aria-pressed="${tf.id === selectedId}" aria-label="${label}">${content}</button>`
      : `<span class="cal-chip" role="listitem" data-id="${tf.id}" aria-label="${label}">${content}</span>`);
  }).join('');
}

export const recordedCount = (notes) => `${notes.filter(tf => tf.audio_url).length} of ${notes.length} recorded`;

export function renderStrip({ strip, count }, notes, { view, selectedId }) {
  if (!strip) return;
  strip.innerHTML = stripHtml(notes, { view, selectedId });
  if (count) count.textContent = notes.length ? recordedCount(notes) : '';
}

/**
 * @param {HTMLElement} strip
 * @param {number} selectedId
 */
export function markStripSelection(strip, selectedId) {
  strip?.querySelectorAll('.cal-chip').forEach(chip => {
    const on = Number(chip.dataset.id) === selectedId;
    chip.setAttribute('aria-pressed', String(on));
    if (on) chip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}

// The next note's id, wrapping round; the first when none is selected
export function nextNoteId(notes, selectedId) {
  if (!notes.length) return null;
  const at = notes.findIndex(tf => tf.id === selectedId);
  return notes[(at + 1) % notes.length].id;
}
