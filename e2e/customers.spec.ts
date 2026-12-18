import { expect, test, type Page, type Request } from '@playwright/test';
import { format } from '../src/core/web/lib/format.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';

// Customers (spec customers, AC-14 and AC-15): /customers on the real stack with CSP on; axe at 375 and 1280 px. A user per
// test. The texts are the verbatim texts of the spec ("Reuse and UX"); roles and labels: a dialog named after its title, an
// alertdialog for the confirmation, fields by their label, row buttons "Bewerken" and "Verwijderen", toasts as role status.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

// To /customers via the menu (at desktop width the main menu is in view).
async function openCustomers(page: Page): Promise<void> {
  await signIn(page, await createAccount('user'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Klanten' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Klanten' })).toBeVisible();
}

const addButton = (page: Page) => page.getByRole('button', { name: 'Klant toevoegen', exact: true });
const createDialog = (page: Page) => page.getByRole('dialog', { name: 'Klant toevoegen' });
const editDialog = (page: Page) => page.getByRole('dialog', { name: 'Klant bewerken' });
const confirmDialog = (page: Page) => page.getByRole('alertdialog', { name: 'Klant verwijderen?' });
const rowOf = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

async function addViaUi(page: Page, fields: { name: string; email?: string; note?: string }): Promise<void> {
  await addButton(page).click();
  const dialog = createDialog(page);
  await dialog.getByLabel('Naam').fill(fields.name);
  if (fields.email !== undefined) await dialog.getByLabel('E-mailadres').fill(fields.email);
  if (fields.note !== undefined) await dialog.getByLabel('Notitie').fill(fields.note);
  await dialog.getByRole('button', { name: 'Opslaan', exact: true }).click();
  // An earlier identical toast can still be on screen (visible for a few seconds): the newest one is the last.
  await expect(toast(page, 'Klant toegevoegd.').last()).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(rowOf(page, fields.name)).toBeVisible();
}

test('customers/AC-14: een user voegt een klant toe, bewerkt hem, annuleert het verwijderen en verwijdert hem daarna, met de toasts en de lege staat', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openCustomers(page);
  await expect(page.getByText('Je hebt nog geen klanten.')).toBeVisible();

  // Add.
  await addViaUi(page, { name: 'Bakkerij Jansen', email: 'jansen@bakkerij.test', note: 'Betaalt laat' });
  const row = rowOf(page, 'Bakkerij Jansen');
  await expect(row).toBeVisible();
  await expect(row).toContainText('jansen@bakkerij.test');
  await expect(row).toContainText(format.date(new Date().toISOString()));
  await expect(page.getByRole('columnheader').allTextContents()).resolves.toEqual(
    expect.arrayContaining(['Naam', 'E-mailadres', 'Toegevoegd op', 'Acties']),
  );
  await expect(page.getByText('Je hebt nog geen klanten.')).toHaveCount(0);
  // The note is only in the edit dialog, not in the table.
  await expect(row).not.toContainText('Betaalt laat');

  // After a reload it is still there: the customer is really stored.
  await page.reload();
  await expect(rowOf(page, 'Bakkerij Jansen')).toBeVisible();

  // Edit: the dialog holds the current values; the table shows the new name.
  await rowOf(page, 'Bakkerij Jansen').getByRole('button', { name: 'Bewerken' }).click();
  const edit = editDialog(page);
  await expect(edit.getByLabel('Naam')).toHaveValue('Bakkerij Jansen');
  await expect(edit.getByLabel('E-mailadres')).toHaveValue('jansen@bakkerij.test');
  await expect(edit.getByLabel('Notitie')).toHaveValue('Betaalt laat');
  await edit.getByLabel('Naam').fill('Bakkerij Pietersen');
  await edit.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(toast(page, 'Klant opgeslagen.')).toBeVisible();
  await expect(edit).toBeHidden();
  await expect(rowOf(page, 'Bakkerij Pietersen')).toBeVisible();
  await expect(rowOf(page, 'Bakkerij Jansen')).toHaveCount(0);

  // Delete and cancel: it stays.
  await rowOf(page, 'Bakkerij Pietersen').getByRole('button', { name: 'Verwijderen' }).click();
  await expect(confirmDialog(page)).toContainText(
    '"Bakkerij Pietersen" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt.',
  );
  await confirmDialog(page).getByRole('button', { name: 'Annuleren' }).click();
  await expect(confirmDialog(page)).toBeHidden();
  await expect(rowOf(page, 'Bakkerij Pietersen')).toBeVisible();

  // Delete and confirm: gone, toast and empty state.
  await rowOf(page, 'Bakkerij Pietersen').getByRole('button', { name: 'Verwijderen' }).click();
  await confirmDialog(page).getByRole('button', { name: 'Verwijderen' }).click();
  await expect(toast(page, 'Klant verwijderd.')).toBeVisible();
  await expect(rowOf(page, 'Bakkerij Pietersen')).toHaveCount(0);
  await expect(page.getByText('Je hebt nog geen klanten.')).toBeVisible();
  expect(csp).toStrictEqual([]);
});

