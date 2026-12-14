// @ts-check
// Passkeys (js/core/passkeys.js, js/core/auth.js): add one in account settings, sign in
// with it, remove it. Chrome's virtual authenticator stands in for Face ID, so
// Chromium projects only. Needs staging's passkey origin to match this server.
const { test, expect } = require('./fixtures');
const { createTestUser, deleteTestUser, loginAsTestUser } = require('./utils/auth-helper');
const { gotoStudio } = require('./helpers');
const { waitForAppReady } = require('./utils/page-helper');

test.skip(({ browserName }) => browserName !== 'chromium', 'virtual authenticator is Chrome-only');

async function addVirtualAuthenticator(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
    },
  });
}

async function openAccountSettings(page) {
  await page.locator('#accountBtn').click({ force: true });
  await page.locator('#openAccountAuthBtn').click();
  await expect(page.locator('#accountSettingsSidebar')).toHaveClass(/open/);
}

// Signed in, adds a passkey in account settings, then signs out
async function addPasskeyThenSignOut(page, user) {
  await addVirtualAuthenticator(page);
  await gotoStudio(page);
  await loginAsTestUser(page, user);
  await waitForAppReady(page);
  await openAccountSettings(page);
  await page.locator('#acctAddPasskeyBtn').click();
  await expect(page.locator('#acctPasskeyStatus')).toHaveText('Passkey added. You can sign in with it next time.', { timeout: 15000 });
  await expect(page.locator('.acct-passkey-item')).toHaveCount(1);
  await page.locator('#acctSignOutBtn').click();
  await expect(page.locator('#accountBtn')).toBeHidden({ timeout: 15000 });
  await waitForAppReady(page);
}

test('add a passkey, sign in with the button, then remove it', { tag: '@core' }, async ({ page }) => {
  test.setTimeout(90000);
  // No autofill offer, so the button is what signs in (the virtual
  // authenticator would answer the autofill offer by itself)
  await page.addInitScript(() => {
    window.PublicKeyCredential.isConditionalMediationAvailable = async () => false;
  });
  const user = await createTestUser();
  try {
    await addPasskeyThenSignOut(page, user);
    await page.evaluate(() => document.getElementById('authBtn')?.click());
    await page.locator('#authPasskeyBtn').click(); // no email typed
    await expect(page.locator('#accountBtn')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#authModal')).not.toHaveClass(/open/);
    await expect(page).toHaveURL(/#studio$/);

    await openAccountSettings(page);
    await expect(page.locator('.acct-passkey-item')).toHaveCount(1);
    await expect(page.locator('.acct-passkey-meta')).toContainText('Last used');
    await page.locator('[data-remove-passkey]').click();
    await expect(page.locator('#confirmOkBtn')).toHaveText('Remove');
    await page.locator('#confirmOkBtn').click();
    await expect(page.locator('#acctPasskeyStatus')).toHaveText('Passkey removed.');
    await expect(page.locator('.acct-passkey-item')).toHaveCount(0);
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('the email field offers the passkey, and picking it signs in', async ({ page }) => {
  test.setTimeout(90000);
  const user = await createTestUser();
  try {
    await addPasskeyThenSignOut(page, user);
    // The virtual authenticator picks the offered passkey as soon as it's offered
    await page.evaluate(() => document.getElementById('authBtn')?.click());
    await expect(page.locator('#accountBtn')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#authModal')).not.toHaveClass(/open/);
    await expect(page).toHaveURL(/#studio$/);
  } finally {
    await deleteTestUser(user.user.id);
  }
});

test('a device that has never used a passkey explains how to add one, and can try anyway', async ({ page }) => {
  const challenges = [];
  page.on('request', r => { if (r.url().includes('/passkeys/authentication')) challenges.push(r.url()); });
  await gotoStudio(page);
  await waitForAppReady(page);
  await page.evaluate(() => document.getElementById('authBtn')?.click());
  const help = page.locator('#authPasskeyHelp');
  await page.locator('#authPasskeyBtn').click();
  await expect(help).toBeVisible();
  await expect(help).toContainText('Account settings → Passkeys');
  expect(challenges).toEqual([]);

  await page.locator('#authPasskeyHelpClose').click();
  await expect(help).toBeHidden();
  await expect(page.locator('#authEmail')).toBeVisible();

  await page.locator('#authPasskeyBtn').click();
  await page.locator('#authPasskeyAnywayBtn').click();
  await expect(help).toBeHidden();
  await expect.poll(() => challenges.length).toBeGreaterThan(0);
});

test('a device that has never used a passkey asks the server for nothing on opening sign-in', async ({ page }) => {
  // The autofill offer needs a server challenge, rate-limited per IP address
  const challenges = [];
  page.on('request', r => { if (r.url().includes('/passkeys/authentication')) challenges.push(r.url()); });
  await gotoStudio(page);
  await waitForAppReady(page);
  await page.evaluate(() => document.getElementById('authBtn')?.click());
  await expect(page.locator('#authPasskeyBtn')).toBeVisible();
  await page.waitForTimeout(1000);
  expect(challenges).toEqual([]);
});
