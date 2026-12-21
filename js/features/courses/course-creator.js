import { currentUser, isAdminUser, requireUser, userId } from '../../core/state.js';
import { onChange } from '../../core/stores.js';
import { navigate, getCurrentRoute } from '../../core/router.js';
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { getSavedPatterns, serializePattern } from '../../engine/pattern-crud.js';
import { listPhraseNames, loadPhrase } from '../../data/phrases.js';
import { supabase } from '../../core/supabase-client.js';
import { alert, confirm, prompt } from '../../ui/alert.js';
import { escapeHtml } from '../../core/utils.js';
import { appLinkChoices, cleanCustomLink, isPickedLink } from './app-links.js';
import { offerCourseUpdate } from './course-updates.js';
import { targetEl, byId, qsa, qs, closestEl } from '../../core/dom.js';
import './course-creator.css';

// ===== STATE =====
let currentCourseData = {
  title: "",
  description: "",
  thumbnail_url: null,
  sections: []
};

let availablePatterns = [];
let availableAssignments = []; // All teacher assignments for the link picker
const expandedSections = new Set();
let focusLessonId = null; // highlighted once the editor has drawn (Edit lesson)
const expandedLessons = new Set(); // Strings "sIdx-lIdx"

// Drag State
let dragEl = null;
let dragSrcData = null;

export function initCourseCreator() {
  const list = document.getElementById('courseStructure');
  if (list) {
    // Centralized Event Delegation
    list.addEventListener('click', handleCourseCreatorClick);
    list.addEventListener('change', handleCourseCreatorChange);

    // Drag delegation — read indices from data attributes at event time
    list.addEventListener('dragstart', (e) => {
      const lessonEl = closestEl(targetEl(e), '.lesson-builder');
      const sectionEl = closestEl(targetEl(e), '.section-builder');
      if (lessonEl) {
        e.stopPropagation();
        courseDragStart(e, 'lesson', parseInt(lessonEl.dataset.sidx), parseInt(lessonEl.dataset.lidx));
      } else if (sectionEl) {
        courseDragStart(e, 'section', parseInt(sectionEl.dataset.sidx));
      }
    });
    list.addEventListener('dragover', courseDragOver);
    list.addEventListener('dragenter', courseDragEnter);
    list.addEventListener('dragleave', courseDragLeave);
    list.addEventListener('dragend', courseDragEnd);
    list.addEventListener('drop', (e) => {
      if (!dragSrcData) return;
      const lessonEl = closestEl(targetEl(e), '.lesson-builder');
      const sectionEl = closestEl(targetEl(e), '.section-builder');
      if (dragSrcData.type === 'lesson' && lessonEl) {
        e.stopPropagation();
        courseDrop(e, 'lesson', parseInt(lessonEl.dataset.sidx), parseInt(lessonEl.dataset.lidx));
      } else if (dragSrcData.type === 'section' && sectionEl) {
        courseDrop(e, 'section', parseInt(sectionEl.dataset.sidx));
      }
    });
  }

  // Bind main buttons
  document.getElementById('closeCourseCreatorBtn')?.addEventListener('click', closeCourseCreator);
  document.getElementById('addSectionBtn')?.addEventListener('click', addSection);

  window.addEventListener('routeChanged', (e) => {
    if (e.detail.route === ROUTE) enterCourseCreator();
  });
  // A cold load on #course-creator routes before auth resolves.
  onChange(userId, id => {
    if (id && getCurrentRoute() === ROUTE) enterCourseCreator();
  });

  document.getElementById('saveCourseBtn')?.addEventListener('click', () => handleCourseSave(true));
  document.getElementById('saveAndContinueBtn')?.addEventListener('click', () => handleCourseSave(false));
}


// Fetch patterns on load
async function loadPatternOptions() {
  try {
    if (currentUser) {
      availablePatterns = await listPhraseNames();
    } else {
      const saved = getSavedPatterns();
      availablePatterns = Object.keys(saved).sort((a, b) => a.localeCompare(b));
    }
  } catch (err) {
    console.error("Failed to load pattern options:", err);
    availablePatterns = [];
  }
}

