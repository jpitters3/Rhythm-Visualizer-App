// The Library: the router's initLibrary() and the Studio's folder picker are the only ways in.
import { mount } from 'svelte';
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { byId } from '../../core/dom.js';
import Library from './Library.svelte';
import FolderPicker from './FolderPicker.svelte';
import './library.css';

/** @import { LibraryFolderTab } from '../../types/app' */

/** @type {{ open: (tab: LibraryFolderTab, onSelect: (folderId: string | null) => void) => Promise<void> } | undefined} */
let picker;

/** Asks which folder to move something to. @param {LibraryFolderTab} tab @param {(folderId: string | null) => void} onSelect */
export function showFolderPicker(tab, onSelect) {
  picker ??= mount(FolderPicker, { target: document.body });
  return picker.open(tab, onSelect);
}

export function initLibrary() {
  const view = byId('view-library');
  const library = mount(Library, { target: view, props: { pickFolder: showFolderPicker } });
  const showing = () => view.classList.contains('active');

  // routeChanged follows this init, so that's the first load too
  window.addEventListener('routeChanged', (e) => {
    if (e.detail.route === 'library') library.refresh();
  });
  Bus.on(BUS_EVENT.AUTH_LOGIN, () => { if (showing()) library.refresh(); });
  Bus.on(BUS_EVENT.AUTH_LOGOUT, () => library.refresh());
  // Another view asks for a tab, e.g. Chord listen's "Open Clips"
  Bus.on(BUS_EVENT.OPEN_LIBRARY_TAB, (e) => { if (e.detail?.tab) library.openTab(e.detail.tab); });
}
