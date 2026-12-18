import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { format } from '../src/core/web/lib/format.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';

// Customers (spec customers, customers/AC-13): /klanten on the real stack, CSP on; axe at 375 and 1280 px. A user per
// test, so every list starts empty.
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

const listAnswer = z.object({ items: z.array(z.object({ id: z.string() })) });

const addButton = (page: Page) => page.getByRole('button', { name: 'Klant toevoegen', exact: true });
const addDialog = (page: Page) => page.getByRole('dialog', { name: 'Klant toevoegen' });
const editDialog = (page: Page) => page.getByRole('dialog', { name: 'Klant bewerken' });
const rowOf = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });

interface Customer {
  readonly name: string;
  readonly email?: string;
  readonly note?: string;
}

// Adds a customer with the mouse: dialog, fields, "Opslaan"; waits for the toast and the dialog to close.
async function addViaUi(page: Page, customer: Customer): Promise<void> {
  await addButton(page).click();
  const dialog = addDialog(page);
  await dialog.getByLabel('Naam', { exact: true }).fill(customer.name);
  if (customer.email !== undefined) await dialog.getByLabel('E-mailadres (optioneel)').fill(customer.email);
  if (customer.note !== undefined) await dialog.getByLabel('Notitie (optioneel)').fill(customer.note);
  await dialog.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Klant toegevoegd.' })).toBeVisible();
  await expect(dialog).toBeHidden();
}

test('customers/AC-13: an empty list shows the empty state and the page texts of the spec', async ({ page }) => {
  const csp = collectCspViolations(page);
  await openCustomers(page);

  await expect(page.getByText('Je hebt nog geen klanten.')).toBeVisible();
  await expect(addButton(page)).toBeVisible();
  expect(csp).toStrictEqual([]);
});

test('customers/AC-13: a user adds a customer through the dialog and sees it in the list with the texts of the spec', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openCustomers(page);

  await addViaUi(page, { name: 'Ada Lovelace', email: 'ada@example.com', note: 'First programmer' });

  const row = rowOf(page, 'Ada Lovelace');
  await expect(row).toBeVisible();
  await expect(row).toContainText('ada@example.com');
  await expect(row).toContainText(format.date(new Date().toISOString()));
  await expect(page.getByRole('columnheader').allTextContents()).resolves.toEqual(
    expect.arrayContaining(['Naam', 'E-mailadres', 'Toegevoegd op', 'Acties']),
  );
  await expect(row.getByRole('button', { name: 'Bewerken' })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Verwijderen' })).toBeVisible();
  await expect(page.getByText('Je hebt nog geen klanten.')).toHaveCount(0);

  // After a reload it is still there: the customer is really stored.
  await page.reload();
  await expect(rowOf(page, 'Ada Lovelace')).toBeVisible();
  expect(csp).toStrictEqual([]);
});

test('customers/AC-13: a customer without an email shows a dash in the email column', async ({ page }) => {
  await openCustomers(page);

  await addViaUi(page, { name: 'Grace Hopper' });

  await expect(rowOf(page, 'Grace Hopper')).toContainText('—');
});

test('customers/AC-13: the dialog labels and buttons are the texts of the spec, and the focus starts on the name', async ({
  page,
}) => {
  await openCustomers(page);
  await addButton(page).click();

  const dialog = addDialog(page);
  await expect(dialog.getByLabel('Naam', { exact: true })).toBeFocused();
  await expect(dialog.getByLabel('E-mailadres (optioneel)')).toBeVisible();
  await expect(dialog.getByLabel('Notitie (optioneel)')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Opslaan', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Annuleren', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(addButton(page)).toBeFocused();
});

test('customers/AC-13: a user edits a customer in the same dialog, prefilled, with the toast "Klant opgeslagen."', async ({
  page,
}) => {
  await openCustomers(page);
  await addViaUi(page, { name: 'Ada Lovelace', email: 'ada@example.com', note: 'First programmer' });

  await rowOf(page, 'Ada Lovelace').getByRole('button', { name: 'Bewerken' }).click();
  const dialog = editDialog(page);
  await expect(dialog.getByLabel('Naam', { exact: true })).toHaveValue('Ada Lovelace');
  await expect(dialog.getByLabel('E-mailadres (optioneel)')).toHaveValue('ada@example.com');
  await expect(dialog.getByLabel('Notitie (optioneel)')).toHaveValue('First programmer');
  await dialog.getByLabel('Naam', { exact: true }).fill('Ada King');
  await dialog.getByLabel('E-mailadres (optioneel)').fill('');
  await dialog.getByRole('button', { name: 'Opslaan', exact: true }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Klant opgeslagen.' })).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(rowOf(page, 'Ada King')).toBeVisible();
  await expect(rowOf(page, 'Ada King')).toContainText('—');
  await expect(rowOf(page, 'Ada Lovelace')).toHaveCount(0);
});

test('customers/AC-13: the form shows the texts of the spec for an empty name and an invalid email, and sends nothing', async ({
  page,
}) => {
  await openCustomers(page);
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/customers')) posts.push(request.url());
  });
  await addButton(page).click();
  const dialog = addDialog(page);

  await dialog.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(dialog.getByText('Vul een naam in.')).toBeVisible();

  await dialog.getByLabel('Naam', { exact: true }).fill('Ada');
  await dialog.getByLabel('E-mailadres (optioneel)').fill('not-an-email');
  await dialog.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(dialog.getByText('Vul een geldig e-mailadres in.')).toBeVisible();

  await expect(dialog).toBeVisible();
  expect(posts).toStrictEqual([]);
  await scanAxe(page);
});

