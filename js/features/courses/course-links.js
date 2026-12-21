// Direct course links: ?course=<slug> opens the course, and ?course=<slug>&edit=1
// opens it in the Course Creator (admins). The slug is the title, hyphenated.

import { SUPABASE_URL } from '../../core/supabase-client.js';
import { currentUser, isAdminUser, userId } from '../../core/state.js';
import { onChange } from '../../core/stores.js';
import { Bus, BUS_EVENT } from '../../core/bus.js';
import { navigate } from '../../core/router.js';
import { alert } from '../../ui/alert.js';
import { openCourseEditor } from './course-editor-entry.js';
import { listCoursesForLinks, loadCourseForEditing, isEnrolled, isCourseOwner } from '../../data/courses.js';

export const PRODUCTION_APP_URL = 'https://panafide.com';
const PRODUCTION_PROJECT = 'ycdlqkaymkgpbpgtqubs';

export const isProduction = () => SUPABASE_URL.includes(PRODUCTION_PROJECT);

// Same rule as supabase/functions/course-sync/plan.ts.
/** @param {string} title */
export function courseSlug(title) {
  return String(title ?? '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function courseLink(title, { edit = false, origin = location.origin + location.pathname } = {}) {
  const url = new URL(origin);
  url.searchParams.set('course', courseSlug(title));
  if (edit) url.searchParams.set('edit', '1');
  return url.toString();
}

export const productionEditLink = (title) => courseLink(title, { edit: true, origin: `${PRODUCTION_APP_URL}/` });

function clearParams() {
  const url = new URL(location.href);
  url.searchParams.delete('course');
  url.searchParams.delete('edit');
  history.replaceState(history.state, '', url);
}

// Published first, then newest, when two titles share a slug.
/** @param {string} slug */
async function findCourse(slug) {
  const matches = (await listCoursesForLinks()).filter(c => courseSlug(c.title) === slug);
  return matches.find(c => c.is_published) ?? matches[0] ?? null;
}

/** @param {string} courseId */
async function openForEditing(courseId) {
  await openCourseEditor(await loadCourseForEditing(courseId));
}

async function openForLearning(course) {
  const enrolled = currentUser ? await isEnrolled(course.id).catch(() => false) : false;
  const owned = currentUser ? await isCourseOwner(course.id).catch(() => false) : false;

  if (enrolled || owned) {
    navigate('studio');
    Bus.emit(BUS_EVENT.OPEN_COURSE, { courseId: course.id });
  } else {
    const { openMarketplace } = await import('./course-marketplace.js');
    openMarketplace({ search: course.title });
  }
}

let handled = false;

// Called once the app (and auth) has started; also retried at sign-in, since
// an edit link needs an admin.
export async function openCourseFromURL() {
  const params = new URLSearchParams(location.search);
  const slug = params.get('course');
  if (!slug || handled) return;
  const wantsEdit = params.get('edit') === '1';
  if (wantsEdit && !isAdminUser(currentUser)) {
    if (!currentUser) Bus.emit(BUS_EVENT.OPEN_AUTH_MODAL);
    else { handled = true; clearParams(); await alert('Only admins can edit courses.'); }
    return;
  }

  handled = true;
  clearParams();
  try {
    const course = await findCourse(slug);
    if (!course) {
      await alert('That course link doesn’t match any course.');
      return;
    }
    if (wantsEdit) await openForEditing(course.id);
    else await openForLearning(course);
  } catch (err) {
    console.error('[course-links]', err);
    await alert('Couldn’t open that course. Try again.');
  }
}

export function initCourseLinks() {
  onChange(userId, id => { if (id) openCourseFromURL(); });
}
