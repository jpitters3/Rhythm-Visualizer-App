import { alert, prompt } from '../../ui/alert.js';
import { Sidepanel, updateBodySidebarClass, setLastSidebarType, registerPanelOpener, toggleLastSidebar } from '../../ui/sidepanel.js';
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { currentUser, isAdminUser, currentLesson, setCurrentLesson, requireUser, userId } from '../../core/state.js';
import { onChange } from '../../core/stores.js';
import { applyPattern, serializePattern, dbSavePattern, refreshPatternSelect, snapshotCurrentState, showUnsavedPhrase } from '../../engine/pattern-crud.js';
import { stop } from '../../engine/noteplayer.js';
import { supabase } from '../../core/supabase-client.js';
import { updateAdminUI } from '../../core/auth.js';
import { currentProfile, loadCurrentProfile } from '../../core/profile.js';
import { isItemInPractice, togglePracticeItem, closePracticeSidebar } from '../practice/practice.js';
import { openCourseEditor } from './course-editor-entry.js';
import { openMarketplace } from './course-marketplace.js';
import { autoLinkText } from './glossary.js';
import { openAuthModal } from '../../core/auth.js';
import { extractYouTubeId } from '../../core/utils.js';
import { appLinkLabel, openAppLink } from './app-links.js';
import { renderThumbnail } from '../../ui/pattern-thumbnail.js';
import { clearGrid } from '../../engine/notegrid.js';
import { getLessonOverride, applyLessonOverride, captureLessonBaseline, guardBeforeReplacingGrid, renderLessonSettingsControl } from './lesson-settings.js';
import { MOBILE_MAX_WIDTH } from '../../core/config.js';
/** @import { PlayerCourse, PlayerSection, CourseLesson } from '../../types/app' */
import { qsa, byId, targetEl, closestEl } from '../../core/dom.js';

// ===== SIDEBAR LOGIC (OWNED COURSES) =====

/** @type {string | null | undefined} */
let activeCourseId = null;
let activeCourseCollapsed = false; // true = active course is visually folded
// Sections folded shut in the course panel, remembered on this device
const COLLAPSED_SECTIONS_KEY = 'panafide_collapsed_sections';
const collapsedSections = new Set(JSON.parse(localStorage.getItem(COLLAPSED_SECTIONS_KEY) || '[]'));

/**
 * @param {string} sectionId
 * @param {boolean | undefined} collapsed
 */
function setSectionCollapsed(sectionId, collapsed) {
  if (collapsed) collapsedSections.add(sectionId);
  else collapsedSections.delete(sectionId);
  localStorage.setItem(COLLAPSED_SECTIONS_KEY, JSON.stringify([...collapsedSections]));
  const el = document.querySelector(`.course-section[data-section-id="${sectionId}"]`);
  el?.classList.toggle('collapsed', collapsed);
  el?.querySelector('.section-toggle')?.setAttribute('aria-expanded', String(!collapsed));
}

let lessonContentExpanded = true; // lesson player content: expanded by default, collapses only on explicit click
/** @type {PlayerCourse[]} */
let allCourses = [];
/** @type {PlayerSection[]} */
let allSections = [];
/** @type {CourseLesson[]} */
let allLessons = [];
let completedLessonIds = new Set();

export async function fetchCourses() {
  if (!currentUser) renderCourseSidebar(null);

  try {
    // 1. Active course ID, from the profile already loaded at sign-in
    await loadCurrentProfile();
    activeCourseId = currentProfile?.current_course_id;

    // 2. Fetch User's Enrolled Courses AND Completed Lessons
    const [enrollRes, progressRes] = await Promise.all([
      supabase.from('user_courses').select('course_id, is_archived').eq('user_id', requireUser().id),
      supabase.from('user_lesson_progress').select('lesson_id').eq('user_id', requireUser().id)
    ]);

    const enrolledIds = new Set(enrollRes.data?.filter(e => !e.is_archived).map(e => e.course_id) || []);
    const archivedIds = new Set(enrollRes.data?.filter(e => e.is_archived).map(e => e.course_id) || []);
    completedLessonIds = new Set(progressRes.data?.map(p => p.lesson_id) || []);

    // 3. Fetch ALL courses (we filter in memory or complicated query)
    const { data: allCoursesData, error } = await supabase
      .from('courses')
      .select(`
        id, title, description, owner_id, is_published, thumbnail_url,
        sections (
          id, title, order_index, is_published,
          lessons (
            id, title, description, video_url, pattern_json, pattern_name, app_link, order_index, section_id
          )
        )
      `)
      .order('created_at', { ascending: false });

    if (error) throw error;

    // Filter: User Owns (Creator) OR User Enrolled
    // AND: Must be Published, UNLESS User is Owner+Admin
    const isAdmin = isAdminUser(currentUser);

    const myCourses = allCoursesData.filter(c => {
      const isOwner = c.owner_id === requireUser().id;
      const isEnrolled = enrolledIds.has(c.id);
      const isArchived = archivedIds.has(c.id);
      const canView = c.is_published || (isOwner && isAdmin);

      // Owners can always see their own courses (not archived);  enrolled must not be archived
      return (isOwner || isEnrolled) && canView && !isArchived;
    });

    allCourses = myCourses;

    allSections = myCourses.flatMap(c => {
      const isOwner = c.owner_id === currentUser?.id;
      return c.sections
        .filter(s => s.is_published || isAdmin || isOwner)
        .map(s => ({ ...s, courseTitle: c.title, courseId: c.id }));
    });

    allLessons = allSections.flatMap(s => s.lessons);

    renderCourseSidebar(myCourses);

  } catch (err) {
    console.error("Error fetching my courses:", err);
  }
}

// ── Course sidebar helpers ──────────────────────────────────────────────────

