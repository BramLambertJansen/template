import { expect, test, type Page } from '@playwright/test';
import { format } from '../src/core/web/lib/format.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';

// Customers (spec customers, AC-13): /klanten on the real stack, CSP on; axe at 375 and 1280 px; a user creates, edits
// and deletes a customer end to end. A user per test.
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
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const rowOf = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });

interface Fields {
  readonly name: string;
  readonly email?: string;
  readonly note?: string;
}

// Fills the open dialog (empty value = clear the field) and saves; waits for the toast and the dialog to close.
async function saveDialog(
  page: Page,
  step: { readonly title: string; readonly toast: string },
  fields: Fields,
): Promise<void> {
  const form = dialog(page, step.title);
  await form.getByLabel('Naam').fill(fields.name);
  if (fields.email !== undefined) await form.getByLabel('E-mailadres').fill(fields.email);
  if (fields.note !== undefined) await form.getByLabel('Notitie').fill(fields.note);
  await form.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(toast(page, step.toast)).toBeVisible();
  await expect(form).toBeHidden();
}

async function addViaUi(page: Page, fields: Fields): Promise<void> {
  await addButton(page).click();
  await saveDialog(page, { title: 'Klant toevoegen', toast: 'Klant toegevoegd.' }, fields);
}

test('customers/AC-13: /klanten has no axe violations at 375 and 1280 px: empty, with the dialog open, with a customer and with the confirmation open', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openCustomers(page);
  await expect(page.getByText('Je hebt nog geen klanten.')).toBeVisible();
  await axeAtBothWidths(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await addButton(page).click();
  await expect(dialog(page, 'Klant toevoegen')).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await page.keyboard.press('Escape');
  await expect(dialog(page, 'Klant toevoegen')).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 900 });
  await addViaUi(page, { name: 'Acme BV', email: 'info@acme.example', note: 'Pays within 30 days' });
  await axeAtBothWidths(page);

  await rowOf(page, 'Acme BV').getByRole('button', { name: 'Verwijderen' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Klant verwijderen?' })).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  expect(csp).toStrictEqual([]);
});

test('customers/AC-13: a user creates a customer and sees it with name, email and date; it is still there after a reload', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openCustomers(page);
  await expect(page.getByText('Je hebt nog geen klanten.')).toBeVisible();

  await addViaUi(page, { name: 'Acme BV', email: 'info@acme.example', note: 'Pays within 30 days' });

  const row = rowOf(page, 'Acme BV');
  await expect(row).toBeVisible();
  await expect(row).toContainText('info@acme.example');
  await expect(row).toContainText(format.date(new Date().toISOString()));
  await expect(page.getByRole('columnheader').allTextContents()).resolves.toEqual(
    expect.arrayContaining(['Naam', 'E-mailadres', 'Aangemaakt op', 'Acties']),
  );
  await expect(page.getByText('Je hebt nog geen klanten.')).toHaveCount(0);
  await page.reload();
  await expect(rowOf(page, 'Acme BV')).toBeVisible();
  expect(csp).toStrictEqual([]);
});

test('customers/AC-13: a user edits a customer: the dialog is prefilled, the new values show in the list with the toast "Klant opgeslagen."', async ({
  page,
}) => {
  await openCustomers(page);
  await addViaUi(page, { name: 'Acme BV', email: 'info@acme.example', note: 'Pays within 30 days' });

  await rowOf(page, 'Acme BV').getByRole('button', { name: 'Bewerken' }).click();
  const form = dialog(page, 'Klant bewerken');
  await expect(form.getByLabel('Naam')).toHaveValue('Acme BV');
  await expect(form.getByLabel('E-mailadres')).toHaveValue('info@acme.example');
  await expect(form.getByLabel('Notitie')).toHaveValue('Pays within 30 days');
  await expect(form.getByLabel('Naam')).toBeFocused();
  await saveDialog(
    page,
    { title: 'Klant bewerken', toast: 'Klant opgeslagen.' },
    { name: 'Acme Holding', email: '', note: '' },
  );

  await expect(rowOf(page, 'Acme Holding')).toBeVisible();
  await expect(rowOf(page, 'Acme Holding')).not.toContainText('info@acme.example');
  await expect(page.getByRole('row').filter({ hasText: 'Acme BV' })).toHaveCount(0);
  await page.reload();
  await expect(rowOf(page, 'Acme Holding')).toBeVisible();
});

test('customers/AC-13: a user deletes a customer after the confirmation: gone from the list, toast "Klant verwijderd.", empty state back', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openCustomers(page);
  await addViaUi(page, { name: 'Weg BV' });

  await rowOf(page, 'Weg BV').getByRole('button', { name: 'Verwijderen' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Klant verwijderen?' });
  await expect(confirm).toContainText('"Weg BV" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt.');
  await confirm.getByRole('button', { name: 'Verwijderen' }).click();

  await expect(toast(page, 'Klant verwijderd.')).toBeVisible();
  await expect(rowOf(page, 'Weg BV')).toHaveCount(0);
  await expect(page.getByText('Je hebt nog geen klanten.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Je hebt nog geen klanten.')).toBeVisible();
  expect(csp).toStrictEqual([]);
});

test('customers/AC-13: cancelling the confirmation keeps the customer', async ({ page }) => {
  await openCustomers(page);
  await addViaUi(page, { name: 'Blijft BV' });

  await rowOf(page, 'Blijft BV').getByRole('button', { name: 'Verwijderen' }).click();
  await page
    .getByRole('alertdialog', { name: 'Klant verwijderen?' })
    .getByRole('button', { name: 'Annuleren' })
    .click();

  await expect(page.getByRole('alertdialog', { name: 'Klant verwijderen?' })).toBeHidden();
  await expect(rowOf(page, 'Blijft BV')).toBeVisible();
});

test('customers/AC-13: invalid input shows the message of the spec in the dialog and sends no request', async ({
  page,
}) => {
  await openCustomers(page);
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/customers')) posts.push(request.url());
  });
  await addButton(page).click();
  const form = dialog(page, 'Klant toevoegen');

  await form.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(form.getByText('Vul een naam in.')).toBeVisible();
  await form.getByLabel('Naam').fill('Geldig');
  await form.getByLabel('E-mailadres').fill('geen-adres');
  await form.getByRole('button', { name: 'Opslaan', exact: true }).click();

  await expect(form.getByText('Vul een geldig e-mailadres in.')).toBeVisible();
  expect(posts).toStrictEqual([]);
  await scanAxe(page);
});

test('customers/AC-13: creating works with the keyboard only (Enter, Tab, Enter) and the focus returns to the add button', async ({
  page,
}) => {
  await openCustomers(page);
  await addButton(page).focus();
  await page.keyboard.press('Enter');

  const form = dialog(page, 'Klant toevoegen');
  await expect(form.getByLabel('Naam')).toBeFocused();
  await page.keyboard.type('Toetsenbord BV');
  const submit = form.getByRole('button', { name: 'Opslaan', exact: true });
  for (let stap = 0; stap < 6; stap += 1) {
    if ((await submit.and(page.locator(':focus')).count()) === 1) break;
    await page.keyboard.press('Tab');
  }
  await expect(submit).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(toast(page, 'Klant toegevoegd.')).toBeVisible();
  await expect(rowOf(page, 'Toetsenbord BV')).toBeVisible();
  await expect(addButton(page)).toBeFocused();
});
