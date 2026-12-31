import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, PASSWORD, type TestAccount } from './support/accounts.ts';
import { collectCspViolations } from './support/axe.ts';
import { axeAtBothWidths, expectPath, signIn } from './support/own-account.ts';
import { coreTexts, escapeRegExp, format } from './support/language.ts';
import { accountPaths } from '../src/shared/account.ts';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy, roleLabels } from '../src/web/copy/ui.ts';

const { statuses } = copy.accounts;
const BOTH_OFF = `${statuses.blocked}, ${statuses.deactivated}`;

// A sign-in that may fail: it fills the form itself.
async function attemptLogin(page: Page, account: TestAccount): Promise<void> {
  await page.goto(accountPaths.login);
  await page.getByLabel(copy.login.email, { exact: true }).fill(account.email);
  await page.getByLabel(copy.login.passwordLabel, { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: copy.login.submit, exact: true }).click();
}

async function filterStatus(page: Page, status: 'blocked' | 'deactivated'): Promise<void> {
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => {
      const url = new URL(candidate.url());
      return url.pathname === '/api/accounts' && url.searchParams.get('status') === status;
    }),
    page.getByRole('combobox', { name: copy.accounts.status, exact: true }).selectOption(status),
  ]);
  expect(response.status()).toBe(200);
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('account-lifecycle: last sign-in, disabling and restoring separately, filters and accessibility', async ({
  browser,
  page,
}) => {
  test.slow();
  const admin = await createAccount('admin', { totp: true });
  const user = await createAccount('user', { name: 'Lifecycle User' });
  const userContext = await browser.newContext({ extraHTTPHeaders: clientIpHeaders() });
  const userPage = await userContext.newPage();
  const csp = collectCspViolations(page);
  const userCsp = collectCspViolations(userPage);
  await attemptLogin(userPage, user);
  await expectPath(userPage, accountPaths.home);
  const oldCookies = await userContext.cookies();
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  await expect(page.getByRole('columnheader', { name: copy.accounts.lastLogin, exact: true })).toBeVisible();

  const invitedEmail = user.email.replace('user-', 'lifecycle-invited-');
  await page.getByRole('button', { name: copy.accounts.invite, exact: true }).click();
  const invitation = page.getByRole('dialog', { name: copy.inviteDialog.title, exact: true });
  await invitation.getByLabel(copy.inviteDialog.name, { exact: true }).fill('Lifecycle Invitee');
  await invitation.getByLabel(copy.inviteDialog.email, { exact: true }).fill(invitedEmail);
  await invitation.getByLabel(copy.inviteDialog.role, { exact: true }).selectOption({ label: roleLabels.user });
  await invitation.getByRole('button', { name: copy.inviteDialog.submit, exact: true }).click();
  await expect(invitation).toBeHidden();
  await page.goto(`${accountPaths.accounts}?q=${encodeURIComponent(invitedEmail)}`);
  const invitedRow = page.getByRole('row').filter({ hasText: invitedEmail });
  await expect(invitedRow).toContainText(statuses.invited);
  await expect(invitedRow.getByRole('cell', { name: copy.accounts.unknownLogin, exact: true })).toBeVisible();
  await axeAtBothWidths(page);

  const accountPath = `${accountPaths.accounts}?q=${encodeURIComponent(user.email)}`;
  await page.goto(accountPath);
  const row = page.getByRole('row').filter({ hasText: user.email });
  const actions = row.getByRole('button', {
    name: copy.accounts.rowActions('Lifecycle User'),
    exact: true,
  });
  const menuItem = (name: string) => page.getByRole('menuitem', { name, exact: true });
  await expect(row).toContainText(statuses.active);
  // What the locale writes between the date and the time.
  const sample = '2026-01-01T12:00:00Z';
  const joiner = format.dateTime(sample).slice(format.date(sample).length, -format.time(sample).length);
  const dateTime = new RegExp(`\\d{1,2} \\S+ \\d{4}${escapeRegExp(joiner)}\\d{2}:\\d{2}`);
  await expect(row.getByRole('cell').nth(4)).toHaveText(dateTime);
  const lastLogin = await row.getByRole('cell').nth(4).innerText();
  await actions.click();
  await menuItem(copy.accounts.deactivate).click();
  const deactivation = page.getByRole('alertdialog', {
    name: copy.accounts.deactivateDialog.title('Lifecycle User'),
    exact: true,
  });
  await expect(deactivation.getByRole('button', { name: coreTexts.cancel, exact: true })).toBeFocused();
  await expect(deactivation).toContainText(copy.accounts.deactivateDialog.description);
  await axeAtBothWidths(page);
  await deactivation.getByRole('button', { name: copy.accounts.deactivate, exact: true }).click();
  await expect(deactivation).toBeHidden();
  const deactivated = page.getByRole('status').filter({ hasText: copy.accounts.deactivated('Lifecycle User') });
  await expect(deactivated).toHaveText(copy.accounts.deactivated('Lifecycle User'));
  await expect(row).toContainText(statuses.deactivated);
  await expect(row.getByRole('cell').nth(4)).toHaveText(lastLogin);
  expect((await userPage.request.get('/api/me')).status()).toBe(401);
  await attemptLogin(userPage, user);
  await expect(userPage.getByRole('alert')).toHaveText(errorTexts.INVALID_CREDENTIALS);

  await actions.click();
  await menuItem(copy.accounts.block).click();
  const blocking = page.getByRole('alertdialog', {
    name: copy.accounts.blockDialog.title('Lifecycle User'),
    exact: true,
  });
  await blocking.getByRole('button', { name: copy.accounts.block, exact: true }).click();
  await expect(blocking).toBeHidden();
  await expect(row).toContainText(BOTH_OFF);
  await filterStatus(page, 'blocked');
  await expect(row).toContainText(BOTH_OFF);
  await filterStatus(page, 'deactivated');
  await expect(row).toContainText(BOTH_OFF);

  await page.goto(accountPath);
  await actions.click();
  await menuItem(copy.accounts.activate).click();
  const activated = page.getByRole('status').filter({ hasText: copy.accounts.activated('Lifecycle User') });
  await expect(activated).toHaveText(copy.accounts.activated('Lifecycle User'));
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(row).toContainText(statuses.blocked);
  await expect(row).not.toContainText(statuses.deactivated);
  await attemptLogin(userPage, user);
  await expect(userPage.getByRole('alert')).toHaveText(errorTexts.INVALID_CREDENTIALS);

  await actions.click();
  await menuItem(copy.accounts.unblock).click();
  const unblocked = page.getByRole('status').filter({ hasText: copy.accounts.unblocked('Lifecycle User') });
  await expect(unblocked).toHaveText(copy.accounts.unblocked('Lifecycle User'));
  await expect(row).toContainText(statuses.active);
  await userContext.addCookies(oldCookies);
  expect((await userPage.request.get('/api/me')).status()).toBe(401);
  const recoveredContext = await browser.newContext({ extraHTTPHeaders: clientIpHeaders() });
  const recoveredPage = await recoveredContext.newPage();
  const recoveredCsp = collectCspViolations(recoveredPage);
  await attemptLogin(recoveredPage, user);
  await expectPath(recoveredPage, accountPaths.home);
  expect((await recoveredPage.request.get('/api/me')).status()).toBe(200);
  await page.reload();
  await expect(row.getByRole('cell').nth(4)).not.toHaveText(copy.accounts.unknownLogin);
  expect([...csp, ...userCsp, ...recoveredCsp]).toStrictEqual([]);
  await Promise.all([userContext.close(), recoveredContext.close()]);
});
