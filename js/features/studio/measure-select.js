/* Measures, in the Studio's Edit mode: from a measure's number column, select it
   (click / ctrl / shift, or a tap on touch), colour + name + delete it, or drag it
   (handed to measure-reorder). Holding a number turns on multi-select: checkboxes,
   and a tap anywhere on a measure adds or removes it. */
import { gridA, gridB } from '../../engine/grid-context.js';
import { setActiveGrid } from '../../core/state.js';
import { isReviewing } from '../coaching/coaching-mode.js';
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { SECTION_COLORS, setMeasureSections, deleteMeasures } from './measure-actions.js';
import { startMeasureDrag, isMeasureDragging } from './measure-reorder.js';
import { show, hide, isHidden, qs } from '../../core/dom.js';

const LONG_PRESS_MS = 450;
const DRAG_PX = 6;
// Inside a card, these keep their own behaviour (cells, legend buttons…)
const NOT_CHROME = '.cell, .grid, button, input, a, .notation-legend';
const HANDLE = '.measure-num'; // a measure is picked up only by its number column

const sel = { ctx: null, set: new Set(), anchor: null, touch: false, multi: false };
let press = null;
/** @type {HTMLDivElement} */
let pop;

function isTouch(ev) {
  return ev.pointerType === 'touch' || ev.pointerType === 'pen';
}

function canEdit() {
  const body = document.body.classList;
  return body.contains('studio-edit') && !body.contains('present') && !(isReviewing && isReviewing());
}

function rowAt(target, ctx) {
  const row = target.closest?.('.measure-row');
  return row && ctx.container?.contains(row) ? row : null;
}

function rowIndex(row) {
  return Number(row.dataset.measure);
}

// ── Selection ──
function paintSelection() {
  document.body.classList.toggle('measure-multi', sel.multi);
  [gridA, gridB].forEach(ctx => {
    ctx.container?.querySelectorAll('.measure-row').forEach(row => {
      const on = sel.ctx === ctx && sel.set.has(rowIndex(row));
      row.classList.toggle('measure-selected', on);
      row.querySelector('.measure-check')?.setAttribute('aria-checked', String(on));
    });
  });
}

function selectOnly(ctx, m) {
  sel.ctx = ctx;
  sel.set = new Set([m]);
  sel.anchor = m;
}

function selectRange(ctx, m) {
  if (sel.ctx !== ctx || sel.anchor === null) return selectOnly(ctx, m);
  const [a, b] = [Math.min(sel.anchor, m), Math.max(sel.anchor, m)];
  sel.set = new Set();
  for (let i = a; i <= b; i++) sel.set.add(i);
}

function toggleOne(ctx, m) {
  if (sel.ctx !== ctx) return selectOnly(ctx, m);
  if (sel.set.has(m)) sel.set.delete(m);
  else sel.set.add(m);
  sel.anchor = m;
}

function clearMeasureSelection() {
  if (pop && !isHidden(pop)) commitName(); // a typed name survives clicking away
  sel.ctx = null;
  sel.set = new Set();
  sel.anchor = null;
  sel.touch = false;
  sel.multi = false;
  paintSelection();
  hide(pop);
}

// Every selected measure drags with m; unselected, just m
function dragSet(ctx, m) {
  return sel.ctx === ctx && sel.set.has(m) ? [...sel.set] : [m];
}

// ── Popover ──
function buildPopover() {
  pop = document.createElement('div');
  pop.className = 'measure-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Measure section');
  pop.hidden = true;

  const head = document.createElement('div');
  head.className = 'measure-pop-head';
  const title = document.createElement('span');
  title.className = 'measure-pop-title';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'measure-pop-close';
  close.setAttribute('aria-label', 'Close');
  close.textContent = '✕';
  close.addEventListener('click', clearMeasureSelection);
  head.append(title, close);

  const swatches = document.createElement('div');
  swatches.className = 'measure-pop-swatches';
  [null, ...SECTION_COLORS].forEach(color => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'measure-swatch';
    b.dataset.color = color || 'none';
    b.setAttribute('aria-label', color ? `${color} section` : 'No colour');
    b.addEventListener('click', () => applyToSelection({ color }));
    swatches.appendChild(b);
  });

  const name = document.createElement('input');
  name.type = 'text';
  name.className = 'measure-pop-name';
  name.maxLength = 24;
  name.placeholder = 'Section name (e.g. Chorus)';
  name.setAttribute('aria-label', 'Section name');
  name.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); clearMeasureSelection(); }
    if (e.key === 'Escape') { e.preventDefault(); clearMeasureSelection(); }
  });
  name.addEventListener('change', commitName);

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'measure-pop-delete';
  del.addEventListener('click', async () => {
    const ctx = sel.ctx;
    const list = [...sel.set];
    if (!ctx || !list.length) return;
    if (await deleteMeasures(list, ctx)) clearMeasureSelection();
  });

  const hint = document.createElement('p');
  hint.className = 'measure-pop-hint';

  pop.append(head, swatches, name, del, hint);
  document.body.appendChild(pop);
}

