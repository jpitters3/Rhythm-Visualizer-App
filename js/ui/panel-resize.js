// Mobile-only draggable divider between .left (the grid) and .handpan-panel.
// Dragging it sets .handpan-panel's height directly; .left (flex: 1) just
// fills whatever's left. The pan's own size inside the panel is driven
// directly from here too (an inline max-width on .handpan-wrap, computed
// from the panel's actual chrome height + the image's real aspect ratio)
// rather than via CSS container-query units — cqh combined with a changing
// custom property turned out not to reliably re-resolve unless the
// container's own size *also* changed on the same tick, which made the pan
// intermittently render smaller than it should. Fully deterministic JS
// control sidesteps that entirely.
//
// The drag-up ceiling — and the default starting position — is the pan's
// natural full size; dragging down is the only way to shrink it and reveal
// more of the grid.
//
// SIZING OWNERSHIP CONTRACT:
//   Mobile (max-width: 900px): this file is the SOLE authority on
//     .handpan-panel's height and .handpan-wrap's width (both set as inline
//     styles). The mobile CSS deliberately has no container-type/cqh rule
//     for these — don't add one back.
//   Desktop (min-width: 901px): CSS-only (container-type: size + cqh in
//     js/features/handpan/handpanmap.css). This file does nothing; the mq 'change' handler
//     below clears its inline styles so that CSS takes back over.

import { Bus, BUS_EVENT } from '../core/bus.js';
import { byId, qs } from '../core/dom.js';
import { freePlayOn } from '../core/state.js';
import { onChange } from '../core/stores.js';

const MOBILE_QUERY = '(max-width: 900px)';
const MIN_PANEL_HEIGHT = 160; // matches .handpan-panel's min-height in CSS
const MIN_LEFT_HEIGHT = 160;  // absolute floor if a measure row can't be measured yet
const MAX_ROW_HEIGHT_FOR_MIN = 220; // see measureOneRowHeight()
const STORAGE_KEY = 'gp_handpanPanelHeight';
const KEYBOARD_STEP = 24;
const SNAP_PX = 28; // release this close to a snap point and it settles there
const HINT_KEY = 'gp_dividerHintSeen';
// Smallest pan (wrap width) with the scale/labels row showing; the Studio opens no smaller.
const START_PAN_WIDTH = 217;
// Dragging below that folds the row away (fully folded: .hp-compact) as the pan shrinks to this.
// The fold spans more height than the row, so the pan keeps shrinking smoothly throughout.
const MIN_PAN_WIDTH = 180;
const MORPH_MS = 340; // Read ⇄ Edit: the ghost row and the pan move together

