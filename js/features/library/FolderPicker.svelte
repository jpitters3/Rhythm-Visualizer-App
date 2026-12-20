<script>
  import { fetchFolders } from './library-data.js';

  /** @import { LibraryFolder, LibraryFolderTab } from '../../types/app' */
  /**
   * @typedef {(folderId: string | null) => void} OnSelect
   */

  let shown = $state(false);
  /** @type {LibraryFolder[] | null} null while loading */
  let folders = $state(null);
  /** @type {OnSelect} */
  let onSelect = () => {};
  let request = 0;

  /** @param {LibraryFolderTab} tab @param {OnSelect} select */
  export async function open(tab, select) {
    const mine = ++request;
    onSelect = select;
    folders = null;
    shown = true;
    // A stuck request must not leave it on "Loading…"
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000));
    /** @type {LibraryFolder[]} */
    let found = [];
    try {
      found = await Promise.race([fetchFolders(tab), timeout]);
    } catch (err) {
      console.error('[Library] Failed to load folders:', err);
    }
    if (mine === request) folders = found;
  }

  /** @param {string | null} folderId */
  function choose(folderId) {
    shown = false;
    onSelect(folderId);
  }
</script>

{#if shown}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="lib-picker-backdrop" style:display="flex" onclick={(e) => { if (e.target === e.currentTarget) shown = false; }}>
    <div class="lib-picker">
      <div class="lib-picker-header">
        <span>Move to folder</span>
        <button class="lib-picker-close" onclick={() => { shown = false; }}>✕</button>
      </div>
      <div class="lib-picker-list">
        {#if folders === null}
          <p class="lib-picker-empty">Loading…</p>
        {:else}
          <button class="lib-picker-item" onclick={() => choose(null)}><span class="lib-picker-item-icon">📂</span>No folder (root)</button>
          {#each folders as folder (folder.id)}
            <button class="lib-picker-item" onclick={() => choose(folder.id)}><span class="lib-picker-item-icon">📁</span>{folder.name}</button>
          {:else}
            <p class="lib-picker-empty">No folders found</p>
          {/each}
        {/if}
      </div>
    </div>
  </div>
{/if}
