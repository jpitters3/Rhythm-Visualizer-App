// @ts-check
/**
 * Shared Playwright test helpers
 */
const { expect } = require('@playwright/test');
const { hideNetlifyBadge, waitForAppReady } = require('./utils/page-helper');

/**
 * Sets BPM via .t-bpm-num (the number input), not .t-bpm-input (the range
 * slider) — small phones hide the slider entirely (css/controls.css,
 * @media max-width:430px) in favor of the number input + tap, so filling
 * the slider directly only works on desktop. .t-bpm-num applies on
 * blur/Enter rather than on input (js/engine/transport-ui.js), and syncs
 * .t-bpm-input's value either way, so this works on every viewport and
 * leaves existing .toHaveValue() assertions on either input unaffected.
 */
async function setBpm(page, value, containerSelector = '#mainTransport-A') {
  const bpmNum = page.locator(`${containerSelector} .t-bpm-num`);
  await bpmNum.fill(String(value));
  await bpmNum.press('Enter');
}

/**
 * Clicks the metronome bell. On mobile (js/engine/transport-ui.js), .t-metro-btn
 * opens a submenu instead of toggling directly — the real toggle is
 * .t-metro-toggle-row inside it, and toggleMetronome() closes that menu
 * again after every click, so each call needs to reopen it. That menu isn't
 * reachable as a descendant of containerSelector though: transport-ui.js
 * reparents it to directly under <body> at construction time (clipping /
 * position:fixed-containing-block reasons, its own comment explains), for
 * every .transport-container that exists (A and B both, dual mode or not).
 * Querying .show globally works anyway, since at most one menu is open at
 * a time. A no-op extra step on desktop, where the bell toggles directly
 * and this menu is never shown, so clicking the row too, if present, is
 * harmless either way.
 */
async function clickMetroToggle(page, containerSelector = '#mainTransport-A') {
  const metroBtn = page.locator(`${containerSelector} .t-metro-btn`);
  await metroBtn.click();
  const openMenu = page.locator('.t-metro-menu.show');
  if (await openMenu.count() > 0) {
    await openMenu.locator('.t-metro-toggle-row').click();
  }
}

/**
 * #primaryControlsWrapper (clear/groove/label-notation/compose buttons etc.)
 * is hidden entirely on mobile viewports (css/controls.css) — reachable only
 * by first opening it via #mobileControlsBtn (js/ui/mobile-menu.js), which
 * relocates it into view. A no-op on desktop, where that button doesn't
 * exist, and on mobile once it's already open — #mobileControlsBtn is a
 * toggle, so clicking it a second time would close the panel instead.
 * Call this before interacting with anything inside that wrapper.
 */
/**
 * Runs a phrase action (Save, Save As…, Open Phrase, New phrase, Delete phrase,
 * Share phrase…) from the phrase title dropdown above the grid, the one place
 * these live now.
 * @param {string | RegExp} label a RegExp to match exactly, e.g. /^Save$/ beside "Save As…"
 */
