import { supabase } from '../../core/supabase-client.js';
import { currentUser } from '../../core/state.js';
import { currentProfile, loadCurrentProfile, profile } from '../../core/profile.js';
import { onChange } from '../../core/stores.js';
import { openAuthModal } from '../../core/auth.js';
import { navigate, getCurrentRoute } from '../../core/router.js';
import { escapeHtml } from '../../core/utils.js';
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { startTour, TOUR_KEY } from '../account/onboarding-tour.js';
import { togglePracticeSidebar } from '../practice/practice.js';
import { refreshRemindersButton } from '../account/practice-reminders.js';
import { byId, qsa } from '../../core/dom.js';

// ── Module state ──────────────────────────────────────────────────────────────

// When the teacher navigates to a student's dashboard, these are set
let viewingAsUserId = null;
let viewingAsName = null;
// Bumped on every goals save so an older in-flight load can't repaint stale goals.
let goalsSaveVersion = 0;

// ── Public API ────────────────────────────────────────────────────────────────

export function initDashboard() {
  window.addEventListener('routeChanged', e => {
    if (e.detail.route === 'dashboard') {
      if (!currentUser) { navigate('home'); return; }
      loadDashboard();
      if (!localStorage.getItem(TOUR_KEY)) startTour('dashboard');
    }
  });

  // Signing in lands in the Studio. Registered after initAuth, so a session
  // restored on page load doesn't move anyone; Google returns: js/core/router.js
  Bus.on(BUS_EVENT.AUTH_LOGIN, () => {
    if (getCurrentRoute() !== 'studio') navigate('studio');
  });

  // Profile loads 500ms after sign-in: update the greeting once it arrives
  onChange(profile, () => {
    if (viewingAsUserId) return;
    const greetEl = document.getElementById('dashGreetName');
    if (greetEl) greetEl.textContent = currentProfile?.first_name || currentProfile?.username || (currentUser?.email?.split('@')[0] ?? 'there');
  });

  // On logout: go to the home/feature page
  Bus.on(BUS_EVENT.AUTH_LOGOUT, () => {
    navigate('home');
  });

  // Dashboard nav link: route based on auth state, always back to your own dashboard
  document.getElementById('navDashboardBtn')?.addEventListener('click', e => {
    e.preventDefault();
    const wasViewingAs = !!viewingAsUserId;
    viewingAsUserId = null;
    viewingAsName = null;
    navigate(currentUser ? 'dashboard' : 'home');
    if (wasViewingAs && getCurrentRoute() === 'dashboard') loadDashboard();
  });

  // Home view CTA buttons
  document.getElementById('dashCreateAccountBtn')?.addEventListener('click', () => openAuthModal());
  document.getElementById('dashSignInBtn')?.addEventListener('click', () => openAuthModal());

  // Goals modal buttons (exist in DOM from page load)
  document.getElementById('dashGoalsEditBtn')
    ?.addEventListener('click', openGoalsModal);
  document.getElementById('dashGoalsCancelBtn')
    ?.addEventListener('click', closeGoalsModal);
  document.getElementById('dashGoalsSaveBtn')
    ?.addEventListener('click', saveGoals);
  document.getElementById('dashGoalsModal')
    ?.addEventListener('click', e => { if (e.target === e.currentTarget) closeGoalsModal(); });

  // Practice "view all" shortcut
  document.getElementById('dashPracticeLink')
    ?.addEventListener('click', () => navigate('practice'));

  // Exit "view as student" mode
  document.getElementById('dashViewingExitBtn')
    ?.addEventListener('click', () => {
      viewingAsUserId = null;
      viewingAsName = null;
      loadDashboard();
    });
}

/** Called from student-management.js when teacher clicks a student. */
export function viewStudentDashboard(studentId, displayName) {
  viewingAsUserId = studentId;
  viewingAsName = displayName;
  navigate('dashboard');
  if (getCurrentRoute() === 'dashboard') loadDashboard();
}

// ── Load & render ─────────────────────────────────────────────────────────────

