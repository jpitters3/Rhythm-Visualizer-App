// ===== INIT =====
import { gridA } from '../engine/grid-context.js';
import { currentUser, activeGrid } from './state.js';
import { cells, renderAllMeasures, initNoteGrid } from '../engine/notegrid.js';
import { ADMIN_EMAILS } from './config.js';
import { TransportRegistry } from '../engine/transport-ui.js';
import { stop, setBeats, setSubdivision, initNotePlayer, unlockAudio } from '../engine/noteplayer.js';
import { loadSharedFromURL } from '../features/studio/share-patterns.js';
import { loadSharedCompositionFromURL, resumePendingSharedComp } from '../features/composer/song-composer.js';
import { refreshPatternSelect, updatePatternButtons, snapshotCurrentState } from '../engine/pattern-crud.js';
import { initCourseCreator } from '../features/courses/course-creator.js';
import { alert } from '../ui/alert.js';
import { initControls, loadPatternByName, syncVirtualHandpanControls } from '../features/studio/controls.js';
import { updateAutoAdvanceUI } from '../features/studio/compose-mode.js';
import { setPresentation, initPresentation } from '../features/studio/presentation-mode.js';
import { initAuth } from './auth.js';
import { initDashboard } from '../features/dashboard/dashboard.js';
import { initTour } from '../features/account/onboarding-tour.js';
import { STEPS } from '../engine/rhythm-core.js';
import { supabase } from './supabase-client.js';
import { initCourses } from '../features/courses/courses.js';
import { initMobileMenu } from '../ui/mobile-menu.js';
import { initShortcuts } from '../features/studio/keyboard-shortcuts.js';
import { initMeasureActions } from '../features/studio/measure-actions.js';
import { initMeasureSelect } from '../features/studio/measure-select.js';
import { initPanelResize } from '../ui/panel-resize.js';
import { HistoryManager } from '../engine/history.js';
import ChordUI from '../features/chords/chord-ui.js';
import { initChordPanel } from '../features/chords/chord-sidepanel.js';
import { initPOTW } from '../features/practice/pattern-of-the-week.js';
import { initHandpanMap, initScale, openSharedHandpanFromURL } from '../features/handpan/handpanmap.js';
import { initPanHero } from '../features/play-along/pan-hero.js';
import { initPlayAlongMode } from '../features/play-along/play-along-mode.js';
import { initDraggableDrawers } from '../ui/drawer-drag.js';
import { initTranscription } from '../audio/transcription.js';
import { initAiAssistant } from '../features/ai-assistant/ai-assistant.js';
import { initCalibration } from '../features/calibration/calibration.js';
import { initFeed } from '../features/community/feed.js';
import { initLibrary } from '../features/library/library.js';
import { initCourseMarketplace } from '../features/courses/course-marketplace.js';
import { initPatternsModal } from '../features/courses/patterns-modal.js';
import { Bus, BUS_EVENT } from './bus.js';
import { initCoachingMode } from '../features/coaching/coaching-mode.js';
import { initCalProfiles } from '../audio/cal-profiles.js';
import { initGames } from '../features/games/games.js';
import { initHandpanGames } from '../features/games/handpan-games.js';
import { initChordListen } from '../features/listen/chord-listen.js';
import { initClients } from '../features/clients/clients.js';
import { preferMediaPlayback } from '../audio/ios-audio.js';
import { initManageCourses } from '../features/courses/manage-courses.js';
import { initReleaseNotes } from '../features/release-notes/release-notes.js';
import { initCourseLinks, openCourseFromURL } from '../features/courses/course-links.js';
import { initPracticeReminders } from '../features/account/practice-reminders.js';
import { initAdmin } from '../features/admin/admin.js';
import { initNotifications } from '../features/community/notifications.js';
import { initNotificationSettings } from '../features/account/notification-settings.js';
import { initAccountSettings } from '../features/account/account-settings.js';
import { initStudentAssignments } from '../features/teaching/student-assignments.js';
import { initStudentManagement } from '../features/teaching/student-management.js';
import { initRouter, navigate } from './router.js';
import { initComposeWizard } from '../features/compose/compose-wizard.js';
import { initGlossary } from '../features/courses/glossary.js';
import { initGridAutoscroll } from '../features/studio/grid-autoscroll.js';
import { initGridZoom } from '../features/studio/grid-zoom-controls.js';
import { initMonetization } from '../features/billing/monetization.js';
import { initManageSubscription } from '../features/billing/manage-subscription.js';
import { initSaveStatus } from '../features/studio/save-status.js';
import { initAutoSave } from '../engine/autosave.js';
import { initNotationGuides } from '../features/studio/notation-guides.js';
import { initFreePlay } from '../features/studio/free-play.js';
import { initErrorReporter } from './error-reporter.js';
import { initScrollIndicators } from '../ui/scroll-indicators.js';
import { initMethod, wireMethodEvents } from '../features/method/method.js';
import { initExercises } from '../features/practice/exercises.js';
import { initFlashCards } from '../features/practice/technique-flash-cards.js';
import { trackAppWork } from './app-ready.js';
import { byId, qs } from './dom.js';

