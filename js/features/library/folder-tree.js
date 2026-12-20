// Folders inside folders: library_folders.parent_id links each to its parent (null = top level).
/** @import { LibraryFolder } from '../../types/app' */

/** @param {LibraryFolder[]} folders @param {string | null} parentId */
export function childrenOf(folders, parentId) {
  return folders.filter(f => f.parent_id === parentId);
}

/** The folders from the top level down to this one. @param {LibraryFolder[]} folders @param {string | null} id */
export function pathTo(folders, id) {
  /** @type {LibraryFolder[]} */
  const path = [];
  let folder = folders.find(f => f.id === id);
  while (folder && !path.includes(folder)) {
    path.unshift(folder);
    folder = folders.find(f => f.id === folder?.parent_id);
  }
  return path;
}

/** A folder and everything inside it, at any depth. @param {LibraryFolder[]} folders @param {string} id */
export function withDescendants(folders, id) {
  const ids = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const f of folders) {
      if (f.parent_id && ids.has(f.parent_id) && !ids.has(f.id)) { ids.add(f.id); grew = true; }
    }
  }
  return ids;
}

/** Every folder in tree order, with its depth. @param {LibraryFolder[]} folders */
export function flattenTree(folders) {
  /** @type {{ folder: LibraryFolder, depth: number }[]} */
  const rows = [];
  /** @param {string | null} parentId @param {number} depth */
  const walk = (parentId, depth) => {
    for (const folder of childrenOf(folders, parentId)) {
      rows.push({ folder, depth });
      walk(folder.id, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}
