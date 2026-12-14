// modal.js
// Modal class: manages open/close, outside-click, and ESC stack for all modals.
//
// Usage:
//   const myModal = new Modal(document.getElementById('myModal'), { onClose: cleanupFn });
//   myModal.open();   // adds .open, sets aria-hidden=false, pushes onto stack
//   myModal.close();  // removes .open, sets aria-hidden=true, calls onClose, pops stack
//   Modal.closeTopmost()  // closes the most recently opened modal (called by ESC handler)
//
// A <dialog class="modal-overlay"> opens with showModal(): the browser keeps focus
// inside it, makes the page behind inert, and sends Esc to the top one.

export class Modal {
  /** @type {Modal[]} */
  static #stack = [];
  #onClose;

  /** @param {HTMLElement} el @param {{ onClose?: () => void }} [options] */
  constructor(el, { onClose } = {}) {
    this.el = el;
    this.#onClose = onClose ?? null;

    // Outside-click: clicking the backdrop (not the inner card) closes the modal.
    el.addEventListener('click', (e) => {
      if (e.target === el) this.close();
    });

    if (el instanceof HTMLDialogElement) {
      // Esc: close through close() so onClose runs
      el.addEventListener('cancel', (e) => { e.preventDefault(); this.close(); });
    }
  }

  open() {
    const el = this.el;
    el.classList.add('open'); // first: a visibility:hidden dialog can't take focus
    if (el instanceof HTMLDialogElement && !el.open) {
      el.showModal();
      // Focus the dialog, not its first field (which would pop up a mobile keyboard)
      if (!el.querySelector('[autofocus]')) {
        el.tabIndex = -1;
        el.focus({ preventScroll: true });
      }
    }
    el.setAttribute('aria-hidden', 'false');
    if (!Modal.#stack.includes(this)) Modal.#stack.push(this);
  }

  close() {
    const el = this.el;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    // Leaves the top layer now; CSS keeps it drawn while the card fades out
    if (el instanceof HTMLDialogElement && el.open) el.close();
    this.#onClose?.();
    Modal.#stack = Modal.#stack.filter(m => m !== this);
  }

  get isOpen() {
    return this.el.classList.contains('open');
  }

  static closeTopmost() {
    const top = Modal.#stack.at(-1);
    if (top) { top.close(); return true; }

    // Fallback: close any open modal-overlay not managed by Modal class
    const open = document.querySelector('.modal-overlay.open, .modal-overlay[aria-hidden="false"]');
    if (open) {
      open.classList.remove('open');
      open.setAttribute('aria-hidden', 'true');
      return true;
    }
    return false;
  }
}
