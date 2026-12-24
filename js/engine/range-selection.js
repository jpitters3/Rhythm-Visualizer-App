import { activeGrid, gridA, gridB } from './grid-context.js';
import { setLongPressFired } from '../core/state.js';
import { isReviewing } from '../features/coaching/coaching-mode.js';
import { Bus, BUS_EVENT } from '../core/bus.js';
import { MOBILE_MAX_WIDTH } from '../core/config.js';
import { qs, setVisible } from '../core/dom.js';
/** @typedef {import('./grid-context.js').GridContext} GridContext */

function allCells(ctx) {
  return Array.from((ctx || activeGrid).cells);
}

/** @param {number} i */
function clampIndex(i, ctx) {
  const cells = allCells(ctx || activeGrid);
  const max = cells.length - 1;
  return Math.max(0, Math.min(max, i));
}

/** @param {GridContext} ctx */
export function hasRange(ctx) {
  const c = ctx || activeGrid;
  return c.rangeStart !== null && c.rangeEnd !== null;
}

/** @param {GridContext} [ctx] */
export function getRange(ctx) {
  const c = ctx || activeGrid;
  if (!hasRange(c)) return null;
  const a = Math.min(c.rangeStart, c.rangeEnd);
  const b = Math.max(c.rangeStart, c.rangeEnd);
  return { start: a, end: b, length: (b - a + 1) };
}

/** @param {GridContext} [ctx] */
export function clearRange(ctx) {
  const c = ctx || activeGrid;
  c.rangeStart = null;
  c.rangeEnd = null;
  c.anchorIndex = null;
  c.selecting = false;
  updateRangeUI(c);
}

// Local implementation to avoid circular dependency
/** @param {GridContext} ctx */
function applySelectionLocal(i, ctx) {
  const c = ctx || activeGrid;
  c.caretIndex = i;
  const cellList = c.cells;
  let targetCell = null;
  cellList.forEach((cell, idx) => {
    const isSelected = (idx === i);
    cell.classList.toggle('selected', isSelected);
    if (isSelected) targetCell = cell;
  });
  Bus.emit(BUS_EVENT.CARET_CHANGED);
  
  if (targetCell && typeof targetCell.scrollIntoView === 'function') {
    targetCell.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

export function applySelection(i, ctx) {
  applySelectionLocal(i, ctx);
}

/**
 * @param {number} i
 * @param {GridContext} [ctx]
 */
export function setCaret(i, ctx) {
  applySelectionLocal(i, ctx);
}

/**
 * @param {number} a
 * @param {number} b
 * @param {GridContext} ctx
 */
export function setRange(a, b, ctx) {
  const c = ctx || activeGrid;
  c.rangeStart = a;
  c.rangeEnd = b;
  updateRangeUI(c);
}

/** @param {GridContext} ctx */
export function updateRangeHighlight(ctx) {
  const c = ctx || activeGrid;
  const cells = allCells(c);
  cells.forEach(cell => cell.classList.remove('range', 'range-start', 'range-end'));

  const r = getRange(c);
  if (r) {
    for (let i = r.start; i <= r.end; i++) {
      const cell = cells[i];
      if (!cell) continue;
      cell.classList.add('range');
      if (i === r.start) cell.classList.add('range-start');
      if (i === r.end) cell.classList.add('range-end');
    }
  }
}

// The cell edit menu: at the foot of the grid; on a phone, where the grid is short,
// in the handpan's place. Kept by reference: a re-render empties the grid.
/** @type {HTMLElement | null} */
let editMenu = null;
const onPhone = () => window.innerWidth <= MOBILE_MAX_WIDTH;

/** @param {GridContext} c */
function dockEditMenu(c) {
  editMenu ??= document.getElementById('selectionMenuColumn');
  const home = onPhone() ? document.getElementById('panelControlsSlot') : c.container;
  if (editMenu && home && editMenu.parentElement !== home) home.appendChild(editMenu);
}

/** @param {boolean} on */
function panelSelectionMode(on) {
  const panel = qs('.handpan-panel');
  if (!panel || panel.classList.contains('selection-mode') === on) return;
  panel.classList.toggle('selection-mode', on);
}

Bus.on(BUS_EVENT.GRID_RENDERED, () => {
  if (editMenu && !editMenu.hidden) dockEditMenu(activeGrid);
});

/** Shows/hides the cell edit menu.
 * @param {GridContext} ctx
 */
export function showSelectionMenu(ctx) {
  const c = ctx || activeGrid;
  const r = getRange(c);
  const selectionTools = document.getElementById('selectionTools');
  const insertMeasureRow = document.getElementById('insertMeasureRow');
  const selBarText = document.getElementById('selBarText');
  if (!selectionTools || c !== activeGrid) return;

  const count = r ? r.length : 0;
  const showBar = count > 0;
  selectionTools.classList.toggle('visible', showBar);
  insertMeasureRow?.classList.toggle('visible', showBar);
  document.body.classList.toggle('has-selection', showBar);
  if (selBarText) selBarText.textContent = `${count} selected`;
  if (showBar) dockEditMenu(c);
  if (editMenu) setVisible(editMenu, showBar);
  panelSelectionMode(showBar && onPhone());
}

/**
 * Highlight + menu together.
 * @param {GridContext} ctx
 */
export function updateRangeUI(ctx) {
  const c = ctx || activeGrid;
  updateRangeHighlight(c);
  showSelectionMenu(c);
}

// ===== MOBILE LONG-PRESS RANGE SELECTION =====
/** @type {number | null} */
let longPressTimer = null;

function indexFromCellEl(cellEl) {
  return parseInt(cellEl.dataset.index);
}

export function startLongPress(cellEl) {
  clearTimeout(longPressTimer);
  setLongPressFired(false);

  // Resolve context from DOM if possible, or use activeGrid
  let ctx = activeGrid;
  const parent = cellEl.closest('.measures') || cellEl.closest('.secondary-measures');
  if (parent && parent.id === 'measures') ctx = gridA;
  else if (parent) ctx = gridB; // Assuming secondary-measures maps to gridB if needed, or check ID

  const idx = indexFromCellEl(cellEl);
  if (isNaN(idx)) return;

  longPressTimer = setTimeout(() => {
    setLongPressFired(true);

    // If reviewing, don't trigger range selection UI/logic
    if (isReviewing && isReviewing()) {
      if ('vibrate' in navigator) navigator.vibrate(50);
      return;
    }

    ctx.selecting = true;
    if ('vibrate' in navigator) {
      navigator.vibrate(50);
    }
    ctx.anchorIndex = idx;
    setCaret(idx, ctx);
    setRange(idx, idx, ctx);
  }, 450);
}

export function cancelLongPress() {
  clearTimeout(longPressTimer);
  longPressTimer = null;
}

/**
 * @param {Element} cellEl
 * @param {GridContext} ctx
 */
export function updateDragSelectionOver(cellEl, ctx) {
  const c = ctx || activeGrid;
  if (!c.selecting || (c.anchorIndex === null)) return;
  const idx = indexFromCellEl(cellEl);
  if (isNaN(idx)) return;
  setCaret(idx, c);
  setRange(c.anchorIndex, idx, c);
}


