// The Library: the router's initLibrary() and the Studio's folder picker are the only ways in.
import { mount } from 'svelte';
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { byId } from '../../core/dom.js';
import Library from './Library.svelte';
import FolderPicker from './FolderPicker.svelte';
import './library.css';

/** @import { PickFolder } from '../../types/app' */

/** @type {{ open: PickFolder } | undefined} */
let picker;

/** Asks which folder to move something to. @type {PickFolder} */
export function showFolderPicker(tab, onSelect, options) {
  picker ??= mount(FolderPicker, { target: document.body });
  return picker.open(tab, onSelect, options);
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
