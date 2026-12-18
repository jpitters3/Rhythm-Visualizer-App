/**
 * Simple ESM-based hash router for switching views.
 */
import { stop } from '../engine/noteplayer.js';
import { gridA } from '../engine/grid-context.js';
import { Sidepanel } from '../ui/sidepanel.js';
import { currentUser } from './state.js';
import { qsa } from './dom.js';
import { trackAppWork } from './app-ready.js';
import { confirmCustom } from '../ui/alert.js';

const validRoutes = ['studio', 'home', 'dashboard', 'compose', 'community', 'library', 'method', 'method-welcome', 'practice', 'games', 'listen', 'clients', 'course-creator', 'manage-courses', 'release-notes'];
const LAST_ROUTE_KEY = 'gp_last_route';
let currentRoute = '';

// Screens whose code loads on their first visit, so it doesn't weigh on
// everyone's first load. Each runs its init once; routeChanged follows.
/** @type {Record<string, () => Promise<void>>} */
const LAZY_ROUTES = {
  'release-notes': () => import('../features/release-notes/release-notes.js').then(m => m.initReleaseNotes()),
  'manage-courses': () => import('../features/courses/manage-courses.js').then(m => m.initManageCourses()),
  clients: () => import('../features/clients/clients.js').then(m => m.initClients()),
  compose: () => import('../features/compose/compose-wizard.js').then(m => m.initComposeWizard()),
  community: () => import('../features/community/feed.js').then(m => m.initFeed()),
  method: () => import('../features/method/method.js').then(m => { m.initMethod(); m.wireMethodEvents(); }),
  listen: () => import('../features/listen/chord-listen.js').then(m => m.initChordListen()),
  practice: () => import('../features/practice/exercises.js').then(m => m.initExercises()),
  library: () => import('../features/library/library.js').then(m => m.initLibrary()),
  'course-creator': () => import('../features/courses/course-creator.js').then(m => m.initCourseCreator()),
};
/** @type {Map<string, Promise<void>>} */
const routeLoads = new Map();

/** @param {string} route */
function loadRouteCode(route) {
  let load = routeLoads.get(route);
  if (!load) {
    load = LAZY_ROUTES[route]();
    routeLoads.set(route, load);
  }
  return load;
}

/**
 * Loads a screen's code if it hasn't yet; resolves once its init has run (at once for screens that aren't lazy)
 * @param {string} route
 */
export function whenRouteReady(route) {
  return LAZY_ROUTES[route] ? loadRouteCode(route) : Promise.resolve();
}

// A deploy replaced the code files an open tab would load next: reload once
const PRELOAD_RELOAD_KEY = 'panafide_preload_reload';
addEventListener('vite:preloadError', (e) => {
  if (sessionStorage.getItem(PRELOAD_RELOAD_KEY)) return; // already tried: let the error show
  e.preventDefault();
  sessionStorage.setItem(PRELOAD_RELOAD_KEY, '1');
  location.reload();
});

// Back from Google or an email link → the Studio. Read as this module loads:
// Supabase clears the #access_token from the URL at an unpredictable moment.
const SIGN_IN_RETURN_KEY = 'panafide_sign_in_return';
const isSignInReturn = location.hash.includes('access_token=') || sessionStorage.getItem(SIGN_IN_RETURN_KEY) === '1';
sessionStorage.removeItem(SIGN_IN_RETURN_KEY);

/** Call just before leaving for a sign-in page that will send the user back here */
export function markSignInReturn() {
  sessionStorage.setItem(SIGN_IN_RETURN_KEY, '1');
}

export function initRouter() {
  if (isSignInReturn && currentUser) history.replaceState(null, '', '#studio');
  window.addEventListener('hashchange', handleHashChange);
  // Menu items that only open a screen: <button data-route-link="clients">
  document.addEventListener('click', (e) => {
    const link = /** @type {Element} */ (e.target).closest?.('[data-route-link]');
    if (!(link instanceof HTMLElement)) return;
    document.getElementById('accountDropdownMenu')?.classList.remove('show');
    navigate(link.dataset.routeLink ?? '');
  });
  handleHashChange();
  sessionStorage.removeItem(PRELOAD_RELOAD_KEY); // started fine: a later deploy may reload again
}

function handleHashChange() {
  let hash = window.location.hash.replace('#', '');

  // Supabase auth callbacks (email confirmation, magic link, password recovery)
  // land here as #access_token=...&type=signup etc. — never valid routes. Don't
  // clobber the hash via replaceState: Supabase's own detectSessionInUrl logic
  // needs to read and clear it itself. Just render a sensible default view and
  // let the auth SDK finish; it'll clean up the URL when it's done.
  const isAuthCallback = hash.includes('access_token=') || hash.includes('refresh_token=');

  if (isAuthCallback) {
    hash = 'studio';
  } else if (!hash) {
    // Cold load, no hash: signed-in users resume wherever they left off;
    // everyone else lands on 'dashboard', which itself redirects to 'home'
    // if they're not authenticated (see dashboard.js's routeChanged guard).
    const lastRoute = localStorage.getItem(LAST_ROUTE_KEY);
    hash = (currentUser && validRoutes.includes(lastRoute)) ? lastRoute : 'dashboard';
    history.replaceState(null, null, `#${hash}`);
  } else if (!validRoutes.includes(hash)) {
    hash = 'dashboard';
    history.replaceState(null, null, `#${hash}`);
  }

  const prev = currentRoute;
  currentRoute = hash;
  localStorage.setItem(LAST_ROUTE_KEY, hash);

  // Leaving freeplay: stop playback and close all panels (clears panel nav highlights)
  if (prev === 'studio' && hash !== 'studio') {
    if (gridA.playing) stop(gridA);
    Sidepanel.closeAll();
  }

  // Sync nav link active states (data-also-route lets one link cover two routes)
  qsa('.nav-link[data-route]').forEach(link => {
    const alsoRoutes = (link.dataset.alsoRoute || '').split(',').map(s => s.trim());
    link.classList.toggle('active', link.dataset.route === hash || alsoRoutes.includes(hash));
  });

  if (LAZY_ROUTES[hash]) {
    // Shown once its code and styles are in, so it never appears unstyled
    trackAppWork(loadRouteCode(hash).then(
      () => { if (currentRoute === hash) { showView(hash); announceRoute(hash); } }, // not if the user moved on meanwhile
      async (err) => {
        if (currentRoute === hash) showView(hash);
        console.error(`Could not load the ${hash} screen`, err);
        // The browser keeps a failed module load failed until the page reloads
        if (await confirmCustom('This page could not load. Check your connection, then reload.', 'Could not load', 'Reload', 'Not now')) {
          location.reload();
        }
      },
    ));
  } else {
    showView(hash);
    announceRoute(hash);
  }
}

/** @param {string} route */
function showView(route) {
  document.body.classList.forEach(cls => {
    if (cls.startsWith('route-')) document.body.classList.remove(cls);
  });
  document.body.classList.add(`route-${route}`);
  // CSS handles display
  qsa('.route-view').forEach(view => {
    view.classList.toggle('active', view.id === `view-${route}`);
    view.style.display = '';
  });
}

/** @param {string} route */
function announceRoute(route) {
  window.dispatchEvent(new CustomEvent('routeChanged', { detail: { route } }));
}

/** @param {string} routeName */
export function navigate(routeName) {
  if (validRoutes.includes(routeName)) {
    window.location.hash = `#${routeName}`;
  }
}

export function getCurrentRoute() {
  return currentRoute;
}