/**
 * Main application initializer
 */
async function init() {
  initErrorReporter(); // first, so errors during the rest of startup are caught too
  console.log('--- APP INIT START ---');

  // The entry script tag (index.html) auto-reloads once if it 404s on a stale
  // GitHub Pages cache. Reaching this line means the reload (if any) worked —
  // clear the guard so a future genuine incident in this same tab can recover too.
  sessionStorage.removeItem('gp_reload_once');

  try {
    // 1. Auth + Dashboard (shown immediately while the rest of the app loads)
    await initAuth();
    initDashboard();
    initTour();

    // 2. Core UI/Logic
    await initScale();
    initMobileMenu();
    initMeasureActions();
    initMeasureSelect();
    initPanelResize();
    initPresentation();
    initGridAutoscroll();
    initGridZoom();
    initScrollIndicators();
    initPOTW();
    HistoryManager.init();
    ChordUI.init();
    initChordPanel();
    initHandpanMap();
    initPanHero();
    initPlayAlongMode();
    initDraggableDrawers();
    initTranscription();
    initCalProfiles();
    initCoachingMode();
    initAiAssistant();
    initCalibration();
    initFeed();
    initLibrary();
    initGames();
    initHandpanGames();
    initChordListen();
    initClients();
    initManageCourses();
    initReleaseNotes();
    initCourseLinks();
    initPracticeReminders();
    initCourseMarketplace();
    initPatternsModal();
    initCourseCreator();
    initCourses();


    // Admin Tools (Async check inside)
    initAdmin();
    initNotificationSettings();
    initNotifications();
    initAccountSettings();
    initStudentAssignments();
    initStudentManagement();

    initControls();
    initShortcuts();
    setupAudioUnlock();
    initNotePlayer();
    initNoteGrid();
    initComposeWizard();
    initGlossary();
    initMonetization();
    initManageSubscription();
    initSaveStatus();
    initAutoSave();
    initNotationGuides();
    initFreePlay();
    initMethod();
    wireMethodEvents();
    initExercises();
    initFlashCards();
    initRouter();

    // 3. Launch safeInit (which handles pattern loading and final renders)
    safeInit();

    console.log('--- APP INIT COMPLETE ---');
  } catch (err) {
    showFatalError(err);
  }
}

function updateMetroUI() {
  const ctx = activeGrid || gridA;
  if (TransportRegistry) TransportRegistry.updateAll(ctx);
}


