// Shared Playwright fixtures: every spec imports { test, expect } from here.
//
// pageErrorGuard (automatic) fails a test when its page throws, leaves a promise
// rejection unhandled, or reports a window error event such as "ResizeObserver
// loop completed with undelivered notifications". Errors behind a passing test
// used to go unnoticed. A test that expects one can allow it:
//   test.use({ allowedPageErrors: [/Expected failure/] });
const base = require('@playwright/test');
const { trackedTestUsers, deleteTestUser } = require('./utils/auth-helper');

const ALWAYS_ALLOWED = [
  // Cross-origin scripts report only this, with no detail to act on
  /^Script error\.?$/,
  // WebKit reports a failed or cancelled cross-origin request as a page error even
  // when the app catches it (Chromium reports nothing). On CI the "Fetch API cannot
  // load https:/" start arrives cut off, so match WebKit's fixed ending instead.
  /due to access control checks\.?$/m,
  /is not allowed by Access-Control-Allow-Origin/,
];
const MARK = '[page-error] ';

const test = base.test.extend({
  allowedPageErrors: [[], { option: true }],

  // The Studio opens in Read, where cells don't respond. Specs edit the grid, so
  // they start in Edit; a spec about Read mode opts out: test.use({ studioMode: 'read' })
  studioMode: ['edit', { option: true }],
  studioStartMode: [async ({ page, studioMode }, use) => {
    if (studioMode === 'edit') {
      await page.addInitScript(() => localStorage.setItem('gp_studioStartMode', 'edit'));
    }
    await use();
  }, { auto: true }],

  pageErrorGuard: [async ({ page, allowedPageErrors }, use, testInfo) => {
    const allowed = [...ALWAYS_ALLOWED, ...allowedPageErrors];
    const errors = new Set();
    const note = (msg) => {
      if (!allowed.some(re => re.test(msg))) errors.add(msg);
    };

    page.on('pageerror', err => note(err.stack || err.message));
    // Error events without an exception (e.g. the ResizeObserver loop) and unhandled
    // rejections, passed out through the console
    await page.addInitScript((mark) => {
      addEventListener('error', (e) => { if (!e.error) console.error(mark + e.message); });
      addEventListener('unhandledrejection', (e) => {
        console.error(mark + 'Unhandled rejection: ' + (e.reason?.stack || e.reason));
      });
    }, MARK);
    page.on('console', (m) => {
      if (m.type() === 'error' && m.text().startsWith(MARK)) note(m.text().slice(MARK.length));
      // js/core/dom.js: a typed lookup found a different kind of element (dev server only)
      if (m.type() === 'warning' && m.text().startsWith('[dom] ')) note(m.text());
    });

    await use();

    if (errors.size && testInfo.status === testInfo.expectedStatus) {
      throw new Error(`The page reported ${errors.size} error(s):\n\n${[...errors].join('\n\n')}`);
    }
  }, { auto: true }],

  // Deletes test users a test created but didn't delete (e.g. it timed out
  // before its own cleanup). Users created before the test, in beforeAll, stay.
  testUserCleanup: [async ({}, use) => {
    const before = new Set(trackedTestUsers());
    await use();
    for (const id of trackedTestUsers()) {
      if (!before.has(id)) await deleteTestUser(id);
    }
  }, { auto: true }],
});

module.exports = { test, expect: base.expect };
