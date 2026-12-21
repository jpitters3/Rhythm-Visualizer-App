// Every query on the user's phrases (the patterns table) and their versions.
// Each throws on failure; patterns.data is cast to PhraseState here, once.
import { supabase } from '../core/supabase-client.js';
import { currentUser, requireUser } from '../core/state.js';

/** @import { PhraseState, PhraseRow, PhraseWithData, SavedPhrase, PhraseVersion } from '../types/app' */
/** @typedef {{ search: string, folderId: string | null, ascending: boolean }} FolderQuery */

const SAVED = 'id, name, updated_at';
const now = () => new Date().toISOString();

// currentUser can lag the live session just after sign-in; without an id a
// query by user_id silently returns nothing
async function sessionUserId() {
  return currentUser?.id ?? (await supabase.auth.getUser()).data?.user?.id;
}

async function ownerId() {
  const id = await sessionUserId();
  if (!id) throw new Error('Not signed in');
  return id;
}

/** @template {{ data: unknown }} R @param {R} row */
const withState = row => ({ ...row, data: /** @type {PhraseState} */ (row.data) });

// ===== Reading =====

/** The user's phrase names, newest first. @returns {Promise<string[]>} */
export async function listPhraseNames() {
  const userId = await sessionUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from('patterns').select('name').eq('user_id', userId).order('updated_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map(r => r.name);
}

/** @returns {Promise<{ id: string, name: string }[]>} newest first */
export async function listPhraseIds() {
  const { data, error } = await supabase
    .from('patterns').select('id, name').eq('user_id', requireUser().id).order('updated_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/**
 * Every phrase with its notes, newest first.
 * @param {{ archived?: boolean }} [options] archived: false leaves archived phrases out
 * @returns {Promise<PhraseWithData[]>}
 */
export async function listPhrasesWithData({ archived = true } = {}) {
  if (!currentUser) return [];
  let q = supabase.from('patterns').select('name, data').eq('user_id', currentUser.id);
  if (!archived) q = q.not('archived', 'is', true);
  const { data, error } = await q.order('updated_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map(withState);
}

/** What opening one of the user's phrases needs; null if there's none. @param {string} name */
export async function loadPhraseRow(name) {
  const { data, error } = await supabase
    .from('patterns').select('id, data, updated_at')
    .eq('user_id', await sessionUserId() ?? '').eq('name', name).maybeSingle();
  if (error) throw error;
  return data && withState(data);
}

/** One of the user's phrases; null if there's none. @param {string} name @returns {Promise<PhraseState | null>} */
export async function loadPhrase(name) {
  const { data, error } = await supabase
    .from('patterns').select('data').eq('user_id', await sessionUserId() ?? '').eq('name', name).maybeSingle();
  if (error) throw error;
  return data && withState(data).data;
}

/**
 * A phrase by name, whoever owns it: a shared composition's sections are opened this way.
 * Goes when they read their section snapshots instead (security audit #6).
 * @param {string} name @returns {Promise<PhraseState | null>}
 */
export async function loadPhraseAnyOwner(name) {
  const { data, error } = await supabase.from('patterns').select('data').eq('name', name).limit(1).maybeSingle();
  if (error) throw error;
  return data && withState(data).data;
}

/** @param {string} name */
export async function phraseExists(name) {
  const { data, error } = await supabase
    .from('patterns').select('name').eq('user_id', await ownerId()).eq('name', name).maybeSingle();
  if (error) throw error;
  return !!data;
}

// ===== Library lists =====

/** In a folder (null: the top level), or with a search, in every folder. @param {FolderQuery} query @returns {Promise<PhraseRow[]>} */
export async function listPhrasesIn({ search, folderId, ascending }) {
  let q = supabase
    .from('patterns').select('name, data, updated_at')
    .eq('user_id', requireUser().id).not('archived', 'is', true).order('updated_at', { ascending });
  if (search) q = q.ilike('name', `%${search}%`);
  else q = folderId ? q.eq('folder_id', folderId) : q.is('folder_id', null);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map(withState);
}

/** Phrases saved from someone else's share link. @param {{ search: string, ascending: boolean }} query @returns {Promise<PhraseRow[]>} */
export async function listSharedPhrases({ search, ascending }) {
  let q = supabase
    .from('patterns').select('name, data, updated_at')
    .eq('user_id', requireUser().id).eq('source', 'shared').not('archived', 'is', true)
    .order('updated_at', { ascending });
  if (search) q = q.ilike('name', `%${search}%`);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map(withState);
}

/** @param {boolean} ascending @returns {Promise<PhraseRow[]>} */
export async function listArchivedPhrases(ascending) {
  const { data, error } = await supabase
    .from('patterns').select('name, data, updated_at')
    .eq('user_id', requireUser().id).eq('archived', true).order('updated_at', { ascending });
  if (error) throw error;
  return (data ?? []).map(withState);
}

/** How many phrases each folder holds. @returns {Promise<Record<string, number>>} */
export async function countPhrasesByFolder() {
  const { data, error } = await supabase
    .from('patterns').select('folder_id').eq('user_id', requireUser().id).not('folder_id', 'is', null);
  if (error) throw error;
  /** @type {Record<string, number>} */
  const counts = {};
  (data ?? []).forEach(r => { if (r.folder_id) counts[r.folder_id] = (counts[r.folder_id] || 0) + 1; });
  return counts;
}

// ===== Writing =====

/** Creates the phrase, or replaces the one of that name. @param {string} name @param {PhraseState} state @param {string} source @returns {Promise<SavedPhrase>} */
export async function upsertPhrase(name, state, source) {
  const { data, error } = await supabase
    .from('patterns')
    .upsert({ user_id: await ownerId(), name, data: state, source, updated_at: now() }, { onConflict: 'user_id,name' })
    .select(SAVED).single();
  if (error) throw error;
  return data;
}

/** A new phrase; fails if the name is taken. @param {string} name @param {PhraseState} state @param {string} source @returns {Promise<SavedPhrase>} */
export async function insertPhrase(name, state, source) {
  const { data, error } = await supabase
    .from('patterns')
    .insert({ user_id: await ownerId(), name, data: state, source, updated_at: now() })
    .select(SAVED).single();
  if (error) throw error;
  return data;
}

/**
 * Saves over a phrase only if it's as it was at updatedAt.
 * @param {string} id @param {string} updatedAt @param {PhraseState} state @param {string} source
 * @returns {Promise<SavedPhrase | null>} null: it changed elsewhere, or is gone
 */
export async function updatePhraseIfUnchanged(id, updatedAt, state, source) {
  const { data, error } = await supabase
    .from('patterns')
    .update({ data: state, source, updated_at: now() })
    .eq('id', id).eq('updated_at', updatedAt)
    .select(SAVED).maybeSingle();
  if (error) throw error;
  return data;
}

/** @param {string} name */
export async function deletePhrase(name) {
  const { error } = await supabase.from('patterns').delete().eq('user_id', await ownerId()).eq('name', name);
  if (error) throw error;
}

/** @param {string} oldName @param {string} newName */
export async function renamePhrase(oldName, newName) {
  const { error } = await supabase
    .from('patterns').update({ name: newName, updated_at: now() }).eq('user_id', await ownerId()).eq('name', oldName);
  if (error) throw error;
}

/** @param {string} name @param {string | null} folderId */
export async function setPhraseFolder(name, folderId) {
  const { error } = await supabase
    .from('patterns').update({ folder_id: folderId }).eq('user_id', requireUser().id).eq('name', name);
  if (error) throw error;
}

/** @param {string} name @param {boolean} archived */
export async function setPhraseArchived(name, archived) {
  const { error } = await supabase
    .from('patterns').update({ archived }).eq('user_id', requireUser().id).eq('name', name);
  if (error) throw error;
}

/** Moves a folder's phrases to another folder (null: the top level). @param {string} fromId @param {string | null} toId */
export async function movePhrasesBetweenFolders(fromId, toId) {
  const { error } = await supabase
    .from('patterns').update({ folder_id: toId }).eq('user_id', requireUser().id).eq('folder_id', fromId);
  if (error) throw error;
}

// ===== Versions (kept by a database trigger, and on Save) =====

/** Newest first, without their notes. @param {string} phraseId @returns {Promise<PhraseVersion[]>} */
export async function listPhraseVersions(phraseId) {
  const { data, error } = await supabase
    .from('pattern_versions').select('id, saved_at, kind').eq('pattern_id', phraseId).order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** @param {string} id @returns {Promise<PhraseState>} */
export async function loadPhraseVersion(id) {
  const { data, error } = await supabase.from('pattern_versions').select('data').eq('id', id).single();
  if (error) throw error;
  return withState(data).data;
}

/** A manual Save keeps the phrase as saved, labelled "Saved". @param {string} phraseId @returns {Promise<boolean>} false: no change since the newest version */
export async function keepPhraseCheckpoint(phraseId) {
  const { data, error } = await supabase.rpc('keep_pattern_checkpoint', { p_pattern_id: phraseId });
  if (error) throw error;
  return data;
}

/** Puts a version back; the phrase as it was is kept as a version first. @param {string} id */
export async function restorePhraseVersion(id) {
  const { error } = await supabase.rpc('restore_pattern_version', { p_version_id: id });
  if (error) throw error;
}