async function phraseAction(page, label) {
  // Judge "open" by the class, not by item visibility: a closing menu fades out
  // with its items still in place, so they look visible for a moment, and the
  // button toggles, so tapping it then would reopen the menu over what comes next.
  const menu = page.locator('#gridPhraseContextMenu.open');
  const item = menu.locator('button', { hasText: label });
  await expect(async () => {
    if (await menu.count() === 0) await page.click('#gridPhraseNameBtn'); // Mobile Safari can drop the tap
    await item.click({ timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

async function openMobileControlsIfNeeded(page) {
  const btn = page.locator('#mobileControlsBtn').first();
  if (!(await btn.isVisible().catch(() => false))) return;
  const alreadyOpen = await page.locator('#primaryControlsWrapper')
    .evaluate(el => el.classList.contains('mobile-open')).catch(() => false);
  if (!alreadyOpen) await btn.click();
}

/**
 * The inverse of openMobileControlsIfNeeded — opening the controls panel on
 * mobile relocates it into the handpan panel's own slot (js/ui/mobile-menu.js),
 * hiding the handpan itself while it's open. Call this to restore the
 * handpan (e.g. for tests that tap .hp-dot) after using a control that only
 * mobile-controls-opening made reachable.
 */
async function closeMobileControlsIfNeeded(page) {
  const btn = page.locator('#mobileControlsBtn').first();
  if (!(await btn.isVisible().catch(() => false))) return;
  // Already closing (a click outside the card closes it): a press now would reopen it
  const closing = page.locator('.handpan-panel.controls-closing');
  await closing.waitFor({ state: 'detached', timeout: 2000 }).catch(() => {});
  const isOpen = await page.locator('#primaryControlsWrapper')
    .evaluate(el => el.classList.contains('mobile-open')).catch(() => false);
  if (!isOpen) return;
  await btn.click();
  // The card fades out before the handpan comes back
  await page.locator('.handpan-panel.controls-mode').waitFor({ state: 'detached', timeout: 2000 }).catch(() => {});
}

/**
 * #appNav (the nav links — Dashboard, Studio, Practice, Courses,
 * Composer...) is a collapsed hamburger menu on mobile — #mobileMenuBtn
 * toggles it open (js/ui/mobile-menu.js). A no-op on desktop, where it's
 * always visible. Call this before clicking any .nav-link.
 * The button is visible (CSS) before js/core/init.js attaches its click handler,
 * so right after a load or reload a click can land on a dead button and the
 * menu never opens — hence waiting for startup to finish first.
 */
async function openNavIfNeeded(page) {
  const menuBtn = page.locator('#mobileMenuBtn');
  if (!(await menuBtn.isVisible().catch(() => false))) return;
  await waitForAppReady(page);
  const isOpen = await page.locator('#appNav').evaluate(el => el.classList.contains('open')).catch(() => false);
  if (!isOpen) await menuBtn.click();
}

/**
 * Clicks a top-nav route link (Dashboard/Studio/Library/Community) the way a
 * user would, opening the mobile hamburger menu first if needed and closing it
 * again afterward if the click didn't, so it can't cover the page.
 */
async function navigateTo(page, route) {
  await openNavIfNeeded(page);
  await page.locator(`#appNav a[data-route="${route}"]`).click();
  await page.waitForURL(`**/#${route}`);
  const menuBtn = page.locator('#mobileMenuBtn');
  if (await menuBtn.isVisible().catch(() => false)) {
    const nav = page.locator('#appNav');
    if (await nav.evaluate(el => el.classList.contains('open'))) await menuBtn.click();
    await expect(nav).not.toHaveClass(/open/);
  }
}

/**
 * Same as navigateTo, for the nav buttons that open a side panel instead of a
 * route (Courses: #toggleSidebarBtn, Composer: #toggleComposerBtn,
 * Practice: #toggleExercisesBtn). Waits for `panelSelector` to open.
 */
async function openNavPanel(page, buttonSelector, panelSelector) {
  await openNavIfNeeded(page);
  await page.locator(buttonSelector).click();
  await expect(page.locator(panelSelector)).toHaveClass(/open/);
  const menuBtn = page.locator('#mobileMenuBtn');
  if (await menuBtn.isVisible().catch(() => false)) {
    const nav = page.locator('#appNav');
    if (await nav.evaluate(el => el.classList.contains('open'))) await menuBtn.click();
  }
}

/**
 * Clicks the clear button for the given grid and confirms the custom dialog.
 * The app uses a custom #confirmModal instead of the native browser confirm,
 * so we must wait for it to open and click OK. Only #clearBtn-A lives inside
 * #primaryControlsWrapper (index.html) — #clearBtn-B is a separate,
 * always-in-flow element that the mobile controls panel, when open,
 * visually covers and intercepts clicks on instead of helping reach.
 */
async function clearGrid(page, gridId = 'A') {
  if (gridId === 'A') {
    await openMobileControlsIfNeeded(page);
  } else {
    await closeMobileControlsIfNeeded(page);
  }
  await page.click(`#clearBtn-${gridId}`);
  await page.locator('#confirmModal.open').waitFor({ timeout: 5000 });
  await page.click('#confirmOkBtn');
}

/**
 * Navigates to the Studio grid. A fresh browser context has no "tour seen"
 * flags, so whichever onboarding tour belongs to the current route
 * (js/features/account/onboarding-tour.js — one flag per route) opens on arrival and
 * intercepts clicks on everything underneath it. All seven are seeded, not
 * just Studio's, because js/features/dashboard/dashboard.js's initDashboard() unconditionally
 * force-navigates to #dashboard on any page load with an already-active
 * session — so any test that logs in (or reloads while logged in) will
 * detour through Dashboard at least once, even if it only cares about
 * Studio. Seeding via addInitScript (runs before the app's own scripts)
 * skips all of them regardless of which route is landed on.
 */
async function gotoStudio(page) {
  await hideNetlifyBadge(page);

  await page.addInitScript(() => {
    const tourFlags = [
      'panafide_tour_dashboard', 'panafide_tour_studio', 'panafide_tour_library',
      'panafide_tour_composer', 'panafide_tour_practice', 'panafide_tour_courses',
      'panafide_tour_community',
    ];
    tourFlags.forEach(flag => localStorage.setItem(flag, '1'));
  });

  // Writing the first note as a guest opens a "save your creation" nudge
  // via #confirmModal (js/features/studio/controls.js) that then blocks every click after
  // it. It shares the #confirmModal element with legitimate confirms tests
  // already handle explicitly (clear grid, delete pattern, etc.), so this
  // is scoped to the "Sign Up / Sign In" button text, which is distinctive
  // to this one dialog — NOTE: this copy has already changed once; if it's
  // reworded again, update the match here too.
  await page.addLocatorHandler(
    page.locator('#confirmModal.open', { hasText: 'Sign Up / Sign In' }),
    async () => {
      await page.click('#confirmCancelBtn');
    }
  );

  await page.goto('/#studio');
}

/**
 * Expands/collapses an assignment item card (.asgn-item-card-header
 * [data-action="item-toggle"], js/features/teaching/assignments.js). On Mobile Chrome,
 * Playwright's .click()/.tap() on this dynamically-rendered element never
 * delivers a click event to it at all (confirmed: a same-node marker survives
 * the click, and a plain el.click() dispatched from the page toggles the
 * .collapsed class correctly) — a Playwright/Chromium input-delivery quirk on
 * this element, not an app bug. Dispatching the click from the page side
 * instead works on every project.
 */
/** @param {import('@playwright/test').Locator} card */
async function toggleItemCard(card) {
  await card.locator('[data-action="item-toggle"]').evaluate((/** @type {HTMLElement} */ el) => el.click());
}

// Tests that import app source modules in the page only work on the dev
// server: CI tests the built site, where /js/*.js doesn't exist.
const SOURCE_MODULES_ONLY = !!process.env.CI;

// The URL the page loaded a source module from: Vite adds ?t=… once a file
// has changed, and importing the bare path would give a second, separate copy.
async function appModuleUrl(page, path) {
  return page.evaluate((p) => performance.getEntriesByType('resource')
    .map(e => e.name).find(n => new URL(n).pathname === p) ?? p, path);
}

module.exports = { SOURCE_MODULES_ONLY, appModuleUrl, phraseAction, clearGrid, gotoStudio, openMobileControlsIfNeeded, closeMobileControlsIfNeeded, setBpm, clickMetroToggle, openNavIfNeeded, toggleItemCard, navigateTo, openNavPanel };