function commitName() {
  if (!sel.ctx || !sel.set.size) return;
  const label = qs('.measure-pop-name', pop).value;
  const current = currentSections();
  if (current.every(s => (s?.label || '') === label.trim())) return;
  applyToSelection({ label });
}

function currentSections() {
  const list = sel.ctx?.measureSections || [];
  return [...sel.set].map(m => list[m] || null);
}

function applyToSelection(patch) {
  if (!sel.ctx || !sel.set.size) return;
  setMeasureSections([...sel.set], patch, sel.ctx);
}

function refreshPopover() {
  if (!pop) buildPopover();
  const list = [...sel.set].sort((a, b) => a - b);
  const sections = currentSections();
  const colors = new Set(sections.map(s => s?.color || null));
  const labels = new Set(sections.map(s => s?.label || ''));

  qs('.measure-pop-title', pop).textContent = sel.multi
    ? `${list.length} selected`
    : list.length === 1 ? `Measure ${list[0] + 1}` : `${list.length} measures`;
  qs('.measure-pop-delete', pop).textContent = list.length === 1 ? 'Delete measure' : `Delete ${list.length} measures`;
  pop.querySelectorAll('.measure-swatch').forEach(b => {
    const c = b.dataset.color === 'none' ? null : b.dataset.color;
    b.setAttribute('aria-pressed', String(colors.size === 1 && colors.has(c)));
  });
  const name = qs('.measure-pop-name', pop);
  if (document.activeElement !== name) name.value = labels.size === 1 ? [...labels][0] : '';
  qs('.measure-pop-hint', pop).textContent = sel.multi
    ? 'Tap measures to check them; drag a checked one to move them'
    : sel.touch ? 'Hold a measure number to select several'
      : 'Shift-click for a range, Ctrl/⌘-click to add, or hold to select several';
  show(pop);
  positionPopover();
  // Ready to type a name; not on touch or while picking, where focus gets in the way
  if (!sel.touch && !sel.multi) {
    name.focus({ preventScroll: true });
    name.select();
  }
}

function positionPopover() {
  if (!pop || isHidden(pop) || !sel.ctx) return;
  // Touch / multi-select: docked at the bottom so the measures stay free to tap
  const docked = sel.touch || sel.multi;
  pop.classList.toggle('docked', docked);
  if (docked) {
    pop.style.translate = '';
    return;
  }
  const row = sel.ctx.container?.querySelector(`.measure-row[data-measure="${sel.anchor}"]`)
    || sel.ctx.container?.querySelector('.measure-row.measure-selected');
  if (!row) return clearMeasureSelection();
  const r = row.getBoundingClientRect();
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  const gap = 6;
  let top = r.bottom + gap;
  if (top + h > window.innerHeight - 8) top = r.top - h - gap;
  top = Math.min(Math.max(8, top), window.innerHeight - h - 8);
  // Right of the number column: other measures' numbers stay free to shift/ctrl-click
  const num = row.querySelector(HANDLE)?.getBoundingClientRect();
  const left = Math.min(Math.max(8, (num ? num.right : r.left) + 8), window.innerWidth - w - 8);
  pop.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
}

function openFor(ctx) {
  setActiveGrid(ctx);
  paintSelection();
  if (sel.set.size) refreshPopover();
  else clearMeasureSelection();
}

// ── Gestures ──
function onPointerDown(ev, ctx) {
  if (!canEdit() || isMeasureDragging()) return;
  if (ev.button !== undefined && ev.button !== 0) return;
  const row = rowAt(ev.target, ctx);
  if (!row) return;
  const m = rowIndex(row);
  const touch = isTouch(ev);
  const base = { ctx, row, m, x: ev.clientX, y: ev.clientY, id: ev.pointerId, touch };

  // Multi-select: the whole measure is a checkbox (cells too). A checked one also
  // drags, with its checked neighbours; moving on an unchecked one scrolls.
  if (sel.multi && sel.ctx === ctx) {
    ev.stopPropagation();
    press = { ...base, armed: sel.set.has(m), toggle: true };
    return;
  }
  // Desktop: ctrl/shift-click on cells adds measures while the popover is open
  const modifier = ev.shiftKey || ev.ctrlKey || ev.metaKey;
  const onHandle = !!ev.target.closest(HANDLE);
  const addingCells = modifier && !touch && sel.ctx === ctx && !isHidden(pop) && ev.target.closest('.cell');
  if (!onHandle && !addingCells) return;
  if (addingCells) ev.stopPropagation();

  // The handle drags as soon as it moves; held still, it starts multi-select
  press = { ...base, armed: true };
  if (onHandle && !modifier) press.timer = setTimeout(hold, LONG_PRESS_MS);
}