/** @param {string} state */
function courseStatusSVG(state) {
  if (state === 'complete') return `
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" class="status-icon">
      <circle cx="10" cy="10" r="9" class="course-done-fill"/>
      <path d="M6 10.5l2.5 2.5 5.5-5.5" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  if (state === 'inprogress') return `
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" class="status-icon">
      <circle cx="10" cy="10" r="9" fill="#e5e7eb" stroke="#d1d5db" stroke-width="1"/>
      <path d="M10 1A9 9 0 0 0 10 19Z" fill="#6b7280"/>
    </svg>`;
  return `
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" class="status-icon">
      <circle cx="10" cy="10" r="9" stroke="#d1d5db" stroke-width="1.5"/>
    </svg>`;
}

function lessonCompleteSVG() {
  return `
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" class="lesson-check-icon">
      <circle cx="10" cy="10" r="9" class="course-done-fill"/>
      <path d="M6 10.5l2.5 2.5 5.5-5.5" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
}

function lessonTypeInfo(lesson) {
  if (lesson.video_url) return {
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>`,
    label: 'Video'
  };
  if (lesson.pattern_json) return {
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>`,
    label: 'Pattern'
  };
  return {
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`,
    label: 'Reading'
  };
}

function courseState(course) {
  const all = course.sections.flatMap(s => s.lessons);
  if (all.length === 0) return 'empty';
  if (all.every(l => completedLessonIds.has(l.id))) return 'complete';
  if (all.some(l => completedLessonIds.has(l.id))) return 'inprogress';
  return 'empty';
}

function sectionState(section) {
  const ls = section.lessons;
  if (ls.length === 0) return 'empty';
  if (ls.every(l => completedLessonIds.has(l.id))) return 'complete';
  if (ls.some(l => completedLessonIds.has(l.id))) return 'inprogress';
  return 'empty';
}

// ── Render ─────────────────────────────────────────────────────────────────

export function renderCourseSidebar(courses) {

  const list = document.getElementById('courseList');
  const header = document.querySelector('#courseSidebar .sidebar-header');
  if (!list || !header) return;

  if (!currentUser) {
    list.innerHTML = `
      <div class="empty-courses">
        <!-- <h4>Not signed in.</h4> -->
        <h4>Please sign in to access courses.</h4>
        <button class="primary-btn" data-action="sign-in">Sign In</button><br/><br/><br/>
        <button id="openMarketplace" class="browse-big-btn" data-action="open-marketplace">Browse Course Marketplace</button>
      </div>
    `;

    // Clean header action (marketplace button only — Patterns button is static)
    header.querySelector('.browse-icon-btn[data-action="open-marketplace"]')?.remove();
    return;
  }

  // 1. Setup Header Button
  // If no courses, show Empty State
  if (courses.length === 0) {
    list.innerHTML = `
      <div class="empty-courses">
        <h4>No courses yet</h4>
        <p>Browse the marketplace to start learning.</p>
        <button class="browse-big-btn" data-action="open-marketplace">Browse Course Marketplace</button>
      </div>
    `;
    // Clean header action (marketplace button only — Patterns button is static)
    header.querySelector('.browse-icon-btn[data-action="open-marketplace"]')?.remove();
    return;
  }

  // If we have courses, ensure small Browse button exists in header
  if (!header.querySelector('.browse-icon-btn[data-action="open-marketplace"]')) {
    const btn = document.createElement('button');
    btn.className = 'browse-icon-btn';
    btn.dataset.action = 'open-marketplace';
    btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><path d="M12 8v8m-4-4h8"></path></svg> Courses`;

    // Group with the Patterns button so header spacing stays h3 | actions | close
    const actionsGroup = header.querySelector('.sidebar-header-actions');
    if (actionsGroup) {
      actionsGroup.appendChild(btn);
    } else {
      const closeBtn = document.getElementById('closeSidebar');
      if (closeBtn) {
        header.insertBefore(btn, closeBtn);
      } else {
        header.appendChild(btn); // Fallback
      }
    }
  }

  // 2. Sort: Active Course First
  // If no activeCourseId set, pick the first one
  if (!activeCourseId && courses.length > 0) {
    activeCourseId = courses[0].id;
    activeCourseCollapsed = false; // auto-picked courses start expanded
  }

  const sortedCourses = [...courses].sort((a, b) => {
    if (a.id === activeCourseId) return -1;
    if (b.id === activeCourseId) return 1;
    return 0;
  });

  // --- FLIP ANIMATION: PRE-CALCULATE ---
  const firstPositions = {};
  const currentItems = list.querySelectorAll('.course-item');
  currentItems.forEach(item => {
    const id = item.getAttribute('data-id');
    if (id) firstPositions[id] = item.getBoundingClientRect().top;
  });

  // 3. Progress bar — scoped to the active course
  const activeCourse = courses.find(c => c.id === activeCourseId);
  const activeLessons = activeCourse ? activeCourse.sections.flatMap(s => s.lessons) : [];
  const pct = activeLessons.length > 0
    ? Math.round(activeLessons.filter(l => completedLessonIds.has(l.id)).length / activeLessons.length * 100)
    : 0;
  const progressHtml = `
    <div class="course-progress">
      <span class="course-progress-label"><strong>${pct}%</strong> Completed</span>
      <div class="course-progress-bar"><div class="course-progress-fill" style="width:${pct}%"></div></div>
    </div>`;

  // 4. Render
  const chevronDown = `<svg class="course-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;
  const chevronRight = `<svg class="course-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`;

  list.innerHTML = progressHtml + sortedCourses.map(course => {
    const isActive = course.id === activeCourseId && !activeCourseCollapsed;

    if (isActive) {
      // === EXPANDED (ACTIVE) ===
      const isAdmin = isAdminUser(currentUser);
      const isOwner = course.owner_id === currentUser?.id;

      const sectionsHtml = course.sections
        .filter(s => s.is_published || isAdmin || isOwner)
        .sort((a, b) => a.order_index - b.order_index)
        .map(section => {
          const state = sectionState(section);
          const draftBadge = !section.is_published ? '<span class="draft-badge">Draft</span>' : '';
          const lessonsHtml = section.lessons
            .sort((a, b) => a.order_index - b.order_index)
            .map(lesson => {
              const isComplete = completedLessonIds.has(lesson.id);
              const { icon, label } = lessonTypeInfo(lesson);
              const leftIcon = isComplete
                ? lessonCompleteSVG()
                : `<span class="lesson-type-icon">${icon}</span>`;
              return `
                <div class="lesson-link" data-action="load-lesson" data-id="${lesson.id}">
                  ${leftIcon}
                  <div class="lesson-text">
                    <span class="lesson-title">${lesson.title}</span>
                    <span class="lesson-meta">${label}</span>
                  </div>
                </div>`;
            }).join('');

          const collapsed = collapsedSections.has(section.id);
          return `
            <div class="course-section${collapsed ? ' collapsed' : ''}" data-section-id="${section.id}">
              <button type="button" class="section-header section-toggle" data-action="toggle-section" data-section-id="${section.id}" aria-expanded="${!collapsed}">
                ${courseStatusSVG(state)}
                <span class="section-header-title">${section.title}${draftBadge}</span>
                ${chevronDown}
              </button>
              <div class="lesson-list">${lessonsHtml}</div>
            </div>`;
        }).join('');

      const editBtn = isAdmin ? `
        <button class="edit-course secondary-btn" data-action="edit-course" data-id="${course.id}" title="Edit Course" style="background:none;border:none;cursor:pointer;padding:4px;display:flex;align-items:center;color:#9ca3af;">
          <svg width="14" height="14" fill="currentColor" viewBox="0 0 16 16"><path d="M15.502 1.94a.5.5 0 0 1 0 .706L14.459 3.69l-2-2L13.502.646a.5.5 0 0 1 .707 0l1.293 1.293zm-1.75 2.456-2-2L4.939 9.21a.5.5 0 0 0-.121.196l-.805 2.414a.25.25 0 0 0 .316.316l2.414-.805a.5.5 0 0 0 .196-.12l6.813-6.814z"/><path fill-rule="evenodd" d="M1 13.5A1.5 1.5 0 0 0 2.5 15h11a1.5 1.5 0 0 0 1.5-1.5v-6a.5.5 0 0 0-1 0v6a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5v-11a.5.5 0 0 1 .5-.5H9a.5.5 0 0 0 0-1H2.5A1.5 1.5 0 0 0 1 2.5z"/></path></svg>
        </button>` : '';

      return `
        <div class="course-item active" data-id="${course.id}">
          <div class="course-header" data-action="toggle-course" data-id="${course.id}">
            <h4>${course.title}</h4>
            ${editBtn}
            ${chevronDown}
          </div>
          <div class="course-body">${sectionsHtml}</div>
        </div>`;

    } else {
      // === COLLAPSED (INACTIVE) ===
      const state = courseState(course);
      return `
        <div class="course-item collapsed" data-id="${course.id}">
          <div class="course-header" data-action="toggle-course" data-id="${course.id}">
            ${courseStatusSVG(state)}
            <h4>${course.title}</h4>
            ${chevronRight}
          </div>
        </div>`;
    }
  }).join('');

  // --- FLIP ANIMATION: PLAY ---
  const newItems = qsa('.course-item', list);
  newItems.forEach(item => {
    const id = item.getAttribute('data-id');
    const oldTop = firstPositions[id];

    if (oldTop !== undefined) {
      const newTop = item.getBoundingClientRect().top;
      const delta = oldTop - newTop;

      if (Math.abs(delta) > 0) {
        // Invert: fake position to be where it was
        item.style.transform = `translateY(${delta}px)`;
        item.style.transition = 'none';

        // Play: slide to new position
        requestAnimationFrame(() => {
          // Force layout
          item.getBoundingClientRect();
          item.style.transition = 'transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1)';
          item.style.transform = '';
        });
      }
    } else {
      // Item is new (e.g. just unlocked), maybe fade it in?
      item.style.opacity = '0';
      item.style.transform = 'translateY(10px)';
      requestAnimationFrame(() => {
        item.style.transition = 'all 0.4s ease';
        item.style.opacity = '1';
        item.style.transform = '';
      });
    }
  });

  // Re-apply admin UI because we just injected new admin-only elements
  updateAdminUI();
  // The list can re-render while the student is mid-search (e.g. a second
  // fetch after login) — keep their filter instead of silently clearing it.
  applyLessonSearch();
}

