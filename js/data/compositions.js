// Every query on compositions and their sections. Each throws on failure;
// a section's pattern_snapshot is cast to PhraseState here, once.
import { supabase } from '../core/supabase-client.js';
import { requireUser } from '../core/state.js';

/** @import { PhraseState, Composition, CompositionSection, CompositionRow } from '../types/app' */
/** @import { Tables, TablesInsert, TablesUpdate } from '../types/database' */
/** @typedef {{ search: string, folderId: string | null, ascending: boolean }} FolderQuery */

/** @param {Tables<'composition_sections'>} s @returns {CompositionSection} */
const asSection = s => ({ ...s, pattern_snapshot: /** @type {PhraseState | null} */ (s.pattern_snapshot) });

/** Its sections in order, as `sections`. @param {Tables<'compositions'> & { composition_sections: Tables<'composition_sections'>[] }} row @returns {Composition} */
function withSections({ composition_sections, ...comp }) {
  return { ...comp, sections: composition_sections.map(asSection).sort((a, b) => a.position - b.position) };
}

const LIBRARY_COLUMNS = 'id, title, created_at, composition_sections(position, type, pattern_snapshot)';

// ===== Compositions =====

/** The user's compositions (not share snapshots), newest first. @returns {Promise<Composition[]>} */
export async function listMyCompositions() {
  const { data, error } = await supabase
    .from('compositions').select('*, composition_sections(*)')
    .eq('user_id', requireUser().id).eq('is_snapshot', false).order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map(withSections);
}

/** @returns {Promise<{ id: string, title: string }[]>} newest first */
export async function listCompositionTitles() {
  const { data, error } = await supabase
    .from('compositions').select('id, title')
    .eq('user_id', requireUser().id).eq('is_snapshot', false).order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** Yours, or one shared with a link; null if it can't be read. @param {string} id @returns {Promise<Composition | null>} */
export async function loadComposition(id) {
  const { data, error } = await supabase.from('compositions').select('*, composition_sections(*)').eq('id', id).maybeSingle();
  if (error) throw error;
  return data && withSections(data);
}

/** The composition a share link names; null if it's no longer shared. @param {string} token @returns {Promise<Composition | null>} */
export async function loadSharedComposition(token) {
  const { data, error } = await supabase
    .from('compositions').select('*, composition_sections(*)').eq('share_token', token).maybeSingle();
  if (error) throw error;
  return data && withSections(data);
}

/** @param {string} id @returns {Promise<string | null>} */
export async function shareTokenOf(id) {
  const { data, error } = await supabase.from('compositions').select('share_token').eq('id', id).single();
  if (error) throw error;
  return data.share_token;
}

/**
 * A new composition, with no sections. user_id defaults to the signed-in user.
 * @param {Omit<TablesInsert<'compositions'>, 'user_id'> & { user_id?: string }} fields
 * @returns {Promise<Composition>}
 */
export async function insertComposition(fields) {
  const { data, error } = await supabase
    .from('compositions').insert({ user_id: requireUser().id, ...fields }).select().single();
  if (error) throw error;
  return { ...data, sections: [] };
}

/** @param {string} id @param {string} title */
export async function renameComposition(id, title) {
  const { error } = await supabase
    .from('compositions').update({ title, updated_at: new Date().toISOString() }).eq('id', id).eq('user_id', requireUser().id);
  if (error) throw error;
}

/** @param {string} id */
export async function deleteComposition(id) {
  const { error } = await supabase.from('compositions').delete().eq('id', id).eq('user_id', requireUser().id);
  if (error) throw error;
}

// ===== Library lists =====

/** In a folder (null: the top level), or with a search, in every folder. @param {FolderQuery} query @returns {Promise<CompositionRow[]>} */
export async function listCompositionsIn({ search, folderId, ascending }) {
  let q = supabase
    .from('compositions').select(LIBRARY_COLUMNS)
    .eq('user_id', requireUser().id).eq('is_snapshot', false).not('archived', 'is', true)
    .order('created_at', { ascending });
  if (search) q = q.ilike('title', `%${search}%`);
  else q = folderId ? q.eq('folder_id', folderId) : q.is('folder_id', null);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

/** @param {boolean} ascending @returns {Promise<CompositionRow[]>} */
export async function listArchivedCompositions(ascending) {
  const { data, error } = await supabase
    .from('compositions').select(LIBRARY_COLUMNS)
    .eq('user_id', requireUser().id).eq('is_snapshot', false).eq('archived', true)
    .order('created_at', { ascending });
  if (error) throw error;
  return data ?? [];
}

/** How many compositions each folder holds. @returns {Promise<Record<string, number>>} */
export async function countCompositionsByFolder() {
  const { data, error } = await supabase
    .from('compositions').select('folder_id')
    .eq('user_id', requireUser().id).eq('is_snapshot', false).not('folder_id', 'is', null);
  if (error) throw error;
  /** @type {Record<string, number>} */
  const counts = {};
  (data ?? []).forEach(r => { if (r.folder_id) counts[r.folder_id] = (counts[r.folder_id] || 0) + 1; });
  return counts;
}

/** @param {string} id @param {string | null} folderId */
export async function setCompositionFolder(id, folderId) {
  const { error } = await supabase
    .from('compositions').update({ folder_id: folderId }).eq('id', id).eq('user_id', requireUser().id);
  if (error) throw error;
}

/** @param {string} id @param {boolean} archived */
export async function setCompositionArchived(id, archived) {
  const { error } = await supabase
    .from('compositions').update({ archived }).eq('id', id).eq('user_id', requireUser().id);
  if (error) throw error;
}

/** Moves a folder's compositions to another folder (null: the top level). @param {string} fromId @param {string | null} toId */
export async function moveCompositionsBetweenFolders(fromId, toId) {
  const { error } = await supabase
    .from('compositions').update({ folder_id: toId }).eq('user_id', requireUser().id).eq('folder_id', fromId);
  if (error) throw error;
}

// ===== Sections =====

/** @param {TablesInsert<'composition_sections'>} row @returns {Promise<CompositionSection>} */
export async function insertSection(row) {
  const { data, error } = await supabase.from('composition_sections').insert(row).select().single();
  if (error) throw error;
  return asSection(data);
}

/** In position order. @param {TablesInsert<'composition_sections'>[]} rows @returns {Promise<CompositionSection[]>} */
export async function insertSections(rows) {
  if (!rows.length) return [];
  const { data, error } = await supabase.from('composition_sections').insert(rows).select();
  if (error) throw error;
  return data.map(asSection).sort((a, b) => a.position - b.position);
}

/** @param {string} id @param {TablesUpdate<'composition_sections'>} changes */
export async function updateSection(id, changes) {
  const { error } = await supabase.from('composition_sections').update(changes).eq('id', id);
  if (error) throw error;
}

/** @param {string} id */
export async function deleteSection(id) {
  const { error } = await supabase.from('composition_sections').delete().eq('id', id);
  if (error) throw error;
}

/** Saves each section's position. @param {{ id: string, position: number }[]} sections */
export async function saveSectionPositions(sections) {
  const results = await Promise.all(
    sections.map(s => supabase.from('composition_sections').update({ position: s.position }).eq('id', s.id)));
  const failed = results.find(r => r.error);
  if (failed?.error) throw failed.error;
}

/** What an assignment shows of a composition's sections, in order. @param {string} compositionId */
export async function listSectionSummaries(compositionId) {
  const { data, error } = await supabase
    .from('composition_sections').select('id, type, title, phrase_name, color, position')
    .eq('composition_id', compositionId).order('position');
  if (error) throw error;
  return data ?? [];
}
