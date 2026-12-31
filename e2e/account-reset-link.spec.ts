import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, invitationLink, type TestAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { expectPath, signIn } from './support/own-account.ts';
import { coreTexts } from './support/language.ts';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';

// Sending a reset link in the UI (spec accountbeheer-uitbreiding, accounts/AC-16): menu, ConfirmDialog, the mail from
// Mailpit, /uitnodiging?soort=reset and signing in with the new password, against the real stack with CSP on and axe at
// 375 and 1280 px. The API side is in test/api/account-reset-link.int.test.ts.
const NEW_PASSWORD = 'nw-e2e-'.repeat(2);
const { resetLinkDialog } = copy.accounts;

async function axeAtBothWidths(page: Page): Promise<void> {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

// The row of this account on the list, filtered on its address.
async function rowOf(page: Page, account: TestAccount) {
  await page.goto(accountPaths.accounts);
  await page.getByLabel(copy.accounts.search, { exact: true }).fill(account.email);
  return page.getByRole('row').filter({ hasText: account.email });
}

const actionsOf = (row: ReturnType<Page['getByRole']>, name: string) =>
  row.getByRole('button', { name: copy.accounts.rowActions(name), exact: true });
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });
const resetDialog = (page: Page) => page.getByRole('alertdialog', { name: resetLinkDialog.title, exact: true });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('accounts/AC-16 and outbox/AC-44: sending a reset link, notice "is ready to be sent", setting a new password through the mail and signing in with the new password', async ({
  browser,
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin', { totp: true });
  const user = await createAccount('user', { name: 'Rita Reset' });
  await signIn(page, admin);
  await page.setViewportSize({ width: 1280, height: 900 });
  const row = await rowOf(page, user);
  await expect(row).toContainText(copy.accounts.statuses.active);

  await actionsOf(row, 'Rita Reset').click();
  // Spec privacy, part C: `Verwijderen` is the last action on every account except one's own.
  await expect(page.getByRole('menuitem')).toHaveText([
    copy.accounts.resetLink,
    copy.accounts.block,
    copy.accounts.deactivate,
    copy.accounts.delete,
  ]);
  await axeAtBothWidths(page);
  await menuItem(page, copy.accounts.resetLink).click();

  const dialog = resetDialog(page);
  await expect(dialog).toContainText(resetLinkDialog.description('Rita Reset'));
  await expect(dialog.getByRole('button', { name: coreTexts.cancel, exact: true })).toBeFocused();
  await expect(dialog.getByRole('button', { name: resetLinkDialog.confirm, exact: true })).toBeVisible();
  await axeAtBothWidths(page);
  await dialog.getByRole('button', { name: resetLinkDialog.confirm, exact: true }).click();

  const sent = page.getByRole('status').filter({ hasText: copy.accounts.resetLinkSent(user.email) });
  await expect(sent).toHaveText(copy.accounts.resetLinkSent(user.email));
  await expect(dialog).toBeHidden();
  await expect(actionsOf(row, 'Rita Reset')).toBeFocused();

  // The mail comes from the outbox worker (interval 5 s): invitationLink waits in Mailpit until it is there.
  const link = await invitationLink(user.email);
  expect(link).toContain('soort=reset');
  const target = await (await browser.newContext({ extraHTTPHeaders: clientIpHeaders() })).newPage();
  await target.goto(link);
  await expect(target.getByRole('heading', { level: 1, name: copy.invitation.resetTitle, exact: true })).toBeVisible();
  await axeAtBothWidths(target);
  await target.getByLabel(copy.invitation.passwordLabel, { exact: true }).fill(NEW_PASSWORD);
  await target.getByLabel(copy.invitation.repeat, { exact: true }).fill(NEW_PASSWORD);
  await target.getByRole('button', { name: copy.invitation.submit, exact: true }).click();

  await expect(target).toHaveURL(new RegExp(`${accountPaths.login}\\?gewijzigd=true`));
  await expect(target.getByRole('status')).toHaveText(copy.login.passwordChanged);
  await axeAtBothWidths(target);
  await target.getByLabel(copy.login.email, { exact: true }).fill(user.email);
  await target.getByLabel(copy.login.passwordLabel, { exact: true }).fill(NEW_PASSWORD);
  await target.getByRole('button', { name: copy.login.submit, exact: true }).click();
  // A regular user lands on the start of the app (as after an invitation in e2e/accounts.spec.ts).
  await expectPath(target, accountPaths.home);
  expect(csp).toStrictEqual([]);
});

test('accounts/AC-16: the own row has no "Send reset link"', async ({ page }) => {
  const admin = await createAccount('admin', { totp: true, name: 'Eva Own' });
  await signIn(page, admin);
  const row = await rowOf(page, admin);
  await expect(row).toHaveCount(1);

  await expect(actionsOf(row, 'Eva Own')).toHaveCount(0);
});

test('accounts/AC-16: canceling in the dialog sends nothing; the focus returns to the menu button of the row', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  const user = await createAccount('user', { name: 'Anke Cancel' });
  await signIn(page, admin);
  const row = await rowOf(page, user);
  const menuButton = actionsOf(row, 'Anke Cancel');
  await menuButton.click();
  await menuItem(page, copy.accounts.resetLink).click();
  await resetDialog(page).getByRole('button', { name: coreTexts.cancel, exact: true }).click();

  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: copy.accounts.resetLinkSent(user.email) })).toHaveCount(0);
  await expect(menuButton).toBeFocused();
});

test('accounts/AC-16: a deactivated account: the dialog shows its own text and stays open', async ({ page }) => {
  const admin = await createAccount('admin', { totp: true });
  const user = await createAccount('user', { name: 'Dirk Closed' });
  await signIn(page, admin);
  const row = await rowOf(page, user);
  await actionsOf(row, 'Dirk Closed').click();
  await menuItem(page, copy.accounts.resetLink).click();
  const dialog = resetDialog(page);

  // Meanwhile the same admin deactivates the account in a second session; the dialog above is still open.
  const other = await (await page.context().browser()?.newContext({ extraHTTPHeaders: clientIpHeaders() }))?.newPage();
  if (other === undefined) throw new Error('no second page');
  await signIn(other, admin);
  await actionsOf(await rowOf(other, user), 'Dirk Closed').click();
  await menuItem(other, copy.accounts.deactivate).click();
  await other.getByRole('alertdialog').getByRole('button', { name: copy.accounts.deactivate, exact: true }).click();
  await expect(other.getByRole('status').filter({ hasText: copy.accounts.deactivated('Dirk Closed') })).toBeVisible();

  await dialog.getByRole('button', { name: resetLinkDialog.confirm, exact: true }).click();

  await expect(dialog.getByRole('alert')).toHaveText(resetLinkDialog.deactivated);
  await axeAtBothWidths(page);
});
