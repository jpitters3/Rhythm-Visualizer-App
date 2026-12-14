// A modal <dialog> (js/ui/modal.js) sits in the browser's top layer, above every
// z-index. Status UI that must show over it (toasts, the process strip) joins
// the top layer as a popover, re-shown so it lands above the newest dialog.

/** @param {HTMLElement} el */
export function keepAboveDialogs(el) {
  if (!el.showPopover || !document.querySelector('dialog:modal')) return;
  if (!el.popover) el.popover = 'manual';
  if (el.matches(':popover-open')) el.hidePopover();
  el.showPopover();
}
