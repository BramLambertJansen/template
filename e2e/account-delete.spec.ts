import { expect, test } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/own-account.ts';
import { coreTexts } from './support/language.ts';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';

// Deleting an account in the UI (spec privacy, part C, privacy/AC-18) against the real stack: CSP on, axe at 375 and
// 1280 px with the menu and dialog open. The texts are in the spec verbatim ("Reuse and UX"). The API side is in
// test/api/account-delete.int.test.ts.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('privacy/AC-18: Delete with confirmation; the row disappears, the status line names the name and has the focus, axe finds nothing', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin', { totp: true });
  const target = await createAccount('user', { name: 'Vera Delete' });
  await signIn(page, admin);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(accountPaths.accounts);
  await page.getByLabel(copy.accounts.search, { exact: true }).fill(target.email);
  const row = page.getByRole('row').filter({ hasText: target.email });
  await expect(row).toHaveCount(1);

  await row.getByRole('button', { name: copy.accounts.rowActions('Vera Delete'), exact: true }).click();
  const items = page.getByRole('menuitem');
  await expect(items.last()).toHaveText(copy.accounts.delete);
  await axeAtBothWidths(page);
  await page.getByRole('menuitem', { name: copy.accounts.delete, exact: true }).click();

  const dialog = page.getByRole('alertdialog', {
    name: copy.accounts.deleteDialog.title('Vera Delete'),
    exact: true,
  });
  await expect(dialog).toContainText(copy.accounts.deleteDialog.description);
  await expect(dialog.getByRole('button', { name: coreTexts.cancel, exact: true })).toBeFocused();
  await axeAtBothWidths(page);
  await dialog.getByRole('button', { name: copy.accounts.deleteDialog.confirm, exact: true }).click();

  const status = page.getByRole('status').filter({ hasText: copy.accounts.deleted('Vera Delete') });
  await expect(status).toHaveText(copy.accounts.deleted('Vera Delete'));
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);
  await expect(status).toBeFocused();
  await axeAtBothWidths(page);
  expect(csp).toStrictEqual([]);
});

test('privacy/AC-18: canceling deletes nothing; the focus returns to the Actions button of the row', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  const target = await createAccount('user', { name: 'Anton Cancel' });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  await page.getByLabel(copy.accounts.search, { exact: true }).fill(target.email);
  const row = page.getByRole('row').filter({ hasText: target.email });
  const menuButton = row.getByRole('button', { name: copy.accounts.rowActions('Anton Cancel'), exact: true });
  await menuButton.click();
  await page.getByRole('menuitem', { name: copy.accounts.delete, exact: true }).click();
  await page
    .getByRole('alertdialog', { name: copy.accounts.deleteDialog.title('Anton Cancel'), exact: true })
    .getByRole('button', { name: coreTexts.cancel, exact: true })
    .click();

  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(row).toHaveCount(1);
  await expect(menuButton).toBeFocused();
});

test('tabs-and-row-actions/AC-35: with the keyboard only, Delete and then Cancel leave the focus on the menu button', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  const target = await createAccount('user', { name: 'Kees Keyboard' });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  await page.getByLabel(copy.accounts.search, { exact: true }).fill(target.email);
  const row = page.getByRole('row').filter({ hasText: target.email });
  // The search starts after a pause, and the row stands in the unfiltered list too: wait until the head row and this
  // one are all there is, so no later answer can replace the table under the open menu.
  await expect(page.getByRole('row')).toHaveCount(2);
  await expect(row).toHaveCount(1);
  const menuButton = row.getByRole('button', { name: copy.accounts.rowActions('Kees Keyboard'), exact: true });
  // Busy while the search runs.
  await expect(menuButton).not.toHaveAttribute('aria-disabled', 'true');

  await menuButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  // Delete is the last one; the arrow stops there.
  const actions = await page.getByRole('menuitem').count();
  for (let step = 1; step < actions; step += 1) await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: copy.accounts.delete, exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('alertdialog', {
    name: copy.accounts.deleteDialog.title('Kees Keyboard'),
    exact: true,
  });
  await expect(dialog.getByRole('button', { name: coreTexts.cancel, exact: true })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(1);
  await expect(menuButton).toBeFocused();
});

test('privacy/AC-18: for the own account Delete is not in the menu', async ({ page }) => {
  const admin = await createAccount('admin', { totp: true, name: 'Eva Own' });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  await page.getByLabel(copy.accounts.search, { exact: true }).fill(admin.email);
  const row = page.getByRole('row').filter({ hasText: admin.email });
  await expect(row).toHaveCount(1);

  // The own active row has no actions at all (accounts/AC-14), so no menu that could offer Verwijderen.
  await expect(row).toContainText(copy.accounts.statuses.active);
  await expect(row.getByRole('button')).toHaveCount(0);
});
