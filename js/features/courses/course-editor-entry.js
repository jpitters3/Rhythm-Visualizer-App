// The way in to the course editor from elsewhere: its code loads on first use,
// and runs its init before anything is put in it.
import { whenRouteReady } from '../../core/router.js';

async function loadEditor() {
  await whenRouteReady('course-creator');
  return import('./course-creator.js');
}

/** @typedef {typeof import('./course-creator.js').loadCourseToEdit} LoadCourseToEdit */

/**
 * @param {Parameters<LoadCourseToEdit>[0]} course
 * @param {Parameters<LoadCourseToEdit>[1]} [options]
 */
export async function openCourseEditor(course, options) {
  const { loadCourseToEdit } = await loadEditor();
  await loadCourseToEdit(course, options);
}

export async function openNewCourseEditor() {
  const { startNewCourse } = await loadEditor();
  startNewCourse();
}
