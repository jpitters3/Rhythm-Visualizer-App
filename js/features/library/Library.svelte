<script>
  import { user, isAdminUser } from '../../core/state.js';
  import { openAuthModal } from '../../core/auth.js';
  import { Bus, BUS_EVENT } from '../../core/bus.js';
  import { navigate, whenRouteReady } from '../../core/router.js';
  import { openComposerToComposition } from '../composer/composer-entry.js';
  import { loadPatternByName, createNewPhrase } from '../studio/controls.js';
  import { fetchFolders, fetchFolderCounts, fetchItems, fetchShared, fetchArchive, fetchClips } from './library-data.js';
  import * as act from './library-actions.js';
  import { childrenOf, pathTo, withDescendants } from './folder-tree.js';
  import { player, stopPlayback } from './clip-session.svelte.js';
  import LibraryCard from './LibraryCard.svelte';
  import FolderCard from './FolderCard.svelte';
  import LibraryMenu from './LibraryMenu.svelte';
  import Clips from './Clips.svelte';

  /** @import { LibraryItem, LibraryFolder, LibraryFolderTab, Clip, PickFolder } from '../../types/app' */
  /**
   * @typedef {import('./library-actions.js').MenuItem} MenuItem
   * @typedef {'phrases' | 'compositions' | 'clips' | 'shared' | 'archive'} Tab
   * @typedef {{ status: 'signedOut' } | { status: 'loading' } | { status: 'error', message: string }
   *   | { status: 'ready', counts: Record<string, number>, items: LibraryItem[], clips: Clip[] }} View
   * @typedef {{ view: View, folders: LibraryFolder[] | null }} Loaded folders: null when the tab has none
   * @typedef {{ pickFolder: PickFolder, isShowing: () => boolean }} Props
   */

  /** @type {Props} */
  let { pickFolder, isShowing } = $props();

  /** @type {{ id: Tab, label: string }[]} */
  const TABS = [
    { id: 'phrases', label: 'Phrases' },
    { id: 'compositions', label: 'Compositions' },
    { id: 'clips', label: 'Clips' },
    { id: 'shared', label: 'Shared with Me' },
    { id: 'archive', label: 'Archive' },
  ];

  /** @type {Tab} */
  let tab = $state('phrases');
  let ascending = $state(false);
  /** The open folder; null = top level */
  /** @type {string | null} */
  let folderId = $state(null);
  /** Every folder of the tab, at any depth */
  /** @type {LibraryFolder[]} */
  let allFolders = $state([]);
  let search = $state('');
  let searchText = $state('');
  const admin = $derived(isAdminUser($user));
  /** @type {View} */
  let view = $state({ status: 'loading' });
  /** @type {{ anchor: HTMLElement, items: MenuItem[] } | null} */
  let menu = $state(null);

  const foldersTab = $derived(tab === 'phrases' || tab === 'compositions');
  /** @type {LibraryFolderTab} */
  const folderTab = $derived.by(() => tab === 'compositions' ? 'compositions' : 'phrases');
  const path = $derived(pathTo(allFolders, folderId));
  // Searching looks in every folder, so no folder cards then
  const shownFolders = $derived.by(() => view.status === 'ready' && !search ? childrenOf(allFolders, folderId) : []);
  /** @type {number | undefined} */
  let searchTimer;
  // A slow load only shows if no newer one (e.g. a tab switch) started while it waited
  let loadSeq = 0;

  /** @param {Tab} t @returns {Promise<Loaded>} */
  async function load(t) {
    const query = { search, folderId, ascending };
    const ready = { status: /** @type {const} */ ('ready'), counts: {}, items: [], clips: [] };
    if (t === 'clips') return { view: { ...ready, clips: await fetchClips() }, folders: null };
    if (t === 'shared') return { view: { ...ready, items: await fetchShared(query) }, folders: null };
    if (t === 'archive') return { view: { ...ready, items: await fetchArchive(ascending) }, folders: null };
    const [folders, counts, items] = await Promise.all([
      fetchFolders(t).catch(() => []),
      search ? {} : fetchFolderCounts(t),
      fetchItems(t, query),
    ]);
    return { view: { ...ready, counts, items }, folders };
  }

  /**
   * Loads what the Library shows. quiet: keep the current cards up while it loads, so only what
   * changed redraws (after an action); otherwise "Loading…" (a new tab, folder or search).
   * @param {{ quiet?: boolean }} [options]
   */
  export async function refresh({ quiet = false } = {}) {
    const seq = ++loadSeq;
    if (!$user) { view = { status: 'signedOut' }; return; }
    if (!quiet || view.status !== 'ready') view = { status: 'loading' };
    /** @type {Loaded} */
    let next;
    try {
      next = await load(tab);
    } catch (err) {
      next = { view: { status: 'error', message: act.messageOf(err) }, folders: null };
    }
    if (seq !== loadSeq) return;
    if (next.folders) {
      allFolders = next.folders;
      // The open folder was deleted or moved away elsewhere
      if (folderId && !allFolders.some(f => f.id === folderId)) folderId = null;
    }
    view = next.view;
  }

  // Another user signs in or out: reload if on screen, else the next visit loads
  const userId = $derived($user?.id ?? null);
  let seenUser = $user?.id ?? null;
  $effect(() => {
    if (userId === seenUser) return;
    seenUser = userId;
    if (!userId || isShowing()) refresh();
  });

  /** @param {string} id */
  export function openTab(id) {
    const found = TABS.find(t => t.id === id);
    if (!found) return;
    tab = found.id;
    folderId = null;
    search = searchText = '';
    refresh();
  }

  /** @param {string | null} id */
  function openFolder(id) {
    folderId = id;
    refresh();
  }

  function onSearchInput() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { search = searchText.trim(); refresh(); }, 250);
  }

  /** Reloads, keeping the cards up, once an action changed something. @param {Promise<boolean>} done */
  async function reloadAfter(done) {
    if (await done) refresh({ quiet: true });
  }

  // Moves show at once and save behind the scenes; a failed save reloads to put things back.
  /** @param {Promise<boolean>} saved */
  async function revertIfFailed(saved) {
    if (!await saved) refresh({ quiet: true });
  }

  /** @param {LibraryItem} item @param {string | null} targetId */
  function moveItemTo(item, targetId) {
    if (view.status !== 'ready') return;
    loadSeq++; // a load already under way would bring back the old place
    const leavesView = !search && targetId !== folderId;
    if (leavesView) view.items = view.items.filter(i => i.key !== item.key);
    if (targetId) view.counts[targetId] = (view.counts[targetId] || 0) + 1;
    revertIfFailed(act.moveItem(item, targetId));
  }

  /** @param {LibraryFolder} f @param {string | null} targetId */
  function moveFolderTo(f, targetId) {
    // Not into itself or one of its own subfolders
    if (f.parent_id === targetId || (targetId && withDescendants(allFolders, f.id).has(targetId))) return;
    loadSeq++;
    const moving = allFolders.find(x => x.id === f.id);
    if (moving) moving.parent_id = targetId;
    revertIfFailed(act.moveFolder(f, targetId));
  }

  /** @param {LibraryItem} item */
  function openItem(item) {
    window.location.hash = '#studio';
    if (item.kind === 'phrase') setTimeout(() => loadPatternByName(item.name), 120);
    else setTimeout(() => openComposerToComposition(item.id), 120);
  }

  /** @param {LibraryItem} item */
  function moveTo(item) {
    pickFolder(item.kind === 'phrase' ? 'phrases' : 'compositions', (to) => moveItemTo(item, to));
  }

  /** @param {LibraryItem} item @returns {MenuItem[]} */
  function itemMenu(item) {
    if (tab === 'archive') return [
      { label: 'Restore', action: () => reloadAfter(act.restoreItem(item)) },
      { label: 'Delete', danger: true, action: () => reloadAfter(act.deleteItem(item)) },
    ];
    return [
      ...(item.kind === 'phrase' ? [{ label: 'Share', action: () => act.sharePhrase(item) }] : []),
      { label: 'Rename', action: () => reloadAfter(act.renameItem(item)) },
      { label: 'Move…', action: () => moveTo(item) },
      ...(item.kind === 'phrase' ? [{ label: 'Duplicate', action: () => reloadAfter(act.duplicatePhrase(item)) }] : []),
      { label: 'Archive', action: () => reloadAfter(act.archiveItem(item)) },
      { label: 'Delete', danger: true, action: () => reloadAfter(act.deleteItem(item)) },
    ];
  }

  /** @param {LibraryFolder} f @returns {MenuItem[]} */
  function folderMenu(f) {
    return [
      { label: 'Rename', action: () => reloadAfter(act.renameFolder(f)) },
      { label: 'Move…', action: () => pickFolder(folderTab, (to) => moveFolderTo(f, to), { movingFolder: f.id }) },
      { label: 'Delete folder', danger: true,
        action: () => reloadAfter(act.deleteFolder(folderTab, f, allFolders.find(p => p.id === f.parent_id))) },
    ];
  }

  /** @param {Clip} clip @returns {MenuItem[]} */
  function clipMenu(clip) {
    return [
      // Chord listen is admin-only until it ships
      ...(admin ? [{ label: 'Build notation in Listen', action: () => openClipInListen(clip) }] : []),
      { label: 'Rename', action: () => reloadAfter(act.renameClip(clip)) },
      { label: 'Share (7-day link)', action: () => act.shareClip(clip) },
      { label: 'Delete', danger: true, action: () => reloadAfter(deleteClip(clip)) },
    ];
  }

  /** @param {Clip} clip */
  async function deleteClip(clip) {
    const deleted = await act.deleteClip(clip);
    if (deleted && player.clipId === clip.id) stopPlayback();
    return deleted;
  }

  // Listen plays the clip through its listening engine (js/features/listen/chord-listen.js)
  /** @param {Clip} clip */
  async function openClipInListen(clip) {
    stopPlayback();
    // Listen must be listening before the clip is sent; a failed load is reported once we navigate
    if (await whenRouteReady('listen').then(() => true, () => false)) Bus.emit(BUS_EVENT.OPEN_CLIP_IN_LISTEN, { clip });
    navigate('listen');
  }

  /** A card or folder dropped on a folder. @param {string} key @param {string} targetId */
  function dropOnFolder(key, targetId) {
    if (key.startsWith('f:')) {
      const moving = allFolders.find(f => `f:${f.id}` === key);
      if (moving) moveFolderTo(moving, targetId);
      return;
    }
    const item = view.status === 'ready' && view.items.find(i => i.key === key);
    if (item) moveItemTo(item, targetId);
  }

  async function createFirstPhrase() {
    if (await createNewPhrase()) window.location.hash = '#studio';
  }

  async function openProgressions() {
    const m = await import('../admin/progressions.js');
    m.initProgressions();
    m.openProgressions();
  }
