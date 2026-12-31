import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, PASSWORD } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { expectPath, signIn } from './support/own-account.ts';
import { coreTexts } from './support/language.ts';
import { accountPaths } from '../src/shared/account.ts';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy } from '../src/web/copy/ui.ts';

// Blocking and unblocking an account in the UI (spec accountbeheer-uitbreiding, accounts/AC-11, accounts/AC-12,
// accounts/AC-14 and the web part of accounts/AC-23; ADR 0043) against the real stack: CSP on, axe at 375 and 1280 px.
// The other acceptance criteria are in test/api/account-blocking.int.test.ts.

async function axeAtBothWidths(page: Page): Promise<void> {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
}

// A sign-in that has to fail: it fills the form itself.
async function attemptSignIn(page: Page, account: { email: string }): Promise<void> {
  await page.goto(accountPaths.login);
  await page.getByLabel(copy.login.email, { exact: true }).fill(account.email);
  await page.getByLabel(copy.login.passwordLabel, { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: copy.login.submit, exact: true }).click();
}

const actionsButton = (page: Page | ReturnType<Page['getByRole']>, name: string) =>
  page.getByRole('button', { name: copy.accounts.rowActions(name), exact: true });
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('AC-11 and AC-12: blocking with confirmation, the user is signed out and sees the regular sign-in error; unblocking without a dialog', async ({
  browser,
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin', { totp: true });
  const user = await createAccount('user', { name: 'Bea Blockade' });
  const userPage = await (await browser.newContext({ extraHTTPHeaders: clientIpHeaders() })).newPage();
  await signIn(userPage, user);
  await expectPath(userPage, accountPaths.home);

  await signIn(page, admin);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(accountPaths.accounts);
  const row = page.getByRole('row').filter({ hasText: user.email });
  await expect(row).toContainText(copy.accounts.statuses.active);
  await actionsButton(row, 'Bea Blockade').click();
  await expect(menuItem(page, copy.accounts.unblock)).toHaveCount(0);
  await menuItem(page, copy.accounts.block).click();

  const dialog = page.getByRole('alertdialog', {
    name: copy.accounts.blockDialog.title('Bea Blockade'),
    exact: true,
  });
  await expect(dialog).toContainText(copy.accounts.blockDialog.description('Bea Blockade'));
  await expect(dialog.getByRole('button', { name: coreTexts.cancel, exact: true })).toBeFocused();
  await axeAtBothWidths(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await dialog.getByRole('button', { name: copy.accounts.block, exact: true }).click();

  const blocked = page.getByRole('status').filter({ hasText: copy.accounts.blocked('Bea Blockade') });
  await expect(blocked).toHaveText(copy.accounts.blocked('Bea Blockade'));
  await expect(dialog).toBeHidden();
  await expect(row).toContainText(copy.accounts.statuses.blocked);
  expect((await userPage.request.get('/api/me')).status()).toBe(401);
  await attemptSignIn(userPage, user);
  await expect(userPage.getByRole('alert')).toHaveText(errorTexts.INVALID_CREDENTIALS);

  await actionsButton(row, 'Bea Blockade').click();
  await expect(menuItem(page, copy.accounts.block)).toHaveCount(0);
  await axeAtBothWidths(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await menuItem(page, copy.accounts.unblock).click();
  const unblocked = page.getByRole('status').filter({ hasText: copy.accounts.unblocked('Bea Blockade') });
  await expect(unblocked).toHaveText(copy.accounts.unblocked('Bea Blockade'));
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(row).toContainText(copy.accounts.statuses.active);

  await signIn(userPage, user);
  await expectPath(userPage, accountPaths.home);
  expect(csp).toStrictEqual([]);
});

test('AC-11: canceling in the dialog does not block', async ({ page }) => {
  const admin = await createAccount('admin', { totp: true });
  const user = await createAccount('user', { name: 'Cor Cancel' });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  const row = page.getByRole('row').filter({ hasText: user.email });
  await actionsButton(row, 'Cor Cancel').click();
  await menuItem(page, copy.accounts.block).click();
  await page
    .getByRole('alertdialog', { name: copy.accounts.blockDialog.title('Cor Cancel'), exact: true })
    .getByRole('button', { name: coreTexts.cancel, exact: true })
    .click();

  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(row).toContainText(copy.accounts.statuses.active);
});

test('AC-14: the own active row has no menu button, other active rows do', async ({ page }) => {
  const admin = await createAccount('admin', { totp: true, name: 'Dirk Own' });
  const other = await createAccount('user', { name: 'Eva Other' });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  const ownRow = page.getByRole('row').filter({ hasText: admin.email });
  const otherRow = page.getByRole('row').filter({ hasText: other.email });

  await expect(ownRow).toContainText(copy.accounts.statuses.active);
  await expect(actionsButton(otherRow, 'Eva Other')).toBeVisible();
  // The own active row has no actions at all, so no menu button under any name.
  await expect(ownRow.getByRole('button')).toHaveCount(0);
  await expect(actionsButton(page, 'Dirk Own')).toHaveCount(0);
  await axeAtBothWidths(page);
});
