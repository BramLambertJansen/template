import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, PASSWORD, freshTotpFor, type TestAccount } from './support/accounts.ts';
import { accountPaths } from '../src/shared/account.ts';

// List page on /admin/accounts against the real stack (spec lijstpagina): AC-1, AC-2, AC-4, AC-5 and AC-6.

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

test('lijstpagina/AC-1 en lijstpagina/AC-2: zoeken en filteren staan in de URL en overleven herladen', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  const gezocht = await createAccount('user', { name: 'Zoekbaar Lijstje' });
  await createAccount('user', { name: 'Andere Persoon' });
  await signInAsAdmin(page, admin);
  await page.goto(accountPaths.accounts);

  await page.getByLabel('Zoeken').fill('Zoekbaar');
  await expect(page).toHaveURL(/[?&]q=Zoekbaar/);
  const table = page.getByRole('region', { name: 'Accounts' });
  await expect(table.getByText(gezocht.email)).toBeVisible();
  await expect(table.getByText('Andere Persoon')).toHaveCount(0);

  await page.getByLabel('Rol', { exact: true }).selectOption('user');
  await page.reload();
  await expect(page.getByLabel('Zoeken')).toHaveValue('Zoekbaar');
  await expect(page.getByLabel('Rol', { exact: true })).toHaveValue('user');
  await expect(table.getByText(gezocht.email)).toBeVisible();
});

test('lijstpagina/AC-4 en lijstpagina/AC-5: Terug herstelt het filter; zonder treffers wist "Filters wissen" alles behalve de sortering', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  await signInAsAdmin(page, admin);
  await page.goto(accountPaths.accounts);

  await page.getByLabel('Sorteren').selectOption('name-asc');
  await page.getByLabel('Rol', { exact: true }).selectOption('admin');
  await page.goBack();
  await expect(page.getByLabel('Rol', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Sorteren')).toHaveValue('name-asc');

  await page.getByLabel('Zoeken').fill('bestaat-echt-niet-xyz');
  await expect(page.getByText('Geen accounts gevonden. Pas je zoekopdracht of filters aan.')).toBeVisible();
  await page.getByRole('button', { name: 'Filters wissen' }).click();
  await expect(page).toHaveURL(/\/admin\/accounts\?sort=name-asc$/);
  await expect(page.getByLabel('Zoeken')).toBeFocused();
});

test('lijstpagina/AC-6: een ongeldige URL toont de lijst met standaardwaarden, zonder foutmelding', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  await signInAsAdmin(page, admin);
  await page.goto(`${accountPaths.accounts}?sort=onzin&rol=koning`);

  await expect(page.getByRole('heading', { level: 1, name: 'Accounts' })).toBeVisible();
  await expect(page.getByLabel('Sorteren')).toHaveValue('newest');
  await expect(page.getByLabel('Rol', { exact: true })).toHaveValue('');
  await expect(page.getByRole('alert')).toHaveCount(0);
});
