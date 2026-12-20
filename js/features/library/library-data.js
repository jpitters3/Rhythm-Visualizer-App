// The Library's reads and writes. Each returns plain data; the components decide what to show.
import { supabase } from '../../core/supabase-client.js';
import { requireUser } from '../../core/state.js';

/** @import { PhraseState, LibraryFolderTab, LibraryFolder, Clip, PhraseRow, CompositionRow, PhraseItem, CompositionItem, LibraryItem } from '../../types/app' */
/** @typedef {{ search: string, folderId: string | null, ascending: boolean }} ItemQuery */

// patterns.data and pattern_snapshot hold saved phrases
/** @param {PhraseRow} row @returns {PhraseItem} */
function phraseItem(row) {
  const patternData = /** @type {PhraseState} */ (row.data);
  return { kind: 'phrase', key: `p:${row.name}`, name: row.name, title: row.name, date: row.updated_at, patternData };
}

/** @param {CompositionRow} row @returns {CompositionItem} */
function compositionItem(row) {
  const sections = [...(row.composition_sections || [])].sort((a, b) => a.position - b.position);
  const firstPhrase = sections.find(s => s.type === 'phrase' && s.pattern_snapshot);
  return {
    kind: 'composition', key: `c:${row.id}`, id: row.id, title: row.title || 'Untitled',
    date: row.created_at, patternData: /** @type {PhraseState | null} */ (firstPhrase?.pattern_snapshot ?? null),
  };
}

/** Every folder of a tab, at any depth. @param {LibraryFolderTab} tab @returns {Promise<LibraryFolder[]>} */
export async function fetchFolders(tab) {
  const { data, error } = await supabase
    .from('library_folders')
    .select('id, name, parent_id')
    .eq('tab', tab)
    .order('name');
  if (error) throw error;
  return data || [];
}

/** @param {LibraryFolderTab} tab @returns {Promise<Record<string, number>>} */
export async function fetchFolderCounts(tab) {
  const { data } = tab === 'phrases'
    ? await supabase.from('patterns').select('folder_id').not('folder_id', 'is', null)
    : await supabase.from('compositions').select('folder_id').not('folder_id', 'is', null).eq('is_snapshot', false);
  /** @type {Record<string, number>} */
  const counts = {};
  (data || []).forEach(r => { if (r.folder_id) counts[r.folder_id] = (counts[r.folder_id] || 0) + 1; });
  return counts;
}

/**
 * A tab's items: in the open folder, at the top level, or (when searching) in every folder.
 * @param {LibraryFolderTab} tab @param {ItemQuery} query @returns {Promise<LibraryItem[]>}
 */
export async function fetchItems(tab, { search, folderId, ascending }) {
  if (tab === 'compositions') {
    let q = supabase
      .from('compositions')
      .select('id, title, created_at, folder_id, composition_sections(position, type, pattern_snapshot)')
      .eq('is_snapshot', false)
      .not('archived', 'is', true)
      .order('created_at', { ascending });
    if (search) q = q.ilike('title', `%${search}%`);
    else q = folderId ? q.eq('folder_id', folderId) : q.is('folder_id', null);
    const { data, error } = await q;
    if (error) throw error;
    return (data || []).map(compositionItem);
  }
  let q = supabase
    .from('patterns')
    .select('name, data, updated_at, folder_id')
    .eq('user_id', requireUser().id)
    .not('archived', 'is', true)
    .order('updated_at', { ascending });
  if (search) q = q.ilike('name', `%${search}%`);
  else q = folderId ? q.eq('folder_id', folderId) : q.is('folder_id', null);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []).map(phraseItem);
}

/** Phrases saved from someone else's share link. @param {ItemQuery} query */
export async function fetchShared({ search, ascending }) {
  let q = supabase
    .from('patterns')
    .select('name, data, updated_at')
    .eq('user_id', requireUser().id)
    .eq('source', 'shared')
    .not('archived', 'is', true)
    .order('updated_at', { ascending });
  if (search) q = q.ilike('name', `%${search}%`);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []).map(phraseItem);
}

/** @param {boolean} ascending @returns {Promise<LibraryItem[]>} */
export async function fetchArchive(ascending) {
  const [phrases, compositions] = await Promise.all([
    supabase
      .from('patterns')
      .select('name, data, updated_at')
      .eq('user_id', requireUser().id)
      .eq('archived', true)
      .order('updated_at', { ascending }),
    supabase
      .from('compositions')
      .select('id, title, created_at, composition_sections(position, type, pattern_snapshot)')
      .eq('is_snapshot', false)
      .eq('archived', true)
      .order('created_at', { ascending }),
  ]);
  return [...(phrases.data || []).map(phraseItem), ...(compositions.data || []).map(compositionItem)];
}