test('customers/AC-14: een klant zonder e-mailadres toont "—" in de tabel', async ({ page }) => {
  await openCustomers(page);

  await addViaUi(page, { name: 'Zonder Mail' });

  await expect(rowOf(page, 'Zonder Mail')).toContainText('—');
});

test('customers/AC-14: het dialoogvenster zet de focus op het veld Naam en geeft hem bij sluiten terug aan de knop; alles werkt met het toetsenbord', async ({
  page,
}) => {
  await openCustomers(page);
  await addButton(page).focus();
  await page.keyboard.press('Enter');

  await expect(createDialog(page).getByLabel('Naam')).toBeFocused();
  await page.keyboard.press('Escape');

  await expect(createDialog(page)).toBeHidden();
  await expect(addButton(page)).toBeFocused();
});

test('customers/AC-15: een lege naam geeft "Vul een naam in." en een ongeldig e-mailadres "Vul een geldig e-mailadres in." zonder request', async ({
  page,
}) => {
  await openCustomers(page);
  const posts: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/customers')) posts.push(request);
  });
  await addButton(page).click();
  const dialog = createDialog(page);

  await dialog.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(dialog.getByText('Vul een naam in.')).toBeVisible();
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Naam').fill('Acme');
  await dialog.getByLabel('E-mailadres').fill('geen-adres');
  await dialog.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(dialog.getByText('Vul een geldig e-mailadres in.')).toBeVisible();
  await expect(dialog).toBeVisible();

  expect(posts).toStrictEqual([]);
  await scanAxe(page);
});

test('customers/AC-15: de hulptekst "Optioneel." staat onder E-mailadres en Notitie en de knoppen heten "Opslaan" en "Annuleren"', async ({
  page,
}) => {
  await openCustomers(page);
  await addButton(page).click();
  const dialog = createDialog(page);

  await expect(dialog.getByText('Optioneel.')).toHaveCount(2);
  await expect(dialog.getByLabel('E-mailadres')).toHaveAttribute('type', 'email');
  await expect(dialog.getByRole('button', { name: 'Opslaan', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Annuleren', exact: true })).toBeVisible();
});

test('customers/AC-15: /customers heeft op 375 en 1280 px geen axe-overtredingen, ook met de dialoog open en met klanten in de lijst', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openCustomers(page);
  await axeAtBothWidths(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await addButton(page).click();
  await expect(createDialog(page)).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await page.keyboard.press('Escape');
  await expect(createDialog(page)).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 900 });
  await addViaUi(page, { name: 'Acme', email: 'info@acme.test', note: 'Notitie' });
  await addViaUi(page, { name: 'Bakker' });
  await axeAtBothWidths(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await rowOf(page, 'Acme').getByRole('button', { name: 'Bewerken' }).click();
  await expect(editDialog(page)).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 1280, height: 900 });
  await rowOf(page, 'Acme').getByRole('button', { name: 'Verwijderen' }).click();
  await expect(confirmDialog(page)).toBeVisible();
  await scanAxe(page);
  expect(csp).toStrictEqual([]);
});