async function populateCategoryDatalist() {
  const listEl = document.getElementById('courseCategoryList');
  if (!listEl) return;
  const { data } = await supabase.from('courses').select('category').not('category', 'is', null);
  const unique = [...new Set((data || []).map(r => r.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  listEl.innerHTML = unique.map(c => `<option value="${escapeHtml(c)}">`).join('');
}

// Linking a course to a Progression is what makes it a "Pattern Mini-Course"
// in the Patterns modal (js/features/courses/patterns-modal.js filters on progression_id IS
// NOT NULL) — this select lets an admin-created course opt into that
// instead of only being settable via Progressions' "Generate Mini-Course".
async function populateProgressionSelect() {
  const selectEl = document.getElementById('courseProgressionSelect');
  if (!selectEl) return;
  const { data } = await supabase.from('progressions').select('id, name').order('name');
  selectEl.innerHTML = '<option value="">— Not linked (regular Course) —</option>' +
    (data || []).map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
}

async function loadAvailableAssignments() {
  if (!currentUser) return;
  const { data } = await supabase
    .from('assignments')
    .select('id, title, lesson_id')
    .eq('created_by', currentUser.id)
    .order('title');
  availableAssignments = data || [];
}

// Function to add a lesson to a section
/** @param {string | number | undefined} sectionIndex */
function addLessonToSection(sectionIndex) {
  const lesson = {
    title: "New Lesson",
    description: "",
    video_url: "",
    // No pattern by default — was `serializePattern()` (whatever happened to
    // be in the Studio grid), which silently linked every new lesson to
    // that content. The teacher opts in via the Pattern dropdown
    // (a named pattern, or 📸 Capture Current Grid) or leaves it "None".
    pattern_json: null,
    pattern_name: null,
    app_link: null, // 'game:<id>', 'page:<route>' or a Panafide link (js/features/courses/app-links.js)
    assignment: null, // Linked assignment { id, title } or null
  };
  currentCourseData.sections[sectionIndex].lessons.push(lesson);

  const lIdx = currentCourseData.sections[sectionIndex].lessons.length - 1;
  expandedSections.add(sectionIndex);
  expandedLessons.add(`${sectionIndex}-${lIdx}`);

  // If section is already in DOM, append the new lesson directly
  const sectionEl = document.querySelector(`.section-builder[data-sidx="${sectionIndex}"]`);
  if (sectionEl) {
    const lessonsContainer = qs('.lessons-container', sectionEl);
    // Make sure section is expanded
    if (!lessonsContainer.classList.contains('active')) {
      lessonsContainer.classList.add('active');
      qs('[data-action="toggleSection"]', sectionEl).textContent = '▼';
    }
    // Re-index existing lessons (their lidx data attributes stay valid since we're appending)
    lessonsContainer.appendChild(renderLessonEl(sectionIndex, lIdx));
    // Ensure Add Lesson button exists
    if (!sectionEl.querySelector('.add-lesson-btn')) {
      const btn = document.createElement('button');
      btn.className = 'add-lesson-btn';
      btn.dataset.action = 'addLesson';
      btn.dataset.sidx = sectionIndex;
      btn.type = 'button';
      btn.textContent = '+ Add lesson';
      sectionEl.appendChild(btn);
    }
  } else {
    renderCourseStructure();
  }
}

function renderLessonAssignmentBox(lesson, sIdx, lIdx) {
  if (!lesson.id) {
    return `
      <div class="lesson-assignment-box">
        <div class="meta-label">Assignment</div>
        <div class="lesson-assignment-unsaved">Save the course first to link an assignment.</div>
      </div>`;
  }
  if (lesson.assignment) {
    return `
      <div class="lesson-assignment-box">
        <div class="meta-label">Assignment</div>
        <div class="lesson-assignment-linked">
          <span class="lesson-assignment-name">📋 ${escapeHtml(lesson.assignment.title)}</span>
          <button class="small-unlink-btn" data-action="unlinkAssignment" data-sidx="${sIdx}" data-lidx="${lIdx}" title="Unlink assignment">✕</button>
        </div>
      </div>`;
  }
  return `
    <div class="lesson-assignment-box">
      <div class="meta-label">Assignment</div>
      <div class="lesson-assignment-empty">
        <button class="small-link-btn" data-action="showLinkAssignment" data-sidx="${sIdx}" data-lidx="${lIdx}">Link existing</button>
        <button class="small-create-btn" data-action="createAssignment" data-sidx="${sIdx}" data-lidx="${lIdx}">+ Create new</button>
      </div>
    </div>`;
}

const CUSTOM_LINK = '__custom__';

// "Open in Panafide": a game or page the lesson's button takes students to.
function renderLessonAppLink(lesson, sIdx, lIdx) {
  const link = lesson.app_link || '';
  const custom = !!link && !isPickedLink(link);
  const groups = appLinkChoices().map(g => `
    <optgroup label="${g.group}">
      ${g.options.map(o => `<option value="${o.value}" ${o.value === link ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}
    </optgroup>`).join('');
  const ids = `data-sidx="${sIdx}" data-lidx="${lIdx}"`;
  return `
    <div class="lesson-field lesson-app-link">
      <span class="meta-label">Open in Panafide</span>
      <select data-field="lesson-app-link" ${ids} aria-label="Open in Panafide">
        <option value="" ${!link ? 'selected' : ''}>Nothing</option>
        ${groups}
        <option value="${CUSTOM_LINK}" ${custom ? 'selected' : ''}>Another Panafide link…</option>
      </select>
      <input type="text" data-field="lesson-app-link-custom" ${ids} value="${custom ? escapeHtml(link) : ''}"
        placeholder="e.g. https://panafide.com/?course=… or #library" aria-label="Panafide link" ${custom ? '' : 'hidden'}>
      <p class="cp-hint">Students get a button that takes them straight there.</p>
    </div>`;
}

function setCustomLink(input, lesson) {
  const text = input.value.trim();
  const clean = cleanCustomLink(text);
  const invalid = !!text && !clean;
  input.toggleAttribute('aria-invalid', invalid);
  input.closest('.lesson-app-link').querySelector('.cp-hint').textContent = invalid
    ? 'Use a panafide.com link or a #page link.'
    : 'Students get a button that takes them straight there.';
  lesson.app_link = clean;
}

// Build a single lesson DOM element
/**
 * @param {string | number | undefined} sIdx
 * @param {string | number | undefined} lIdx
 */
function renderLessonEl(sIdx, lIdx) {
  const lesson = currentCourseData.sections[sIdx].lessons[lIdx];
  const isLessonExpanded = expandedLessons.has(`${sIdx}-${lIdx}`);

  // "None" is selected whenever the lesson has no pattern at all (pattern_json
  // null/undefined) — NOT just when pattern_name is blank, since "Capture
  // Current Grid" also leaves pattern_name blank while still attaching a real
  // pattern_json. hasPattern is the single source of truth the other options'
  // `selected` checks are gated on, so exactly one option is ever selected.
  const hasPattern = lesson.pattern_json != null;
  const patternOptions = availablePatterns.map(name =>
    `<option value="${name}" ${hasPattern && lesson.pattern_name === name ? 'selected' : ''}>${name}</option>`
  ).join('');

  const lessonEl = document.createElement('div');
  lessonEl.className = 'lesson-builder';
  lessonEl.setAttribute('draggable', 'true');
  lessonEl.dataset.sidx = sIdx;
  lessonEl.dataset.lidx = lIdx;
  if (lesson.id) lessonEl.dataset.lessonId = lesson.id;

  lessonEl.innerHTML = `
    <div class="lesson-header-bar" data-action="toggleLessonHeader" data-sidx="${sIdx}" data-lidx="${lIdx}">
      <div class="lesson-drag-handle" title="Drag to reorder lesson" aria-hidden="true">⋮⋮</div>
      <button type="button" class="toggle-btn lesson-toggle-btn" data-action="toggleLesson" data-sidx="${sIdx}" data-lidx="${lIdx}" aria-label="Show or hide lesson details">${isLessonExpanded ? '▼' : '▶'}</button>
      <input type="text" class="lesson-title-input" value="${escapeHtml(lesson.title ?? '')}" placeholder="Lesson title" aria-label="Lesson title" data-field="lesson-title" data-sidx="${sIdx}" data-lidx="${lIdx}">
      <button type="button" class="icon-btn remove-btn-small" data-action="removeLesson" data-sidx="${sIdx}" data-lidx="${lIdx}" title="Remove lesson" aria-label="Remove lesson">&times;</button>
    </div>
    <div class="lesson-content ${isLessonExpanded ? 'active' : ''}">
      <label class="lesson-field">
        <span class="meta-label">Description</span>
        <textarea rows="3" placeholder="What this lesson covers" data-field="lesson-desc" data-sidx="${sIdx}" data-lidx="${lIdx}">${escapeHtml(lesson.description ?? '')}</textarea>
      </label>
      <div class="lesson-field">
        <span class="meta-label">Video</span>
        <div class="input-with-icon">
          <input type="text" value="${escapeHtml(lesson.video_url ?? '')}" placeholder="YouTube link, or upload a file" aria-label="Video link" data-field="lesson-video" data-sidx="${sIdx}" data-lidx="${lIdx}">
          <button type="button" class="small-upload-btn" data-action="uploadVideo" data-sidx="${sIdx}" data-lidx="${lIdx}" title="Upload a video file">Upload</button>
        </div>
      </div>
      <div class="lesson-meta-box lesson-field">
        <div class="meta-label">Pattern</div>
        <div class="pattern-control-row">
          <select class="pattern-select" data-field="lesson-pattern" data-sidx="${sIdx}" data-lidx="${lIdx}">
            <option value="__none__" ${!hasPattern ? 'selected' : ''}>None</option>
            <option value="" ${hasPattern && !lesson.pattern_name ? 'selected' : ''}>-- Capture Current Grid --</option>
            ${patternOptions}
          </select>
          <button type="button" class="small-capture-btn" data-action="capturePattern" data-sidx="${sIdx}" data-lidx="${lIdx}" title="Use the Studio grid as this lesson’s pattern">Use grid</button>
        </div>
      </div>
      ${renderLessonAppLink(lesson, sIdx, lIdx)}
      ${renderLessonAssignmentBox(lesson, sIdx, lIdx)}
    </div>
  `;
  return lessonEl;
}

// Fill a lessons container for a given section
/**
 * @param {number} sIdx
 * @param {HTMLElement} container
 */
function renderLessonsForSection(sIdx, container) {
  container.innerHTML = '';
  currentCourseData.sections[sIdx].lessons.forEach((_, lIdx) => {
    container.appendChild(renderLessonEl(sIdx, lIdx));
  });
}

// --- Event Delegation Handlers ---

function handleCourseCreatorClick(e) {
  const target = e.target.closest('button, .lesson-header-bar');
  if (!target) return;

  // Prevent event bubbling issues if clicking nested elements
  if (e.target.closest('input') || e.target.closest('select') || e.target.closest('textarea')) return;

  const action = target.dataset.action;
  const sIdx = parseInt(target.dataset.sidx);
  const lIdx = parseInt(target.dataset.lidx);

  if (action === 'toggleSection') {
    toggleSection(sIdx);
  } else if (action === 'removeSection') {
    removeSection(sIdx);
  } else if (action === 'addLesson') {
    addLessonToSection(sIdx);
  } else if (action === 'toggleLesson' || action === 'toggleLessonHeader') {
    // If header clicked, ensure we didn't click a button inside it (which is handled separately by closest)
    // But closest finds the outer div too.
    // If we clicked the button, target is button. If we clicked div, target is div.
    // We only want to toggle if action is explicitly set.
    toggleLesson(sIdx, lIdx);
  } else if (action === 'removeLesson') {
    handleRemoveClick(target, sIdx, lIdx);
  } else if (action === 'uploadVideo') {
    triggerLessonVideoUpload(sIdx, lIdx);
  } else if (action === 'capturePattern') {
    capturePatternForLesson(sIdx, lIdx);
  } else if (action === 'showLinkAssignment') {
    showLinkAssignmentPicker(target, sIdx, lIdx);
  } else if (action === 'cancelLinkAssignment') {
    rerenderAssignmentBox(sIdx, lIdx);
  } else if (action === 'createAssignment') {
    createAssignmentForLesson(sIdx, lIdx);
  } else if (action === 'unlinkAssignment') {
    unlinkAssignmentFromLesson(sIdx, lIdx);
  }
}

function handleCourseCreatorChange(e) {
  const target = e.target;
  const field = target.dataset.field;
  const sIdx = parseInt(target.dataset.sidx);
  const lIdx = parseInt(target.dataset.lidx);

  if (!field) return;

  if (field === 'section-title') {
    currentCourseData.sections[sIdx].title = target.value;
  } else if (field === 'section-published') {
    const isPublished = target.checked;
    currentCourseData.sections[sIdx].is_published = isPublished;
    const sectionEl = document.querySelector(`.section-builder[data-sidx="${sIdx}"]`);
    if (sectionEl) {
      sectionEl.classList.toggle('is-draft', !isPublished);
      qs('.publish-text', sectionEl).textContent = isPublished ? 'Published' : 'Draft';
    }
  } else if (field === 'lesson-title') {
    currentCourseData.sections[sIdx].lessons[lIdx].title = target.value;
  } else if (field === 'lesson-desc') {
    currentCourseData.sections[sIdx].lessons[lIdx].description = target.value;
  } else if (field === 'lesson-video') {
    currentCourseData.sections[sIdx].lessons[lIdx].video_url = target.value;
  } else if (field === 'lesson-pattern') {
    handlePatternSelect(target, sIdx, lIdx);
  } else if (field === 'lesson-app-link') {
    const lesson = currentCourseData.sections[sIdx].lessons[lIdx];
    const customInput = target.parentElement.querySelector('[data-field="lesson-app-link-custom"]');
    const isCustom = target.value === CUSTOM_LINK;
    customInput.hidden = !isCustom;
    if (isCustom) {
      customInput.focus();
      setCustomLink(customInput, lesson);
    } else {
      lesson.app_link = target.value || null;
    }
  } else if (field === 'lesson-app-link-custom') {
    setCustomLink(target, currentCourseData.sections[sIdx].lessons[lIdx]);
  } else if (field === 'lesson-assignment-link') {
    if (target.value) linkAssignmentToLesson(sIdx, lIdx, target.value);
  }
}


// Function to handle pattern selection in dropdown
/**
 * @param {number} sIdx
 * @param {number} lIdx
 */
async function handlePatternSelect(selectEl, sIdx, lIdx) {
  const patternName = selectEl.value;

  if (patternName === '__none__') {
    // Explicitly unlink — clears BOTH fields, not just pattern_name, since
    // js/features/courses/courses.js's loadLesson() (the student-facing Studio) only clears
    // the grid when pattern_json itself is null.
    currentCourseData.sections[sIdx].lessons[lIdx].pattern_json = null;
    currentCourseData.sections[sIdx].lessons[lIdx].pattern_name = null;
    selectEl.style.backgroundColor = '#f8d7da';
    setTimeout(() => selectEl.style.backgroundColor = '', 500);
    return;
  }

  if (!patternName) return; // "-- Capture Current Grid --" placeholder — set via the 📸 button, not selectable as an action

  try {
    let patternData = null;

    if (currentUser) {
      patternData = await loadPhrase(patternName);
    } else {
      const saved = getSavedPatterns();
      patternData = saved[patternName];
    }

    if (patternData) {
      // SNAPSHOT: Store the full JSON in the lesson
      currentCourseData.sections[sIdx].lessons[lIdx].pattern_json = patternData;
      currentCourseData.sections[sIdx].lessons[lIdx].pattern_name = patternName;

      // Visual Feedback
      const btn = selectEl.nextElementSibling; // The 'Update' button (capture btn)
      // Actually capture btn is unrelated to select feedback, but maybe useful to flash something?
      selectEl.style.backgroundColor = '#dff0d8';
      setTimeout(() => selectEl.style.backgroundColor = '', 500);
    } else {
      await alert("Could not load pattern data. It may have been deleted.");
    }
  } catch (err) {
    console.error("Error loading pattern for lesson:", err);
    await alert("Error loading pattern data.");
  }
}


// Function to handle remove click (2-step verification)
/**
 * @param {number} sIdx
 * @param {number} lIdx
 */
function handleRemoveClick(btn, sIdx, lIdx) {
  if (btn.getAttribute('data-confirm') === 'true') {
    // Second click: actually remove
    currentCourseData.sections[sIdx].lessons.splice(lIdx, 1);
    renderCourseStructure();
  } else {
    // First click: ask for confirmation
    btn.setAttribute('data-confirm', 'true');
    btn.textContent = "Confirm?";
    btn.style.borderColor = "#c0392b";
    btn.style.color = "#c0392b";
    btn.style.fontWeight = "bold";

    // Reset after 3 seconds if not clicked
    setTimeout(() => {
      // Check if button still exists in DOM (it might be gone if other updates happened)
      if (document.body.contains(btn)) {
        btn.setAttribute('data-confirm', 'false');
        btn.textContent = "Remove";
        btn.style = ""; // Clear inline styles
      }
    }, 3000);
  }
}

// Function to add a new section
function addSection() {
  currentCourseData.sections.push({
    title: `Section ${currentCourseData.sections.length + 1}`,
    lessons: [],
    is_published: false // Default to draft
  });
  // Auto-expand new section
  expandedSections.add(currentCourseData.sections.length - 1);
  renderCourseStructure();
}

/** @param {string | number | undefined} sIdx */
function toggleSection(sIdx) {
  const sectionEl = document.querySelector(`.section-builder[data-sidx="${sIdx}"]`);
  if (!sectionEl) return;

  const lessonsContainer = qs('.lessons-container', sectionEl);
  const toggleBtn = qs('[data-action="toggleSection"]', sectionEl);

  if (expandedSections.has(sIdx)) {
    expandedSections.delete(sIdx);
    lessonsContainer.classList.remove('active');
    toggleBtn.textContent = '▶';
    sectionEl.querySelector('.add-lesson-btn')?.remove();
  } else {
    expandedSections.add(sIdx);
    renderLessonsForSection(sIdx, lessonsContainer);
    lessonsContainer.classList.add('active');
    toggleBtn.textContent = '▼';
    if (!sectionEl.querySelector('.add-lesson-btn')) {
      const btn = document.createElement('button');
      btn.className = 'add-lesson-btn';
      btn.dataset.action = 'addLesson';
      btn.dataset.sidx = sIdx;
      btn.type = 'button';
      btn.textContent = '+ Add lesson';
      sectionEl.appendChild(btn);
    }
  }
}

/**
 * @param {number} sIdx
 * @param {number} lIdx
 */
function toggleLesson(sIdx, lIdx) {
  const key = `${sIdx}-${lIdx}`;
  const lessonEl = document.querySelector(`.lesson-builder[data-sidx="${sIdx}"][data-lidx="${lIdx}"]`);
  if (!lessonEl) return;

  const content = qs('.lesson-content', lessonEl);
  const toggleBtn = qs('.lesson-toggle-btn', lessonEl);

  if (expandedLessons.has(key)) {
    expandedLessons.delete(key);
    content.classList.remove('active');
    toggleBtn.textContent = '▶';
  } else {
    expandedLessons.add(key);
    content.classList.add('active');
    toggleBtn.textContent = '▼';
  }
}

// --- DRAG AND DROP HANDLERS ---

/**
 * @param {DragEvent} e
 * @param {string} type
 * @param {number} sIdx
 */
function courseDragStart(e, type, sIdx, lIdx = null) {
  dragEl = e.target; // The element being dragged
  dragSrcData = { type, sIdx, lIdx };

  if (!e.dataTransfer) return;
  e.dataTransfer.effectAllowed = 'move';
  // Use a dummy text for Firefox/others to allow drag
  e.dataTransfer.setData('text/plain', JSON.stringify({ type, sIdx, lIdx }));

  // Add dragging class for visuals
  setTimeout(() => targetEl(e).classList.add('dragging'), 0);
}

function courseDragOver(e) {
  if (e.preventDefault) e.preventDefault(); // Necessary to allow dropping
  e.dataTransfer.dropEffect = 'move';
  return false;
}

function courseDragEnter(e) {
  // Add visual cue
  const target = e.target.closest(dragSrcData.type === 'section' ? '.section-builder' : '.lesson-builder');
  if (target && target !== dragEl) {
    target.classList.add('drop-target');
  }
}

function courseDragLeave(e) {
  const target = e.target.closest(dragSrcData.type === 'section' ? '.section-builder' : '.lesson-builder');
  if (target) {
    target.classList.remove('drop-target');
  }
}

function courseDragEnd(e) {
  // Cleanup classes
  document.querySelectorAll('.dragging').forEach(el => el.classList.remove('dragging'));
  document.querySelectorAll('.drop-target').forEach(el => el.classList.remove('drop-target'));
  dragEl = null;
  dragSrcData = null;
}

/**
 * @param {DragEvent} e
 * @param {string} type
 * @param {number} targetSIdx
 */
function courseDrop(e, type, targetSIdx, targetLIdx = null) {
  if (e.stopPropagation) e.stopPropagation();

  // Source Data
  const src = dragSrcData;
  if (!src) return false;

  // Logic for swapping
  if (src.type !== type) return false; // Can't drop section on lesson or vice versa (for now)

  if (src.type === 'section') {
    // Reorder Sections
    if (src.sIdx !== targetSIdx) {
      const sections = currentCourseData.sections;
      const [moved] = sections.splice(src.sIdx, 1);
      sections.splice(targetSIdx, 0, moved);

      // Fix expanded Set indices maps (bit complex, so just clear or re-calc?)
      // Simplest: If the moved one was expanded, track it.
      // Actually, indices change, so the Set is now invalid.
      // Let's just clear expanded state or try to be smart.
      // Being dumb is safer: clear expanded to avoid confusion
      expandedSections.clear();
      expandedLessons.clear();
      // Or maybe expand the one we just moved
      expandedSections.add(targetSIdx);

      renderCourseStructure();
    }
  } else if (src.type === 'lesson') {
    // Reorder Lessons
    // Allow cross-section drops
    const sections = currentCourseData.sections;
    const sourceList = sections[src.sIdx].lessons;
    const targetList = sections[targetSIdx].lessons;

    // Remove from source
    const [moved] = sourceList.splice(src.lIdx, 1);

    // Add to target
    // If dropping onto a specific lesson, insert at that index
    // If targetLIdx is null (e.g. dropped on section header), append?
    // But our drop targets are ONLY lessons (handleDrop called from lesson-builder)

    if (targetLIdx !== null) {
      targetList.splice(targetLIdx, 0, moved);
    } else {
      // Should verify where it was dropped. For now, we only bind drop on .lesson-builder
      targetList.push(moved);
    }

    // Ensure new host section is expanded
    expandedSections.add(targetSIdx);
    expandedLessons.clear(); // Reset lesson expansion on drop to avoid mismatch

    renderCourseStructure();
  }

  return false;
}


// Function to render the UI for the course builder (structural render only)
function renderCourseStructure() {
  const container = document.getElementById('courseStructure');
  if (!container) return;
  container.innerHTML = '';

  currentCourseData.sections.forEach((section, sIdx) => {
    const isExpanded = expandedSections.has(sIdx);

    const sectionEl = document.createElement('div');
    sectionEl.className = `section-builder${section.is_published ? '' : ' is-draft'}`;
    sectionEl.setAttribute('draggable', 'true');
    sectionEl.dataset.sidx = sIdx;

    sectionEl.innerHTML = `
      <div class="section-header-bar">
        <div class="drag-handle" title="Drag to reorder section" aria-hidden="true">⋮⋮</div>
        <button type="button" class="toggle-btn" data-action="toggleSection" data-sidx="${sIdx}" aria-label="Show or hide lessons">${isExpanded ? '▼' : '▶'}</button>
        <div class="section-title-input">
          <input type="text" value="${escapeHtml(section.title ?? '')}" data-field="section-title" data-sidx="${sIdx}" placeholder="Section title" aria-label="Section title">
        </div>
        <label class="section-publish-toggle" title="Students only see published sections">
          <input type="checkbox" id="sec-pub-${sIdx}" ${section.is_published ? 'checked' : ''} data-field="section-published" data-sidx="${sIdx}">
          <span class="publish-switch" aria-hidden="true"></span>
          <span class="publish-text">${section.is_published ? 'Published' : 'Draft'}</span>
        </label>
        <button type="button" class="icon-btn remove-section-btn" data-action="removeSection" data-sidx="${sIdx}" title="Remove section" aria-label="Remove section">&times;</button>
      </div>
      <div class="lessons-container ${isExpanded ? 'active' : ''}" id="section-${sIdx}-lessons"></div>
      ${isExpanded ? `<button type="button" class="add-lesson-btn" data-action="addLesson" data-sidx="${sIdx}">+ Add lesson</button>` : ''}
    `;

    if (isExpanded) {
      renderLessonsForSection(sIdx, qs('.lessons-container', sectionEl));
    }

    container.appendChild(sectionEl);
  });
}

function updateThumbPreview() {
  const preview = document.getElementById('courseThumbPreview');
  const uploadBtn = document.getElementById('uploadCourseThumbBtn');
  const removeBtn = document.getElementById('removeCourseThumbBtn');
  if (!preview) return;

  // Course creation/editing is already admin-only at the entry point (the
  // Create Course button lives under #adminSection), but hide the upload
  // controls here too rather than relying solely on that — belt & suspenders.
  const isAdmin = isAdminUser(currentUser);
  if (uploadBtn) uploadBtn.style.display = isAdmin ? 'inline-block' : 'none';

  const url = currentCourseData.thumbnail_url;
  preview.style.backgroundImage = url ? `url('${url}')` : '';
  preview.classList.toggle('has-image', !!url);
  if (removeBtn) removeBtn.style.display = (isAdmin && url) ? 'inline-block' : 'none';
}

async function triggerCourseThumbnailUpload() {
  if (!currentUser || !isAdminUser(currentUser)) {
    return await alert("Only admins can upload course thumbnails.");
  }

  let fileInput = byId('courseThumbInput', HTMLInputElement);
  if (!fileInput) {
    fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.id = 'courseThumbInput';
    fileInput.style.display = 'none';
    fileInput.accept = 'image/*';
    document.body.appendChild(fileInput);
  }

  fileInput.onchange = async (e) => {
    const file = targetEl(e, HTMLInputElement).files?.[0];
    fileInput.value = ''; // allow re-selecting the same file later
    if (!file) return;

    // Size limit check (5MB — this is a thumbnail, not a video)
    if (file.size > 5 * 1024 * 1024) {
      await alert("Image file is too large. Max 5MB.");
      return;
    }

    const uploadBtn = byId('uploadCourseThumbBtn', HTMLButtonElement);
    const originalText = uploadBtn?.textContent;
    if (uploadBtn) { uploadBtn.textContent = "Uploading..."; uploadBtn.disabled = true; }

    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${requireUser().id}/${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;

      const { error } = await supabase.storage
        .from('course-thumbnails')
        .upload(fileName, file);

      if (error) throw error;

      const { data: publicData } = supabase.storage.from('course-thumbnails').getPublicUrl(fileName);
      currentCourseData.thumbnail_url = publicData.publicUrl;
      updateThumbPreview();

    } catch (err) {
      console.error("Thumbnail upload failed:", err);
      await alert("Upload failed: " + err.message);
    } finally {
      if (uploadBtn) { uploadBtn.textContent = originalText; uploadBtn.disabled = false; }
    }
  };

  fileInput.click();
}

/**
 * @param {number} sIdx
 * @param {number} lIdx
 */
async function triggerLessonVideoUpload(sIdx, lIdx) {
  if (!currentUser) return await alert("Please sign in to upload videos.");
  if (typeof isAdminUser === 'function' && !isAdminUser(currentUser)) {
    return await alert("Only admins can upload videos.");
  }

  // Using existing mediaInput if possible, or create a temporary one
  let fileInput = byId('lessonVideoInput', HTMLInputElement);
  if (!fileInput) {
    fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.id = 'lessonVideoInput';
    fileInput.style.display = 'none';
    fileInput.accept = 'video/*';
    document.body.appendChild(fileInput);
  }

  fileInput.onchange = async (e) => {
    const file = targetEl(e, HTMLInputElement).files?.[0];
    if (!file) return;

    // Size limit check (e.g. 50MB)
    if (file.size > 50 * 1024 * 1024) {
      await alert("Video file is too large. Max 50MB.");
      return;
    }

    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${requireUser().id}/${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;

      console.log("Uploading video...", fileName);
      // We can't easily show "Uploading..." in the input without triggering a save/render loop if we modified data.
      // But we CAN modify the input value in DOM if we find it.
      const inputs = qsa(`[data-field="lesson-video"]`);
      let inputEl = null;
      inputs.forEach(el => {
        if (parseInt(el.dataset.sidx) === sIdx && parseInt(el.dataset.lidx) === lIdx) inputEl = el;
      });

      if (inputEl) inputEl.value = "Uploading...";

      const { data, error } = await supabase.storage // Updated to use imported supabase
        .from('lesson-videos')
        .upload(fileName, file);

      if (error) throw error;

      const { data: publicData } = supabase.storage.from('lesson-videos').getPublicUrl(fileName); // Updated
      const publicUrl = publicData.publicUrl;

      currentCourseData.sections[sIdx].lessons[lIdx].video_url = publicUrl;

      const videoInput = qs(`.lesson-builder[data-sidx="${sIdx}"][data-lidx="${lIdx}"] [data-field="lesson-video"]`, document, HTMLInputElement);
      if (videoInput) videoInput.value = publicUrl;

      console.log("Upload successful:", publicUrl);

    } catch (err) {
      console.error("Upload failed:", err);
      await alert("Upload failed: " + err.message);
      // Clear "Uploading..." text from input
      const videoInput = qs(`.lesson-builder[data-sidx="${sIdx}"][data-lidx="${lIdx}"] [data-field="lesson-video"]`, document, HTMLInputElement);
      if (videoInput) videoInput.value = currentCourseData.sections[sIdx].lessons[lIdx].video_url || "";
    }
  };

  fileInput.click();
}

// ===== ASSIGNMENT MANAGEMENT =====

function getLessonEl(sIdx, lIdx) {
  return document.querySelector(`.lesson-builder[data-sidx="${sIdx}"][data-lidx="${lIdx}"]`);
}

/**
 * @param {number} sIdx
 * @param {number} lIdx
 */
function rerenderAssignmentBox(sIdx, lIdx) {
  const el = getLessonEl(sIdx, lIdx);
  if (!el) return;
  const box = el.querySelector('.lesson-assignment-box');
  if (!box) return;
  const lesson = currentCourseData.sections[sIdx]?.lessons[lIdx];
  if (!lesson) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = renderLessonAssignmentBox(lesson, sIdx, lIdx);
  box.replaceWith(tmp.firstElementChild);
}

/**
 * @param {number} sIdx
 * @param {number} lIdx
 */
function showLinkAssignmentPicker(triggerEl, sIdx, lIdx) {
  const lesson = currentCourseData.sections[sIdx]?.lessons[lIdx];
  if (!lesson) return;

  // Assignments that aren't linked to a different lesson
  const options = availableAssignments
    .filter(a => !a.lesson_id || a.lesson_id === lesson.id)
    .map(a => `<option value="${a.id}">${escapeHtml(a.title)}</option>`)
    .join('');

  if (!options) {
    alert('No assignments available. Create one first from the Assignments tab, or use "+ Create new" here.');
    return;
  }

  const emptyEl = triggerEl.closest('.lesson-assignment-empty') ?? triggerEl.parentElement;
  if (!emptyEl) return;
  emptyEl.innerHTML = `
    <select class="lesson-assignment-picker" data-field="lesson-assignment-link" data-sidx="${sIdx}" data-lidx="${lIdx}">
      <option value="">— Select assignment —</option>
      ${options}
    </select>
    <button class="small-cancel-btn" data-action="cancelLinkAssignment" data-sidx="${sIdx}" data-lidx="${lIdx}">Cancel</button>
  `;
}

/**
 * @param {number} sIdx
 * @param {number} lIdx
 * @param {string} assignmentId
 */
async function linkAssignmentToLesson(sIdx, lIdx, assignmentId) {
  const lesson = currentCourseData.sections[sIdx]?.lessons[lIdx];
  if (!lesson?.id) return;

  const { error } = await supabase
    .from('assignments')
    .update({ lesson_id: lesson.id, course_id: currentCourseData.id || null })
    .eq('id', assignmentId);

  if (error) { await alert('Failed to link assignment: ' + error.message); return; }

  const asgn = availableAssignments.find(a => a.id === assignmentId);
  lesson.assignment = { id: assignmentId, title: asgn?.title ?? '' };
  // Update availableAssignments local state so it reflects the link
  if (asgn) asgn.lesson_id = lesson.id;
  rerenderAssignmentBox(sIdx, lIdx);
}

/**
 * @param {number} sIdx
 * @param {number} lIdx
 */
async function createAssignmentForLesson(sIdx, lIdx) {
  const lesson = currentCourseData.sections[sIdx]?.lessons[lIdx];
  if (!lesson?.id) { await alert('Save the course first before creating an assignment.'); return; }

  const title = await prompt('Assignment title:', '');
  if (!title?.trim()) return;

  const { data, error } = await supabase
    .from('assignments')
    .insert({
      title: title.trim(),
      created_by: requireUser().id,
      lesson_id: lesson.id,
      course_id: currentCourseData.id || null,
      is_published: true,
    })
    .select('id, title')
    .single();

  if (error) { await alert('Failed to create assignment: ' + error.message); return; }

  lesson.assignment = { id: data.id, title: data.title };
  availableAssignments.push({ id: data.id, title: data.title, lesson_id: lesson.id });
  rerenderAssignmentBox(sIdx, lIdx);
}

/**
 * @param {number} sIdx
 * @param {number} lIdx
 */
async function unlinkAssignmentFromLesson(sIdx, lIdx) {
  const lesson = currentCourseData.sections[sIdx]?.lessons[lIdx];
  if (!lesson?.assignment) return;

  const { error } = await supabase
    .from('assignments')
    .update({ lesson_id: null })
    .eq('id', lesson.assignment.id);

  if (error) { await alert('Failed to unlink assignment: ' + error.message); return; }

  const asgn = availableAssignments.find(a => a.id === lesson.assignment.id);
  if (asgn) asgn.lesson_id = null;
  lesson.assignment = null;
  rerenderAssignmentBox(sIdx, lIdx);
}

/** @param {number} sIdx */
async function removeSection(sIdx) {
  if (await confirm("Delete section and all its lessons?")) {
    currentCourseData.sections.splice(sIdx, 1);
    renderCourseStructure();
  }
}

/**
 * @param {number} sIdx
 * @param {number} lIdx
 */
async function capturePatternForLesson(sIdx, lIdx) {
  currentCourseData.sections[sIdx].lessons[lIdx].pattern_json = serializePattern();
  currentCourseData.sections[sIdx].lessons[lIdx].pattern_name = "";
  const sel = qs(`.lesson-builder[data-sidx="${sIdx}"][data-lidx="${lIdx}"] .pattern-select`, document, HTMLSelectElement);
  if (sel) sel.value = "";
  await alert("Lesson pattern updated to current grid state!");
}


// ===== Event listeners ===== //

const ROUTE = 'course-creator';
let returnRoute = 'dashboard'; // where Close / Save Course goes back to

function openCourseCreator() {
  const route = getCurrentRoute();
  if (route === ROUTE) enterCourseCreator(); // already here: no hashchange fires
  else {
    returnRoute = route || 'dashboard';
    navigate(ROUTE);
  }
}

// "Create course" starts blank, but keeps an unsaved new course you were part-way through.
export function startNewCourse() {
  if (currentCourseData.id) resetCourseForm();
  openCourseCreator();
}

function resetCourseForm() {
  currentCourseData = { title: "", description: "", thumbnail_url: null, sections: [] };
  expandedSections.clear();
  expandedLessons.clear();
  ['courseTitle', 'courseDesc', 'courseLevel', 'courseCategory', 'courseTags', 'courseProgressionSelect']
    .forEach(id => { const el = /** @type {HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement} */ (byId(id)); if (el) el.value = ''; });
  setEditing(false);
  updateThumbPreview();
}

/** @param {boolean} isEditing */
function setEditing(isEditing) {
  const title = document.getElementById('courseCreatorTitle');
  if (title) title.textContent = isEditing ? 'Edit course' : 'New course';
  const saveBtn = document.getElementById('saveCourseBtn');
  const contBtn = document.getElementById('saveAndContinueBtn');
  if (saveBtn) saveBtn.textContent = isEditing ? 'Update Course' : 'Save Course';
  if (contBtn) contBtn.textContent = isEditing ? 'Update & Continue' : 'Save & Continue';
}

async function enterCourseCreator() {
  await Promise.all([loadPatternOptions(), loadAvailableAssignments(), populateCategoryDatalist(), populateProgressionSelect()]);
  // Set after populating — the select has no matching <option> until the
  // fetch above resolves, so assigning .value any earlier is a silent no-op.
  byId('courseProgressionSelect', HTMLSelectElement).value = currentCourseData.progression_id || '';

  // Initialize with one empty section if new
  if (currentCourseData.sections.length === 0 && !currentCourseData.id) {
    currentCourseData.sections.push({ title: "Section 1", lessons: [] });
    expandedSections.add(0);
  }
  updateThumbPreview();
  renderCourseStructure();
  highlightFocusLesson();
}

// Scrolls to the lesson Edit lesson came from and flashes it (js/features/courses/course-creator.css)
function highlightFocusLesson() {
  const id = focusLessonId;
  focusLessonId = null;
  const el = id && document.querySelector(`.lesson-builder[data-lesson-id="${id}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center' });
  el.classList.add('lesson-focus-flash');
  el.addEventListener('animationend', () => el.classList.remove('lesson-focus-flash'), { once: true });
}

// `focusLessonId`: open with that lesson's section expanded and the lesson highlighted
export async function loadCourseToEdit(course, { focusLessonId: lessonId = null } = {}) {
  currentCourseData = JSON.parse(JSON.stringify(course)); // Deep copy to avoid mutating original
  currentCourseData.sections = (currentCourseData.sections || [])
    .sort((a, b) => a.order_index - b.order_index)
    .map(s => ({ ...s, lessons: (s.lessons || []).sort((a, b) => a.order_index - b.order_index) }));
  byId('courseTitle', HTMLInputElement).value = course.title;
  byId('courseDesc', HTMLTextAreaElement).value = course.description;
  byId('courseLevel', HTMLInputElement).value = course.level ?? '';
  byId('courseCategory', HTMLInputElement).value = course.category || '';
  byId('courseTags', HTMLInputElement).value = (course.tags || []).join(', ');

  setEditing(true);

  // Collapse all by default on edit, except the section of the lesson to focus
  expandedSections.clear();
  focusLessonId = lessonId;
  const focusSection = currentCourseData.sections.findIndex(s => s.lessons.some(l => l.id === lessonId));
  if (focusSection !== -1) expandedSections.add(focusSection);

  // Hydrate lesson.assignment from DB for all saved lessons
  const lessonIds = currentCourseData.sections
    .flatMap(s => s.lessons.map(l => l.id).filter(Boolean));
  if (lessonIds.length > 0) {
    const { data: linked } = await supabase
      .from('assignments')
      .select('id, title, lesson_id')
      .in('lesson_id', lessonIds);
    const byLesson = new Map((linked || []).map(a => [a.lesson_id, { id: a.id, title: a.title }]));
    currentCourseData.sections.forEach(s => {
      s.lessons.forEach(l => { l.assignment = byLesson.get(l.id) ?? null; });
    });
  }

  openCourseCreator();
}

export function closeCourseCreator() {
  if (getCurrentRoute() === ROUTE) navigate(returnRoute);
}

document.getElementById('uploadCourseThumbBtn')?.addEventListener('click', triggerCourseThumbnailUpload);
document.getElementById('removeCourseThumbBtn')?.addEventListener('click', () => {
  currentCourseData.thumbnail_url = null;
  updateThumbPreview();
});



const addSectionBtn = document.getElementById('addSectionBtn');
addSectionBtn?.addEventListener('click', addSection);

document.getElementById('collapseAllSectionsBtn')?.addEventListener('click', () => {
  [...expandedSections].forEach(sIdx => toggleSection(sIdx));
});


// ===== SAVE ===== //

const saveCourseBtn = byId('saveCourseBtn', HTMLButtonElement);
const saveAndContinueBtn = byId('saveAndContinueBtn', HTMLButtonElement);

async function handleCourseSave(shouldClose = true) {
  const activeBtn = shouldClose ? saveCourseBtn : saveAndContinueBtn;
  const originalText = activeBtn.textContent;

  console.log("Save clicked! shouldClose:", shouldClose);

  if (!currentUser) {
    console.warn("Save aborted: No currentUser");
    await alert("Please sign in to save courses.");
    return;
  }

  const title = byId('courseTitle', HTMLInputElement).value.trim();
  const description = byId('courseDesc', HTMLTextAreaElement).value.trim();
  const levelRaw = byId('courseLevel', HTMLInputElement).value;
  const level = levelRaw ? parseInt(levelRaw, 10) : null;
  const category = byId('courseCategory', HTMLInputElement).value.trim();
  const tags = byId('courseTags', HTMLInputElement).value.split(',').map(t => t.trim()).filter(Boolean);
  const progressionId = byId('courseProgressionSelect', HTMLSelectElement).value || null;

  // Debug: Log what we are trying to save
  console.log("Saving Course:", { title, description, level, category, tags, progressionId, currentCourseData });

  if (!title) {
    await alert("Please enter a course title.");
    byId('courseTitle', HTMLInputElement).focus();
    return;
  }

  activeBtn.disabled = true;
  activeBtn.textContent = "Saving...";

  try {
    // 1. Check if Updating or Creating
    let courseId = currentCourseData.id;
    console.log("Course ID:", courseId, courseId ? "UPDATE MODE" : "CREATE MODE");

    if (courseId) {
      // === UPDATE Metatdata ===
      const { error: uErr } = await supabase
        .from('courses')
        .update({ title, description, level, category, tags, progression_id: progressionId, thumbnail_url: currentCourseData.thumbnail_url || null })
        .eq('id', courseId);
      if (uErr) throw uErr;
    } else {
      // === CREATE New Course ===
      const { data: newCourse, error: cErr } = await supabase
        .from('courses')
        .insert([{
          title,
          description,
          level,
          category,
          tags,
          progression_id: progressionId,
          thumbnail_url: currentCourseData.thumbnail_url || null,
          owner_id: currentUser.id,
          is_published: false // Explicitly draft
        }])
        .select().single();
      if (cErr) throw cErr;
      courseId = newCourse.id;
      // Update local ref
      currentCourseData.id = courseId;
    }

    // 2. Upsert Sections & Lessons
    console.log("Upserting sections and lessons...");
    const keptSectionIds = [];
    const keptLessonIds = [];

    for (let sIdx = 0; sIdx < currentCourseData.sections.length; sIdx++) {
      const sData = currentCourseData.sections[sIdx];
      let sId = sData.id;

      if (sId) {
        // Update Existing Section
        const { error: sUpdErr } = await supabase
          .from('sections')
          .update({
            title: sData.title,
            order_index: sIdx,
            is_published: sData.is_published
          })
          .eq('id', sId);
        if (sUpdErr) throw sUpdErr;
      } else {
        // Insert New Section
        const { data: newSec, error: sInsErr } = await supabase
          .from('sections')
          .insert([{
            course_id: courseId,
            title: sData.title,
            order_index: sIdx,
            is_published: sData.is_published ?? false
          }])
          .select().single();
        if (sInsErr) throw sInsErr;
        sId = newSec.id;
        sData.id = sId; // Update local state
      }
      keptSectionIds.push(sId);

      // Handle Lessons for this Section
      for (let lIdx = 0; lIdx < sData.lessons.length; lIdx++) {
        const lData = sData.lessons[lIdx];
        let lId = lData.id;
        const lPayload = {
          section_id: sId,
          title: lData.title,
          description: lData.description || "",
          video_url: lData.video_url || "",
          pattern_json: lData.pattern_json,
          pattern_name: lData.pattern_name,
          app_link: lData.app_link || null,
          order_index: lIdx
        };

        if (lId) {
          // Update Existing Lesson
          const { error: lUpdErr } = await supabase
            .from('lessons')
            .update(lPayload)
            .eq('id', lId);
          if (lUpdErr) throw lUpdErr;
        } else {
          // Insert New Lesson
          const { data: newLes, error: lInsErr } = await supabase
            .from('lessons')
            .insert([lPayload])
            .select().single();
          if (lInsErr) throw lInsErr;
          lId = newLes.id;
          lData.id = lId; // Update local state
        }
        keptLessonIds.push(lId);
      }
    }

    // 3. Prune Orphans
    console.log("Pruning orphans...");

    // A. Delete Removed Lessons (from kept sections)
    if (keptSectionIds.length > 0) {
      const { data: existingLessons } = await supabase
        .from('lessons')
        .select('id')
        .in('section_id', keptSectionIds);

      if (existingLessons) {
        const toDeleteIds = existingLessons
          .map(l => l.id)
          .filter(id => !keptLessonIds.includes(id));

        if (toDeleteIds.length > 0) {
          console.log("Deleting orphaned lessons:", toDeleteIds);
          await supabase.from('lessons').delete().in('id', toDeleteIds);
        }
      }
    }

    // B. Delete Removed Sections
    const { data: existingSections } = await supabase
      .from('sections')
      .select('id')
      .eq('course_id', courseId);

    if (existingSections) {
      const secToDelete = existingSections
        .map(s => s.id)
        .filter(id => !keptSectionIds.includes(id));

      if (secToDelete.length > 0) {
        console.log("Deleting orphaned sections:", secToDelete);
        await supabase.from('lessons').delete().in('section_id', secToDelete);
        await supabase.from('sections').delete().in('id', secToDelete);
      }
    }

    console.log("Save successful!");
    await offerCourseUpdate(courseId, title);

    if (shouldClose) {
      await alert("Course saved successfully!");
      closeCourseCreator();
      resetCourseForm();
    } else {
      // Show flashing "Saved!" message for 3 seconds
      const statusSpan = document.getElementById('courseSaveStatus');
      if (statusSpan) {
        statusSpan.style.opacity = "1";
        setTimeout(() => {
          statusSpan.style.opacity = "0";
        }, 3000);
      }

      // No longer a brand new course; this also replaces "Saving..."
      setEditing(true);
    }

    // Dispatch event to notify other modules (like courses.js) to refresh
    Bus.emit(BUS_EVENT.COURSE_DATA_CHANGED);

  } catch (err) {
    console.error("Error saving course (catch block):", err);
    activeBtn.textContent = originalText;
    await alert(`Failed to save course: ${err.message}`);
  } finally {
    activeBtn.disabled = false;
  }
}