function applyLessonSearch() {
  const term = (byId('courseSearchInput', HTMLInputElement)?.value || '').toLowerCase();
  qsa('#courseList .lesson-link').forEach(link => {
    link.style.display = !term ? '' : link.textContent.toLowerCase().includes(term) ? 'flex' : 'none';
  });
}

/** @param {string} courseId */
export async function setActiveCourse(courseId) {
  activeCourseId = courseId;
  activeCourseCollapsed = false; // always expand when switching courses

  // Optimistic Render
  renderCourseSidebar(allCourses);

  // Persist
  if (currentUser) {
    rememberCurrentCourse(courseId);
    await supabase
      .from('profiles')
      .update({ current_course_id: courseId })
      .eq('user_id', currentUser.id);
  }
}

// Keeps the shared profile in step with what's saved, since fetchCourses()
// reads the active course from it rather than re-querying.
function rememberCurrentCourse(courseId) {
  if (currentProfile && currentProfile.user_id === currentUser?.id) currentProfile.current_course_id = courseId;
}

function applyLessonExpandedState() {
  const lessonContentEl = document.getElementById('lessonContent');
  const titleEl = document.getElementById('activeLessonTitle');
  if (lessonContentEl) lessonContentEl.style.display = lessonContentExpanded ? 'block' : 'none';
  if (titleEl) {
    const bareTitle = titleEl.textContent.replace(/^[▲▼]\s*/, '');
    titleEl.textContent = `${lessonContentExpanded ? '▲' : '▼'} ${bareTitle}`;
  }
}