/** @returns {Promise<Clip[]>} */
export async function fetchClips() {
  const { data, error } = await supabase
    .from('clips')
    .select('id, title, audio_url, duration_secs, created_at')
    .eq('user_id', requireUser().id)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

// ===== Writes (each resolves to an error message, or null) =====

/** @param {{ error: { message: string } | null }} result */
const errorOf = ({ error }) => error?.message ?? null;

/** @param {LibraryItem} item @param {string | null} folderId */
export async function moveItem(item, folderId) {
  const q = item.kind === 'phrase'
    ? supabase.from('patterns').update({ folder_id: folderId }).eq('name', item.name).eq('user_id', requireUser().id)
    : supabase.from('compositions').update({ folder_id: folderId }).eq('id', item.id);
  return errorOf(await q);
}

/** @param {LibraryItem} item @param {boolean} archived */
export async function setArchived(item, archived) {
  const q = item.kind === 'phrase'
    ? supabase.from('patterns').update({ archived }).eq('name', item.name)
    : supabase.from('compositions').update({ archived }).eq('id', item.id);
  return errorOf(await q);
}

/** @param {string} id @param {string} title */
export async function renameComposition(id, title) {
  return errorOf(await supabase.from('compositions').update({ title, updated_at: new Date().toISOString() }).eq('id', id));
}

/** @param {string} id */
export async function deleteComposition(id) {
  return errorOf(await supabase.from('compositions').delete().eq('id', id));
}

/** @param {LibraryFolderTab} tab @param {string} name @param {string | null} parentId */
export async function createFolder(tab, name, parentId) {
  return errorOf(await supabase.from('library_folders').insert({ user_id: requireUser().id, name, tab, parent_id: parentId }));
}

/** @param {string} id @param {string} name */
export async function renameFolder(id, name) {
  return errorOf(await supabase.from('library_folders').update({ name }).eq('id', id));
}

/** @param {string} id @param {string | null} parentId */
export async function moveFolder(id, parentId) {
  return errorOf(await supabase.from('library_folders').update({ parent_id: parentId }).eq('id', id));
}

/** What was inside (items and folders) moves up to the folder's parent. @param {LibraryFolderTab} tab @param {LibraryFolder} folder */
export async function deleteFolder(tab, folder) {
  const up = folder.parent_id;
  const items = tab === 'phrases'
    ? await supabase.from('patterns').update({ folder_id: up }).eq('folder_id', folder.id)
    : await supabase.from('compositions').update({ folder_id: up }).eq('folder_id', folder.id);
  const subfolders = await supabase.from('library_folders').update({ parent_id: up }).eq('parent_id', folder.id);
  return errorOf(items) ?? errorOf(subfolders) ?? errorOf(await supabase.from('library_folders').delete().eq('id', folder.id));
}

/** A public link to a phrase, reusing its share id if it has one. @param {string} name @param {PhraseState} patternData */
export async function sharePhraseLink(name, patternData) {
  const userId = requireUser().id;
  const { data: existing } = await supabase
    .from('shared_patterns').select('share_id').eq('user_id', userId).eq('name', name).maybeSingle();
  const shareId = existing?.share_id || crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const { error } = await supabase.from('shared_patterns').upsert(
    { user_id: userId, name, pattern_json: patternData, share_id: shareId, is_public: true },
    { onConflict: 'user_id,name' });
  if (error) return null;
  return `${location.origin}${location.pathname}?share=${encodeURIComponent(shareId)}`;
}

/** @param {string} id @param {string} title */
export async function renameClip(id, title) {
  return errorOf(await supabase.from('clips').update({ title }).eq('id', id));
}

/** @param {Clip} clip */
export async function deleteClip(clip) {
  if (clip.audio_url) await supabase.storage.from('user-clips').remove([clip.audio_url]);
  return errorOf(await supabase.from('clips').delete().eq('id', clip.id));
}

/** A 7-day link to a clip's audio. @param {Clip} clip */
export async function shareClipLink(clip) {
  if (!clip.audio_url) return null;
  const { data } = await supabase.storage.from('user-clips').createSignedUrl(clip.audio_url, 604800);
  return data?.signedUrl ?? null;
}
