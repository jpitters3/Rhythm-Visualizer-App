// Follow one pointer from its pointerdown until it lifts or is cancelled.
// The pressed element captures the pointer (so its pointerup always comes),
// and the listeners are on window, so the drag still ends if that element is
// redrawn mid-drag (Calibrate's rim pucks are). A cancelled touch (system
// gesture) ends the drag too, instead of leaving it stuck to the finger.
export function trackPointer(down, { move, end }) {
  const id = down.pointerId;
  try {
    down.target.setPointerCapture?.(id);
  } catch {
    // not capturable (already lifted): the window listeners still end it
  }
  const onMove = (ev) => {
    if (ev.pointerId === id) move(ev);
  };
  const onEnd = (ev) => {
    if (ev.pointerId !== id) return;
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onEnd);
    removeEventListener('pointercancel', onEnd);
    end?.(ev);
  };
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onEnd);
  addEventListener('pointercancel', onEnd);
}