export async function loadDashboard() {
  const userId = viewingAsUserId ?? currentUser?.id;
  if (!userId) return;

  // Viewing-as banner
  const banner = document.getElementById('dashViewingBanner');
  const editBtn = document.getElementById('dashGoalsEditBtn');
  if (viewingAsUserId) {
    banner?.removeAttribute('hidden');
    const nameEl = document.getElementById('dashViewingName');
    if (nameEl) nameEl.textContent = viewingAsName || 'Student';
    editBtn?.setAttribute('hidden', '');
  } else {
    banner?.setAttribute('hidden', '');
    editBtn?.removeAttribute('hidden');
  }
  refreshRemindersButton(!!viewingAsUserId);

  // Greeting
  const greetEl = document.getElementById('dashGreetName');
  if (greetEl) {
    if (viewingAsUserId) {
      greetEl.textContent = (viewingAsName || 'Student').split(' ')[0];
    } else {
      greetEl.textContent =
        currentProfile?.first_name ||
        currentProfile?.username ||
        (currentUser?.email?.split('@')[0] ?? 'there');
    }
  }

  // Fetch all data in parallel
  const goalsVersionAtFetch = goalsSaveVersion;
  const [assignmentRow, goalsRow, practiceRes, courseIdsRes] = await Promise.all([
    fetchCurrentAssignment(userId),
    fetchGoals(userId),
    supabase
      .from('practice_items')
      .select('id, title, item_type')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true })
      .limit(5),
    supabase
      .from('user_courses')
      .select('course_id')
      .eq('user_id', userId)
      .neq('is_archived', true),
  ]);

  renderAssignment(assignmentRow);
  if (goalsVersionAtFetch === goalsSaveVersion) renderGoals(goalsRow);
  renderPractice(practiceRes.data || []);
  await renderCourses((courseIdsRes.data || []).map(r => r.course_id));
  renderDailyQuote();
}

// ── Daily quote ───────────────────────────────────────────────────────────────

const DAILY_QUOTES = [
  { text: "Rhythm is the soul of life. The whole universe revolves in rhythm.", author: "Babatunde Olatunji" },
  { text: "Music is the space between the notes.", author: "Claude Debussy" },
  { text: "Practice isn't the thing you do once you're good. It's the thing you do that makes you good.", author: "Malcolm Gladwell" },
  { text: "The instrument is only as vast as the person playing it.", author: "Anonymous" },
  { text: "Silence is the canvas rhythm is painted on.", author: "Anonymous" },
  { text: "You don't have to be great to start, but you have to start to be great.", author: "Zig Ziglar" },
  { text: "In every walk with nature, one receives far more than he seeks.", author: "John Muir" },
  { text: "Slow is smooth, and smooth is fast.", author: "Anonymous" },
  { text: "A musician must make music, an artist must paint, a poet must write, if he is to be ultimately at peace with himself.", author: "Abraham Maslow" },
  { text: "The groove is a conversation between what you play and what you leave out.", author: "Anonymous" },
  { text: "Where words fail, music speaks.", author: "Hans Christian Andersen" },
  { text: "Small daily improvements are the key to staggering long-term results.", author: "Anonymous" },
  { text: "Listening is the beginning of playing.", author: "Anonymous" },
];

// QuoteSlate ANDs multiple comma-separated tags (needs a quote matching all of
// them at once), which usually matches nothing — so request a single tag,
// rotated daily, rather than a combined list.
const QUOTE_TAGS = ['creativity', 'wisdom', 'motivation', 'perseverance', 'inspiration'];
const QUOTE_CACHE_KEY = 'gp_daily_quote';

function dayOfYear() {
  return Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0)) / 86400000);
}

/** Local fallback pick — deterministic, same quote for everyone, all day. */
function localDailyQuote() {
  return DAILY_QUOTES[dayOfYear() % DAILY_QUOTES.length];
}

/**
 * @param {string} text
 * @param {string} author
 */
function paintQuote(text, author) {
  const textEl = document.getElementById('dashQuoteText');
  const authorEl = document.getElementById('dashQuoteAuthor');
  if (!textEl || !authorEl) return;
  textEl.textContent = `“${text}”`;
  authorEl.textContent = `— ${author}`;
}

/**
 * Real quote fetched from a maintained third-party API (QuoteSlate), cached for
 * the day so it's stable across reloads. Falls back to the local hand-picked
 * list — silently — if the network is unavailable or the API is down.
 */
