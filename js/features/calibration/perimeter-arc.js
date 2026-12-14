// Bottom notes in the merged view: an arc ("puck") on a circle just outside the
// top photo's edge, at the note's angle seen from above (x mirrored, since the
// bottom is photographed from below). Shared by the Studio (js/features/handpan/handpanmap.js)
// and Calibrate (js/features/calibration/calibration.js). Units are 0–100 of the frame: the photo
// plus its padding (js/features/calibration/studio-frame.js).

const ARC_MARGIN_PX = 6; // gap pushing pucks just outside the photo's edge, at Studio size
const STUDIO_PAD_PX = 22; // the Studio's frame padding the margin was tuned for

// The circle's radius for a frame `widthPx` wide with `padPx` around the photo.
// Recomputed on resize: the padding is fixed pixels, not a share of the frame.
export function perimeterArcRadius(widthPx, padPx = STUDIO_PAD_PX) {
  if (!widthPx) return 48.5; // before layout
  const imageEdge = 50 * (widthPx - 2 * padPx) / widthPx;
  const margin = (ARC_MARGIN_PX * padPx / STUDIO_PAD_PX / widthPx) * 100;
  return imageEdge + margin;
}

// { d, x, y }: the arc's SVG path and its label point, for note position p
// ({ x, y, r }) on a circle of radius arcR
export function perimeterArc(p, arcR) {
  const toRad = deg => deg * Math.PI / 180;
  const midAngle = Math.atan2(p.y - 50, (100 - p.x) - 50) * 180 / Math.PI;
  // Arc length = the note's diameter (chord length: 2·asin(r/R))
  const arcDeg = 2 * Math.asin(Math.min((p.r || 8) / arcR, 1)) * 180 / Math.PI;
  const at = deg => [50 + arcR * Math.cos(toRad(deg)), 50 + arcR * Math.sin(toRad(deg))];
  const [sx, sy] = at(midAngle - arcDeg / 2);
  const [ex, ey] = at(midAngle + arcDeg / 2);
  const [x, y] = at(midAngle);
  const d = `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${arcR} ${arcR} 0 ${arcDeg > 180 ? 1 : 0} 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`;
  return { d, x, y };
}

// Dragging a puck: the note keeps its distance from the centre and moves to
// the cursor's angle (cursor in the same 0–100 frame units)
export function dragAroundPerimeter(p, cursorX, cursorY) {
  const radius = Math.hypot(p.x - 50, p.y - 50);
  const angle = Math.atan2(cursorY - 50, cursorX - 50);
  return { x: 50 - radius * Math.cos(angle), y: 50 + radius * Math.sin(angle) };
}

// Turning a puck by `deg` as drawn (positive = clockwise), same distance from the centre
export function turnAroundPerimeter(p, deg) {
  const radius = Math.hypot(p.x - 50, p.y - 50);
  const angle = Math.atan2(p.y - 50, 50 - p.x) + (deg * Math.PI) / 180; // drawn x is mirrored
  return { x: 50 - radius * Math.cos(angle), y: 50 + radius * Math.sin(angle) };
}

// A note moved to the other side keeps the angle it's seen at from above (a
// bottom note's stored x is mirrored); it lands `radius` from the centre,
// where new bottom notes go. A note in the very centre has no angle: null.
export function moveToOtherSide(p, radius = 35) {
  const dx = p.x - 50;
  const dy = p.y - 50;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return null;
  return { x: 50 - (radius * dx) / dist, y: 50 + (radius * dy) / dist }; // top ↔ bottom: the mirror flips x
}

// A new bottom note's position: `radius` from the centre, at the rim angle
// furthest from the other bottom notes (the bottom of the pan if there are none)
export function freeRimPoint(bottomNotes, radius = 35) {
  const screenAngle = p => Math.atan2(p.y - 50, 50 - p.x) * 180 / Math.PI; // as drawn, x mirrored
  const taken = bottomNotes.map(screenAngle);
  let best = 90;
  let bestGap = -1;
  for (let a = 90; a < 450; a += 15) {
    const gap = Math.min(360, ...taken.map(t => {
      const d = Math.abs(a - t) % 360;
      return Math.min(d, 360 - d);
    }));
    if (gap > bestGap) { best = a; bestGap = gap; }
  }
  const rad = best * Math.PI / 180;
  return { x: 50 - radius * Math.cos(rad), y: 50 + radius * Math.sin(rad) };
}

// Draws `notes` ({ id, x, y, r, label }) as arcs with labels into a
// calibration screen's frame layer (.cal-layer, js/features/calibration/calibration.css).
// Returns the drawing, or null while the layer isn't on screen yet.
export function drawPerimeterNotes(layer, notes, { selectedId = null } = {}) {
  layer.querySelector(':scope > .cal-perimeter')?.remove();
  const box = layer.getBoundingClientRect();
  if (!box.width) return null;
  const container = layer.closest('.cal-canvas-container') || layer;
  const pad = parseFloat(getComputedStyle(container).getPropertyValue('--cal-frame-pad')) || 0;
  const arcR = perimeterArcRadius(box.width, pad);

  const NS = 'http://www.w3.org/2000/svg';
  const wrap = document.createElement('div');
  wrap.className = 'cal-perimeter';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none'); // % of the frame, like the tonefields
  wrap.appendChild(svg);

  notes.forEach(n => {
    const { d, x, y } = perimeterArc(n, arcR);
    for (const cls of ['cal-arc-hit', 'cal-arc']) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', cls);
      path.dataset.id = n.id;
      path.classList.toggle('selected', n.id === selectedId);
      svg.appendChild(path);
    }
    const label = document.createElement('button');
    label.type = 'button';
    label.className = 'cal-arc-label';
    label.dataset.id = n.id;
    label.textContent = n.label;
    label.setAttribute('aria-label', `Bottom note ${n.label}`);
    label.style.left = `${x}%`;
    label.style.top = `${y}%`;
    label.classList.toggle('selected', n.id === selectedId);
    wrap.appendChild(label);
  });

  layer.appendChild(wrap);
  return wrap;
}