export function restorePrefs() {
  // Dark is the default; light is opt-in
  if (localStorage.getItem('theme') !== 'light') {
    document.body.classList.add('dark');
  }

  if (localStorage.getItem('accentColor') === 'zen') document.body.classList.add('accent-zen');

  const handOn = localStorage.getItem('handSplit') === 'on';
  document.body.classList.toggle('handSplit', handOn);
  const handBtn = document.getElementById('handBtn');
  if (handBtn) {
    handBtn.classList.toggle('active', handOn);
    handBtn.textContent = handOn ? 'Left/Right: On' : 'Left/Right: Off';
  }

  /* metronomeOn was implicit. We use local var to read check */
  let isMetroOn = (localStorage.getItem('groovepan_metro-A') === 'on');
  if (localStorage.getItem('groovepan_metro-A') === null) {
    isMetroOn = (localStorage.getItem('groovepan_metro') === 'on');
  }
  if (gridA) gridA.metronomeOn = isMetroOn;
  if (gridA) gridA.metronomeSubdiv = localStorage.getItem('groovepan_metro_subdiv-A') !== 'off';
  if (gridA) gridA.countdownEnabled = localStorage.getItem('groovepan_countdown-A') === 'on';

  updateMetroUI();
}

function setupAudioUnlock() {
  console.log('[Init] setupAudioUnlock called - attaching listeners');
  preferMediaPlayback(); // iPhone silent switch must not mute the app
  const unlock = () => {
    console.log('[Init] Global audio unlock triggered');
    unlockAudio();
    document.removeEventListener('click', unlock);
    document.removeEventListener('keydown', unlock);
    document.removeEventListener('touchstart', unlock);
  };
  document.addEventListener('click', unlock);
  document.addEventListener('keydown', unlock);
  document.addEventListener('touchstart', unlock);
  console.log('[Init] Audio unlock listeners attached');
}

function runSelfTests() {
  // Existing smoke tests (kept)
  console.assert(!!(document.getElementById('grid') && document.getElementById('labels')), 'Grid/labels elements exist');
  console.assert(cells().length === STEPS, `Expected ${STEPS} cells after renderAllMeasures()`);
  const labelsEl = document.getElementById('labels');
  console.assert(labelsEl && labelsEl.children.length === STEPS, `Expected ${STEPS} labels after renderAllMeasures()`);

  // Added: each cell should have a hand side class
  cells().forEach((c) => {
    console.assert(c.classList.contains('hand-l') || c.classList.contains('hand-r'), 'Cell has hand-l/hand-r');
  });

  console.assert(!!document.querySelector('.transport-container'), 'Transport container exists');
  // console.assert(typeof metroClick === 'function', 'metroClick is a function'); // Removed: private internal

  const presentBtn = document.getElementById('presentBtn');
  const exitPresent = document.getElementById('exitPresent');
  console.assert(!!presentBtn && !!exitPresent, 'Presentation buttons exist');

  // Added: Hand icons should be defined as mask-images in split mode CSS
  console.assert(getComputedStyle(document.documentElement).getPropertyValue('--hand-icon') !== '', 'Hand icon color var exists');

  // Subdivision toggle should rebuild correct step count
  const before = STEPS;
  const ctx = activeGrid || gridA;
  const prevSub = ctx.subdivision;
  const nextSub = prevSub === 2 ? 4 : 2;
  setSubdivision(nextSub);
  const newCount = ctx.stepsPerMeasure;
  console.assert(newCount !== before, 'Subdivision toggle changes step count');
  console.assert(cells().length === newCount, 'Grid rebuilt to new step count');
  // revert
  setSubdivision(prevSub);
  console.assert(cells().length === before, 'Grid rebuilt back');
}

async function showFatalError(err) {
  // Ensure we stop any running timers if an error happens during startup
  try { if (typeof stop === 'function') stop(); } catch { }

  console.error(err);

  const modal = document.getElementById('errorModal');
  const stackPre = document.getElementById('errorStack');
  const continueBtn = byId('errorContinueBtn', HTMLButtonElement);

  if (!modal || !stackPre) {
    // Fallback if DOM not ready or modal deleted
    await alert("App Failed: " + err);
    return;
  }

  // Initial Render (Optimistic / Pessimistic)
  const renderStack = (isAdm) => {
    console.log('Rendering Error. Admin:', isAdm, 'Error:', err);
    if (isAdm) {
      // If stack is missing, dump the whole object header or string
      const stackText = err?.stack || String(err);
      stackPre.textContent = stackText;
      qs('.error-details', document, HTMLDetailsElement).open = true;
    } else {
      stackPre.textContent = String(err?.message || err);
      qs('.error-details', document, HTMLDetailsElement).open = false;
    }
  };

  // Check Sync
  let isAdmin = false;
  const admins = ADMIN_EMAILS;

  try {
    const email = currentUser?.email?.toLowerCase();
    if (email && admins && admins.has(email)) {
      isAdmin = true;
    }
  } catch (e) { }

  renderStack(isAdmin);

  modal.classList.add('show');
  modal.style.display = 'flex';

  // Check Async (if not already admin, maybe auth is still loading)
  if (!isAdmin && typeof supabase !== 'undefined') {
    supabase.auth.getUser().then(({ data }) => {
      const email = data?.user?.email?.toLowerCase();
      if (email && admins && admins.has(email)) {
        console.log('Async Admin Check Passed');
        renderStack(true);
      }
    }).catch(() => { });
  }

  continueBtn.onclick = () => {
    modal.classList.remove('show');
    modal.style.display = 'none';
  };
}

