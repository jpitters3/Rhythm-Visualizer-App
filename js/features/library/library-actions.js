// What the Library's menus do: ask, write, report. Each resolves to true when the Library should reload.
import { alert, confirm, prompt } from '../../ui/alert.js';
import { dbDeletePattern, dbRenamePattern, dbSavePattern, dbListPatternNames } from '../../engine/pattern-crud.js';
import { showShareLinkModal } from '../studio/share-patterns.js';
import * as data from './library-data.js';

/** @import { LibraryItem, PhraseItem, LibraryFolder, LibraryFolderTab, Clip } from '../../types/app' */

/** @typedef {{ label: string, action: () => void, danger?: boolean }} MenuItem */

/** A trimmed new name, or null if it was cancelled, blank or unchanged. @param {string | null} answer @param {string} [old] */
function newName(answer, old) {
  const name = answer?.trim();
  return name && name !== old ? name : null;
}

/** @param {unknown} err */
export const messageOf = (err) => err instanceof Error ? err.message : String(err);

/** Shows a write's error, if any. @param {string} what @param {string | null} error */
async function reported(what, error) {
  if (error) await alert(`Could not ${what}: ${error}`);
  return !error;
}

/** @param {PhraseItem} item */
export async function sharePhrase(item) {
  const url = await data.sharePhraseLink(item.name, item.patternData);
  if (!url) { await alert('Could not create share link.'); return false; }
  await showShareLinkModal(url, { isPublic: true });
  return false;
}

/** @param {LibraryItem} item */
export async function renameItem(item) {
  if (item.kind === 'composition') {
    const title = newName(window.prompt('Rename composition:', item.title), item.title);
    return !!title && reported('rename', await data.renameComposition(item.id, title));
  }
  const name = newName(window.prompt('Rename phrase:', item.name), item.name);
  if (!name) return false;
  try {
    await dbRenamePattern(item.name, name);
    return true;
  } catch (err) {
    return reported('rename', messageOf(err));
  }
}

/** @param {PhraseItem} item */
export async function duplicatePhrase(item) {
  const name = newName(window.prompt('Duplicate as:', `${item.name} (copy)`));
  if (!name) return false;
  try {
    if ((await dbListPatternNames()).includes(name)) {
      await alert(`A phrase named "${name}" already exists.`);
      return false;
    }
    await dbSavePattern(name, item.patternData, 'manual');
    return true;
  } catch (err) {
    return reported('duplicate', messageOf(err));
  }
}

/** @param {LibraryItem} item */
export async function deleteItem(item) {
  if (!window.confirm(`Delete "${item.title}"? This cannot be undone.`)) return false;
  if (item.kind === 'composition') return reported('delete', await data.deleteComposition(item.id));
  try {
    await dbDeletePattern(item.name);
    return true;
  } catch (err) {
    return reported('delete', messageOf(err));
  }
}

/** @param {LibraryItem} item */
export async function archiveItem(item) {
  return reported('archive', await data.setArchived(item, true));
}

/** @param {LibraryItem} item */
export async function restoreItem(item) {
  return reported('restore', await data.setArchived(item, false));
}

/** @param {LibraryItem} item @param {string | null} folderId */
export async function moveItem(item, folderId) {
  return reported('move', await data.moveItem(item, folderId));
}

/** @param {LibraryFolderTab} tab @param {string | null} parentId */
export async function createFolder(tab, parentId) {
  const name = newName(window.prompt('New folder name:'));
  return !!name && reported('create the folder', await data.createFolder(tab, name, parentId));
}

/** @param {LibraryFolder} folder */
export async function renameFolder(folder) {
  const name = newName(window.prompt('Rename folder:', folder.name), folder.name);
  return !!name && reported('rename the folder', await data.renameFolder(folder.id, name));
}

/** @param {LibraryFolderTab} tab @param {LibraryFolder} folder @param {LibraryFolder | undefined} parent */
export async function deleteFolder(tab, folder, parent) {
  const destination = parent ? `"${parent.name}"` : 'the top level';
  if (!window.confirm(`Delete folder "${folder.name}"?\n\nWhat's inside moves to ${destination}.`)) return false;
  return reported('delete the folder', await data.deleteFolder(tab, folder));
}

/** @param {LibraryFolder} folder @param {string | null} parentId */
export async function moveFolder(folder, parentId) {
  if (parentId === folder.parent_id) return false;
  return reported('move the folder', await data.moveFolder(folder.id, parentId));
}

/** @param {Clip} clip */
export async function renameClip(clip) {
  const title = newName(await prompt('Rename clip:', clip.title), clip.title);
  return !!title && reported('rename', await data.renameClip(clip.id, title));
}

/** @param {Clip} clip */
export async function shareClip(clip) {
  const url = await data.shareClipLink(clip);
  if (!url) { await alert('Could not create share link.'); return false; }
  await showShareLinkModal(url, { isPublic: true });
  return false;
}

/** @param {Clip} clip */
export async function deleteClip(clip) {
  if (!await confirm(`Delete "${clip.title}"?\n\nThis cannot be undone.`)) return false;
  return reported('delete', await data.deleteClip(clip));
}