/** @param {string} lessonId */
export async function loadLesson(lessonId) {
  try {
    if (!await guardBeforeReplacingGrid()) return;

    const lesson = allLessons.find(l => l.id === lessonId);
    if (!lesson) {
      await alert(`Lesson unavailable. Please try again or return to the course.`);
      return;
    }
    setCurrentLesson(lesson);

    // 1. Apply the groove to the grid — a personal override if the student
    // has one for this lesson (js/features/courses/lesson-settings.js), otherwise the shared
    // default — or clear it if there's neither.
    const override = await getLessonOverride(lessonId);
    const appliedOverride = await applyLessonOverride(lesson, override);

    if (appliedOverride) {
      showUnsavedPhrase(lesson.title || 'Lesson');
      captureLessonBaseline();
      snapshotCurrentState();
    } else if (lesson.pattern_json) {
      await applyPattern(lesson.pattern_json);
      showUnsavedPhrase(lesson.title || 'Lesson');
      // Update last saved state to prevent false dirty check
      captureLessonBaseline();
      snapshotCurrentState();
    } else {
      clearGrid();
      showUnsavedPhrase('- No Phrase Loaded -');
      captureLessonBaseline();
      snapshotCurrentState();
    }

    // 2. Show UI info
    const player = document.getElementById('lessonPlayer');
    if (!player) return;

    // Force visible as a sidebar
    openLessonSidebar();

    // A lesson in a folded section (e.g. reached with Next) unfolds it
    if (collapsedSections.has(lesson.section_id)) setSectionCollapsed(lesson.section_id, false);

    // Add active lesson style to lesson-link
    const lessonLink = document.querySelector(`.lesson-link[data-id="${lessonId}"]`);
    if (lessonLink) {
      lessonLink.classList.add('active-lesson');
    }

    // Remove active lesson style from other lesson-links
    const otherLessonLinks = document.querySelectorAll('.lesson-link:not([data-id="' + lessonId + '"])');
    otherLessonLinks.forEach(link => {
      link.classList.remove('active-lesson');
    });

    const section = allSections.find(s => s.id === lesson.section_id);
    const sectionTitle = section ? section.title : 'Unknown Section';

    // Also update the separate section header if it exists (for layout flexibility)
    const secTitleEl = document.getElementById('activeSectionTitle');
    const courseTitle = section ? section.courseTitle : 'Unknown Course';
    const courseId = section ? section.courseId : null;

    if (secTitleEl) {
      secTitleEl.innerHTML = `<span class="clickable-nav-title" data-action="open-sidebar-course" data-course-id="${courseId}" title="Open course sidebar">← ${courseTitle} • ${sectionTitle}</span>`;
    }

    const titleEl = document.getElementById('activeLessonTitle');
    if (titleEl) {
      // Format: "▲ Lesson Title • Section Title"
      titleEl.textContent = `${lesson.title}`;
    }

    // Every lesson load starts expanded, regardless of how the previous
    // lesson was left — collapsing is a per-lesson choice, not a sticky one.
    lessonContentExpanded = true;
    applyLessonExpandedState();

    // Inject Practice Button into Header
    const header = titleEl?.parentElement;
    if (header) {
      if (!header.classList.contains('lesson-header')) header.classList.add('lesson-header');

      let btnGroup = document.getElementById('lessonBtnGroup');
      if (!btnGroup) {
        btnGroup = document.createElement('div');
        btnGroup.id = 'lessonBtnGroup';
        btnGroup.className = 'lesson-btn-group';
        header.appendChild(btnGroup);
      }

      let pBtn = document.getElementById('addPracticeBtn');
      if (!pBtn) {
        pBtn = document.createElement('button');
        pBtn.id = 'addPracticeBtn';
        pBtn.className = 'practice-btn';
        btnGroup.appendChild(pBtn);
      }

      // Set Initial State
      const updateBtnState = () => {
        const isAdded = isItemInPractice('lesson', lesson.id);
        pBtn.innerHTML = isAdded ? '⛔️ Remove' : '➕ Add to Plan';
        pBtn.dataset.action = "toggle-practice";
        pBtn.dataset.lessonId = lesson.id;
        pBtn.dataset.lessonTitle = lesson.title;

        if (isAdded) {
          pBtn.style.borderColor = 'rgba(255,0,0,0.2)';
          pBtn.style.backgroundColor = 'rgba(255,0,0,0.02)';
        } else {
          pBtn.style.borderColor = 'var(--panel-border)';
          pBtn.style.backgroundColor = 'transparent';
        }
      };
      updateBtnState();

      // Admins and the course's creator: edit the lesson, or replace its phrase with the grid
      document.getElementById('editLessonBtn')?.remove();
      document.getElementById('updateLessonPhraseBtn')?.remove();
      if (canEditLesson(lesson.id)) {
        btnGroup.insertAdjacentHTML('beforeend', `
          <button type="button" id="editLessonBtn" class="practice-btn lesson-author-btn" data-action="edit-lesson" data-lesson-id="${lesson.id}">Edit lesson</button>
          <button type="button" id="updateLessonPhraseBtn" class="practice-btn lesson-author-btn" data-action="update-lesson-phrase" data-lesson-id="${lesson.id}" title="Replace this lesson's phrase with the one in the grid">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>
            Update phrase
          </button>`);
      }
    }

    const descEl = document.getElementById('lessonDescription');
    if (descEl) {
      const rawDesc = lesson.description || '';
      const canEditDescription = canEditLesson(lessonId);

      // Ensure we have an edit textarea available
      let editArea = byId('editLessonDescription', HTMLTextAreaElement);
      if (!editArea) {
        editArea = document.createElement('textarea');
        editArea.id = 'editLessonDescription';
        editArea.style.width = '100%';
        editArea.style.minHeight = '150px';
        editArea.style.padding = '12px';
        editArea.style.borderRadius = '8px';
        editArea.style.border = '1px dashed var(--accent-glow)';
        editArea.style.background = 'rgba(0,0,0,0.1)';
        editArea.style.color = 'var(--text)';
        editArea.style.fontFamily = 'inherit';
        editArea.style.fontSize = '15px';
        editArea.style.resize = 'vertical';
        descEl.parentNode?.insertBefore(editArea, descEl.nextSibling);

        // Appears only once the description differs from what's saved
        const saveDesc = document.createElement('button');
        saveDesc.type = 'button';
        saveDesc.id = 'saveLessonDescBtn';
        saveDesc.className = 'lesson-desc-save';
        saveDesc.dataset.action = 'save-lesson-description';
        saveDesc.setAttribute('aria-label', 'Save description');
        saveDesc.title = 'Save description';
        saveDesc.hidden = true;
        saveDesc.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
        editArea.after(saveDesc);
        editArea.addEventListener('input', () => {
          saveDesc.hidden = editArea.value === (currentLesson?.description || '');
        });
      }
      const saveDescBtn = document.getElementById('saveLessonDescBtn');
      if (saveDescBtn) saveDescBtn.hidden = true;

      // Toggle edit mode vs view mode based on ownership. The course creator
      // (or an admin) always sees the editable textarea, even when empty, so
      // they can still add a description. Everyone else only sees the
      // rendered description when there's actually content — an empty div
      // would otherwise just take up space in the sidebar for no reason.
      if (canEditDescription) {
        descEl.style.display = 'none';
        editArea.style.display = 'block';
        editArea.value = rawDesc;
      } else if (!rawDesc.trim()) {
        editArea.style.display = 'none';
        descEl.style.display = 'none';
      } else {
        editArea.style.display = 'none';
        descEl.style.display = 'block';
        descEl.setAttribute('contenteditable', 'false');

        // Render Glossary Links and preserve newlines for students!
        let formattedDesc = rawDesc;
        if (typeof autoLinkText === 'function') {
          formattedDesc = autoLinkText(formattedDesc);
        }
        descEl.innerHTML = formattedDesc.replace(/\n/g, '<br>');
      }
    }


    // Pattern preview
    const videoContainer = document.getElementById('videoContainer');
    let previewCanvas = byId('lessonPatternPreview', HTMLCanvasElement);
    if (lesson.pattern_name && lesson.pattern_json?.labels?.length > 0) {
      if (!previewCanvas) {
        previewCanvas = document.createElement('canvas');
        previewCanvas.id = 'lessonPatternPreview';
        previewCanvas.width = 320;
        previewCanvas.height = 180;
        previewCanvas.className = 'lesson-pattern-preview';

        // The phrase is already in the grid: just show the Studio. Phones close
        // the panel (it covers the screen); desktop keeps it beside the Studio.
        const openInStudio = () => {
          if (window.innerWidth <= MOBILE_MAX_WIDTH) closeSidebar();
          if (window.location.hash !== '#studio') window.location.hash = '#studio';
        };
        previewCanvas.addEventListener('click', openInStudio);

        const previewHint = document.createElement('p');
        previewHint.id = 'lessonPatternHint';
        previewHint.className = 'lesson-pattern-hint';
        previewHint.addEventListener('click', openInStudio);
        videoContainer?.after(previewHint);

        videoContainer?.after(previewCanvas);
      }
      const hint = document.getElementById('lessonPatternHint');
      if (hint) hint.textContent = `${matchMedia('(hover: none)').matches ? 'Tap' : 'Click'} to open in Studio`;
      requestAnimationFrame(() => renderThumbnail(previewCanvas, lesson.pattern_json));
    } else {
      previewCanvas?.remove();
      document.getElementById('lessonPatternHint')?.remove();
    }

    // Reset/Restore control (js/features/courses/lesson-settings.js) — re-anchored every load
    // right after whichever of the preview hint/canvas/video is currently
    // present, so it always sits between the preview and #lessonControls
    // regardless of whether this particular lesson has a pattern to preview.
    document.getElementById('lessonSettingsControl')?.remove();
    const settingsAnchor = document.getElementById('lessonPatternHint')
      || document.getElementById('lessonPatternPreview')
      || videoContainer;
    if (settingsAnchor) {
      const settingsEl = document.createElement('div');
      settingsEl.id = 'lessonSettingsControl';
      settingsAnchor.after(settingsEl);
      renderLessonSettingsControl(lesson);
    }

    // Completion Button
    const btn = document.getElementById('lessonCompleteBtn');
    const isComplete = completedLessonIds.has(lesson.id);

    if (btn) {
      btn.textContent = isComplete ? '✅ Completed' : 'Mark as Complete';
      btn.dataset.action = "toggle-completion";
      btn.dataset.lessonId = lesson.id;
      btn.style.display = 'inline-flex';
    }

    // Navigation Logic (Prev / Next)
    const nextBtn = document.getElementById('nextLessonBtn');
    const prevBtn = document.getElementById('prevLessonBtn');

    if (nextBtn || prevBtn) {
      // Find the course this lesson belongs to
      const course = allCourses.find(c => c.sections.some(s => s.lessons.some(l => l.id === lessonId)));

      let nextLesson = null;
      let prevLesson = null;

      if (course) {
        // Flatten lessons for THIS course only (respecting section draft rules)
        const isAdmin = isAdminUser(currentUser);
        const isOwner = course.owner_id === currentUser?.id;

        const courseLessons = course.sections
          .filter(s => s.is_published || isAdmin || isOwner)
          .sort((a, b) => a.order_index - b.order_index)
          .flatMap(s => s.lessons.sort((l1, l2) => l1.order_index - l2.order_index));

        const idx = courseLessons.findIndex(l => l.id === lessonId);

        if (idx !== -1) {
          if (idx < courseLessons.length - 1) nextLesson = courseLessons[idx + 1];
          if (idx > 0) prevLesson = courseLessons[idx - 1];
        }
      }

      // NEXT BUTTON
      if (nextBtn) {
        if (nextLesson) {
          nextBtn.style.display = 'inline-flex';
          nextBtn.dataset.action = 'load-lesson';
          nextBtn.dataset.id = nextLesson.id;
          nextBtn.title = `Next: ${nextLesson.title}`;

          // Visual cue : Faded if current lesson not complete
          if (completedLessonIds.has(lesson.id)) {
            nextBtn.classList.remove('faded');
          } else {
            nextBtn.classList.add('faded');
          }
        } else {
          nextBtn.style.display = 'none';
        }
      }

      // PREV BUTTON
      if (prevBtn) {
        if (prevLesson) {
          prevBtn.style.display = 'inline-flex';
          prevBtn.dataset.action = 'load-lesson';
          prevBtn.dataset.id = prevLesson.id;
          prevBtn.title = `Previous: ${prevLesson.title}`;
        } else {
          prevBtn.style.display = 'none';
        }
      }
    }

    // 3. Handle Video
    const videoCont = document.getElementById('videoContainer');
    if (videoCont) {
      if (lesson.video_url) {
        const videoId = extractYouTubeId(lesson.video_url);
        if (videoId) {
          videoCont.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${videoId}?rel=0" frameborder="0" allowfullscreen></iframe>`;
        } else {
          // Direct URL (Supabase storage or other)
          videoCont.innerHTML = `<video src="${lesson.video_url}" controls playsinline style="width: 100%; border-radius: 8px;"></video>`;
        }
        videoCont.style.display = 'block';
      } else {
        videoCont.style.display = 'none';
      }
    }

    // 4. "Play Rhythm by Ear" (or any Panafide page) the lesson points at
    const appLinkBtn = document.getElementById('lessonAppLinkBtn');
    if (appLinkBtn) {
      const label = appLinkLabel(lesson.app_link);
      appLinkBtn.hidden = !label;
      appLinkBtn.textContent = label;
      appLinkBtn.dataset.link = label ? lesson.app_link : '';
    }

  } catch (err) {
    console.error("loadLesson Error:", err);
    await alert("Error loading lesson: " + err.message);
  }
}

