import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';

// Customers (spec customers, AC-19): /klanten on the real stack, CSP on; create, edit and delete after confirmation, each
// step with its toast and the list following; axe at 375 and 1280 px with the list filled and with a dialog open. A user
// per test.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

// To /klanten via the menu (at desktop width the main menu is in view).
async function openCustomers(page: Page): Promise<void> {
  await signIn(page, await createAccount('user'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Klanten' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Klanten' })).toBeVisible();
}

const addButton = (page: Page) => page.getByRole('button', { name: 'Klant toevoegen', exact: true });
const createDialog = (page: Page) => page.getByRole('dialog', { name: 'Klant toevoegen' });
const editDialog = (page: Page) => page.getByRole('dialog', { name: 'Klant bewerken' });
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text }).first();
const rowOf = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });

interface NewCustomer {
  readonly name: string;
  readonly email?: string;
  readonly note?: string;
}

// Creates a customer through the screen with the mouse: dialog, fill in, confirm; waits for the toast and the dialog to close.
async function createViaUi(page: Page, customer: NewCustomer): Promise<void> {
  await addButton(page).click();
  const dialog = createDialog(page);
  await dialog.getByLabel('Naam').fill(customer.name);
  if (customer.email !== undefined) await dialog.getByLabel('E-mailadres').fill(customer.email);
  if (customer.note !== undefined) await dialog.getByLabel('Notitie').fill(customer.note);
  await dialog.getByRole('button', { name: 'Toevoegen', exact: true }).click();
  await expect(toast(page, 'Klant toegevoegd.')).toBeVisible();
  await expect(dialog).toBeHidden();
}

test('customers/AC-19: een user voegt een klant toe, wijzigt hem en verwijdert hem na bevestiging, elke stap met zijn toast en de lijst volgt', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openCustomers(page);
  await expect(page.getByText('Je hebt nog geen klanten.')).toBeVisible();

  // Create: the row is there with name and email; a customer without email shows "—".
  await createViaUi(page, { name: 'Jansen BV', email: 'info@jansen.test', note: 'Belt op maandag' });
  await createViaUi(page, { name: 'De Vries' });
  await expect(rowOf(page, 'Jansen BV')).toContainText('info@jansen.test');
  await expect(rowOf(page, 'De Vries')).toContainText('—');
  await expect(page.getByText('Je hebt nog geen klanten.')).toHaveCount(0);
  await expect(page.getByRole('columnheader').allTextContents()).resolves.toEqual(
    expect.arrayContaining(['Naam', 'E-mailadres', 'Toegevoegd op']),
  );

  // After a reload it is still there: really stored, not only shown locally.
  await page.reload();
  await expect(rowOf(page, 'Jansen BV')).toBeVisible();

  // Edit: the dialog shows the current values; change the name and clear the email.
  await rowOf(page, 'Jansen BV').getByRole('button', { name: 'Bewerken' }).click();
  const dialog = editDialog(page);
  await expect(dialog.getByLabel('Naam')).toHaveValue('Jansen BV');
  await expect(dialog.getByLabel('E-mailadres')).toHaveValue('info@jansen.test');
  await expect(dialog.getByLabel('Notitie')).toHaveValue('Belt op maandag');
  await dialog.getByLabel('Naam').fill('Jansen Holding');
  await dialog.getByLabel('E-mailadres').fill('');
  await dialog.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(toast(page, 'Klant opgeslagen.')).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(rowOf(page, 'Jansen Holding')).toBeVisible();
  await expect(rowOf(page, 'Jansen Holding')).not.toContainText('info@jansen.test');
  await expect(rowOf(page, 'Jansen BV')).toHaveCount(0);

  // Delete after confirmation: "Annuleren" leaves the customer, "Verwijderen" removes it.
  await rowOf(page, 'Jansen Holding').getByRole('button', { name: 'Verwijderen' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Klant verwijderen?' });
  await expect(confirm).toContainText(
    '"Jansen Holding" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt.',
  );
  await confirm.getByRole('button', { name: 'Annuleren' }).click();
  await expect(confirm).toBeHidden();
  await expect(rowOf(page, 'Jansen Holding')).toBeVisible();

  await rowOf(page, 'Jansen Holding').getByRole('button', { name: 'Verwijderen' }).click();
  await confirm.getByRole('button', { name: 'Verwijderen' }).click();
  await expect(toast(page, 'Klant verwijderd.')).toBeVisible();
  await expect(rowOf(page, 'Jansen Holding')).toHaveCount(0);
  await expect(rowOf(page, 'De Vries')).toBeVisible();

  // The last customer: after deleting it the empty state is there.
  await rowOf(page, 'De Vries').getByRole('button', { name: 'Verwijderen' }).click();
  await confirm.getByRole('button', { name: 'Verwijderen' }).click();
  await expect(page.getByText('Je hebt nog geen klanten.')).toBeVisible();
  expect(csp).toStrictEqual([]);
});

test('customers/AC-19: /klanten heeft op 375 en 1280 px geen axe-overtredingen, leeg, met de lijst gevuld en met elke dialoog open', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openCustomers(page);
  await axeAtBothWidths(page);

  // The create dialog open.
  await page.setViewportSize({ width: 1280, height: 900 });
  await addButton(page).click();
  await expect(createDialog(page)).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await page.keyboard.press('Escape');
  await expect(createDialog(page)).toBeHidden();

  // The list filled.
  await page.setViewportSize({ width: 1280, height: 900 });
  await createViaUi(page, { name: 'Jansen BV', email: 'info@jansen.test', note: 'Belt op maandag' });
  await createViaUi(page, { name: 'De Vries' });
  await axeAtBothWidths(page);

  // The edit dialog open, also with a validation message in it.
  await page.setViewportSize({ width: 1280, height: 900 });
  await rowOf(page, 'Jansen BV').getByRole('button', { name: 'Bewerken' }).click();
  await expect(editDialog(page)).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await editDialog(page).getByLabel('Naam').fill('');
  await editDialog(page).getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(editDialog(page).getByText('Vul een naam in.')).toBeVisible();
  await scanAxe(page);
  await page.keyboard.press('Escape');
  await expect(editDialog(page)).toBeHidden();

  // The delete confirmation open.
  await page.setViewportSize({ width: 1280, height: 900 });
  await rowOf(page, 'De Vries').getByRole('button', { name: 'Verwijderen' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Klant verwijderen?' })).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await page.keyboard.press('Escape');
  expect(csp).toStrictEqual([]);
});

test('customers/AC-19: toevoegen werkt met alleen het toetsenbord en de focus keert terug naar de knop "Klant toevoegen"', async ({
  page,
}) => {
  await openCustomers(page);
  await addButton(page).focus();
  await page.keyboard.press('Enter');

  await expect(createDialog(page).getByLabel('Naam')).toBeFocused();
  await page.keyboard.type('Toetsenbord BV');
  await page.keyboard.press('Escape');

  await expect(createDialog(page)).toBeHidden();
  await expect(addButton(page)).toBeFocused();
  await expect(rowOf(page, 'Toetsenbord BV')).toHaveCount(0);
});
