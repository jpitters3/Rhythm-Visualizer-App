import { serializePattern, applyPattern } from './pattern-crud.js';
import { Bus, BUS_EVENT } from '../core/bus.js';
import { qsa, byId } from '../core/dom.js';

export const HistoryManager = {
  undoStack: [],
  redoStack: [],
  maxHistory: 50,

  // Initialize (Keyboard Shortcuts)
  init() {
    window.addEventListener('keydown', async (e) => {
      // Cmd+Z or Ctrl+Z
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          await this.redo();
        } else {
          await this.undo();
        }
      }
      // Cmd+Y or Ctrl+Y (Common Redo alternative)
      if ((e.metaKey || e.ctrlKey) && e.key === 'y') {
        e.preventDefault();
        await this.redo();
      }
    });

    const redoBtn = document.getElementById('redoBtn');
    // The controls tile and the mobile notation header both undo
    document.querySelectorAll('[data-undo]').forEach(b => b.addEventListener('click', () => this.undo()));
    if (redoBtn) redoBtn.addEventListener('click', () => this.redo());

    this.updateUI();
  },

  // Save current state BEFORE a change
  pushState() {
    if (typeof serializePattern !== 'function') return;

    const currentState = serializePattern();

    this.undoStack.push(currentState);

    // Limit stack size
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.shift();
    }

    // New change invalidates redo path
    this.redoStack = [];

    this.updateUI();
    setTimeout(() => Bus.emit(BUS_EVENT.GRID_CHANGED), 0);
  },

  async undo() {
    if (this.undoStack.length === 0) return;

    // 1. Snapshot CURRENT state to Redo Stack (so we can redo back to it)
    const currentState = serializePattern();
    this.redoStack.push(currentState);

    // 2. Pop previous state
    const prevState = this.undoStack.pop();

    // 3. Apply
    if (typeof applyPattern === 'function') {
      await applyPattern(prevState);
    }

    this.updateUI();
    Bus.emit(BUS_EVENT.GRID_CHANGED);
  },

  async redo() {
    if (this.redoStack.length === 0) return;

    // 1. Snapshot CURRENT state to Undo Stack
    const currentState = serializePattern();
    this.undoStack.push(currentState);

    // 2. Pop future state
    const nextState = this.redoStack.pop();

    // 3. Apply
    if (typeof applyPattern === 'function') {
      await applyPattern(nextState);
    }

    this.updateUI();
    Bus.emit(BUS_EVENT.GRID_CHANGED);
  },

  updateUI() {
    const redoBtn = byId('redoBtn', HTMLButtonElement);

    qsa('[data-undo]', document, HTMLButtonElement).forEach(b => { b.disabled = this.undoStack.length === 0; });
    if (redoBtn) redoBtn.disabled = (this.redoStack.length === 0);
  }
};
