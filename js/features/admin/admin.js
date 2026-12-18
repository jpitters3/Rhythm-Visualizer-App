/**
 * Admin Tools for Rhythm Visualizer
 * Handles restricted features like Pattern Tagging and Game Config.
 */

import { alert, prompt } from '../../ui/alert.js';
import { Modal } from '../../ui/modal.js';
import { currentUser, isAdminUser } from '../../core/state.js';

import { dbListPatternNames, dbLoadPatternByName, dbSavePattern, applyPattern } from '../../engine/pattern-crud.js';
import { start, stop } from '../../engine/noteplayer.js';
import { GridContext } from '../../engine/grid-context.js';
import { initCourseCopier } from '../courses/course-copier.js';
import { openNewCourseEditor } from '../courses/course-editor-entry.js';
import { initAssignments, openAssignments, prefetchAssignmentsData } from '../teaching/assignments.js';
import { initProgressions, openProgressions } from './progressions.js';
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { qsa, qs, targetEl, closestEl, byId } from '../../core/dom.js';
import './admin.css';

let isAdmin = false;
let adminInitialized = false;
/** @type {HTMLElement} */
let patternOrgModal;
let patternOrgPanel = null;

// Cache for pattern data to avoiding hammering DB during tagging
let patternCache = [];

// Preview playback - dedicated grid for admin preview only
let previewGrid = null;
let currentPreviewPattern = null;

export function initAdmin() {
  // Also run on every AUTH_LOGIN so buttons appear without a refresh.
  Bus.on(BUS_EVENT.AUTH_LOGIN, () => activateAdminIfAuthorized());

  // Run immediately in case auth was already resolved before this module loaded.
  activateAdminIfAuthorized();
}

function activateAdminIfAuthorized() {
  const user = currentUser;
  if (!user?.email) return;
  if (!isAdminUser(user)) return;

  isAdmin = true;
  injectAdminButton(); // safe to call repeatedly — checks #adminBtn exists

  if (adminInitialized) return; // one-time setup below
  adminInitialized = true;

  console.log('[Admin] Authorized user detected:', user.email);

  previewGrid = new GridContext('preview', 'preview-grid-container');
  console.log('[Admin] Preview grid initialized');

  setupModals();
  initCourseCopier();
  initAssignments();
  initProgressions();
  setTimeout(() => prefetchAssignmentsData(), 0);
}

function injectAdminButton() {
  const adminSection = document.getElementById('adminSection');
  if (!adminSection) return;

  // Reveal admin section and all other admin-only elements
  qsa('.admin-only').forEach(el => el.style.display = '');

  // Wire submenu toggle (only once)
  if (adminSection.dataset.wired) return;
  adminSection.dataset.wired = '1';

  const adminMenuBtn = document.getElementById('adminMenuBtn');
  const adminSubmenu = document.getElementById('adminSubmenu');

  adminMenuBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!adminSubmenu) return;
    const isOpen = adminSubmenu.classList.contains('open');
    adminSubmenu.classList.toggle('open', !isOpen);
    adminMenuBtn.setAttribute('aria-expanded', String(!isOpen));
  });

  document.getElementById('openPatternOrgAdminBtn')?.addEventListener('click', () => {
    document.getElementById('accountDropdownMenu')?.classList.remove('show');
    openPatternOrgModal();
  });

  document.getElementById('openCourseModalBtn')?.addEventListener('click', openNewCourseEditor);

  document.getElementById('openProgressionsBtn')?.addEventListener('click', () => {
    openProgressions();
  });

  document.getElementById('openGameConfigAdminBtn')?.addEventListener('click', () => {
    document.getElementById('accountDropdownMenu')?.classList.remove('show');
    alert('Game Config coming soon!');
  });

  // Assignments button (injected if not already present)
  if (!document.getElementById('assignmentsBtn')) {
    const assignBtn = document.createElement('button');
    assignBtn.id = 'assignmentsBtn';
    assignBtn.innerHTML = '📋 Assignments';
    assignBtn.style.marginTop = '4px';
    assignBtn.onclick = openAssignments;
    adminSection.insertAdjacentElement('afterend', assignBtn);
  }
}

function setupModals() {
  // Pattern Org Modal
  patternOrgModal = byId('patternOrgModal', HTMLDialogElement);
  if (patternOrgModal) {
    patternOrgPanel = new Modal(patternOrgModal, { onClose: stopPatternPreview });
    qs('.close-modal-btn', patternOrgModal).onclick = () => patternOrgPanel.close();
  }

  // Search input listener
  const searchInput = document.getElementById('adminPatternSearch');
  if (searchInput) {
    searchInput.oninput = (e) => {
      renderPatternList(targetEl(e, HTMLInputElement).value.toLowerCase());
    };
  }
}


async function openPatternOrgModal() {
  if (!patternOrgModal) return;

  patternOrgPanel.open();
  const listContainer = byId('adminPatternList');
  listContainer.innerHTML = '<div style="padding:20px; text-align:center;">Loading patterns...</div>';

  try {
    // 1. Fetch all pattern names
    const names = await dbListPatternNames();

    // 2. Fetch full data for each (to get tags)
    patternCache = [];

    // Fetch in parallel batches of 5 to avoid rate limits
    const batchSize = 5;
    for (let i = 0; i < names.length; i += batchSize) {
      const batch = names.slice(i, i + batchSize);
      const results = await Promise.all(batch.map(async (name) => {
        const data = await dbLoadPatternByName(name);
        return { name, data };
      }));
      patternCache.push(...results);
    }

    renderPatternList();

  } catch (err) {
    console.error("Admin Load Error:", err);
    listContainer.innerHTML = `<div style="color:var(--error);">Error: ${err.message}</div>`;
  }
}

