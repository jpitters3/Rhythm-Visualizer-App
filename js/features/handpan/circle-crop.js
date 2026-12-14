// Crop a handpan photo to a circle fitted snugly around the pan: drag the
// circle to move it, its handle (or a pinch, or the slider) to resize it.
// Everything outside the circle comes out transparent. Replaces server-side
// background removal (remove.bg shut its API down, 2026-12).

import { context2d } from '../../core/dom.js';

const MAX_OUTPUT = 2000; // px across, as js/features/handpan/handpan-photo.js

let els = null;

function grab() {
  els ??= {
    modal: document.getElementById('circleCropModal'),
    frame: document.getElementById('circleCropFrame'),
    img: document.getElementById('circleCropImg'),
    circle: document.getElementById('circleCropCircle'),
    handle: document.getElementById('circleCropHandle'),
    size: document.getElementById('circleCropSize'),
    cancel: document.getElementById('circleCropCancel'),
    use: document.getElementById('circleCropUse'),
  };
  return els;
}

// Null when this browser can't read the photo (e.g. HEIC outside Safari)
async function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
    return { img, url };
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
}

// The circle (natural photo pixels) as a transparent-cornered PNG
function renderCrop(img, { cx, cy, r }) {
  const size = Math.max(1, Math.min(MAX_OUTPUT, Math.round(2 * r)));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = context2d(canvas);
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(img, cx - r, cy - r, 2 * r, 2 * r, 0, 0, size, size);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}

/**
 * Opens the crop screen for `blob`. Resolves with the cropped PNG, null if
 * the player cancels, or throws 'unreadable' if the photo can't be decoded.
 * `initial` ({ cx, cy, r } in natural pixels) places the circle; centred by default.
 */
export async function cropToCircle(blob, { initial = null, cancelLabel = 'Cancel' } = {}) {
  const loaded = await loadImage(blob);
  if (!loaded) throw new Error('unreadable');
  const { img, url } = loaded;
  const e = grab();
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const minR = Math.min(W, H) * 0.1;
  const maxR = Math.max(W, H) * 0.55; // a pan may run past the photo's edge
  let c = initial ?? { cx: W / 2, cy: H / 2, r: Math.min(W, H) * 0.45 };

  e.img.src = url;
  e.frame.style.setProperty('--crop-aspect', String(W / H));
  e.size.min = String(Math.round(minR));
  e.size.max = String(Math.round(maxR));
  e.cancel.textContent = cancelLabel;
  e.modal.hidden = false;

  const scale = () => e.frame.getBoundingClientRect().width / W; // screen px per photo px
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const set = (next) => {
    const r = clamp(next.r, minR, maxR);
    c = { r, cx: clamp(next.cx, 0, W), cy: clamp(next.cy, 0, H) };
    e.circle.style.left = `${((c.cx - r) / W) * 100}%`;
    e.circle.style.top = `${((c.cy - r) / H) * 100}%`;
    e.circle.style.width = `${(2 * r / W) * 100}%`;
    e.circle.style.height = `${(2 * r / H) * 100}%`;
    e.size.value = String(Math.round(r));
  };
  set(c);

  // Drag the circle to move it, the handle to resize; two fingers pinch
  const pointers = new Map();
  let gesture = null;
  const toPhoto = (ev) => {
    const box = e.frame.getBoundingClientRect();
    const s = scale();
    return { x: (ev.clientX - box.left) / s, y: (ev.clientY - box.top) / s };
  };
  const onDown = (ev) => {
    ev.preventDefault();
    e.frame.setPointerCapture(ev.pointerId);
    pointers.set(ev.pointerId, toPhoto(ev));
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      gesture = { type: 'pinch', start: { ...c }, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
    } else if (ev.target === e.handle) {
      gesture = { type: 'resize' };
    } else {
      gesture = { type: 'move', from: toPhoto(ev), start: { ...c } };
    }
  };
  const onMove = (ev) => {
    if (!pointers.has(ev.pointerId) || !gesture) return;
    const p = toPhoto(ev);
    pointers.set(ev.pointerId, p);
    if (gesture.type === 'pinch' && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      set({ ...gesture.start, r: gesture.start.r * (Math.hypot(a.x - b.x, a.y - b.y) / gesture.dist) });
    } else if (gesture.type === 'resize') {
      set({ ...c, r: Math.hypot(p.x - c.cx, p.y - c.cy) });
    } else if (gesture.type === 'move') {
      set({ ...gesture.start, cx: gesture.start.cx + p.x - gesture.from.x, cy: gesture.start.cy + p.y - gesture.from.y });
    }
  };
  const onUp = (ev) => {
    pointers.delete(ev.pointerId);
    gesture = null;
  };
  // Arrow keys nudge by one screen pixel; + and − resize
  const onKey = (ev) => {
    const step = 1 / scale();
    const moves = { ArrowLeft: [-step, 0, 0], ArrowRight: [step, 0, 0], ArrowUp: [0, -step, 0], ArrowDown: [0, step, 0], '+': [0, 0, step], '=': [0, 0, step], '-': [0, 0, -step] };
    const m = moves[ev.key];
    if (!m) return;
    ev.preventDefault();
    set({ cx: c.cx + m[0], cy: c.cy + m[1], r: c.r + m[2] });
  };
  const onSize = () => set({ ...c, r: Number(e.size.value) });

  e.frame.addEventListener('pointerdown', onDown);
  e.frame.addEventListener('pointermove', onMove);
  e.frame.addEventListener('pointerup', onUp);
  e.frame.addEventListener('pointercancel', onUp);
  e.circle.addEventListener('keydown', onKey);
  e.size.addEventListener('input', onSize);
  e.circle.focus({ preventScroll: true });

  const choice = await new Promise(resolve => {
    e.use.onclick = () => resolve('use');
    e.cancel.onclick = () => resolve('cancel');
    e.modal.onkeydown = (ev) => { if (ev.key === 'Escape') resolve('cancel'); };
  });

  e.frame.removeEventListener('pointerdown', onDown);
  e.frame.removeEventListener('pointermove', onMove);
  e.frame.removeEventListener('pointerup', onUp);
  e.frame.removeEventListener('pointercancel', onUp);
  e.circle.removeEventListener('keydown', onKey);
  e.size.removeEventListener('input', onSize);
  e.use.onclick = e.cancel.onclick = e.modal.onkeydown = null;

  const result = choice === 'use' ? await renderCrop(img, c) : null;
  e.modal.hidden = true;
  e.img.removeAttribute('src');
  URL.revokeObjectURL(url);
  return result;
}
