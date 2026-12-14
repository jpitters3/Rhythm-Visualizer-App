// Saving a custom handpan's note_map without losing someone else's edits.
// Several screens change it (Calibrate, Adjust Tonefields, setup, Chord Listen's
// Note sounds), each from its own copy, so every save re-reads the saved one first.
import { supabase } from '../../core/supabase-client.js';

// Whether a note_map entry is the note the pan calls `label` (js/features/handpan/handpanmap.js
// applyCustomHandpan: the assigned number, 'Ding'/'D', or else its pitch)
export function noteMapEntryIs(tf, label) {
  if (label === 'Ding' || label === 'D') return tf.assignedNumber === 'Ding' || tf.assignedNumber === 'D';
  return tf.assignedNumber ? tf.assignedNumber === label : `${tf.note}${tf.octave}` === label;
}

// Tonefields have ids; Adjust Tonefields' tak/slap markers only a label
const sameEntry = (a, b) => (a.id != null || b.id != null ? a.id === b.id : a.assignedNumber === b.assignedNumber);

// `change(savedMap)` returns the map to save. Returns the saved map.
export async function updateNoteMap(handpanId, change) {
  const { data, error } = await supabase.from('user_handpans').select('note_map').eq('id', handpanId).single();
  if (error) throw error;
  const noteMap = change(data.note_map || []);
  const { error: saveError } = await supabase.from('user_handpans').update({ note_map: noteMap }).eq('id', handpanId);
  if (saveError) throw saveError;
  return noteMap;
}

// A layout editor's map, with each tonefield's sound as saved: only
// setNoteAudio links recordings, so an older copy can't unlink one.
export function withSavedSounds(noteMap, savedMap) {
  return noteMap.map(tf => {
    const rest = { ...tf };
    delete rest.audio_url;
    const saved = savedMap.find(s => sameEntry(s, tf));
    return saved?.audio_url ? { ...rest, audio_url: saved.audio_url } : rest;
  });
}

// Just these entries' positions, everything else as saved (Adjust Tonefields)
export function withPositions(savedMap, moved) {
  const next = savedMap.map(tf => {
    const m = moved.find(p => sameEntry(p, tf));
    return m ? { ...tf, x: m.x, y: m.y } : tf;
  });
  return next.concat(moved.filter(p => !savedMap.some(tf => sameEntry(p, tf))));
}
