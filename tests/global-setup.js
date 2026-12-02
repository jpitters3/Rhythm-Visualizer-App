// Runs once before the suite: clears test courses and users that killed runs left behind.
const { sweepTestCourses } = require('./utils/seed-helper');
const { sweepTestUsers } = require('./utils/auth-helper');

module.exports = async function globalSetup() {
  for (const [what, sweep] of [['course', sweepTestCourses], ['user', sweepTestUsers]]) {
    try {
      const swept = await sweep();
      if (swept) console.log(`[global-setup] removed ${swept} leftover test ${what}(s)`);
    } catch (err) {
      console.warn(`[global-setup] test ${what} sweep skipped:`, err.message);
    }
  }
};