// ── Viewport height fix ────────────────────────────────────────────────────────
// dvh tracks the actual visible height (shrinks when browser chrome is visible).
// --app-height is a fallback for browsers that don't support dvh.
const setAppHeight = () =>
  document.documentElement.style.setProperty('--app-height', `${window.innerHeight}px`);
window.addEventListener('resize', setAppHeight);
setAppHeight();

// Global error handlers
window.addEventListener('error', (e) => {
  if (document.getElementById('__fatal_panel__')) return;
  const msg = String(e.error || e.message || e);
  if (msg.includes('EncodingError') || msg.includes('Failed to fetch')) {
    console.warn('Suppressed Error:', msg);
    return;
  }
  showFatalError(e.error || e.message || e);
});

window.addEventListener('unhandledrejection', (e) => {
  if (document.getElementById('__fatal_panel__')) return;
  const msg = String(e.reason || e);
  if (msg.includes('EncodingError') || msg.includes('Failed to fetch')) {
    console.warn('Suppressed Error:', msg);
    return;
  }
  showFatalError(e.reason || e);
});

// ===== INIT (non-blocking) =====
const DEBUG = new URLSearchParams(location.search).has('debug');

function safeInit() {
  try {
    console.log('SafeInit Started');
    restorePrefs();
    console.log('Restored Prefs');
    renderAllMeasures();
    console.log('Initial Render Complete');

    trackAppWork((async () => {
      const loadedShared = await loadSharedFromURL();
      if (loadedShared) navigate('studio');
      await loadSharedCompositionFromURL();
      openCourseFromURL();
      if (await openSharedHandpanFromURL()) navigate('studio');

      // After login, open any composition the user was trying to view before auth
      Bus.on(BUS_EVENT.PROFILE_LOADED, resumePendingSharedComp);
      // refreshPatternSelect imported from pattern-crud.js
      await refreshPatternSelect();

      // Synchronous Pattern Load — skip if a shared pattern was already loaded
      const patternSelect = byId('patternSelect', HTMLSelectElement);
      let selected = (patternSelect) ? patternSelect.value : '';

      // If not signed in and there are no saved patterns, do nothing
      if (selected && !loadedShared) {
        // Fallback: If dropdown is empty, try to get last used directly
        // We use imported controls logic or pattern-crud Logic
        // But here we rely on refreshPatternSelect having populated it.

        if (selected) {
          await loadPatternByName(selected);
        }
      }

      await setPresentation(localStorage.getItem('groovepan_presentation_mode') === 'on'); // Use implicit key or import PRESENT_KEY? String literal is safe.

      // Force Sync of Virtual Handpan Proxy Controls
      if (typeof syncVirtualHandpanControls === 'function') {
        syncVirtualHandpanControls();
      }

      // Snapshot AFTER loading pattern
      snapshotCurrentState();
    })());

    updatePatternButtons();
    updateAutoAdvanceUI();

    if (DEBUG) runSelfTests();

  } catch (err) {
    showFatalError(err);
  }
}

// Let the browser paint UI first, then init.
requestAnimationFrame(() => {
  setTimeout(() => {
    init();
  }, 0);
});