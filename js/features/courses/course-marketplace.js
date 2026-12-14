import { alert, confirm } from '../../ui/alert.js';
import { Modal } from '../../ui/modal.js';
import { supabase } from '../../core/supabase-client.js';
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { currentUser, isAdminUser, requireUser } from '../../core/state.js';
import { fetchCourses, setActiveCourse, openSidebar } from './courses.js';
import { openAuthModal } from '../../core/auth.js';
import { targetEl, closestEl } from '../../core/dom.js';

/** @type {HTMLElement} */
let marketplaceModal = /** @type {any} */ (null);
let closeMarketBtn = null;
/** @type {HTMLElement} */
let marketGrid = /** @type {any} */ (null);
let marketPanel = null;
/** @type {HTMLElement} */
let marketSearchInput = /** @type {any} */ (null);
/** @type {HTMLElement} */
let marketFilterPillsEl = /** @type {any} */ (null);

// Raw fetch results, cached so search/filter re-renders don't re-hit the DB.
let cachedCourses = [];
let cachedOwnedIds = new Set();
let cachedArchivedIds = new Set();

// Search + status filter state. Filters are an inclusive multi-select: none
// active means "show everything" (today's behaviour, unchanged); each active
// filter OR-widens which statuses match. Search narrows via AND on top of
// that. Both persist for the session (not reset each time the modal opens)
// so an admin toggling Publish/Delete doesn't lose their place.
let searchQuery = '';
/** @type {number | null} */
let searchDebounce = null;
const activeFilters = new Set(); // subset of 'available' | 'owned' | 'archived' | 'draft'

const FILTERS = [
  { id: 'available', label: 'Available', adminOnly: false },
  { id: 'owned', label: 'Owned', adminOnly: false },
  { id: 'archived', label: 'Archived', adminOnly: false },
  { id: 'draft', label: 'Draft', adminOnly: true }, // drafts are invisible to non-admins anyway
];

// A course's single status bucket — matches the mutually-exclusive badge
// logic renderMarketplace() already used per-card (draft > archived > owned > available).
function courseStatus(course, ownedIds, archivedIds) {
  if (!course.is_published) return 'draft';
  const isOwned = ownedIds.has(course.id);
  if (isOwned && archivedIds.has(course.id)) return 'archived';
  if (isOwned) return 'owned';
  return 'available';
}

function renderFilterPills() {
  if (!marketFilterPillsEl) return;
  const isAdmin = isAdminUser(currentUser);
  marketFilterPillsEl.innerHTML = FILTERS
    .filter(f => !f.adminOnly || isAdmin)
    .map(f => `<button type="button" class="market-filter-pill${activeFilters.has(f.id) ? ' active' : ''}" data-filter="${f.id}">${f.label}</button>`)
    .join('');
}

function applyFiltersAndRender() {
  const isAdmin = isAdminUser(currentUser);
  const q = searchQuery.trim().toLowerCase();

  const visibleCourses = cachedCourses.filter(c => {
    if (!isAdmin && !c.is_published) return false; // non-admins never see drafts
    if (q && !c.title?.toLowerCase().includes(q)) return false;
    if (activeFilters.size > 0 && !activeFilters.has(courseStatus(c, cachedOwnedIds, cachedArchivedIds))) return false;
    return true;
  });

  renderMarketplace(visibleCourses, cachedOwnedIds, cachedArchivedIds, { filtered: !!q || activeFilters.size > 0 });
}

export async function openMarketplace({ search } = {}) {
  if (!marketplaceModal) return;
  if (search !== undefined) {
    searchQuery = search;
    if (marketSearchInput) marketSearchInput.value = search;
  }

  marketPanel.open();

  marketGrid.innerHTML = '<div class="loading-spinner">Loading courses...</div>';

  try {
    // 1. Fetch ALL courses
    const { data: allCourses, error: cErr } = await supabase
      .from('courses')
      .select('id, title, description, price, is_paid, thumbnail_url, owner_id, is_published')
      .order('created_at', { ascending: false });

    if (cErr) throw cErr;

    // 2. Fetch User's Owned Courses (with archive status)
    let ownedIds = new Set();
    let archivedIds = new Set();
    if (currentUser) {
      const { data: result, error: uErr } = await supabase
        .from('user_courses')
        .select('course_id, is_archived')
        .eq('user_id', currentUser.id);

      if (!uErr && result) {
        result.forEach(r => {
          ownedIds.add(r.course_id);
          if (r.is_archived) archivedIds.add(r.course_id);
        });
      }

      // Also owner owns their own courses
      allCourses.forEach(c => {
        if (c.owner_id === requireUser().id) ownedIds.add(c.id);
      });
    }

    cachedCourses = allCourses || [];
    cachedOwnedIds = ownedIds;
    cachedArchivedIds = archivedIds;

    renderFilterPills();
    applyFiltersAndRender();

  } catch (err) {
    console.error("Error loading marketplace:", err);
    marketGrid.innerHTML = '<div style="color:red">Failed to load courses.</div>';
  }
}

