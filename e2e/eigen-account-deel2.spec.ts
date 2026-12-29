import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, endRateLimitWindow, PASSWORD, type TestAccount } from './support/accounts.ts';
import { collectCspViolations } from './support/axe.ts';
import {
  ageSessionsOf,
  axeAtBothWidths,
  confirmLink,
  MAIL,
  mailSubjects,
  mailText,
  secondDevice,
  signIn,
} from './support/eigen-account.ts';
import { coreTexts } from './support/language.ts';
import { accountPaths } from '../src/shared/account.ts';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy } from '../src/web/copy/ui.ts';

// Spec eigen-account, part 2: sessions and email address on the real stack (CSP on, mails from Mailpit, axe at 375 and
// 1280 px). /change-email has a rate limit per IP and path (3 per 10 s): each test has its own IP (clientIpHeaders).
const { sessions, email: emailTexts, confirmEmail } = copy.account;

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

let counter = 0;
function newAddress(): string {
  counter += 1;
  return `nieuw-${String(Date.now())}-${String(counter)}@e2e.test`;
}

async function requestEmailChange(page: Page, address: string): Promise<void> {
  const field = page.getByRole('textbox', { name: emailTexts.label, exact: true });
  await field.fill(address);
  await field.press('Enter');
}

const sessionsRegion = (page: Page) => page.getByRole('region', { name: sessions.title, exact: true });
const confirmButton = (page: Page) => page.getByRole('button', { name: confirmEmail.submit, exact: true });

// The device that the row of the other session shows (the first cell, without the label of the current session).
async function otherDevice(table: ReturnType<Page['getByRole']>): Promise<string> {
  const row = table.getByRole('row').filter({ has: table.page().getByRole('button') });
  return ((await row.getByRole('cell').first().textContent()) ?? '').trim();
}

// The button that ends the other session: its accessible name holds the device of its row.
async function revokeButton(table: ReturnType<Page['getByRole']>) {
  await expect(table.getByRole('row')).toHaveCount(3);
  const device = await otherDevice(table);
  const button = table.getByRole('button', { name: `${sessions.revoke} ${device}`, exact: true });
  return { device, button };
}

test('eigen-account/AC-6: ending another session through the dialog; the own session has the label "This device"', async ({
  browser,
  page,
}) => {
  const csp = collectCspViolations(page);
  const user = await createAccount('user');
  await signIn(page, user);
  const other = await secondDevice(browser, user);
  await page.goto(accountPaths.account);

  const table = sessionsRegion(page);
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(table.getByText(sessions.current, { exact: true })).toHaveCount(1);
  await expect(table.getByRole('button')).toHaveCount(1);
  await axeAtBothWidths(page);

  const { device, button } = await revokeButton(table);
  // A row always names its device; an empty name would let the texts below match without one.
  expect(device).not.toBe('');
  await button.click();
  const dialog = page.getByRole('alertdialog', { name: sessions.revokeDialog.title, exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(sessions.revokeDialog.description(device), { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: coreTexts.cancel, exact: true })).toBeFocused();
  await axeAtBothWidths(page);

  await dialog.getByRole('button', { name: sessions.revokeDialog.confirm, exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: sessions.revokeDialog.done })).toBeVisible();
  await expect(table.getByRole('row')).toHaveCount(2);
  expect((await other.request.get('/api/me')).status()).toBe(401);
  expect((await page.request.get('/api/me')).status()).toBe(200);
  expect(csp).toStrictEqual([]);
});

test('eigen-account/AC-6: Cancel in the dialog ends nothing and gives the focus back to the button', async ({
  browser,
  page,
}) => {
  const user = await createAccount('user');
  await signIn(page, user);
  const other = await secondDevice(browser, user);
  await page.goto(accountPaths.account);
  const { button } = await revokeButton(sessionsRegion(page));
  await button.click();
  await page.getByRole('alertdialog').getByRole('button', { name: coreTexts.cancel, exact: true }).click();

  await expect(page.getByRole('alertdialog')).toBeHidden();
  await expect(button).toBeFocused();
  expect((await other.request.get('/api/me')).status()).toBe(200);
});

test('eigen-account/AC-7: "End all other sessions" leaves only "This device"', async ({ browser, page }) => {
  const user = await createAccount('user');
  await signIn(page, user);
  const second = await secondDevice(browser, user);
  const third = await secondDevice(browser, user);
  await page.goto(accountPaths.account);
  const table = sessionsRegion(page);
  await expect(table.getByRole('row')).toHaveCount(4);

  await page.getByRole('button', { name: sessions.revokeOthers, exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: sessions.revokeOthersDialog.title, exact: true });
  await expect(dialog.getByText(sessions.revokeOthersDialog.description, { exact: true })).toBeVisible();
  await axeAtBothWidths(page);
  await dialog.getByRole('button', { name: sessions.revokeOthersDialog.confirm, exact: true }).click();

  await expect(page.getByRole('status').filter({ hasText: sessions.revokeOthersDialog.done })).toBeVisible();
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByText(sessions.current, { exact: true })).toHaveCount(1);
  expect((await second.request.get('/api/me')).status()).toBe(401);
  expect((await third.request.get('/api/me')).status()).toBe(401);
  expect((await page.request.get('/api/me')).status()).toBe(200);
});

