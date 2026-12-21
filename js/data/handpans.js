// Every query on user_handpans (a player's own handpans). Each throws on failure;
// note_map is cast to Tonefield[] here, once.
import { supabase } from '../core/supabase-client.js';
import { requireUser } from '../core/state.js';

/** @import { Tonefield, UserHandpan } from '../types/app' */
/** @import { Tables, TablesInsert, TablesUpdate } from '../types/database' */
/** @typedef {Omit<TablesUpdate<'user_handpans'>, 'note_map'> & { note_map?: Tonefield[] }} HandpanChanges */
/** @typedef {Omit<TablesInsert<'user_handpans'>, 'note_map' | 'user_id'> & { note_map?: Tonefield[], user_id?: string }} NewHandpan */

/** @param {Tables<'user_handpans'>} row @returns {UserHandpan} */
const asHandpan = row => ({ ...row, note_map: /** @type {Tonefield[] | null} */ (row.note_map) });

/** The signed-in user's handpans, in their order. */
export async function listMyHandpans() {
  const { data, error } = await supabase
    .from('user_handpans').select('*').eq('user_id', requireUser().id)
    .order('sort_order', { ascending: true }).order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map(asHandpan);
}

/** user_id defaults to the signed-in user. @param {NewHandpan} fields */
export async function insertHandpan(fields) {
  const row = /** @type {TablesInsert<'user_handpans'>} */ ({ user_id: requireUser().id, ...fields });
  const { data, error } = await supabase.from('user_handpans').insert(row).select().single();
  if (error) throw error;
  return asHandpan(data);
}

/** @param {string} id @param {HandpanChanges} changes */
export async function updateHandpan(id, changes) {
  const { error } = await supabase
    .from('user_handpans').update(/** @type {TablesUpdate<'user_handpans'>} */ (changes)).eq('id', id);
  if (error) throw error;
}

/** @param {string} id */
export async function deleteHandpan(id) {
  const { error } = await supabase.from('user_handpans').delete().eq('id', id);
  if (error) throw error;
}

/** The note map as saved now. @param {string} id @returns {Promise<Tonefield[]>} */
export async function loadNoteMap(id) {
  const { data, error } = await supabase.from('user_handpans').select('note_map').eq('id', id).single();
  if (error) throw error;
  return /** @type {Tonefield[] | null} */ (data.note_map) ?? [];
}

/** Its sharing fields as saved now; null if it can't be read. @param {string} id */
export async function loadShareState(id) {
  const { data, error } = await supabase
    .from('user_handpans').select('share_token, is_audio_shared, add_count').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

/** Saves each handpan's sort_order as its place in the list. @param {{ id: string }[]} handpans */
export async function saveHandpanOrder(handpans) {
  const results = await Promise.all(
    handpans.map((hp, i) => supabase.from('user_handpans').update({ sort_order: i }).eq('id', hp.id)));
  const failed = results.find(r => r.error);
  if (failed?.error) throw failed.error;
}

/** Makes one of the signed-in user's handpans the active one. @param {string} id */
export async function setActiveHandpan(id) {
  const off = await supabase.from('user_handpans').update({ is_active: false }).eq('user_id', requireUser().id);
  if (off.error) throw off.error;
  const { error } = await supabase.from('user_handpans').update({ is_active: true }).eq('id', id);
  if (error) throw error;
}