function renderMarketplace(visibleCourses, ownedIds, archivedIds = new Set(), { filtered = false } = {}) {
  marketGrid.innerHTML = '';

  const isAdmin = typeof isAdminUser === 'function' ? isAdminUser(currentUser) : false;

  if (visibleCourses.length === 0) {
    marketGrid.innerHTML = filtered
      ? '<p>No courses match your search/filters.</p>'
      : '<p>No courses available right now.</p>';
    return;
  }

  visibleCourses.forEach(course => {
    const isOwned = ownedIds.has(course.id);
    const isArchived = archivedIds.has(course.id);
    const isPaid = course.is_paid;
    const isPublished = course.is_published;

    // Badge
    let badgeClass = 'free';
    let badgeText = 'FREE';
    if (isPaid) { badgeClass = 'paid'; badgeText = `$${course.price}`; }
    if (isAdmin && !isPublished) { badgeClass = 'paid'; badgeText = 'DRAFT'; }
    else if (isOwned && isPublished) { badgeClass = 'free'; badgeText = isArchived ? 'ARCHIVED' : 'OWNED'; }

    // Button
    let btnClass = 'market-btn get';
    let btnText = 'Get Course';
    let btnAction = 'unlock-course';
    let btnDisabled = '';

    if (isPaid && !isOwned) {
      btnClass = 'market-btn buy';
      btnText = 'Buy Course';
    }

    if (isOwned) {
      if (isArchived) {
        btnClass = 'market-btn get';
        btnText = '✅ Activate';
        btnAction = 'activate-course';
      } else {
        btnClass = 'market-btn';
        btnText = '📦 Archive';
        btnAction = 'archive-course';
      }
    }

    const card = document.createElement('div');
    card.className = `market-card ${isPaid ? 'premium' : ''}`;
    if (!isPublished) card.style.opacity = '0.85';

    const thumbStyle = course.thumbnail_url
      ? `background-image: url('${course.thumbnail_url}')`
      : `background: linear-gradient(135deg, #1e3c72, #2a5298)`;

    let adminActions = '';
    if (isAdmin) {
      const publishLabel = isPublished ? 'Unpublish' : 'Publish';
      const publishColor = isPublished ? '#f39c12' : '#27ae60';

      adminActions = `
            <div style="display:flex; gap:8px; margin-top:8px;">
                <button class="market-btn" 
                    data-action="toggle-publish" data-id="${course.id}" data-status="${isPublished}"
                    style="background-color: ${publishColor}; border: none; flex:1;">
                    ${publishLabel}
                </button>
                <button class="market-btn" 
                    data-action="delete-course" data-id="${course.id}"
                    style="background-color: #e74c3c; border: none; flex:1;">
                    Delete
                </button>
            </div>
        `;
    }

    card.innerHTML = `
      <div class="card-thumb" style="${thumbStyle}">
        <div class="price-badge ${badgeClass}">${badgeText}</div>
      </div>
      <div class="card-content">
        <h3 class="card-title">${course.title} ${(!isPublished && isAdmin) ? '(Draft)' : ''}</h3>
        <div class="card-desc">${course.description || 'No description provided.'}</div>
        <button class="${btnClass}"
          ${btnDisabled}
          data-action="${btnAction}" data-id="${course.id}" data-paid="${isPaid}">
          ${btnText}
        </button>
        ${adminActions}
      </div>
    `;

    marketGrid.appendChild(card);
  });
}


export async function togglePublish(courseId, currentStatus) {
  const newStatus = !currentStatus;
  const action = newStatus ? "PUBLISH" : "UNPUBLISH";

  if (!await confirm(`ADMIN: Are you sure you want to ${action} this course?`)) return;

  try {
    const { error: cErr } = await supabase
      .from('courses')
      .update({ is_published: newStatus })
      .eq('id', courseId);

    if (cErr) throw cErr;

    if (newStatus === true) {
      const { error: sErr } = await supabase
        .from('sections')
        .update({ is_published: true })
        .eq('course_id', courseId);

      if (sErr) throw sErr;
    }

    Bus.emit(BUS_EVENT.COURSE_DATA_CHANGED);
    openMarketplace();
  } catch (err) {
    console.error("Publish toggle failed:", err);
    await alert("Failed to update status: " + err.message);
  }
}