test('eigen-account/AC-8: changing the email address with both links; signing in with the new address, the old one no longer works', async ({
  browser,
  page,
}) => {
  const csp = collectCspViolations(page);
  const user = await createAccount('user');
  await signIn(page, user);
  const other = await secondDevice(browser, user);
  await page.goto(accountPaths.account);
  await expect(page.getByText(emailTexts.current(user.email), { exact: true })).toBeVisible();
  const freshAddress = newAddress();

  await requestEmailChange(page, freshAddress);
  await expect(page.getByRole('status').filter({ hasText: emailTexts.requested(user.email) })).toBeVisible();
  const oldMail = await mailText(user.email, MAIL.old);
  expect(oldMail).toContain(freshAddress);

  await page.goto(await confirmLink(user.email, MAIL.old));
  await expect(page.getByRole('heading', { level: 1, name: confirmEmail.title, exact: true })).toBeVisible();
  await axeAtBothWidths(page);
  await confirmButton(page).click();
  await expect(page.getByText(confirmEmail.oldDone, { exact: true })).toBeVisible();
  await endRateLimitWindow(user.email);
  await axeAtBothWidths(page);

  await page.goto(await confirmLink(freshAddress, MAIL.next));
  await confirmButton(page).click();
  await expect(page.getByText(confirmEmail.newDone, { exact: true })).toBeVisible();
  await axeAtBothWidths(page);
  await page.getByRole('link', { name: confirmEmail.toAccount, exact: true }).click();
  await expect(page.getByText(emailTexts.current(freshAddress), { exact: true })).toBeVisible();

  expect((await other.request.get('/api/me')).status()).toBe(401);
  expect(await mailSubjects(user.email)).toContain(MAIL.changed);
  const renamed: TestAccount = { ...user, email: freshAddress };
  const fresh = await secondDevice(browser, renamed);
  expect(await (await fresh.request.get('/api/me')).json()).toMatchObject({ email: freshAddress });
  const stale = await (await browser.newContext({ extraHTTPHeaders: clientIpHeaders() })).newPage();
  await stale.goto(accountPaths.login);
  await stale.getByLabel(copy.login.email, { exact: true }).fill(user.email);
  await stale.getByLabel(copy.login.passwordLabel, { exact: true }).fill(PASSWORD);
  await stale.getByRole('button', { name: copy.login.submit, exact: true }).click();
  await expect(stale.getByRole('alert')).toHaveText(errorTexts.INVALID_CREDENTIALS);
  expect(csp).toStrictEqual([]);
});

test('eigen-account/AC-9: a taken address gives the same notice; the taken address gets nothing, the old one the neutral mail', async ({
  page,
}) => {
  const user = await createAccount('user');
  const owner = await createAccount('user');
  await signIn(page, user);
  await page.goto(accountPaths.account);
  const before = (await mailSubjects(owner.email)).length;

  await requestEmailChange(page, owner.email);

  await expect(page.getByRole('status').filter({ hasText: emailTexts.requested(user.email) })).toBeVisible();
  const taken = await mailText(user.email, MAIL.taken);
  expect(taken).toContain(owner.email);
  expect(await mailSubjects(user.email)).not.toContain(MAIL.old);
  expect((await mailSubjects(owner.email)).length).toBe(before);
});

test('eigen-account/AC-10: a session older than 10 minutes: "Sign in again to change this."', async ({ page }) => {
  const user = await createAccount('user');
  await signIn(page, user);
  await page.goto(accountPaths.account);
  await ageSessionsOf(user.email, 11 * 60);

  await requestEmailChange(page, newAddress());

  const alert = page.getByRole('alert');
  await expect(alert).toHaveText(errorTexts.SESSION_NOT_FRESH);
  await expect(alert).toBeFocused();
  expect(await mailSubjects(user.email)).not.toContain(MAIL.old);
});

test('eigen-account/AC-11: anonymous with a valid link: first /login, and nothing changes', async ({
  browser,
  page,
}) => {
  const user = await createAccount('user');
  await signIn(page, user);
  await page.goto(accountPaths.account);
  await requestEmailChange(page, newAddress());
  const link = await confirmLink(user.email, MAIL.old);

  const anonymous = await (await browser.newContext({ extraHTTPHeaders: clientIpHeaders() })).newPage();
  await anonymous.goto(link);

  await expect(anonymous).toHaveURL(new RegExp(`${accountPaths.login}\\?`));
  await expect(confirmButton(anonymous)).toHaveCount(0);
  expect(await (await page.request.get('/api/me')).json()).toMatchObject({ email: user.email });
});

test('eigen-account/AC-11: another signed-in user: "This link has expired or has already been used." and nothing changes', async ({
  browser,
  page,
}) => {
  const user = await createAccount('user');
  const intruder = await createAccount('user');
  await signIn(page, user);
  await page.goto(accountPaths.account);
  const freshAddress = newAddress();
  await requestEmailChange(page, freshAddress);
  const link = await confirmLink(user.email, MAIL.old);
  const other = await secondDevice(browser, intruder);

  await other.goto(link);
  await confirmButton(other).click();

  await expect(other.getByRole('alert')).toHaveText(errorTexts.EMAIL_LINK_INVALID);
  expect(await mailSubjects(freshAddress)).toStrictEqual([]);
  expect(await (await page.request.get('/api/me')).json()).toMatchObject({ email: user.email });
  expect(await (await other.request.get('/api/me')).json()).toMatchObject({ email: intruder.email });
});

test('axe: /email-bevestigen with an invalid link and /account at 375 and 1280 px', async ({ page }) => {
  const user = await createAccount('user');
  await signIn(page, user);
  await page.goto(`${accountPaths.emailConfirm}?token=ongeldig`);
  await confirmButton(page).click();
  await expect(page.getByRole('alert')).toHaveText(errorTexts.EMAIL_LINK_INVALID);
  await axeAtBothWidths(page);

  await page.goto(accountPaths.account);
  await expect(sessionsRegion(page)).toBeVisible();
  await axeAtBothWidths(page);
});