function hold() {
  if (!press) return;
  const { ctx, m, row } = press;
  press.held = true;
  if (sel.ctx !== ctx || !sel.set.has(m)) selectOnly(ctx, m);
  sel.multi = true;
  row.classList.add('measure-armed');
  setTimeout(() => row.classList.remove('measure-armed'), 250);
  navigator.vibrate?.(8);
  openFor(ctx);
}

function endPress() {
  if (!press) return;
  clearTimeout(press.timer);
  press = null;
}

function onPointerMove(ev) {
  if (!press || ev.pointerId !== press.id) return;
  const moved = Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > DRAG_PX;
  if (!moved) return;
  if (!press.armed || press.held) return endPress(); // a scroll, or a hold that moved on
  const { ctx, m } = press;
  const indexes = dragSet(ctx, m);
  endPress();
  clearMeasureSelection();
  setActiveGrid(ctx);
  startMeasureDrag(ctx, indexes, ev);
}

function onPointerUp(ev) {
  if (!press || ev.pointerId !== press.id) return;
  const { ctx, m, touch, held, toggle } = press;
  endPress();
  if (isMeasureDragging()) return;
  suppressClickUntil = performance.now() + 400;
  if (held) return; // multi-select already opened

  if (toggle) {
    toggleOne(ctx, m);
    if (!sel.set.size) return clearMeasureSelection();
  } else if (touch) {
    if (sel.ctx === ctx && sel.set.size === 1 && sel.set.has(m) && !isHidden(pop)) {
      return clearMeasureSelection(); // a second tap on the same measure closes
    }
    selectOnly(ctx, m);
    sel.touch = true;
  } else if (ev.shiftKey) selectRange(ctx, m);
  else if (ev.ctrlKey || ev.metaKey) toggleOne(ctx, m);
  else if (sel.ctx === ctx && sel.set.size === 1 && sel.set.has(m) && !isHidden(pop)) {
    return clearMeasureSelection(); // second click on the same card closes
  } else selectOnly(ctx, m);

  openFor(ctx);
}

// The click that follows a handled press must not reach the cell or the
// outside-click handlers. Time-boxed: after a long-press there may be no click.
let suppressClickUntil = 0;
function onClickCapture(ev) {
  if (performance.now() > suppressClickUntil) return;
  suppressClickUntil = 0;
  ev.stopPropagation();
  ev.preventDefault();
}

function onDocPointerDown(ev) {
  if (!pop || isHidden(pop)) return;
  if (pop.contains(ev.target)) return;
  if (sel.ctx && rowAt(ev.target, sel.ctx)) return; // handled by the grid listener
  clearMeasureSelection();
}

function bind(ctx) {
  const el = ctx.container;
  if (!el || el.dataset.measureSelectBound) return;
  el.dataset.measureSelectBound = '1';
  el.addEventListener('pointerdown', ev => onPointerDown(ev, ctx), true);
  el.addEventListener('click', onClickCapture, true);
  // A hold on a number shouldn't open the OS menu / text selection
  el.addEventListener('contextmenu', (ev) => {
    if (rowAt(ev.target, ctx) && (ev.target.closest(HANDLE) || !ev.target.closest(NOT_CHROME))) ev.preventDefault();
  });
  // Once a hold has armed, the finger moves the card, not the page
  el.addEventListener('touchmove', (ev) => {
    if (press?.armed && !press.held) ev.preventDefault();
  }, { passive: false });
  el.addEventListener('scroll', positionPopover, { passive: true });
}

export function initMeasureSelect() {
  Bus.on(BUS_EVENT.STUDIO_MODE_CHANGED, (e) => { if (!e.detail?.editing) clearMeasureSelection(); });
  [gridA, gridB].forEach(bind);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', endPress);
  document.addEventListener('pointerdown', onDocPointerDown, true);
  window.addEventListener('resize', positionPopover);
  window.addEventListener('scroll', positionPopover, { passive: true, capture: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pop && !isHidden(pop)) clearMeasureSelection();
  });

  Bus.on(BUS_EVENT.GRID_RENDERED, () => {
    if (!sel.ctx) return;
    const count = sel.ctx.measures;
    sel.set = new Set([...sel.set].filter(m => m < count));
    if (!sel.set.size) return clearMeasureSelection();
    if (sel.anchor != null && sel.anchor >= count) sel.anchor = Math.max(...sel.set);
    paintSelection();
    if (pop && !isHidden(pop)) refreshPopover();
  });
  Bus.on(BUS_EVENT.CELL_CLICKED, () => {
    if (pop && !isHidden(pop) && !sel.touch && !sel.multi) clearMeasureSelection();
  });
}