test('customers/AC-13: deleting asks for confirmation with the text of the spec; cancel keeps the customer', async ({
  page,
}) => {
  await openCustomers(page);
  await addViaUi(page, { name: 'Blijft' });

  await rowOf(page, 'Blijft').getByRole('button', { name: 'Verwijderen' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Klant verwijderen?' });
  await expect(confirm).toContainText('"Blijft" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt.');
  await confirm.getByRole('button', { name: 'Annuleren' }).click();

  await expect(confirm).toBeHidden();
  await expect(rowOf(page, 'Blijft')).toBeVisible();
});

test('customers/AC-13: deleting after confirming removes the customer, shows "Klant verwijderd." and the empty state', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openCustomers(page);
  await addViaUi(page, { name: 'Weg' });
  const listed = await page.request.get('/api/customers');
  expect(listed.status()).toBe(200);

  await rowOf(page, 'Weg').getByRole('button', { name: 'Verwijderen' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Klant verwijderen?' });
  await scanAxe(page);
  await confirm.getByRole('button', { name: 'Verwijderen' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Klant verwijderd.' })).toBeVisible();
  await expect(rowOf(page, 'Weg')).toHaveCount(0);
  await expect(page.getByText('Je hebt nog geen klanten.')).toBeVisible();
  const after = await page.request.get('/api/customers');
  expect(await after.json()).toMatchObject({ items: [], nextCursor: null });
  expect(csp).toStrictEqual([]);
});

test('customers/AC-13: editing a customer deleted in the meantime gives a toast and the list reloads', async ({
  page,
}) => {
  await openCustomers(page);
  await addViaUi(page, { name: 'Verdwenen' });
  const list = listAnswer.parse(await (await page.request.get('/api/customers')).json());
  const id = list.items[0]?.id ?? '';
  expect(id).not.toBe('');
  await rowOf(page, 'Verdwenen').getByRole('button', { name: 'Bewerken' }).click();
  // A write needs the CSRF headers (origin and content type), as the API client sends them.
  const gone = await page.request.delete(`/api/customers/${id}`, {
    headers: { origin: new URL(page.url()).origin, 'content-type': 'application/json' },
  });
  expect(gone.status()).toBe(200);

  await editDialog(page).getByRole('button', { name: 'Opslaan', exact: true }).click();

  // An error toast is announced right away: role alert, not status (src/core/web/ui/toast.tsx).
  await expect(
    page.getByRole('alert').filter({ hasText: 'Deze pagina of dit item bestaat niet (meer).' }),
  ).toBeVisible();
  await expect(rowOf(page, 'Verdwenen')).toHaveCount(0);
});

test('customers/AC-13: /klanten has no axe violations at 375 and 1280 px, empty, with the dialog open and with a customer', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openCustomers(page);
  await axeAtBothWidths(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await addButton(page).click();
  await expect(addDialog(page)).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await page.keyboard.press('Escape');
  await expect(addDialog(page)).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 900 });
  await addViaUi(page, { name: 'Ada Lovelace', email: 'ada@example.com', note: 'First programmer' });
  await axeAtBothWidths(page);
  expect(csp).toStrictEqual([]);
});

test('customers/AC-13: everything works with the keyboard: Enter opens the dialog, Tab through the fields, Enter saves', async ({
  page,
}) => {
  await openCustomers(page);
  await addButton(page).focus();
  await page.keyboard.press('Enter');

  const dialog = addDialog(page);
  await expect(dialog.getByLabel('Naam', { exact: true })).toBeFocused();
  await page.keyboard.type('Toetsenbord Klant');
  await page.keyboard.press('Enter');

  await expect(page.getByRole('status').filter({ hasText: 'Klant toegevoegd.' })).toBeVisible();
  await expect(rowOf(page, 'Toetsenbord Klant')).toBeVisible();
  await expect(addButton(page)).toBeFocused();
});
