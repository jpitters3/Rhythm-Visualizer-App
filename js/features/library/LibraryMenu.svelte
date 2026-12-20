<script>
  /**
   * @typedef {import('./library-actions.js').MenuItem} MenuItem
   * @typedef {{ anchor: HTMLElement, items: MenuItem[], onclose: () => void }} Props
   */
  /** @type {Props} */
  let { anchor, items, onclose } = $props();
  /** @type {HTMLDivElement | undefined} */
  let menu = $state();
  let position = $state({ top: 0, left: 0, measured: false });

  // Below the ⋯ button, right edges aligned; above it if there's no room below
  $effect(() => {
    if (!menu) return;
    const a = anchor.getBoundingClientRect();
    const m = menu.getBoundingClientRect();
    let top = a.bottom + 6;
    if (top + m.height > window.innerHeight - 8) top = a.top - m.height - 6;
    position = { top, left: Math.max(8, a.right - m.width), measured: true };
  });

  // On <body>, like the Studio's menus, so no scrolling or stacking parent can clip it
  /** @param {HTMLElement} node */
  function onBody(node) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }

  /** @param {MouseEvent} e */
  function onDocumentClick(e) {
    const target = /** @type {Element} */ (e.target);
    if (!target.closest('#libContextMenu') && !target.closest('.lib-menu-btn')) onclose();
  }
</script>

<svelte:document onclick={onDocumentClick} />

<div id="libContextMenu" class="lib-context-menu" bind:this={menu} use:onBody
  style:display="block" style:position="fixed" style:top="{position.top}px" style:left="{position.left}px"
  style:visibility={position.measured ? null : 'hidden'}>
  {#each items as item (item.label)}
    <button class="lib-context-item" class:danger={item.danger}
      onclick={(e) => { e.stopPropagation(); onclose(); item.action(); }}>{item.label}</button>
  {/each}
</div>