/** @param {string} courseId */
export async function editCourse(courseId) {
  const course = allCourses.find(c => c.id === courseId);
  if (!course) return;
  openCourseEditor(course);
  if (window.innerWidth <= MOBILE_MAX_WIDTH) closeSidebar();
}

export function closeSidebar(options = {}) {
  Sidepanel.closeAll();

  // Emit event so other systems (like Coaching Mode) can respond
  Bus.emit(BUS_EVENT.SIDEBAR_CLOSE_ALL, {
    reason: options.reason || 'generic',
    source: options.source || 'courses'
  });

  updateBodySidebarClass();
}

export function openLessonSidebar() {
  setLastSidebarType('lesson');
  closeSidebar({ reason: 'lesson-player', source: 'courses' }); // mutually exclusive
  lessonSidePanel.open();
  updateBodySidebarClass();
}

export function closeLessonSidebar() {
  lessonSidePanel.close();
  // Explicitly leaving the lesson — guardBeforeReplacingGrid() (js/lesson-
  // settings.js) should stop treating later, unrelated Studio actions this
  // session as lesson-scoped once the student has closed out of it.
  setCurrentLesson(null);
}

export function openSidebar() {
  setLastSidebarType('course');
  closeSidebar({ reason: 'course-list', source: 'courses' }); // mutually exclusive
  if (!courseSidePanel.isOpen) {
    courseSidePanel.open();
    if (allCourses.length === 0) fetchCourses();
  }
  updateBodySidebarClass();
}

