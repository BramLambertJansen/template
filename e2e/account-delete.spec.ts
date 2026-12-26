import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, freshTotpFor, PASSWORD, type TestAccount } from './support/accounts.ts';
import { collectCspViolations } from './support/axe.ts';
import { axeAtBothWidths } from './support/eigen-account.ts';
import { accountPaths } from '../src/shared/account.ts';

// Deleting an account in the UI (spec privacy, part C, privacy/AC-18) against the real stack: CSP on, axe at 375 and
// 1280 px with the menu and dialog open. The texts are in the spec verbatim ("Reuse and UX"). The API side is in
// test/api/account-delete.int.test.ts.

async function signInAsAdmin(page: Page, admin: TestAccount): Promise<void> {
  await page.goto(accountPaths.login);
  await page.getByLabel('E-mailadres').fill(admin.email);
  await page.getByLabel('Wachtwoord').fill(PASSWORD);
  await page.getByRole('button', { name: 'Inloggen' }).click();
  await page.getByLabel('Code', { exact: true }).fill(freshTotpFor(admin.totpSecret ?? ''));
  await page.getByRole('button', { name: 'Bevestigen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('privacy/AC-18: Verwijderen met bevestiging; de rij verdwijnt, de statusregel noemt de naam en heeft de focus, axe vindt niets', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin', { totp: true });
  const target = await createAccount('user', { name: 'Vera Verwijder' });
  await signInAsAdmin(page, admin);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(accountPaths.accounts);
  await page.getByLabel('Zoeken').fill(target.email);
  const row = page.getByRole('row').filter({ hasText: target.email });
  await expect(row).toHaveCount(1);

  await row.getByRole('button', { name: 'Acties voor Vera Verwijder' }).click();
  const items = page.getByRole('menuitem');
  await expect(items.last()).toHaveText('Verwijderen');
  await axeAtBothWidths(page);
  await page.getByRole('menuitem', { name: 'Verwijderen', exact: true }).click();

  const dialog = page.getByRole('alertdialog', { name: 'Account van Vera Verwijder verwijderen?' });
  await expect(dialog).toContainText(
    'Alle gegevens van dit account worden definitief verwijderd. Dit kan niet ongedaan worden gemaakt. Auditregels blijven tot hun bewaartermijn verloopt.',
  );
  await expect(dialog.getByRole('button', { name: 'Annuleren' })).toBeFocused();
  await axeAtBothWidths(page);
  await dialog.getByRole('button', { name: 'Definitief verwijderen', exact: true }).click();

  const status = page.getByRole('status').filter({ hasText: 'Vera Verwijder is verwijderd.' });
  await expect(status).toHaveText('Vera Verwijder is verwijderd.');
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
  await signInAsAdmin(page, admin);
  await page.goto(accountPaths.accounts);
  await page.getByLabel('Zoeken').fill(target.email);
  const row = page.getByRole('row').filter({ hasText: target.email });
  const menuButton = row.getByRole('button', { name: 'Acties voor Anton Annuleer' });
  await menuButton.click();
  await page.getByRole('menuitem', { name: 'Verwijderen', exact: true }).click();
  await page
    .getByRole('alertdialog', { name: 'Account van Anton Annuleer verwijderen?' })
    .getByRole('button', { name: 'Annuleren' })
    .click();

  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(row).toHaveCount(1);
  await expect(menuButton).toBeFocused();
});

test('privacy/AC-18: bij het eigen account staat Verwijderen niet in het menu', async ({ page }) => {
  const admin = await createAccount('admin', { totp: true, name: 'Eva Eigen' });
  await signInAsAdmin(page, admin);
  await page.goto(accountPaths.accounts);
  await page.getByLabel('Zoeken').fill(admin.email);
  const row = page.getByRole('row').filter({ hasText: admin.email });
  await expect(row).toHaveCount(1);

  const trigger = row.getByRole('button', { name: /^Acties voor / });
  if ((await trigger.count()) > 0) {
    await trigger.click();
    await expect(page.getByRole('menuitem', { name: 'Verwijderen', exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole('menuitem', { name: 'Verwijderen', exact: true })).toHaveCount(0);
});
