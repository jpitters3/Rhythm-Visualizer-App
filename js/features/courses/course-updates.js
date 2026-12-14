/**
 * js/features/courses/course-updates.js
 * After a course save, offers to tell the students who unlocked the course
 * about newly published lessons: in-app notification plus email.
 * Server side: supabase/migrations/20261211000000_course_update_announcements.sql
 */
import { supabase } from '../../core/supabase-client.js';
import { Modal } from '../../ui/modal.js';
import { courseLink } from './course-links.js';
import { showToast } from '../../ui/toast.js';
import { byId } from '../../core/dom.js';

let modal = null;
let finish = null; // resolves the open offer
let offer = null;  // { courseId, courseTitle }

/**
 * @param {number} n
 * @param {string} word
 */
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** @param {boolean} busy */
function setBusy(busy) {
  byId('courseUpdateSendBtn', HTMLButtonElement).disabled = busy;
  byId('courseUpdateSkipBtn', HTMLButtonElement).disabled = busy;
}

function done() {
  const resolve = finish;
  finish = null;
  offer = null;
  if (modal.isOpen) modal.close();
  resolve?.();
}

/** @param {boolean} notify */
async function announce(notify) {
  setBusy(true);
  const { courseId, courseTitle } = offer;
  const note = byId('courseUpdateNote', HTMLTextAreaElement).value.trim();
  const { data, error } = await supabase.rpc('announce_course_update', {
    p_course_id: courseId, p_note: note || null, p_notify: notify,
  });
  setBusy(false);
  if (error) {
    byId('courseUpdateReach').textContent = `Couldn't send: ${error.message}`;
    return;
  }
  const ids = data?.student_ids ?? [];
  if (notify && data && ids.length) {
    // The bell notifications are already in; an email failure only loses the email
    supabase.functions.invoke('send-notification-email', {
      body: {
        userIds: ids, type: 'course_update', title: data.title, body: data.body,
        cta_url: courseLink(courseTitle), cta_text: 'Open the course',
      },
    }).then(({ error: mailError }) => {
      if (mailError) console.warn('[course-updates] email failed:', mailError);
    });
    showToast(`Sent to ${plural(ids.length, 'student')}.`, { type: 'success' });
  }
  done();
}

function init() {
  modal = new Modal(byId('courseUpdateModal'), { onClose: () => done() }); // closing = ask again next save
  byId('courseUpdateCloseBtn').addEventListener('click', () => modal.close());
  byId('courseUpdateSendBtn').addEventListener('click', () => announce(true));
  byId('courseUpdateSkipBtn').addEventListener('click', () => announce(false));
}

/**
 * Asks whether to tell students about lessons published since the last
 * announcement. Resolves once answered or closed; does nothing when there are
 * no new lessons or no students.
 * @param {string} courseTitle
 */
export async function offerCourseUpdate(courseId, courseTitle) {
  if (!courseId) return;
  const { data, error } = await supabase.rpc('course_update_pending', { p_course_id: courseId });
  if (error) {
    console.warn('[course-updates] pending check failed:', error.message);
    return;
  }
  const lessons = data?.lessons ?? [];
  if (!data || !lessons.length || !data.students) return;

  if (!modal) init();
  offer = { courseId, courseTitle };
  byId('courseUpdateIntro').textContent = `${plural(lessons.length, 'new lesson')} published in "${courseTitle}":`;
  const list = byId('courseUpdateLessons');
  list.replaceChildren(...lessons.map(l => Object.assign(document.createElement('li'), { textContent: l.title || 'Untitled lesson' })));
  byId('courseUpdateNote', HTMLTextAreaElement).value = '';
  byId('courseUpdateReach').textContent =
    `Goes to ${plural(data.students, 'student')} who unlocked this course: in their notifications, and by email unless they've turned it off.`;
  setBusy(false);

  return new Promise(resolve => {
    finish = resolve;
    modal.open();
  });
}