export async function deleteCourse(courseId) {
  if (!await confirm("ADMIN: Are you sure you want to delete this course? This action cannot be undone.")) return;

  try {
    const { error } = await supabase
      .from('courses')
      .delete()
      .eq('id', courseId);

    if (error) throw error;

    Bus.emit(BUS_EVENT.COURSE_DATA_CHANGED);
    await alert("Course deleted successfully.");
    openMarketplace();

  } catch (err) {
    console.error("Delete failed:", err);
    await alert("Failed to delete course: " + err.message);
  }
}

export async function archiveCourse(courseId) {
  if (!currentUser) return;
  try {
    const { error } = await supabase
      .from('user_courses')
      .upsert({ user_id: currentUser.id, course_id: courseId, is_archived: true }, { onConflict: 'user_id,course_id' });
    if (error) throw error;
    Bus.emit(BUS_EVENT.COURSE_DATA_CHANGED);
    openMarketplace(); // Refresh to show Activate button
  } catch (err) {
    console.error('Archive failed:', err);
    await alert('Failed to archive course: ' + err.message);
  }
}

export async function activateCourse(courseId) {
  if (!currentUser) return;
  try {
    const { error } = await supabase
      .from('user_courses')
      .upsert({ user_id: currentUser.id, course_id: courseId, is_archived: false }, { onConflict: 'user_id,course_id' });
    if (error) throw error;
    await alert("Course activated! Let's start learning.");
    closeMarketplace();
    await fetchCourses();
    await setActiveCourse(courseId);
    openSidebar();
  } catch (err) {
    console.error('Activate failed:', err);
    await alert('Failed to activate course: ' + err.message);
  }
}

export async function unlockCourse(courseId, isPaid, btn) {
  if (!currentUser) {
    // Browsing the marketplace is open to everyone; "Get Course" is the
    // wall — sign in or create an account to actually unlock one.
    openAuthModal();
    return;
  }

  if (isPaid) {
    // Placeholder for Stripe/Payments
    await alert("Payment integration coming soon! (This is a paid course)");
    return;
  }

  if (btn) {
    btn.textContent = "Unlocking...";
    btn.disabled = true;
  }

  try {
    const { error } = await supabase
      .from('user_courses')
      .insert([{ user_id: currentUser.id, course_id: courseId }]);
    if (error) throw error;
    await alert("Course activated! Let's start learning.");
    closeMarketplace();
    await fetchCourses();
    await setActiveCourse(courseId);
    openSidebar();

  } catch (err) {
    console.error("Unlock failed:", err);
    await alert("Failed to unlock course. Please try again.");
    if (btn) {
      btn.textContent = "Get Course";
      btn.disabled = false;
    }
  }
}

export function closeMarketplace() {
  marketPanel?.close();
}

export function initCourseMarketplace() {
  marketplaceModal = document.getElementById('marketplaceModal');
  marketPanel = new Modal(marketplaceModal);
  closeMarketBtn = document.getElementById('closeMarketBtn');
  marketGrid = document.getElementById('marketGrid');
  marketSearchInput = document.getElementById('marketSearch');
  marketFilterPillsEl = document.getElementById('marketFilterPills');

  marketSearchInput?.addEventListener('input', (e) => {
    clearTimeout(searchDebounce);
    const value = targetEl(e, HTMLInputElement).value;
    searchDebounce = setTimeout(() => {
      searchQuery = value;
      applyFiltersAndRender();
    }, 250);
  });

  marketFilterPillsEl?.addEventListener('click', (e) => {
    const pill = closestEl(targetEl(e), '.market-filter-pill');
    if (!pill) return;
    const id = pill.dataset.filter;
    if (activeFilters.has(id)) activeFilters.delete(id);
    else activeFilters.add(id);
    renderFilterPills();
    applyFiltersAndRender();
  });

  // Event Delegation for Marketplace
  marketGrid?.addEventListener('click', async (e) => {
    const target = closestEl(targetEl(e), '[data-action]');
    if (!target) return;

    const action = target.dataset.action;
    const id = target.dataset.id;
    const status = target.dataset.status === 'true';
    const isPaid = target.dataset.paid === 'true';

    if (action === 'toggle-publish') {
      togglePublish(id, status);
    } else if (action === 'delete-course') {
      deleteCourse(id);
    } else if (action === 'unlock-course') {
      unlockCourse(id, isPaid, target);
    } else if (action === 'archive-course') {
      archiveCourse(id);
    } else if (action === 'activate-course') {
      activateCourse(id);
    }
  });

  closeMarketBtn?.addEventListener('click', closeMarketplace);
  marketplaceModal?.addEventListener('click', (e) => {
    if (e.target === marketplaceModal) closeMarketplace();
  });
}
