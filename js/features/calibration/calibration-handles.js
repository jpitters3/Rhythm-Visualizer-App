// Calibrate's on-pan handles and pinch: stretch across, stretch down, rotate.
// Sizes are % of the frame layer (width of its width, height of its height).
import { trackPointer } from './pointer-drag.js';

export const SIZE_LIMITS = [5, 50];
export const RATIO_LIMITS = [0.25, 4]; // height ÷ width, as the Shape slider (log scale)

/** @param {number} v */
export const clampSize = (v) => Math.round(Math.max(SIZE_LIMITS[0], Math.min(SIZE_LIMITS[1], v)) * 10) / 10;
/** @param {number} r */
const clampRatio = (r) => Math.max(RATIO_LIMITS[0], Math.min(RATIO_LIMITS[1], r));

// A note's size, including rows from before width/height (radius only)
export function noteSize(tf) {
  const fallback = (tf.r || 6) * 2;
  return { width: tf.width || fallback, height: tf.height || fallback };
}

// Rotation snaps to a multiple of 15° within 3° of it
/** @param {number} deg */
export function snapAngle(deg) {
  const d = ((deg % 360) + 360) % 360;
  const snap = Math.round(d / 15) * 15;
  return (Math.abs(d - snap) <= 3 ? snap : Math.round(d)) % 360;
}

// Top notes get the three handles (shown when selected, js/features/calibration/calibration.css)
/** @param {HTMLDivElement} el */
export function addHandles(el, onDown) {
  for (const kind of ['across', 'down', 'rotate']) {
    const handle = document.createElement('span');
    handle.className = `tf-handle tf-handle-${kind}`;
    handle.dataset.handle = kind;
    handle.setAttribute('aria-hidden', 'true'); // the panel's sliders are the keyboard path
    handle.addEventListener('pointerdown', (e) => onDown(e, kind));
    el.appendChild(handle);
  }
}

// A handle drag, in the note's own (rotated) frame so stretching works at any
// rotation; relative to the grab point, so grabbing never jumps. `onChange`
// runs on every move, `onEnd` once.
export function dragHandle(e, { tf, kind, layer, onChange, onEnd }) {
  e.stopPropagation();
  e.preventDefault();
  const box = layer.getBoundingClientRect();
  const cx = box.left + (tf.x / 100) * box.width;
  const cy = box.top + (tf.y / 100) * box.height;
  const a = ((tf.rotation || 0) * Math.PI) / 180;
  const local = (ev) => {
    const dx = ev.clientX - cx;
    const dy = ev.clientY - cy;
    return { x: dx * Math.cos(a) + dy * Math.sin(a), y: -dx * Math.sin(a) + dy * Math.cos(a) };
  };
  const start = { ...local(e), ...noteSize(tf) };

  trackPointer(e, {
    move: (ev) => {
      const p = local(ev);
      if (kind === 'across') {
        const width = clampSize(start.width + ((2 * (p.x - start.x)) / box.width) * 100);
        tf.width = clampSize(start.height / clampRatio(start.height / width)); // keeps the shape in range
      } else if (kind === 'down') {
        const height = clampSize(start.height + ((2 * (p.y - start.y)) / box.height) * 100);
        tf.height = clampSize(start.width * clampRatio(height / start.width));
      } else {
        tf.rotation = snapAngle((Math.atan2(ev.clientX - cx, cy - ev.clientY) * 180) / Math.PI); // 0 = straight up
      }
      onChange();
    },
    end: onEnd,
  });
}

// One finger drags the note, two pinch and turn it. Re-based whenever a
// finger lands or lifts, so the note never jumps.
/** @param {HTMLElement} layer */
export function startNoteGesture(tf, layer) {
  const pointers = new Map();
  let base = null;
  const rebase = () => {
    base = { pts: [...pointers.values()].map(p => ({ ...p })), x: tf.x, y: tf.y, ...noteSize(tf), rotation: tf.rotation || 0 };
  };
  const span = ([p, q]) => ({ dist: Math.hypot(q.x - p.x, q.y - p.y) || 1, angle: Math.atan2(q.y - p.y, q.x - p.x) });
  return {
    get size() { return pointers.size; },
    add(ev) {
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      rebase();
    },
    remove(ev) {
      pointers.delete(ev.pointerId);
      rebase();
    },
    move(ev) {
      if (!pointers.has(ev.pointerId)) return;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const pts = [...pointers.values()];
      if (pts.length === 1) {
        const box = layer.getBoundingClientRect();
        tf.x = Math.max(0, Math.min(100, base.x + ((pts[0].x - base.pts[0].x) / (box.width || 1)) * 100));
        tf.y = Math.max(0, Math.min(100, base.y + ((pts[0].y - base.pts[0].y) / (box.height || 1)) * 100));
      } else {
        const from = span(base.pts);
        const to = span(pts);
        const scale = to.dist / from.dist;
        tf.width = clampSize(base.width * scale);
        tf.height = clampSize(base.height * scale);
        tf.rotation = Math.round((((base.rotation + ((to.angle - from.angle) * 180) / Math.PI) % 360) + 360) % 360);
      }
    },
  };
}
