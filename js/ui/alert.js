/**
 * CustomAlert - Direct replacement for native browser alert(), confirm(), and prompt().
 * Uses the #confirmModal <dialog> (js/ui/confirm.html), opened last so it sits above
 * any other modal.
 */
import { Modal } from './modal.js';
import { byId } from '../core/dom.js';

class CustomAlert {
    constructor(id = 'confirmModal') {
        const modal = byId(id, HTMLDialogElement);
        if (!modal) {
            console.error(`CustomAlert: Modal with ID "${id}" not found.`);
            return;
        }
        this.title = byId('confirmTitle');
        this.message = byId('confirmMessage');
        this.inputWrapper = byId('confirmInputWrapper');
        this.input = byId('confirmInput', HTMLInputElement);
        this.okBtn = byId('confirmOkBtn', HTMLButtonElement);
        this.cancelBtn = byId('confirmCancelBtn', HTMLButtonElement);
        this.form = byId('confirmForm', HTMLFormElement);
        this.type = 'alert';
        /** @type {((value: any) => void) | null} */
        this.resolve = null;
        // Esc and backdrop clicks close it as Cancel
        this.panel = new Modal(modal, { onClose: () => this.settle(this.cancelValue()) });

        this.form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.hide(this.type === 'prompt' ? this.input.value : true);
        });
        this.cancelBtn.addEventListener('click', () => this.hide(this.cancelValue()));
    }

    cancelValue() {
        return this.type === 'prompt' ? null : false;
    }

    /**
     * Show the alert/confirm/prompt.
     * @param {{ type?: 'alert'|'confirm'|'prompt', title?: string, message?: string, placeholder?: string,
     *   defaultValue?: string, confirmText?: string, cancelText?: string }} [options]
     * @returns {Promise<any>}
     */
    show({ type = 'alert', title = 'Alert', message = '', placeholder = 'Enter value...', defaultValue = '', confirmText = 'OK', cancelText = 'Cancel' } = {}) {
        return new Promise((resolve) => {
            this.resolve = resolve;
            this.type = type;

            this.title.textContent = title;
            this.message.textContent = message;
            this.okBtn.textContent = confirmText;
            this.cancelBtn.textContent = cancelText;

            this.inputWrapper.style.display = type === 'prompt' ? 'block' : 'none';
            if (type === 'prompt') {
                this.input.placeholder = placeholder;
                this.input.value = defaultValue;
                setTimeout(() => this.input.focus(), 100);
            }
            this.cancelBtn.style.display = type === 'alert' ? 'none' : 'inline-block';

            this.panel.open();
        });
    }

    /** @param {any} value */
    hide(value) {
        if (!this.panel.isOpen) return;
        this.settle(value);
        this.panel.close();
    }

    /** @param {any} value */
    settle(value) {
        const resolve = this.resolve;
        this.resolve = null;
        resolve?.(value);
    }
}

// Initialize singleton instance
const alertInstance = new CustomAlert();

// Export as async functions to mimic native behavior (requiring await)
/** @param {string} message @param {string} [title] */
export const alert = (message, title = 'Panafide') => alertInstance.show({ type: 'alert', title, message });
export const confirm = (message, title = 'Panafide') => alertInstance.show({ type: 'confirm', title, message });
export const prompt = (message, defaultValue = '', title = 'Panafide') => alertInstance.show({ type: 'prompt', title, message, defaultValue });

// Same confirm modal, with custom button labels (e.g. "Sign In" / "Cancel")
export const confirmCustom = (message, title = 'Panafide', confirmText = 'OK', cancelText = 'Cancel') =>
  alertInstance.show({ type: 'confirm', title, message, confirmText, cancelText });

export default CustomAlert;
