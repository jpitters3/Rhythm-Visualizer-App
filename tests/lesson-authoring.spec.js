// @ts-check
// The lesson panel for whoever made the course (or an admin): Edit lesson opens
// the course editor on that lesson; Update phrase and the description checkmark
// save separately, and neither collapses the lesson.
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin: admin } = require('./utils/auth-helper');
const { deleteCourse } = require('./utils/seed-helper');

const PHRASE = { labels: ['1', '', '2', '', '3', '', '4', ''], hands: [], flams: [], beats: 4, subdivision: 2, measures: 1, bpm: 90 };

test.describe('Lesson panel: editing tools', () => {
  let owner, student, course, lesson;

  test.beforeEach(async () => {
    test.setTimeout(90000);
    owner = await createTestUser(false);
    const { data: c } = await admin.from('courses').insert({
      title: `LessonAuthoring ${Date.now()}`, description: 'c', owner_id: owner.user.id, is_published: true,
    }).select().single();
    course = c;
    const sections = [];
    for (const [i, title] of ['First steps: a long section title that has to wrap onto two lines', 'Second'].entries()) {
      const { data } = await admin.from('sections').insert({ course_id: course.id, title, order_index: i, is_published: true }).select().single();
      sections.push(data);
    }
    await admin.from('lessons').insert({ section_id: sections[0].id, title: 'Warm-up', order_index: 0 });
    const { data: l } = await admin.from('lessons').insert({
      section_id: sections[1].id, title: 'Target lesson', order_index: 0, description: 'Old words', pattern_name: 'demo', pattern_json: PHRASE,
    }).select().single();
    lesson = l;
  });

  test.afterEach(async () => {
    if (course) await deleteCourse(course.id);
    for (const u of [owner, student]) {
      if (!u) continue;
      await admin.from('patterns').delete().eq('user_id', u.user.id);
      await deleteTestUser(u.user.id);
    }
    owner = student = course = lesson = undefined;
  });

  async function openLesson(page, user) {
    await admin.from('user_courses').upsert({ user_id: user.user.id, course_id: course.id });
    await loginAsTestUser(page, user);
    await page.evaluate(() => { location.hash = '#studio'; });
    await page.waitForSelector('.measure-row', { timeout: 20000 });
    await page.evaluate(() => document.querySelectorAll('.tour-overlay').forEach(el => el.remove()));
    await page.evaluate(() => document.getElementById('toggleSidebarBtn')?.click());
    await expect(page.locator('#courseSidebar.open')).toBeVisible({ timeout: 10000 });
    await page.locator(`.lesson-link[data-id="${lesson.id}"]`).click();
    await expect(page.locator('#lessonContent')).toBeVisible();
  }

  test('a student sees none of the editing tools', async ({ page }) => {
    student = await createTestUser(false);
    await openLesson(page, student);
    await expect(page.locator('#editLessonBtn, #updateLessonPhraseBtn, #editLessonDescription:visible, #saveLessonDescBtn:visible')).toHaveCount(0);
  });

  test('the description saves with a checkmark that appears only after an edit, and the lesson stays open', async ({ page }) => {
    await openLesson(page, owner);
    const save = page.getByRole('button', { name: 'Save description' });
    await expect(save).toBeHidden();
    const text = page.locator('#editLessonDescription');
    await text.fill('New words');
    await expect(save).toBeVisible();
    await text.fill('Old words');
    await expect(save).toBeHidden(); // back to what's saved
    await text.fill('New words');
    await save.click();
    await expect(save).toBeHidden();
    await expect(page.locator('#lessonContent')).toBeVisible();
    await expect.poll(async () => (await admin.from('lessons').select('description').eq('id', lesson.id).single()).data.description).toBe('New words');
  });

  test('Update phrase asks only for a name, saves the grid, and the lesson stays open', async ({ page }) => {
    await openLesson(page, owner);
    if (await page.locator('#lessonPlayer').evaluate(el => el.getBoundingClientRect().width > innerWidth * 0.8)) {
      // Phones: the panel covers the grid; write into it with the panel closed
      await page.keyboard.press('Escape');
    }
    const cell = page.locator('#measures .cell').nth(1);
    await cell.click();
    await page.keyboard.press('5');
    await expect(cell.locator('.inner')).toHaveText('5');
    // Back to the lesson panel without reloading the lesson (that would reset the grid)
    const player = page.locator('#lessonPlayer');
    if (!await player.evaluate(el => el.classList.contains('open'))) {
      await page.evaluate(() => document.getElementById('mobileSidebarToggleBtn')?.click());
      await expect(player).toHaveClass(/open/);
    }

    await page.locator('#updateLessonPhraseBtn').click();
    await expect(page.locator('#confirmMessage')).toContainText('Phrase name');
    await page.locator('#confirmInput').fill('Updated demo');
    await page.locator('#confirmOkBtn').click();
    await expect(page.locator('#updateLessonPhraseBtn')).toHaveText('Phrase updated');
    await expect(page.locator('#lessonContent')).toBeVisible();
    const saved = (await admin.from('lessons').select('pattern_name, pattern_json').eq('id', lesson.id).single()).data;
    expect(saved.pattern_name).toBe('Updated demo');
    expect(saved.pattern_json.labels[1]).toBe('5');
  });

  test('Edit lesson opens the course editor on its section, with the lesson highlighted for a moment', async ({ page }) => {
    await openLesson(page, owner);
    await page.locator('#editLessonBtn').click();
    await expect(page.locator('body')).toHaveClass(/route-course-creator/);
    await expect(page.locator('#courseTitle')).toHaveValue(course.title);

    const row = page.locator(`.lesson-builder[data-lesson-id="${lesson.id}"]`);
    await expect(row).toBeVisible();
    await expect(row).toHaveClass(/lesson-focus-flash/);
    await expect(row).toBeInViewport();
    await expect(page.locator('.section-builder[data-sidx="0"] .lesson-builder')).toHaveCount(0); // other sections stay shut
    await expect(row).not.toHaveClass(/lesson-focus-flash/, { timeout: 6000 }); // fades, then clears
  });

  test('course sections fold from the course panel, stay folded, and open for a lesson inside', async ({ page }) => {
    student = await createTestUser(false);
    await openLesson(page, student);
    await page.evaluate(() => document.getElementById('closeLessonBtn')?.click());
    await page.evaluate(() => document.getElementById('toggleSidebarBtn')?.click());
    await expect(page.locator('#courseSidebar.open')).toBeVisible();

    const second = page.getByRole('button', { name: /Second/ });
    const target = page.locator(`.lesson-link[data-id="${lesson.id}"]`);
    await expect(second).toHaveAttribute('aria-expanded', 'true');
    await second.click();
    await expect(second).toHaveAttribute('aria-expanded', 'false');
    await expect(target).toBeHidden();
    await expect(page.locator('.lesson-link', { hasText: 'Warm-up' })).toBeVisible(); // the other section stays open
    // A long title wraps inside the panel instead of widening it
    expect(await page.locator('#courseSidebar').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect(await page.locator('#courseSidebar .sidebar-header h3').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

    // Folded after a reload
    await page.reload();
    await page.waitForSelector('.measure-row', { timeout: 20000 });
    await page.evaluate(() => document.getElementById('toggleSidebarBtn')?.click());
    await expect(page.getByRole('button', { name: /Second/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(target).toBeHidden();

    // Next from Warm-up lands in the folded section: it unfolds
    await page.locator('.lesson-link', { hasText: 'Warm-up' }).click();
    await page.locator('#nextLessonBtn').click();
    await expect(page.locator('#activeLessonTitle')).toContainText('Target lesson');
    // (the course panel is shut while a lesson is open: check the element itself)
    await expect(page.locator('.section-toggle', { hasText: 'Second' })).toHaveAttribute('aria-expanded', 'true');
  });
});
