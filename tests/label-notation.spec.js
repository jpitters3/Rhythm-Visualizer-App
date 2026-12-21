// @ts-check
// Grid label notation (1 & 2 & vs 1 2 3): js/core/state.js gridNotation, saved on the profile.
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser, supabaseAdmin } = require('./utils/auth-helper');

test('signing in on a new device applies the notation saved on the profile', async ({ page }) => {
  test.setTimeout(90000);
  const user = await createTestUser();
  try {
    const { error } = await supabaseAdmin.from('profiles')
      .upsert({ user_id: user.user.id, grid_label_notation: 'numeric' }, { onConflict: 'user_id' });
    if (error) throw error;

    await loginAsTestUser(page, user); // a fresh browser: musical until the profile says otherwise
    await expect(page.locator('#labelNotationBtn')).toHaveAttribute('title', 'Switch to Musical Notation');
    expect(await page.evaluate(() => localStorage.getItem('labelNotation'))).toBe('numeric');
  } finally {
    await deleteTestUser(user.user.id);
  }
});