async function renderDailyQuote() {
  const today = new Date().toISOString().slice(0, 10);

  let cached = null;
  try {
    cached = JSON.parse(localStorage.getItem(QUOTE_CACHE_KEY) || 'null');
  } catch {
    // Malformed cache value — ignore and re-fetch below.
  }
  if (cached?.date === today && cached.text && cached.author) {
    paintQuote(cached.text, cached.author);
    return;
  }

  // Paint the local fallback immediately so the section never sits empty,
  // then swap it out if the live fetch succeeds.
  const fallback = localDailyQuote();
  paintQuote(fallback.text, fallback.author);

  try {
    const tag = QUOTE_TAGS[dayOfYear() % QUOTE_TAGS.length];
    const url = `https://quoteslate.vercel.app/api/quotes/random?tags=${tag}&maxLength=180`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) return;

    const data = await res.json();
    const { quote, author } = Array.isArray(data) ? data[0] : data;
    if (!quote || !author) return;

    localStorage.setItem(QUOTE_CACHE_KEY, JSON.stringify({ date: today, text: quote, author }));
    paintQuote(quote, author);
  } catch {
    // Network error, timeout, or bad response — the local fallback already rendered.
  }
}

// ── Data fetchers ─────────────────────────────────────────────────────────────

/** @param {string} userId */
async function fetchCurrentAssignment(userId) {
  // Fetch recent assignments and pick the best one client-side
  const { data } = await supabase
    .from('student_assignments')
    .select(`
      id, assignment_id, status, due_date, assigned_at,
      assignments(id, title, description, video_url, is_published)
    `)
    .eq('student_id', userId)
    .order('assigned_at', { ascending: false })
    .limit(10);

  const rows = (data || []).filter(r => r.assignments?.is_published);
  // Prefer non-submitted; fall back to most recent submitted
  return rows.find(r => r.status !== 'submitted') ?? rows[0] ?? null;
}

/** @param {string | undefined} userId */
async function fetchGoals(userId) {
  // Your own goals are in the profile already loaded at sign-in; a teacher
  // viewing a student's dashboard still needs that student's row.
  if (userId === currentUser?.id) {
    await loadCurrentProfile();
    return currentProfile && {
      dream_goal: currentProfile.dream_goal,
      short_term_goal: currentProfile.short_term_goal,
    };
  }
  const { data } = await supabase
    .from('profiles')
    .select('dream_goal, short_term_goal')
    .eq('user_id', userId)
    .maybeSingle();
  return data;
}

// ── Renderers ─────────────────────────────────────────────────────────────────