export function toggleSidebar() {
  if (courseSidePanel.isOpen) {
    closeSidebar();
  } else {
    // Note: openSidebar already calls closeSidebar
    openSidebar();
  }
}

/** @param {string} lessonId */
export async function toggleLessonCompletion(lessonId) {
  if (!currentUser) {
    await alert("Please sign in to track progress.");
    return;
  }

  const isComplete = completedLessonIds.has(lessonId);

  if (isComplete) {
    const { error } = await supabase
      .from('user_lesson_progress')
      .delete()
      .eq('lesson_id', lessonId)
      .eq('user_id', currentUser.id);

    if (!error) completedLessonIds.delete(lessonId);
  } else {
    const { error } = await supabase
      .from('user_lesson_progress')
      .insert({ user_id: currentUser.id, lesson_id: lessonId });

    if (!error) {
      completedLessonIds.add(lessonId);

      // Check for Course Completion
      const course = allCourses.find(c => c.sections.some(s => s.lessons.some(l => l.id === lessonId)));
      if (course) {
        const courseLessonIds = course.sections.flatMap(s => s.lessons).map(l => l.id);
        const allComplete = courseLessonIds.every(id => completedLessonIds.has(id));
        if (allComplete) {
          triggerCourseCompletionCelebration(course.title);
        }
      }
    }
  }

  // Refresh UI
  renderCourseSidebar(allCourses);

  // Also update current button if viewing that lesson
  const btn = document.getElementById('lessonCompleteBtn');
  const nextBtn = document.getElementById('nextLessonBtn');

  if (btn) {
    const newState = completedLessonIds.has(lessonId);
    btn.textContent = newState ? '✅ Completed' : 'Mark as Complete';

    if (nextBtn) {
      if (newState) nextBtn.classList.remove('faded');
      else nextBtn.classList.add('faded');
    }
  }
}