export function initPanelResize() {
  const handle = byId('panelResizeHandle');
  const panel = qs('.handpan-panel');
  const main = byId('main');
  const left = main?.querySelector(':scope > .left'); // not the first .left on the page
  const measuresEl = document.getElementById('measures');
  const wrap = byId('handpanWrap');
  const img = byId('handpanImg', HTMLImageElement);
  if (!handle || !panel || !main || !wrap) return;

  const mq = window.matchMedia(MOBILE_QUERY);
  const topRow = /** @type {HTMLElement | null} */ (panel.querySelector('.hp-top-row'));
  const ghost = byId('ghostNoteSection');
  /** @type {number | null} */
  let cachedMaxHeight = null;
  let topRowSpace = 0;
  let rowBox = { h: 0, mt: 0, mb: 0 };
  let rowFold = 1; // 1: the scale row fully shown, 0: folded away
  /** @type {number | null} */
  let ghostNatural = null;
  let morphing = false;

  // The scale/labels row's height, measured while it's unfolded and remembered while it isn't
  function topRowHeight() {
    if (topRow && !topRow.style.height) {
      const cs = getComputedStyle(topRow);
      if (cs.display !== 'none') {
        rowBox = { h: topRow.getBoundingClientRect().height, mt: parseFloat(cs.marginTop), mb: parseFloat(cs.marginBottom) };
        topRowSpace = rowBox.h + rowBox.mt + rowBox.mb;
      }
    }
    return topRowSpace;
  }

  // Folds the row in step with the drag: it fades out over the first half, then closes up
  /** @param {number} t */
  function foldTopRow(t) {
    rowFold = t;
    if (!topRow) return;
    panel.classList.toggle('hp-compact', t <= 0);
    topRow.inert = t < 0.5;
    const props = /** @type {const} */ (['height', 'marginTop', 'marginBottom', 'opacity', 'overflow']);
    if (t >= 1 || t <= 0) {
      props.forEach(p => { topRow.style[p] = ''; });
      return;
    }
    topRow.style.height = `${rowBox.h * t}px`;
    topRow.style.marginTop = `${rowBox.mt * t}px`;
    topRow.style.marginBottom = `${rowBox.mb * t}px`;
    topRow.style.opacity = String(Math.max(0, 2 * t - 1));
    topRow.style.overflow = 'hidden';
  }

  // Read mode has no ghost row (free play keeps it, for its Exit button)
  const ghostHidden = () => !document.body.classList.contains('studio-edit')
    && !document.body.classList.contains('free-play');

  // The ghost row's full height, measured once with it shown and no transition running
  function measureGhost() {
    if (!ghost) return 0;
    const hidden = panel.classList.contains('hp-ghost-hidden');
    ghost.style.transition = 'none';
    panel.classList.remove('hp-ghost-hidden');
    const cs = getComputedStyle(ghost);
    const h = cs.display === 'none' ? 0
      : ghost.getBoundingClientRect().height + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom);
    panel.classList.toggle('hp-ghost-hidden', hidden);
    ghost.getBoundingClientRect(); // settle before transitions come back, so nothing animates
    ghost.style.transition = '';
    return h;
  }

  function ghostSpace() {
    if (!ghost || ghostHidden() || getComputedStyle(ghost).display === 'none') return 0;
    if (ghostNatural === null || (!morphing && !ghostNatural)) ghostNatural = measureGhost();
    return ghostNatural;
  }

  // Everything in .left OTHER than #measures (phrase name row, etc.) — same
  // "measure what's actually there" approach as measureChromeHeight() below.
  // Margins count too (#measures' own top margin included), as does the divider's
  // net height: leaving them out let the panel overflow #main at its largest.
  function measureLeftChromeHeight() {
    if (!left || !measuresEl) return 0;
    let h = 0;
    Array.from(left.children).forEach(child => {
      const cs = getComputedStyle(child);
      if (cs.display === 'none') return;
      h += parseFloat(cs.marginTop) + parseFloat(cs.marginBottom);
      if (child !== measuresEl) h += child.getBoundingClientRect().height;
    });
    const hs = getComputedStyle(handle);
    return h + handle.getBoundingClientRect().height + parseFloat(hs.marginTop) + parseFloat(hs.marginBottom);
  }

  function measureOneRowHeight() {
    const row = measuresEl?.querySelector('.measure-row');
    if (!row) return 0;
    const cs = getComputedStyle(row);
    // Margins plus the measure card's own padding and border.
    const rowMargins = ['marginTop', 'marginBottom', 'paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth']
      .reduce((sum, prop) => sum + (parseFloat(cs[prop]) || 0), 0);

    // Top of the row to the bottom of its first line of cells, so gaps between
    // header, labels and cells count too (summing their heights missed them).
    const firstGrid = row.querySelector('.grid');
    const h = firstGrid
      ? firstGrid.getBoundingClientRect().bottom - row.getBoundingClientRect().top + rowMargins
      : row.getBoundingClientRect().height + rowMargins;

    return Math.min(h, MAX_ROW_HEIGHT_FOR_MIN);
  }

  // The grid needs at least enough room for its own chrome plus one measure
  // row — falls back to MIN_LEFT_HEIGHT before the grid has rendered a row
  // to measure (e.g. very first paint).
  function minLeftHeightNeeded() {
    const rowH = measureOneRowHeight();
    if (!rowH) return MIN_LEFT_HEIGHT;
    return measureLeftChromeHeight() + rowH;
  }

  // Actual height of everything in .handpan-panel OTHER than .handpan-wrap
  // (tabs row, ghost-note row, etc.) — measured live rather than guessed,
  // since a wrong guess leaves either a gap below the ghost row (guess too
  // big) or clips it (guess too small). These children size themselves from
  // their own content regardless of the panel's own container-type: size,
  // so measuring them directly is safe at any panel height.
  function measureChromeHeight() {
    let h = 0;
    Array.from(panel.children).forEach(child => {
      if (child === wrap) return; // this is what the reserve is FOR, not part of it
      if (child === topRow) return; // added separately: folds away (topRowHeight)
      if (child === ghost) return; // added separately: gone in Read mode (ghostSpace)
      const cs = getComputedStyle(child);
      if (cs.display === 'none') return;
      // position:absolute children (the mobile corner +/- and Options
      // buttons, js/features/handpan/handpanmap.css .hp-corner-btn) are overlaid ON TOP of
      // .handpan-wrap, not stacked in flow above/below it — counting their
      // height here double-counted flow space they don't actually occupy,
      // inflating the computed ceiling and leaving that exact amount as a
      // gap below #ghostNoteSection once the panel was sized to it.
      if (cs.position === 'absolute') return;
      // Flex items don't collapse margins, so each child's own margin box
      // (not just its border box) is real, rendered vertical space between
      // panel children — omitting it here previously left the panel a few
      // px taller than its content needed, and that slack turns into a
      // visible gap above the transport reserve once it adds up.
      h += child.getBoundingClientRect().height
        + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom);
    });
    return h;
  }

  function imageAspect() {
    // height / width — square fallback if the image's real size isn't known yet.
    return (img && img.naturalWidth && img.naturalHeight) ? img.naturalHeight / img.naturalWidth : 1;
  }

  function minPanImageHeight(minWidth = MIN_PAN_WIDTH) {
    const panelWidth = panel.getBoundingClientRect().width;
    const minWrap = Math.min(minWidth, panelWidth || minWidth);
    return Math.max(0, minWrap - wrapHorizontalPadding()) * imageAspect();
  }

  // Padding plus margins: a negative bottom margin lets the ghost row overlap the padding
  function wrapVerticalPadding() {
    const cs = getComputedStyle(wrap);
    return parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)
      + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom);
  }

  function wrapHorizontalPadding() {
    const cs = getComputedStyle(wrap);
    return parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  }

  // Sets .handpan-wrap's own max-width directly from the panel's CURRENT
  // height, so the pan scales down as the panel shrinks (dragging down)
  // instead of just getting clipped by the panel's overflow: hidden.
  function syncWrapSize(panelHeight, chrome, padV, aspect) {
    const panelWidth = panel.getBoundingClientRect().width;
    const availableForContentHeight = Math.max(0, panelHeight - chrome - padV);
    // availableForContentHeight budgets the IMAGE's height, not the wrap's
    // own (border-box) width — the image renders at wrap-width-minus-padH,
    // so the wrap's max-width needs padH added back on top, or the wrap (and
    // the pan) renders smaller than the available space actually allows.
    const imageWidthFromHeight = availableForContentHeight / aspect;
    const wrapWidthFromHeight = imageWidthFromHeight + wrapHorizontalPadding();
    wrap.style.maxWidth = `${Math.min(panelWidth, wrapWidthFromHeight)}px`;
  }

  // The pan's natural, fully-expanded height: chrome + however tall the
  // wrap renders at full panel width, computed directly from the handpan
  // image's real (decoded) aspect ratio. The image itself renders at the
  // wrap's width MINUS its horizontal padding (.handpan-img is width: 100%
  // of the wrap's content box, not its border box) — skipping that
  // subtraction overstates the image's height by however much horizontal
  // padding the wrap has, which was negligible when that padding was a few
  // px but became a visible gap above the transport bar once it grew.
  function computeNaturalMaxHeight() {
    const chrome = measureChromeHeight() + ghostSpace() + topRowHeight();
    const width = panel.getBoundingClientRect().width || main.getBoundingClientRect().width;
    const imageWidth = Math.max(0, width - wrapHorizontalPadding());
    return chrome + imageWidth * imageAspect() + wrapVerticalPadding();
  }

  // Recomputes the cached ceiling — call whenever the panel's width could
  // have changed (init, orientation/resize), not on every drag frame.
  function refreshMaxHeight() {
    cachedMaxHeight = computeNaturalMaxHeight();
    return cachedMaxHeight;
  }

  // .controls-transport is `position: fixed; bottom: 0` on mobile (see
  // css/transport-controls.css) — it visually covers the bottom of the
  // viewport without occupying any space in normal document flow, so
  // #main has no idea it exists. .handpan-panel is the LAST child in the
  // column flex (.left, the divider, then this panel), so its bottom edge
  // is anchored to #main's own bottom edge — which extends BEHIND that
  // fixed bar. Critically, that means changing the panel's height does
  // NOT move its bottom edge at all; shrinking it just gives .left (flex:
  // 1) more room and moves the panel's TOP edge down, while the bottom
  // stays put, still covered. Only padding pushes the actual CONTENT up
  // off that anchored-but-obscured bottom edge, which is why this needs
  // to be padding-bottom rather than folded into the height math.
  // Measured as "how far past the bar's own top edge does the panel's
  // (invariant) bottom-anchor extend" rather than just the bar's own
  // height — #main's total rendered height doesn't necessarily line up
  // exactly with the viewport's bottom edge (there can be a few px of
  // slack from the page's own layout), so assuming reserve === bar height
  // silently undershoots by however much that slack is. This measures the
  // actual gap directly instead of assuming the two coincide.
  function transportBarHeight() {
    const bar = document.querySelector('.controls-transport');
    if (!bar) return 0;
    const cs = getComputedStyle(bar);
    if (cs.position !== 'fixed' || cs.display === 'none') return 0;
    // From #main's bottom, not the panel's: the panel's bottom moves as it grows, and on short
    // screens (min pan size) that fed back into an ever-larger reserve that pushed it over the grid.
    return Math.max(0, main.getBoundingClientRect().bottom - bar.getBoundingClientRect().top);
  }

  function syncTransportReserve() {
    panel.style.paddingBottom = `${transportBarHeight()}px`;
  }

  // .handpan-panel is box-sizing: border-box, so its specified height
  // already INCLUDES padding-bottom — the reserve doesn't add extra room
  // for content, it eats into it. Flex children don't know or care that
  // padding claimed part of "their" box either; they just render at their
  // own natural combined size regardless, overflowing straight through the
  // reserve if the height was sized as if the reserve wasn't there. So
  // every internal calculation here works in CONTENT terms (chrome + wrap,
  // no reserve) and only the final assignment to panel.style.height adds
  // the reserve back on top. Callers (drag/keyboard) still pass and
  // receive plain rendered (total, border-box) heights, matching what
  // getBoundingClientRect() naturally gives them — the content/total split
  // is an internal-only concern.
  // Controls or selection open: the panel shows a card instead of the pan, so
  // sizing it now would treat that card as chrome and grow the panel.
  function panelShowsCard() {
    return panel.classList.contains('controls-mode') || panel.classList.contains('selection-mode');
  }

  // Smallest and largest panel heights (including the transport reserve).
  // Chrome plus a playable pan must always fit; when space is tight the grid
  // gives way (it scrolls), never the pan.
  // floor: compact (row hidden, smallest pan). normalFloor: row shown, START_PAN_WIDTH pan.
  function heightBounds() {
    const reserve = transportBarHeight();
    const base = measureChromeHeight() + ghostSpace();
    const rowH = topRowHeight();
    const padV = wrapVerticalPadding();
    const floor = Math.max(MIN_PANEL_HEIGHT, base + padV + minPanImageHeight()) + reserve;
    const normalFloor = Math.max(MIN_PANEL_HEIGHT, base + rowH + padV + minPanImageHeight(START_PAN_WIDTH)) + reserve;
    // Never below normalFloor, so dragging all the way up always brings the row back
    const ceiling = Math.max(normalFloor, Math.min(
      (cachedMaxHeight ?? refreshMaxHeight()) + reserve,
      main.getBoundingClientRect().height - minLeftHeightNeeded(),
    ));
    return { floor, normalFloor, ceiling, reserve, base, rowH, padV };
  }

  // user: a drag or key press, the only way into compact mode, so a short
  // screen never opens with the scale row hidden.
  function applyHeight(desiredTotalPx, { user = false } = {}) {
    panel.classList.toggle('hp-ghost-hidden', ghostHidden());
    if (panelShowsCard()) return panel.getBoundingClientRect().height;
    syncTransportReserve(); // #main's bottom can move without the bar resizing
    if (document.body.classList.contains('free-play')) return fillForFreePlay();
    const b = heightBounds();
    const floor = user || rowFold < 1 ? b.floor : b.normalFloor;
    const ceiling = Math.max(floor, b.ceiling);
    const clampedTotal = Math.min(ceiling, Math.max(floor, desiredTotalPx));
    const band = b.normalFloor - b.floor;
    const t = band > 0 ? Math.min(1, Math.max(0, (clampedTotal - b.floor) / band)) : Number(clampedTotal >= b.normalFloor);
    foldTopRow(t);
    panel.style.height = `${clampedTotal}px`;
    syncWrapSize(clampedTotal - b.reserve, b.base + b.rowH * t, b.padV, imageAspect());
    updateAria(clampedTotal, b.floor, ceiling);
    return clampedTotal;
  }

  // Free play: no grid, so the panel takes the whole column and the pan is as
  // big as the width or the height allows (centred by CSS)
  function fillForFreePlay() {
    const reserve = transportBarHeight();
    const total = main.getBoundingClientRect().height;
    foldTopRow(1);
    panel.style.height = `${total}px`;
    syncWrapSize(total - reserve, measureChromeHeight() + ghostSpace() + topRowHeight(), wrapVerticalPadding(), imageAspect());
    return total;
  }

  // Separator value: 100 = pan at its largest, 0 = grid at its largest
  function updateAria(total, floor, ceiling) {
    const pct = ceiling > floor ? Math.round(((total - floor) / (ceiling - floor)) * 100) : 100;
    handle.setAttribute('aria-valuenow', String(pct));
    handle.setAttribute('aria-valuetext', pct >= 67 ? 'Handpan larger' : pct <= 33 ? 'Notation larger' : 'Balanced');
    handle.classList.toggle('no-range', ceiling <= floor); // short screens: nothing to drag
  }

  // Release near the pan's largest, halfway, or the grid's largest: settle there
  function snapHeight(total) {
    const { floor, ceiling } = heightBounds();
    const points = [floor, (floor + ceiling) / 2, ceiling];
    const near = points.reduce((a, b) => (Math.abs(b - total) < Math.abs(a - total) ? b : a));
    const gap = Math.abs(near - total);
    if (gap > SNAP_PX || gap < 1) return total;
    panel.classList.add('panel-snapping');
    setTimeout(() => panel.classList.remove('panel-snapping'), 200);
    return applyHeight(near, { user: true });
  }

  // After a resize, bring the selected step back into view
  function keepSelectionVisible() {
    measuresEl?.querySelector('.cell.selected')?.scrollIntoView({ block: 'nearest' });
  }

  function dismissHint() {
    try { localStorage.setItem(HINT_KEY, '1'); } catch { /* private mode */ }
    handle.classList.remove('show-hint');
  }

  // onOpen: opening the Studio starts the pan at a comfortable size at least
  function restoreSavedHeight({ onOpen = true } = {}) {
    if (!mq.matches) return;
    syncTransportReserve();
    const maxContent = refreshMaxHeight();
    const saved = parseFloat(localStorage.getItem(STORAGE_KEY));
    const wanted = Number.isFinite(saved) ? saved : maxContent + transportBarHeight();
    if (onOpen) foldTopRow(1);
    applyHeight(onOpen ? Math.max(wanted, heightBounds().normalFloor) : wanted);
  }

  onChange(freePlayOn, on => {
    if (!mq.matches) return;
    if (on) applyHeight(0);
    else restoreSavedHeight();
  });

  // Read ⇄ Edit: the ghost row comes or goes, the pan grows or shrinks into its space
  // and the panel follows its new ceiling, all in one transition
  /** @type {number | undefined} */
  let morphTimer;
  Bus.on(BUS_EVENT.STUDIO_MODE_CHANGED, () => {
    if (!mq.matches || !panel.contains(wrap)) return;
    morphing = true;
    panel.classList.add('hp-morph');
    restoreSavedHeight({ onOpen: false });
    clearTimeout(morphTimer);
    morphTimer = window.setTimeout(() => {
      morphing = false;
      panel.classList.remove('hp-morph');
    }, MORPH_MS + 40);
  });

  // Restore saved panel height when studio is opened
  window.addEventListener('routeChanged', (e) => {
    if (e.detail.route === 'studio') restoreSavedHeight();
  });

  // #measures has no rows yet when this module first runs (grid renders
  // later), so minLeftHeightNeeded() can't measure one until now — re-clamp
  // once it can. Also keeps the cap correct whenever subdivision/measure
  // count changes row height afterward.
  //
  // panel.contains(wrap) guards against games that relocate BOTH #measures
  // and #handpanWrap out of Studio's own panel at once (e.g. Chord Play
  // Along) — #measures still re-renders there, which would otherwise keep
  // firing this against Studio's own (hidden, zero-size) panel and pin a
  // near-zero inline max-width onto the handpan whichever screen it's
  // currently mounted on.
  Bus.on(BUS_EVENT.GRID_RENDERED, () => {
    if (mq.matches && panel.contains(wrap)) applyHeight(panel.getBoundingClientRect().height);
  });

  // Leaving mobile: drop the inline sizing so the desktop CSS (flex/stretch,
  // its own cqh rule) takes back over instead of being pinned to a stale
  // mobile value.
  mq.addEventListener('change', (e) => {
    if (e.matches) {
      restoreSavedHeight();
    } else {
      panel.style.height = '';
      panel.style.paddingBottom = '';
      wrap.style.maxWidth = '';
    }
  });

  // Width (or the transport bar's own height, e.g. a safe-area change on
  // rotate) can shift without crossing the mobile breakpoint.
  window.addEventListener('resize', () => {
    if (!mq.matches || !panel.contains(wrap)) return; // see GRID_RENDERED listener above
    syncTransportReserve();
    if (!morphing) ghostNatural = null; // re-measured at the new width
    refreshMaxHeight();
    applyHeight(panel.getBoundingClientRect().height);
  });

  let dragging = false;

  // Re-apply the current height on the next frame (at most once per frame)
  let reapplyQueued = false;
  function queueReapply() {
    if (reapplyQueued) return;
    reapplyQueued = true;
    requestAnimationFrame(() => {
      reapplyQueued = false;
      if (mq.matches && panel.contains(wrap)) applyHeight(panel.getBoundingClientRect().height);
    });
  }
  let startY = 0;
  let startHeight = 0;

  function onPointerDown(e) {
    if (!mq.matches) return;
    dismissHint();
    dragging = true;
    startY = e.clientY;
    startHeight = panel.getBoundingClientRect().height;
    handle.classList.add('dragging');
    handle.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }

  function onPointerMove(e) {
    if (!dragging) return;
    applyHeight(startHeight - (e.clientY - startY), { user: true });
  }

  function onPointerUp(e) {
    if (!dragging) return;
    dragging = false;
    handle.classList.remove('dragging');
    handle.releasePointerCapture?.(e.pointerId);
    const settled = snapHeight(parseFloat(panel.style.height) || panel.getBoundingClientRect().height);
    localStorage.setItem(STORAGE_KEY, settled || '');
    keepSelectionVisible();
  }

  handle.addEventListener('pointerdown', onPointerDown);
  handle.addEventListener('pointermove', onPointerMove);
  handle.addEventListener('pointerup', onPointerUp);
  handle.addEventListener('pointercancel', onPointerUp);

  // Keyboard: arrows nudge; Home/End jump to the pan's largest/smallest.
  handle.addEventListener('keydown', (e) => {
    if (!mq.matches) return;
    const current = panel.getBoundingClientRect().height;
    const { floor, ceiling } = heightBounds();
    const target = {
      ArrowUp: current + KEYBOARD_STEP,
      ArrowDown: current - KEYBOARD_STEP,
      Home: ceiling,
      End: floor,
    }[e.key];
    if (target === undefined) return;
    e.preventDefault();
    dismissHint();
    localStorage.setItem(STORAGE_KEY, applyHeight(target, { user: true }));
    keepSelectionVisible();
  });

  // First visit: a "Drag to resize" hint until the divider is first used
  try {
    if (!localStorage.getItem(HINT_KEY)) handle.classList.add('show-hint');
  } catch { /* private mode: no hint */ }

  restoreSavedHeight();

  // Re-size once the card closes, in case the grid changed meanwhile (e.g. zoom),
  // and when perimeter arcs come or go (they change how much the rows overlap the pan).
  let showedCard = false;
  let hadArcs = panel.classList.contains('hp-perimeter');
  new MutationObserver(() => {
    const showsCard = panelShowsCard();
    const hasArcs = panel.classList.contains('hp-perimeter');
    if (showedCard && !showsCard && mq.matches) restoreSavedHeight({ onOpen: false });
    else if (hasArcs !== hadArcs && mq.matches && !showsCard) applyHeight(panel.getBoundingClientRect().height);
    showedCard = showsCard;
    hadArcs = hasArcs;
  }).observe(panel, { attributes: true, attributeFilter: ['class'] });

  // The image may not have decoded yet at init (aspect defaults to 1:1
  // until it has) — once it has, redo the sizing with its real aspect
  // ratio instead of leaving the fallback guess in place. Only matters for
  // a saved-height-less first visit; restoreSavedHeight() already skips
  // this recompute whenever there's an explicit user choice.
  if (img && !img.complete) {
    img.addEventListener('load', () => {
      if (mq.matches && !localStorage.getItem(STORAGE_KEY)) restoreSavedHeight();
    }, { once: true });
  }

  // The transport bar's real height isn't known at a fixed point in time —
  // its buttons/slider populate asynchronously, so a single measurement at
  // init can catch it mid-render (too short) with nothing to correct it
  // afterward. Watch it directly instead of guessing when it's "ready".
  const transportBar = document.querySelector('.controls-transport');
  if (transportBar && 'ResizeObserver' in window) {
    /** @type {number | null} */
    let lastBarHeight = null;
    const barObserver = new ResizeObserver(() => {
      if (!mq.matches) return;
      const h = transportBar.getBoundingClientRect().height;
      if (h === lastBarHeight) return;
      lastBarHeight = h;
      queueReapply();
    });
    barObserver.observe(transportBar);
  }

  // The ghost row and top row can settle after the first sizing (late styles,
  // icons); re-size so the pan and the ghost row still clear the transport bar.
  if ('ResizeObserver' in window) {
    // Heights only: a width change (e.g. the Chords panel opening) mustn't re-size,
    // and the re-size waits a frame so it never resizes what's being observed mid-callback.
    const lastHeights = new WeakMap();
    const chromeObserver = new ResizeObserver((entries) => {
      const changed = entries.some(e => {
        const h = Math.round(e.contentRect.height);
        const was = lastHeights.get(e.target);
        lastHeights.set(e.target, h);
        return was !== undefined && was !== h;
      });
      // Not mid-animation (a snap, Read ⇄ Edit): the rows are moving on purpose
      const animating = panel.classList.contains('panel-snapping') || panel.classList.contains('hp-morph');
      if (changed && !dragging && !animating) queueReapply();
    });
    [document.getElementById('ghostNoteSection'), topRow].forEach(el => el && chromeObserver.observe(el));
  }
}
