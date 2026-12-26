import { expect, test } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';
import { uiTexts } from '../src/core/web/copy/ui.ts';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';

// Deleting an account in the UI (spec privacy, part C, privacy/AC-18) against the real stack: CSP on, axe at 375 and
// 1280 px with the menu and dialog open. The texts are in the spec verbatim ("Reuse and UX"). The API side is in
// test/api/account-delete.int.test.ts.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('privacy/AC-18: Verwijderen met bevestiging; de rij verdwijnt, de statusregel noemt de naam en heeft de focus, axe vindt niets', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin', { totp: true });
  const target = await createAccount('user', { name: 'Vera Verwijder' });
  await signIn(page, admin);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(accountPaths.accounts);
  await page.getByLabel(copy.accounts.search, { exact: true }).fill(target.email);
  const row = page.getByRole('row').filter({ hasText: target.email });
  await expect(row).toHaveCount(1);

  await row.getByRole('button', { name: copy.accounts.rowActions('Vera Verwijder'), exact: true }).click();
  const items = page.getByRole('menuitem');
  await expect(items.last()).toHaveText(copy.accounts.delete);
  await axeAtBothWidths(page);
  await page.getByRole('menuitem', { name: copy.accounts.delete, exact: true }).click();

  const dialog = page.getByRole('alertdialog', {
    name: copy.accounts.deleteDialog.title('Vera Verwijder'),
    exact: true,
  });
  await expect(dialog).toContainText(copy.accounts.deleteDialog.description);
  await expect(dialog.getByRole('button', { name: uiTexts.cancel, exact: true })).toBeFocused();
  await axeAtBothWidths(page);
  await dialog.getByRole('button', { name: copy.accounts.deleteDialog.confirm, exact: true }).click();

  const status = page.getByRole('status').filter({ hasText: copy.accounts.deleted('Vera Verwijder') });
  await expect(status).toHaveText(copy.accounts.deleted('Vera Verwijder'));
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);
  await expect(status).toBeFocused();
  await axeAtBothWidths(page);
  expect(csp).toStrictEqual([]);
});

test('privacy/AC-18: annuleren verwijdert niets; de focus keert terug op de knop Acties van de rij', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  const target = await createAccount('user', { name: 'Anton Annuleer' });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  await page.getByLabel(copy.accounts.search, { exact: true }).fill(target.email);
  const row = page.getByRole('row').filter({ hasText: target.email });
  const menuButton = row.getByRole('button', { name: copy.accounts.rowActions('Anton Annuleer'), exact: true });
  await menuButton.click();
  await page.getByRole('menuitem', { name: copy.accounts.delete, exact: true }).click();
  await page
    .getByRole('alertdialog', { name: copy.accounts.deleteDialog.title('Anton Annuleer'), exact: true })
    .getByRole('button', { name: uiTexts.cancel, exact: true })
    .click();

  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(row).toHaveCount(1);
  await expect(menuButton).toBeFocused();
});

test('privacy/AC-18: bij het eigen account staat Verwijderen niet in het menu', async ({ page }) => {
  const admin = await createAccount('admin', { totp: true, name: 'Eva Eigen' });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  await page.getByLabel(copy.accounts.search, { exact: true }).fill(admin.email);
  const row = page.getByRole('row').filter({ hasText: admin.email });
  await expect(row).toHaveCount(1);

  const trigger = row.getByRole('button', { name: copy.accounts.rowActions(admin.name), exact: true });
  if ((await trigger.count()) > 0) {
    await trigger.click();
    await expect(page.getByRole('menuitem', { name: copy.accounts.delete, exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole('menuitem', { name: copy.accounts.delete, exact: true })).toHaveCount(0);
});
