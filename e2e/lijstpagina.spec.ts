import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';
import { uiTexts } from '../src/core/web/copy/ui.ts';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';

// List page of the accounts against the real stack (spec lijstpagina): AC-1, AC-2, AC-4, AC-5 and AC-6.

const search = (page: Page) => page.getByLabel(copy.accounts.search, { exact: true });
const role = (page: Page) => page.getByLabel(copy.accounts.role, { exact: true });
const sort = (page: Page) => page.getByLabel(copy.accounts.sort, { exact: true });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('lijstpagina/AC-1 en lijstpagina/AC-2: zoeken en filteren staan in de URL en overleven herladen', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  const gezocht = await createAccount('user', { name: 'Zoekbaar Lijstje' });
  await createAccount('user', { name: 'Andere Persoon' });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);

  await search(page).fill('Zoekbaar');
  await expect(page).toHaveURL(/[?&]q=Zoekbaar/);
  const table = page.getByRole('region', { name: copy.accounts.title, exact: true });
  await expect(table.getByText(gezocht.email)).toBeVisible();
  await expect(table.getByText('Andere Persoon')).toHaveCount(0);

  await role(page).selectOption('user');
  await page.reload();
  await expect(search(page)).toHaveValue('Zoekbaar');
  await expect(role(page)).toHaveValue('user');
  await expect(table.getByText(gezocht.email)).toBeVisible();
});

test('lijstpagina/AC-4 en lijstpagina/AC-5: Terug herstelt het filter; zonder treffers wist "Filters wissen" alles behalve de sortering', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);

  await sort(page).selectOption('name-asc');
  await role(page).selectOption('admin');
  await page.goBack();
  await expect(role(page)).toHaveValue('');
  await expect(sort(page)).toHaveValue('name-asc');

  await search(page).fill('bestaat-echt-niet-xyz');
  await expect(page.getByText(copy.accounts.emptyFiltered, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: uiTexts.clearFilters, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${accountPaths.accounts}\\?sort=name-asc$`));
  await expect(search(page)).toBeFocused();
});

test('lijstpagina/AC-6: een ongeldige URL toont de lijst met standaardwaarden, zonder foutmelding', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  await signIn(page, admin);
  await page.goto(`${accountPaths.accounts}?sort=onzin&rol=koning`);

  await expect(page.getByRole('heading', { level: 1, name: copy.accounts.title, exact: true })).toBeVisible();
  await expect(sort(page)).toHaveValue('newest');
  await expect(role(page)).toHaveValue('');
  await expect(page.getByRole('alert')).toHaveCount(0);
});
