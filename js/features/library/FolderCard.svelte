<script>
  /** @import { LibraryFolder } from '../../types/app' */
  /**
   * @typedef {{ folder: LibraryFolder, count: number, subfolders: number, draggable: boolean,
   *   onopen: () => void, onmenu: (anchor: HTMLElement) => void, ondropitem: (key: string) => void }} Props
   */
  /** @type {Props} */
  let { folder, count, subfolders, draggable, onopen, onmenu, ondropitem } = $props();
  let over = $state(false);
  let dragging = $state(false);

  const contents = $derived([
    `${count} item${count !== 1 ? 's' : ''}`,
    ...(subfolders ? [`${subfolders} folder${subfolders !== 1 ? 's' : ''}`] : []),
  ].join(', '));

  /** @param {DragEvent} e */
  function onDragStart(e) {
    if (!e.dataTransfer) return;
    e.dataTransfer.setData('application/json', JSON.stringify({ key: `f:${folder.id}` }));
    e.dataTransfer.effectAllowed = 'move';
    dragging = true;
  }

  /** @param {DragEvent} e */
  function onDrop(e) {
    e.preventDefault();
    over = false;
    try {
      const { key } = JSON.parse(e.dataTransfer?.getData('application/json') || '{}');
      if (key) ondropitem(key);
    } catch { /* not a Library card */ }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="lib-folder-card" class:drag-over={over && !dragging} class:dragging {draggable} onclick={onopen}
  ondragstart={draggable ? onDragStart : undefined} ondragend={() => { dragging = false; }}
  ondragover={(e) => { e.preventDefault(); over = true; }}
  ondragenter={(e) => e.preventDefault()}
  ondragleave={() => { over = false; }}
  ondrop={onDrop}>
  <div class="lib-folder-icon-wrap">
    <svg class="lib-folder-svg" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M2 8a2 2 0 012-2h4.17a2 2 0 011.42.59l1.41 1.41H20a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V8z" fill="currentColor"/>
    </svg>
  </div>
  <div class="lib-folder-info">
    <div class="lib-folder-name">{folder.name}</div>
    <div class="lib-folder-count">{contents}</div>
  </div>
  <button class="lib-menu-btn" title="More options"
    onclick={(e) => { e.stopPropagation(); onmenu(e.currentTarget); }}>⋯</button>
</div>