function renderAssignment(sa) {
  const el = document.getElementById('dashAssignmentCard');
  if (!el) return;

  if (!sa) {
    el.innerHTML = `<div class="dash-assignment-empty">No assignment yet. Assignments appear when taking a course, or when assigned directly by a teacher.</div>`;
    return;
  }

  const a = sa.assignments;
  const statusLabel = { pending: 'New', assigned: 'New', in_progress: 'In Progress', submitted: 'Submitted' }[sa.status] ?? sa.status;
  const statusClass = `dash-assignment-status--${sa.status}`;

  const dueStr = sa.due_date
    ? `Due ${new Date(sa.due_date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
    : '';

  el.className = 'dash-assignment-hero';
  el.innerHTML = `
    <div class="dash-assignment-badge">📋 Assignment</div>
    <div class="dash-assignment-title">${escapeHtml(a.title)}</div>
    ${a.description ? `<div class="dash-assignment-desc">${escapeHtml(a.description)}</div>` : ''}
    <div class="dash-assignment-footer">
      <span class="dash-assignment-status ${statusClass}">${statusLabel}</span>
      ${dueStr ? `<span class="dash-assignment-due">${dueStr}</span>` : ''}
      <span class="dash-assignment-cta">Open →</span>
    </div>
  `;

  el.addEventListener('click', () => {
    import('../teaching/student-assignments.js').then(m => {
      m.openStudentAssignments?.();
    });
  });
}

function renderGoals(goals) {
  const el = document.getElementById('dashGoalsContent');
  if (!el) return;

  const dream = goals?.dream_goal || '';
  const shortTerm = goals?.short_term_goal || '';

  el.innerHTML = `
    <div class="dash-goal-card ${dream ? '' : 'dash-goal-card--empty'}" id="dashDreamGoalCard">
      <div class="dash-goal-label">Dream Goal</div>
      ${dream
        ? `<div class="dash-goal-text">${escapeHtml(dream)}</div>`
        : `<div class="dash-goal-empty">Tap to set your dream goal</div>`}
    </div>
    <div class="dash-goal-card ${shortTerm ? '' : 'dash-goal-card--empty'}" id="dashShortGoalCard">
      <div class="dash-goal-label">Current Focus</div>
      ${shortTerm
        ? `<div class="dash-goal-text">${escapeHtml(shortTerm)}</div>`
        : `<div class="dash-goal-empty">Tap to set your current focus</div>`}
    </div>
  `;

  // Clicking either card opens the goals edit modal (only for self)
  if (!viewingAsUserId) {
    el.querySelectorAll('.dash-goal-card').forEach(card => {
      card.addEventListener('click', openGoalsModal);
    });
  }

  // Pre-fill modal inputs
  const dreamInput = byId('dashDreamGoalInput', HTMLTextAreaElement);
  const shortInput = byId('dashShortGoalInput', HTMLTextAreaElement);
  if (dreamInput) dreamInput.value = dream;
  if (shortInput) shortInput.value = shortTerm;
}

function renderPractice(items) {
  const el = document.getElementById('dashPracticeContent');
  if (!el) return;

  if (items.length === 0) {
    el.innerHTML = `<div class="dash-list-empty">Your practice plan is empty.</div>`;
    return;
  }

  el.innerHTML = items.map(item => {
    const icon = item.item_type === 'pattern' ? '🎵' : '📖';
    return `<div class="dash-list-item" data-id="${item.id}">
      <span class="dash-list-icon">${icon}</span>
      <span>${escapeHtml(item.title)}</span>
    </div>`;
  }).join('');

  el.querySelectorAll('.dash-list-item').forEach(row => {
    row.addEventListener('click', () => togglePracticeSidebar());
  });
}

async function renderCourses(courseIds) {
  const el = document.getElementById('dashCoursesContent');
  if (!el) return;

  if (courseIds.length === 0) {
    el.innerHTML = `<div class="dash-list-empty">No active courses.</div>`;
    return;
  }

  const { data: courses } = await supabase
    .from('courses')
    .select('id, title')
    .in('id', courseIds);

  if (!courses || courses.length === 0) {
    el.innerHTML = `<div class="dash-list-empty">No active courses.</div>`;
    return;
  }

  el.innerHTML = courses.map(c =>
    `<div class="dash-list-item" data-id="${c.id}">
      <span class="dash-list-icon">📚</span>
      <span>${escapeHtml(c.title)}</span>
    </div>`
  ).join('');

  qsa('.dash-list-item', el).forEach(row => {
    row.addEventListener('click', async () => {
      const { openSidebar, setActiveCourse } = await import('../courses/courses.js');
      openSidebar();
      setActiveCourse(row.dataset.id);
    });
  });
}

// ── Goals modal ───────────────────────────────────────────────────────────────

function openGoalsModal() {
  document.getElementById('dashGoalsModal')?.removeAttribute('hidden');
}

function closeGoalsModal() {
  document.getElementById('dashGoalsModal')?.setAttribute('hidden', '');
}

async function saveGoals() {
  if (!currentUser) return;

  const dreamGoal = byId('dashDreamGoalInput', HTMLTextAreaElement)?.value.trim() ?? '';
  const shortGoal = byId('dashShortGoalInput', HTMLTextAreaElement)?.value.trim() ?? '';
  const saveBtn = document.getElementById('dashGoalsSaveBtn');
  if (saveBtn) saveBtn.textContent = 'Saving…';

  const { error } = await supabase
    .from('profiles')
    .update({ dream_goal: dreamGoal, short_term_goal: shortGoal })
    .eq('user_id', currentUser.id);

  if (saveBtn) saveBtn.textContent = error ? 'Error — try again' : 'Save Goals';

  if (!error) {
    if (currentProfile) Object.assign(currentProfile, { dream_goal: dreamGoal, short_term_goal: shortGoal });
    closeGoalsModal();
    goalsSaveVersion++;
    renderGoals({ dream_goal: dreamGoal, short_term_goal: shortGoal });
    if (!error && saveBtn) setTimeout(() => { saveBtn.textContent = 'Save Goals'; }, 2000);
  }
}