function triggerCourseCompletionCelebration(courseTitle) {
  let overlay = document.getElementById('celebrationOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'celebrationOverlay';
    overlay.style.cssText = `
            position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 9999;
            display: flex; flex-direction: column; align-items: center; justify-content: center;
            opacity: 0; transition: opacity 0.5s ease; color: white; text-align: center;
        `;
    overlay.innerHTML = `
            <div style="transform: scale(0.8); animation: popIn 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards;">
                <h1 style="font-size: 3rem; margin-bottom: 20px;">🎉 Course Completed! 🎉</h1>
                <h2 id="celCourseTitle" style="font-size: 2rem; color: #ffd166; margin-bottom: 40px;"></h2>
                <div style="font-size: 4rem; margin-bottom: 30px;">🏆</div>
                <button class="primary-btn" style="font-size:1.2rem; padding: 12px 32px;" data-action="dismiss-celebration">Continue</button>
            </div>
            <style>
                @keyframes popIn { to { transform: scale(1); } }
            </style>
        `;
    document.body.appendChild(overlay);
  }

  byId('celCourseTitle').textContent = courseTitle;
  requestAnimationFrame(() => overlay.style.opacity = '1');
}

// Admins, and whoever created the lesson's course
function canEditLesson(lessonId) {
  const course = allCourses.find(c => c.sections.some(sec => sec.lessons.some(l => l.id === lessonId)));
  return isAdminUser(currentUser) || (!!currentUser && course?.owner_id === currentUser.id);
}

// Course editor, with this lesson's section open and the lesson highlighted
/** @param {string} lessonId */
function editLesson(lessonId) {
  const course = allCourses.find(c => c.sections.some(sec => sec.lessons.some(l => l.id === lessonId)));
  if (!course) return;
  openCourseEditor(course, { focusLessonId: lessonId });
  if (window.innerWidth <= MOBILE_MAX_WIDTH) closeSidebar();
}

/** @param {string} html */
function flashSaved(btn, html) {
  if (!btn) return;
  const original = btn.innerHTML;
  btn.innerHTML = html;
  setTimeout(() => { btn.innerHTML = original; }, 2000);
}

/** @param {string} lessonId */
export async function saveLessonDescription(lessonId) {
  const lesson = allLessons.find(l => l.id === lessonId);
  const editArea = byId('editLessonDescription', HTMLTextAreaElement);
  if (!lesson || !editArea) return;
  const description = editArea.value;
  const { error } = await supabase.from('lessons').update({ description }).eq('id', lessonId);
  if (error) {
    console.error('Failed to update lesson description:', error);
    await alert('Error updating description: ' + error.message);
    return;
  }
  lesson.description = description;
  const btn = document.getElementById('saveLessonDescBtn');
  if (btn && editArea.value === description) btn.hidden = true;
}

// The grid becomes the lesson's phrase (and is saved to the library under that name)
/** @param {string} lessonId */
export async function updateLessonPhrase(lessonId) {
  const lesson = allLessons.find(l => l.id === lessonId);
  if (!lesson) {
    await alert("Lesson not found.");
    return;
  }

  const newName = await prompt("Phrase name (saves to your library and the lesson):", lesson.pattern_name || lesson.title);
  if (newName === null) return;
  const trimmedName = newName.trim();
  if (!trimmedName) {
    await alert("Name cannot be empty.");
    return;
  }

  try {
    const pattern_json = serializePattern();
    await dbSavePattern(trimmedName, pattern_json);
    await refreshPatternSelect();

    const { error } = await supabase
      .from('lessons')
      .update({ pattern_json, pattern_name: trimmedName })
      .eq('id', lessonId);
    if (error) throw error;

    lesson.pattern_json = pattern_json;
    lesson.pattern_name = trimmedName;
    snapshotCurrentState(); // no "unsaved changes" warning for what was just saved

    const preview = document.getElementById('lessonPatternPreview');
    if (preview) renderThumbnail(preview, pattern_json);
    flashSaved(document.getElementById('updateLessonPhraseBtn'), 'Phrase updated');
  } catch (err) {
    console.error("Failed to update lesson pattern:", err);
    await alert("Error updating phrase: " + err.message);
  }
}

// ==== EVENT DELEGATION ====

