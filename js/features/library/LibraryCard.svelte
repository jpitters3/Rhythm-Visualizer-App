<script>
  import { renderThumbnail } from '../../ui/pattern-thumbnail.js';

  /** @import { LibraryItem } from '../../types/app' */
  /**
   * @typedef {{ item: LibraryItem, draggable: boolean, onopen: () => void, onmenu: (anchor: HTMLElement) => void }} Props
   */
  /** @type {Props} */
  let { item, draggable, onopen, onmenu } = $props();
  let dragging = $state(false);

  const dateText = $derived(item.date
    ? new Date(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : '');

  /** @param {HTMLCanvasElement} canvas @param {any} patternData */
  function thumbnail(canvas, patternData) {
    requestAnimationFrame(() => renderThumbnail(canvas, patternData));
  }

  /** @param {DragEvent} e */
  function onDragStart(e) {
    if (!e.dataTransfer) return;
    e.dataTransfer.setData('application/json', JSON.stringify({ key: item.key }));
    e.dataTransfer.effectAllowed = 'move';
    dragging = true;
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="library-card" class:dragging {draggable} style:cursor="pointer"
  ondragstart={draggable ? onDragStart : undefined} ondragend={() => { dragging = false; }}
  onclick={onopen}>
  <div class="library-thumb-wrap">
    <canvas class="library-thumbnail" width="320" height="180" use:thumbnail={item.patternData}></canvas>
    <button class="lib-menu-btn" title="More options"
      onclick={(e) => { e.stopPropagation(); onmenu(e.currentTarget); }}>⋯</button>
  </div>
  <div class="library-card-body">
    <div class="library-card-title">{item.title}</div>
    <div class="library-card-meta">{dateText}</div>
  </div>
</div>
