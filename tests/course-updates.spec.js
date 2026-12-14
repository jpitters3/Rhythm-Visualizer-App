// @ts-check
// Telling students about newly published lessons (js/features/courses/course-updates.js): after
// a save, the course editor offers to notify everyone who unlocked the course.
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');
const { seedCourse, enroll, deleteCourse } = require('./utils/seed-helper');
const courseSlug = title => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'); // js/features/courses/course-links.js, for plain titles

test.describe('Course updates', () => {
  let teacher, student, course, newLesson, emails;

  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'course editor is an admin tool; desktop Chromium is enough');
    teacher = await createTestUser(true);
    student = await createTestUser(false);
    ({ course } = await seedCourse(teacher.user.id, { title: `Update Test Course ${Date.now()}` }));
    await enroll(student.user.id, course.id);
    // Added after the last announcement, in the published section
    const { data: section } = await supabaseAdmin.from('sections').select('id').eq('course_id', course.id).single();
    ({ data: newLesson } = await supabaseAdmin.from('lessons')
      .insert({ section_id: section.id, title: 'Ghost notes', order_index: 1 }).select().single());

    // Never email the fake test addresses; check what would have been sent
    emails = [];
    await page.route('**/functions/v1/send-notification-email', route => {
      emails.push(route.request().postDataJSON());
      route.fulfill({ json: { sent: 1 } });
    });
    await loginAsTestUser(page, teacher);
    await page.goto(`/?course=${courseSlug(course.title)}&edit=1#studio`);
    await expect(page.locator('#view-course-creator')).toHaveClass(/active/, { timeout: 20000 });
  });

  test.afterEach(async () => {
    if (course) await deleteCourse(course.id);
    for (const u of [teacher, student]) if (u) await deleteTestUser(u.user.id);
  });

  const notificationsFor = async (userId) =>
    (await supabaseAdmin.from('notifications').select('type, title, body, data').eq('user_id', userId)).data;

  test('Send notifies the students once, by bell and email; the next save asks nothing', async ({ page }) => {
    const dialog = page.locator('#courseUpdateModal');
    await page.click('#saveAndContinueBtn');
    await expect(dialog).toHaveClass(/open/, { timeout: 15000 });
    await expect(page.locator('#courseUpdateLessons li')).toHaveText(['Ghost notes']);
    await expect(page.locator('#courseUpdateReach')).toContainText('1 student');
    await page.fill('#courseUpdateNote', "This week's lesson is up!");
    await page.click('#courseUpdateSendBtn');
    await expect(dialog).not.toHaveClass(/open/);

    const [n] = await notificationsFor(student.user.id);
    expect(n).toMatchObject({ type: 'course_update', title: `New lesson in ${course.title}` });
    expect(n.body).toBe("This week's lesson is up!\n\nGhost notes");
    expect(n.data.course_id).toBe(course.id);
    expect(await notificationsFor(teacher.user.id)).toHaveLength(0);
    await expect.poll(() => emails.length).toBe(1);
    expect(emails[0]).toMatchObject({ userIds: [student.user.id], type: 'course_update', title: n.title });
    expect(emails[0].cta_url).toContain(`course=${courseSlug(course.title)}`);

    // Already announced: saving again goes straight to "saved"
    await page.click('#saveCourseBtn');
    await expect(page.locator('#confirmModal.open')).toContainText('Course saved', { timeout: 15000 });
    await expect(dialog).not.toHaveClass(/open/);
    expect(await notificationsFor(student.user.id)).toHaveLength(1);
  });

  test('closing asks again on the next save; Don\'t notify marks the lessons without telling anyone', async ({ page }) => {
    const dialog = page.locator('#courseUpdateModal');
    await page.click('#saveAndContinueBtn');
    await expect(dialog).toHaveClass(/open/, { timeout: 15000 });
    await page.click('#courseUpdateCloseBtn');
    await expect(dialog).not.toHaveClass(/open/);
    const { data: still } = await supabaseAdmin.from('lessons').select('announced_at').eq('id', newLesson.id).single();
    expect(still.announced_at).toBeNull();

    await page.click('#saveAndContinueBtn');
    await expect(dialog).toHaveClass(/open/, { timeout: 15000 });
    await page.click('#courseUpdateSkipBtn');
    await expect(dialog).not.toHaveClass(/open/);
    const { data: marked } = await supabaseAdmin.from('lessons').select('announced_at').eq('id', newLesson.id).single();
    expect(marked.announced_at).not.toBeNull();
    expect(await notificationsFor(student.user.id)).toHaveLength(0);
    expect(emails).toHaveLength(0);
  });
});

test('a student can\'t list a course\'s pending lessons or announce for it', async () => {
  const student = await createTestUser(false);
  const teacher = await createTestUser(false);
  const { course } = await seedCourse(teacher.user.id, { title: `Update Guard Course ${Date.now()}` });
  try {
    const { createClient } = require('@supabase/supabase-js');
    const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    await client.auth.signInWithPassword({ email: student.email, password: student.password });
    const pending = await client.rpc('course_update_pending', { p_course_id: course.id });
    const announce = await client.rpc('announce_course_update', { p_course_id: course.id });
    expect(pending.error?.message).toContain('Not allowed');
    expect(announce.error?.message).toContain('Not allowed');
    const recipients = await client.rpc('course_update_recipients', { p_course_id: course.id });
    expect(recipients.error).toBeTruthy(); // the enrolment list stays private
  } finally {
    await deleteCourse(course.id);
    for (const u of [student, teacher]) await deleteTestUser(u.user.id);
  }
});

test('a student opens the course from the notification', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'one browser is enough for the click-through');
  const student = await createTestUser(false);
  const teacher = await createTestUser(false);
  const { course } = await seedCourse(teacher.user.id, { title: `Update Open Course ${Date.now()}` });
  try {
    await enroll(student.user.id, course.id);
    await supabaseAdmin.from('notifications').insert({
      user_id: student.user.id, type: 'course_update', title: `New lesson in ${course.title}`,
      body: 'Ghost notes', data: { course_id: course.id },
    });
    await loginAsTestUser(page, student);
    await page.evaluate(() => document.getElementById('notifBell')?.click());
    await page.locator('.notif-item[data-type="course_update"]').click();
    await expect(page.locator('#courseSidebar.open')).toContainText(course.title, { timeout: 15000 });
  } finally {
    await deleteCourse(course.id);
    for (const u of [student, teacher]) await deleteTestUser(u.user.id);
  }
});
