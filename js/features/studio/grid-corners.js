/* The counts strip has rounded top corners, and measures scroll up under it: clip
   the scroll area (#measures) to those corners so nothing shows outside them.
   A path, measured here, since the grid sits inside padding and a scrollbar. */
import { Bus, BUS_EVENT } from '../../core/bus.js';

/** @param {HTMLElement} measures */
function clipCorners(measures) {
  const scroller = measures.querySelector(':scope > .measures-scroller');
  const strip = scroller?.querySelector(':scope > .measure-counts');
  if (!scroller || !strip || document.body.classList.contains('present')) {
    measures.style.clipPath = '';
    return;
  }
  const box = measures.getBoundingClientRect();
  const s = strip.getBoundingClientRect();
  const r = parseFloat(getComputedStyle(strip).borderTopLeftRadius) || 0;
  if (!r || !box.width) return;
  // Trace the outside of the strip's 1px outline (its ::before)
  const left = s.left - box.left;
  const right = s.right - box.left;
  const top = s.top - box.top;
  const R = r + 1;
  measures.style.clipPath = `path('M0 0 H${left - 1} V${top + r} A${R} ${R} 0 0 1 ${left + r} ${top - 1} `
    + `H${right - r} A${R} ${R} 0 0 1 ${right + 1} ${top + r} V0 H${box.width} V${box.height} H0 Z')`;
}

export function initGridCorners() {
  const measures = document.getElementById('measures');
  if (!measures) return;
  let queued = false;
  const update = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      clipCorners(measures);
    });
  };
  // Width, and the scrollbar coming or going as the grid grows past the box
  const resize = new ResizeObserver(update);
  resize.observe(measures);
  /** @type {Element | null} */
  let watched = null;
  Bus.on(BUS_EVENT.GRID_RENDERED, () => {
    const scroller = measures.querySelector(':scope > .measures-scroller');
    if (scroller && scroller !== watched) {
      if (watched) resize.unobserve(watched);
      resize.observe(scroller);
      watched = scroller;
    }
    update();
  });
  new MutationObserver(update).observe(document.body, { attributes: true, attributeFilter: ['class'] });
}