document.body.addEventListener('click', async (e) => {
  const target = closestEl(targetEl(e), '[data-action]');
  if (!target) return;

  const action = target.dataset.action;
  const id = target.dataset.id; // generic ID

  switch (action) {
    case 'sign-in':
      openAuthModal();
      break;
    case 'open-marketplace':
      openMarketplace();
      break;
    case 'edit-course':
      if (id) editCourse(id);
      break;
    case 'load-lesson':
      if (id) {
        if (typeof stop === 'function') stop(); // ensure we stop playback
        loadLesson(id);
      }
      break;
    case 'set-active-course':
      const cid = target.dataset.courseId || target.dataset.id;
      if (cid) setActiveCourse(cid);
      break;
    case 'toggle-course':
      const toggleId = target.dataset.id;
      if (toggleId) {
        if (activeCourseId === toggleId) {
          // Toggle collapsed state of already-active course
          activeCourseCollapsed = !activeCourseCollapsed;
          renderCourseSidebar(allCourses);
        } else {
          // Switch to a different course (always expand it)
          activeCourseCollapsed = false;
          setActiveCourse(toggleId);
        }
      }
      break;
    case 'toggle-completion':
      const lid = target.dataset.lessonId;
      if (lid) toggleLessonCompletion(lid);
      break;
    case 'toggle-section': {
      const sid = target.dataset.sectionId;
      if (sid) setSectionCollapsed(sid, !collapsedSections.has(sid));
      break;
    }
    case 'edit-lesson':
      if (target.dataset.lessonId) editLesson(target.dataset.lessonId);
      break;
    case 'update-lesson-phrase':
      if (target.dataset.lessonId) updateLessonPhrase(target.dataset.lessonId);
      break;
    case 'save-lesson-description':
      if (currentLesson) saveLessonDescription(currentLesson.id);
      break;
    case 'open-sidebar-course':
      closeLessonSidebar();
      openSidebar();
      break;
    case 'toggle-practice':
      const pLid = target.dataset.lessonId;
      const pTitle = target.dataset.lessonTitle;
      if (pLid) {
        e.stopPropagation();
        await togglePracticeItem('lesson', pLid, pTitle);
        const pBtn = document.getElementById('addPracticeBtn');
        if (pBtn) {
          const isAdded = isItemInPractice('lesson', pLid);
          pBtn.innerHTML = isAdded ? '⛔️ Remove' : '➕ Add to Plan';
          if (isAdded) {
            pBtn.style.borderColor = 'rgba(255,0,0,0.2)';
            pBtn.style.backgroundColor = 'rgba(255,0,0,0.02)';
          } else {
            pBtn.style.borderColor = 'var(--panel-border)';
            pBtn.style.backgroundColor = 'transparent';
          }
        }
      }
      break;
    case 'toggle-sidebar':
      e.stopPropagation();
      closePracticeSidebar();
      toggleSidebar();
      break;
    case 'toggle-last-sidebar':
      e.stopPropagation();
      closePracticeSidebar();
      toggleLastSidebar();
      break;
    case 'dismiss-celebration':
      const overlay = document.getElementById('celebrationOverlay');
      if (overlay) {
        overlay.style.opacity = '0';
        setTimeout(() => overlay.remove(), 500);
      }
      break;
  }
});

// Sidepanel instances — onClose calls updateBodySidebarClass for ESC/auto-close
const courseSidePanel = new Sidepanel(document.getElementById('courseSidebar'), { onClose: updateBodySidebarClass });
const lessonSidePanel = new Sidepanel(document.getElementById('lessonPlayer'), { onClose: updateBodySidebarClass });

// Register openers so toggleLastSidebar can reopen the correct panel.
// The lesson opener falls back to the course list if no lesson is loaded.
registerPanelOpener('course', openSidebar);
registerPanelOpener('lesson', () => currentLesson ? openLessonSidebar() : openSidebar());

// Sidebar Toggles (Existing ID-based, can stay or move to delegation)

const sidebarCloseBtn = document.getElementById('closeSidebar');
if (sidebarCloseBtn) sidebarCloseBtn.addEventListener('click', closeSidebar);

const activeLessonHeader = document.getElementById('lessonHeader');
if (activeLessonHeader) {
  activeLessonHeader.addEventListener('click', (e) => {
    if (targetEl(e).closest('button')) return; // its buttons act, they don't collapse
    lessonContentExpanded = !lessonContentExpanded;
    applyLessonExpandedState();
  });
}

const closeLessonBtn = document.getElementById('closeLessonBtn');
if (closeLessonBtn) {
  closeLessonBtn.addEventListener('click', closeLessonSidebar);
}

// const lessonCoursesBtn = document.getElementById('lessonCoursesBtn');
// if (lessonCoursesBtn) {
//   lessonCoursesBtn.addEventListener('click', () => {
//     closeLessonSidebar();
//     openSidebar();
//   });
// }

// Cross-module Events
Bus.on(BUS_EVENT.COURSE_DATA_CHANGED, () => {
  fetchCourses();
});

Bus.on(BUS_EVENT.REQUEST_LOAD_LESSON, (e) => {
  if (e.detail && e.detail.lessonId) {
    if (allLessons.length === 0) {
      fetchCourses().then(() => {
        loadLesson(e.detail.lessonId);
      });
    } else {
      loadLesson(e.detail.lessonId);
    }
  }
});

export function initCourses() {
  const closeBtn = document.getElementById('closeSidebarBtn');
  closeBtn?.addEventListener('click', closeSidebar);

  const refreshBtn = document.getElementById('refreshCoursesBtn');
  refreshBtn?.addEventListener('click', fetchCourses);

  const openMarketBtn = document.getElementById('openMarketBtn');
  openMarketBtn?.addEventListener('click', () => {
    openMarketplace();
  });

  document.getElementById('courseSearchInput')?.addEventListener('input', applyLessonSearch);
  document.getElementById('lessonAppLinkBtn')?.addEventListener('click', (e) => openAppLink(/** @type {HTMLElement} */ (e.currentTarget).dataset.link));

  // BUS LISTENERS
  onChange(userId, id => {
    if (id) { fetchCourses(); return; }
    activeCourseId = null;
    setCurrentLesson(null);
    allCourses = [];
    allSections = [];
    allLessons = [];
    closeSidebar();
    const list = document.getElementById('courseList');
    if (list) list.innerHTML = '<p class="empty-state">Sign in to view your courses.</p>';
  });

  Bus.on(BUS_EVENT.COURSE_UNLOCKED, async (e) => {
    const courseId = e.detail?.courseId;
    // Eagerly set the target course and open sidebar before the network fetch
    // so the user sees the response immediately.
    if (courseId) {
      activeCourseId = courseId;
      closeSidebar();
      openSidebar();
    }
    await fetchCourses();
    // fetchCourses overwrites activeCourseId from the profile — restore it.
    if (courseId) {
      activeCourseId = courseId;
      renderCourseSidebar(allCourses);
      // Persist without waiting
      if (currentUser) {
        rememberCurrentCourse(courseId);
        supabase.from('profiles').update({ current_course_id: courseId }).eq('user_id', currentUser.id);
      }
    }
  });

  Bus.on(BUS_EVENT.OPEN_COURSE, (e) => {
    if (e.detail?.courseId) {
      setActiveCourse(e.detail.courseId);
      openSidebar();
    }
  });
}