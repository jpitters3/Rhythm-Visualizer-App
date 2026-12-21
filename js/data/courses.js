// Every query on courses, their sections and lessons, enrollments (user_courses)
// and lesson progress. Each throws on failure.
import { supabase } from '../core/supabase-client.js';
import { requireUser } from '../core/state.js';

/** @import { TablesInsert, TablesUpdate } from '../types/database' */

const EDITOR_COLUMNS = '*, sections(*, lessons(*))';

// ===== Courses =====

/** Every course you can read, with sections and lessons, newest first (the lesson player). */
export async function listCoursesWithContent() {
  const { data, error } = await supabase
    .from('courses')
    .select(`
      id, title, description, owner_id, is_published, thumbnail_url,
      sections (
        id, title, order_index, is_published,
        lessons ( id, title, description, video_url, pattern_json, pattern_name, app_link, order_index, section_id )
      )
    `)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** Every course with sections and lessons, by title (the course copier). */
export async function listCourseOutlines() {
  const { data, error } = await supabase
    .from('courses')
    .select(`
      id, title,
      sections (
        id, title, order_index, is_published,
        lessons ( id, title, order_index, description, video_url, pattern_json, pattern_name, app_link, section_id )
      )
    `)
    .order('title', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

/** Each course with its section and lesson ids, by title (Manage courses). */
export async function listCourseSizes() {
  const { data, error } = await supabase
    .from('courses').select('id, title, is_published, sections(id, lessons(id))').order('title');
  if (error) throw error;
  return data ?? [];
}

/** A course with all its columns, sections and lessons: what the course editor opens. @param {string} id */
export async function loadCourseForEditing(id) {
  const { data, error } = await supabase.from('courses').select(EDITOR_COLUMNS).eq('id', id).single();
  if (error) throw error;
  return data;
}

/** For finding a course by its link slug, newest first. */
export async function listCoursesForLinks() {
  const { data, error } = await supabase
    .from('courses').select('id, title, is_published, created_at').order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** @returns {Promise<{ id: string, title: string }[]>} by title */
export async function listCourseTitles() {
  const { data, error } = await supabase.from('courses').select('id, title').order('title');
  if (error) throw error;
  return data ?? [];
}

/** @returns {Promise<{ id: string, title: string }[]>} yours, by title */
export async function listMyCourseTitles() {
  const { data, error } = await supabase
    .from('courses').select('id, title').eq('owner_id', requireUser().id).order('title');
  if (error) throw error;
  return data ?? [];
}

/** @returns {Promise<{ id: string, title: string }[]>} by title */
export async function listPublishedCourseTitles() {
  const { data, error } = await supabase
    .from('courses').select('id, title').eq('is_published', true).order('title', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

/** @param {string[]} ids @returns {Promise<{ id: string, title: string }[]>} */
export async function listCourseTitlesByIds(ids) {
  const { data, error } = await supabase.from('courses').select('id, title').in('id', ids);
  if (error) throw error;
  return data ?? [];
}

/** @param {string[]} ids */
export async function listPublishedCoursesByIds(ids) {
  const { data, error } = await supabase
    .from('courses').select('id, title, description').in('id', ids).eq('is_published', true);
  if (error) throw error;
  return data ?? [];
}

/** @param {string} id */
export async function isCourseOwner(id) {
  const { data, error } = await supabase
    .from('courses').select('id').eq('id', id).eq('owner_id', requireUser().id).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** Every category in use, sorted. @returns {Promise<string[]>} */
export async function listCourseCategories() {
  const { data, error } = await supabase.from('courses').select('category').not('category', 'is', null);
  if (error) throw error;
  return [...new Set((data ?? []).map(r => r.category).filter(c => !!c))].sort((a, b) => a.localeCompare(b));
}

/** Newest first. */
export async function listMarketplaceCourses() {
  const { data, error } = await supabase
    .from('courses')
    .select('id, title, description, price, is_paid, thumbnail_url, owner_id, is_published')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** Courses linked to a progression ("Pattern Mini-Courses"), newest first. */
export async function listMiniCourses() {
  const { data, error } = await supabase
    .from('courses')
    .select('id, title, description, price, is_paid, thumbnail_url, owner_id, is_published, category, tags, intended_scale, preview_lesson_id')
    .not('progression_id', 'is', null)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** @param {string} progressionId @returns {Promise<string[]>} */
export async function listCourseIdsForProgression(progressionId) {
  const { data, error } = await supabase.from('courses').select('id').eq('progression_id', progressionId);
  if (error) throw error;
  return (data ?? []).map(c => c.id);
}

/**
 * A new course; owner_id defaults to the signed-in user.
 * @param {Omit<TablesInsert<'courses'>, 'owner_id'> & { owner_id?: string }} fields
 */
export async function insertCourse(fields) {
  const { data, error } = await supabase
    .from('courses').insert({ owner_id: requireUser().id, ...fields }).select().single();
  if (error) throw error;
  return data;
}

/** @param {string} id @param {TablesUpdate<'courses'>} changes */
export async function updateCourse(id, changes) {
  const { error } = await supabase.from('courses').update(changes).eq('id', id);
  if (error) throw error;
}

/** Publishing a course publishes all its sections too. @param {string} id @param {boolean} published */
export async function setCoursePublished(id, published) {
  await updateCourse(id, { is_published: published });
  if (!published) return;
  const { error } = await supabase.from('sections').update({ is_published: true }).eq('course_id', id);
  if (error) throw error;
}

/** @param {string} id */
export async function deleteCourse(id) {
  const { error } = await supabase.from('courses').delete().eq('id', id);
  if (error) throw error;
}

// ===== Sections =====

/** @param {TablesInsert<'sections'>} row */
export async function insertCourseSection(row) {
  const { data, error } = await supabase.from('sections').insert(row).select().single();
  if (error) throw error;
  return data;
}

/** @param {string} id @param {TablesUpdate<'sections'>} changes */
export async function updateCourseSection(id, changes) {
  const { error } = await supabase.from('sections').update(changes).eq('id', id);
  if (error) throw error;
}

/** Saves each section's order_index as its place in the list. @param {{ id: string }[]} sections */
export async function saveCourseSectionOrder(sections) {
  const results = await Promise.all(
    sections.map((s, i) => supabase.from('sections').update({ order_index: i }).eq('id', s.id)));
  const failed = results.find(r => r.error);
  if (failed?.error) throw failed.error;
}

/** @param {string} courseId @returns {Promise<string[]>} */
export async function listCourseSectionIds(courseId) {
  const { data, error } = await supabase.from('sections').select('id').eq('course_id', courseId);
  if (error) throw error;
  return (data ?? []).map(s => s.id);
}

/** The sections of several courses, in order. @param {string[]} courseIds */
export async function listSectionsOfCourses(courseIds) {
  const { data, error } = await supabase
    .from('sections').select('id, course_id, order_index').in('course_id', courseIds)
    .order('order_index', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

/** Deletes sections and their lessons. @param {string[]} ids */
export async function deleteCourseSections(ids) {
  const lessons = await supabase.from('lessons').delete().in('section_id', ids);
  if (lessons.error) throw lessons.error;
  const { error } = await supabase.from('sections').delete().in('id', ids);
  if (error) throw error;
}

// ===== Lessons =====

/** @param {TablesInsert<'lessons'>} row */
export async function insertLesson(row) {
  const { data, error } = await supabase.from('lessons').insert(row).select().single();
  if (error) throw error;
  return data;
}

/** In order. @param {TablesInsert<'lessons'>[]} rows */
export async function insertLessons(rows) {
  if (!rows.length) return [];
  const { data, error } = await supabase.from('lessons').insert(rows).select();
  if (error) throw error;
  return data.sort((a, b) => a.order_index - b.order_index);
}

/** @param {string} id @param {TablesUpdate<'lessons'>} changes */
export async function updateLesson(id, changes) {
  const { error } = await supabase.from('lessons').update(changes).eq('id', id);
  if (error) throw error;
}

/** @param {string[]} ids */
export async function deleteLessons(ids) {
  const { error } = await supabase.from('lessons').delete().in('id', ids);
  if (error) throw error;
}

/** @param {string[]} sectionIds @returns {Promise<string[]>} */
export async function listLessonIdsInSections(sectionIds) {
  const { data, error } = await supabase.from('lessons').select('id').in('section_id', sectionIds);
  if (error) throw error;
  return (data ?? []).map(l => l.id);
}

/** The lessons of several sections, in order, with their phrases. @param {string[]} sectionIds */
export async function listLessonPhrasesInSections(sectionIds) {
  const { data, error } = await supabase
    .from('lessons').select('section_id, pattern_json, order_index').in('section_id', sectionIds)
    .order('order_index', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

/** @param {string[]} ids */
export async function listLessonPhrases(ids) {
  const { data, error } = await supabase.from('lessons').select('id, pattern_json').in('id', ids);
  if (error) throw error;
  return data ?? [];
}

/** Lessons in these sections that teach the named phrase. @param {string} phraseName @param {string[]} sectionIds */
export async function findLessonsByPhrase(phraseName, sectionIds) {
  const { data, error } = await supabase
    .from('lessons').select('id, section_id').eq('pattern_name', phraseName).in('section_id', sectionIds);
  if (error) throw error;
  return data ?? [];
}

// ===== Enrollments =====

/** The signed-in user's courses, archived or not. */
export async function listEnrollments() {
  const { data, error } = await supabase
    .from('user_courses').select('course_id, is_archived').eq('user_id', requireUser().id);
  if (error) throw error;
  return data ?? [];
}

/** A user's courses that aren't archived. @param {string} userId @returns {Promise<string[]>} */
export async function listActiveCourseIds(userId) {
  const { data, error } = await supabase
    .from('user_courses').select('course_id').eq('user_id', userId).neq('is_archived', true);
  if (error) throw error;
  return (data ?? []).map(r => r.course_id);
}

/** @param {string} courseId */
export async function isEnrolled(courseId) {
  const { data, error } = await supabase
    .from('user_courses').select('course_id')
    .eq('user_id', requireUser().id).eq('course_id', courseId).eq('is_archived', false).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** @param {string} courseId */
export async function enroll(courseId) {
  const { error } = await supabase.from('user_courses').insert({ user_id: requireUser().id, course_id: courseId });
  if (error) throw error;
}

/** Enrolls if needed. @param {string} courseId @param {boolean} archived */
export async function setEnrollmentArchived(courseId, archived) {
  const { error } = await supabase
    .from('user_courses')
    .upsert({ user_id: requireUser().id, course_id: courseId, is_archived: archived }, { onConflict: 'user_id,course_id' });
  if (error) throw error;
}

// ===== Lesson progress =====

/** @returns {Promise<string[]>} */
export async function listCompletedLessonIds() {
  const { data, error } = await supabase
    .from('user_lesson_progress').select('lesson_id').eq('user_id', requireUser().id);
  if (error) throw error;
  return (data ?? []).map(p => p.lesson_id);
}

/** @param {string} lessonId @param {boolean} complete */
export async function setLessonComplete(lessonId, complete) {
  const userId = requireUser().id;
  const { error } = complete
    ? await supabase.from('user_lesson_progress').insert({ user_id: userId, lesson_id: lessonId })
    : await supabase.from('user_lesson_progress').delete().eq('lesson_id', lessonId).eq('user_id', userId);
  if (error) throw error;
}

/** A student's completed lessons, each with its section and course. @param {string} studentId */
export async function listStudentProgress(studentId) {
  const { data, error } = await supabase
    .from('user_lesson_progress')
    .select(`
      lesson_id,
      completed_at,
      lessons (
        id, title, order_index,
        sections (
          id, title, order_index,
          courses ( id, title )
        )
      )
    `)
    .eq('user_id', studentId);
  if (error) throw error;
  return data ?? [];
}