function setupDelegation() {
  const listContainer = document.getElementById('adminPatternList');
  if (!listContainer) return;

  listContainer.onclick = async (e) => {
    const removeBtn = closestEl(targetEl(e), '.remove-tag-btn');
    if (removeBtn) {
      const { pattern, tag } = removeBtn.dataset;
      removeTag(pattern, tag);
      return;
    }

    const addBtn = closestEl(targetEl(e), '.add-tag-btn');
    if (addBtn) {
      const { pattern } = addBtn.dataset;
      await promptAddTag(pattern);
      return;
    }

    // Play/Stop button
    const playBtn = closestEl(targetEl(e), '.pattern-play-btn');
    if (playBtn) {
      const { pattern } = playBtn.dataset;
      togglePatternPreview(pattern);
      return;
    }

    // Clicking pattern name
    const patternName = closestEl(targetEl(e), '.row-name');
    if (patternName) {
      const { pattern } = patternName.dataset;
      togglePatternPreview(pattern);
      return;
    }
  };
}

function renderPatternList(searchQuery = '') {
  const listContainer = byId('adminPatternList');
  listContainer.innerHTML = '';

  setupDelegation();

  const table = document.createElement('div');
  table.className = 'admin-pattern-table';

  patternCache.forEach(item => {
    const tags = item.data.tags || [];

    // Filter logic: search by name or tags
    if (searchQuery) {
      const matchesName = item.name.toLowerCase().includes(searchQuery);
      const matchesTags = tags.some(tag => tag.toLowerCase().includes(searchQuery));
      if (!matchesName && !matchesTags) return;
    }

    const row = document.createElement('div');
    row.className = 'admin-pattern-row';

    const isPlaying = previewGrid && previewGrid.playing && currentPreviewPattern === item.name;
    const playIcon = isPlaying ? '⏹' : '▶';

    row.innerHTML = `
      <button class="pattern-play-btn" data-pattern="${item.name}" style="background: transparent; border: none; cursor: pointer; font-size: 16px; padding: 4px 8px; color: var(--primary);" title="${isPlaying ? 'Stop' : 'Play'} preview">${playIcon}</button>
      <div class="row-name" data-pattern="${item.name}" style="cursor: pointer;">${item.name}</div>
      <div class="row-tags" id="tags-${item.name.replace(/\s+/g, '-')}">
        ${tags.map(t => `
            <span class="tag-pill">
                ${t} 
                <span class="remove-tag-btn" data-pattern="${item.name}" data-tag="${t}" style="cursor:pointer; margin-left:4px;">&times;</span>
            </span>`).join('')}
        <button class="add-tag-btn" data-pattern="${item.name}">+ Tag</button>
      </div>
      <div class="row-actions">
        <!-- <button class="small-btn">Edit</button> -->
      </div>
    `;

    table.appendChild(row);
  });

  listContainer.appendChild(table);
}

// Pattern Preview Playback
/** @param {string | undefined} patternName */
function togglePatternPreview(patternName) {
  // If currently playing this pattern, stop it
  if (previewGrid && previewGrid.playing && currentPreviewPattern === patternName) {
    stopPatternPreview();
    return;
  }

  // If playing a different pattern, stop it first
  if (previewGrid && previewGrid.playing) {
    stopPatternPreview();
  }

  // Start playing the new pattern
  startPatternPreview(patternName);
}

async function startPatternPreview(patternName) {
  const item = patternCache.find(p => p.name === patternName);

  if (!item || !item.data) {
    console.error('[Admin Preview] Pattern not found in cache:', patternName);
    return;
  }

  if (!previewGrid) {
    console.error('[Admin Preview] Preview grid not initialized');
    return;
  }

  currentPreviewPattern = patternName;

  try {
    // Use dedicated preview grid
    await applyPattern(item.data, previewGrid);

    // Start playback (skipCountdown = true for immediate playback)
    await start(previewGrid, false, true);

    // Update UI
    renderPatternList();
  } catch (err) {
    console.error('[Admin Preview] Error during preview:', err);
  }
}

function stopPatternPreview() {
  if (previewGrid) {
    stop(previewGrid, false);
  }
  currentPreviewPattern = null;

  // Update UI
  renderPatternList();
}

/**
 * @param {string | undefined} patternName
 * @param {string | undefined} tagToRemove
 */
async function removeTag(patternName, tagToRemove) {
  if (!isAdmin) return;

  const item = patternCache.find(p => p.name === patternName);
  if (!item) return;

  if (!item.data.tags) item.data.tags = [];
  item.data.tags = item.data.tags.filter(t => t !== tagToRemove);

  // Optimistic Update
  renderPatternList();

  // Save
  try {
    await dbSavePattern(patternName, item.data);
    console.log(`[Admin] Removed tag ${tagToRemove} from ${patternName}`);
  } catch (err) {
    await alert("Failed to save: " + err.message);
  }
};

/** @param {string | undefined} patternName */
async function promptAddTag(patternName) {
  if (!isAdmin) return;
  const tag = await prompt("Enter tag (e.g. #simon, #easy):");
  if (!tag) return;

  const cleanTag = tag.trim().startsWith('#') ? tag.trim() : '#' + tag.trim();

  const item = patternCache.find(p => p.name === patternName);
  if (!item) return;

  if (!item.data.tags) item.data.tags = [];
  if (item.data.tags.includes(cleanTag)) return;

  item.data.tags.push(cleanTag);

  // Optimistic Update
  renderPatternList();

  // Save
  try {
    await dbSavePattern(patternName, item.data);
    console.log(`[Admin] Added tag ${cleanTag} to ${patternName}`);
  } catch (err) {
    await alert("Failed to save: " + err.message);
  }
};