</script>

<div class="library-header">
  <h1>Library</h1>
  <div class="library-controls">
    <button id="librarySortOrder" class="library-sort-order-btn"
      onclick={() => { ascending = !ascending; refresh(); }}>{ascending ? 'Oldest first' : 'Newest first'}</button>
    <!-- visibility, not display: the button keeps its space so the header doesn't reflow between tabs -->
    <button id="libraryNewFolder" class="library-new-folder-btn"
      style:visibility={view.status !== 'signedOut' && foldersTab ? null : 'hidden'}
      onclick={() => reloadAfter(act.createFolder(folderTab, folderId))}>+ New Folder</button>
    {#if admin}
      <button id="openProgressionsBtn" onclick={openProgressions}>🧩 Progressions</button>
    {/if}
  </div>
</div>

<div class="library-tabs">
  {#each TABS as t (t.id)}
    <button class="library-tab" class:active={tab === t.id} data-tab={t.id} onclick={() => openTab(t.id)}>{t.label}</button>
  {/each}
  <div class="library-search-row" style:visibility={tab === 'archive' || tab === 'clips' ? 'hidden' : null}>
    <input type="search" id="librarySearch" class="library-search-input" placeholder="Search…" name="search-nofill"
      autocomplete="off" bind:value={searchText} oninput={onSearchInput}>
  </div>
</div>

{#if path.length && foldersTab && view.status !== 'signedOut'}
  <nav id="libraryBreadcrumb" class="library-breadcrumb" aria-label="Folder path">
    <button class="lib-crumb-root" onclick={() => openFolder(null)}>Library</button>
    {#each path as f, i (f.id)}
      <span class="lib-crumb-sep">›</span>
      {#if i < path.length - 1}
        <button class="lib-crumb-link" onclick={() => openFolder(f.id)}>{f.name}</button>
      {:else}
        <span class="lib-crumb-current">{f.name}</span>
      {/if}
    {/each}
  </nav>
{/if}

<div id="libraryFolders" class="library-folders-section">
  {#if view.status === 'ready' && shownFolders.length}
    <div class="lib-folders-row">
      {#each shownFolders as f (f.id)}
        <FolderCard folder={f} count={view.counts[f.id] || 0} subfolders={childrenOf(allFolders, f.id).length}
          draggable={!search} onopen={() => openFolder(f.id)}
          onmenu={(anchor) => { menu = { anchor, items: folderMenu(f) }; }}
          ondropitem={(key) => dropOnFolder(key, f.id)} />
      {/each}
    </div>
  {/if}
</div>

<div id="libraryGrid" class="library-grid" class:clips-view={tab === 'clips' && view.status === 'ready'}>
  {#if view.status === 'signedOut'}
    <div class="library-empty">
      <p>Sign in to view your phrases and compositions.</p>
      <button id="librarySignInBtn" class="primary-btn" onclick={openAuthModal}>Sign In</button>
    </div>
  {:else if view.status === 'loading'}
    <div class="library-empty">Loading…</div>
  {:else if view.status === 'error'}
    <div class="library-empty">Could not load your {tab === 'clips' ? 'clips' : 'library'}: {view.message}</div>
  {:else if tab === 'clips'}
    <Clips clips={view.clips} onsaved={() => refresh({ quiet: true })}
      onmenu={(anchor, clip) => { menu = { anchor, items: clipMenu(clip) }; }} />
  {:else if view.items.length}
    {#each view.items as item (item.key)}
      <LibraryCard {item} draggable={foldersTab} onopen={() => openItem(item)}
        onmenu={(anchor) => { menu = { anchor, items: itemMenu(item) }; }} />
    {/each}
  {:else if tab === 'archive'}
    <div class="library-empty"><p>Archive is empty.</p></div>
  {:else if tab === 'shared'}
    <div class="library-empty">
      <p>No shared phrases saved yet.</p>
      <span class="library-empty-hint">When someone shares a pattern with you, use "Save a copy" to store it here.</span>
    </div>
  {:else if !shownFolders.length}
    {#if tab === 'phrases' && !folderId}
      <div class="library-empty">
        <p>No phrases saved yet.</p>
        <button id="libraryCreatePhraseBtn" class="primary-btn" onclick={createFirstPhrase}>+ Create New Phrase</button>
      </div>
    {:else}
      <div class="library-empty">No {tab} {folderId ? 'in this folder' : 'saved yet'}.</div>
    {/if}
  {/if}
</div>

{#if menu}
  {#key menu}
    <LibraryMenu anchor={menu.anchor} items={menu.items} onclose={() => { menu = null; }} />
  {/key}
{/if}
