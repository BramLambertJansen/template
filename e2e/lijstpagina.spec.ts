import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';
import { coreTexts } from './support/language.ts';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';

// List page of the accounts against the real stack (spec lijstpagina): AC-1, AC-2, AC-4, AC-5 and AC-6.

const search = (page: Page) => page.getByLabel(copy.accounts.search, { exact: true });
const role = (page: Page) => page.getByLabel(copy.accounts.role, { exact: true });
const status = (page: Page) => page.getByLabel(copy.accounts.status, { exact: true });
const sort = (page: Page) => page.getByLabel(copy.accounts.sort, { exact: true });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('lijstpagina/AC-1 and lijstpagina/AC-2: searching and filtering are in the URL and survive a reload', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  const searched = await createAccount('user', { name: 'Findable Person' });
  await createAccount('user', { name: 'Other Person' });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);

  await search(page).fill('Findable');
  await expect(page).toHaveURL(/[?&]q=Findable/);
  const table = page.getByRole('region', { name: copy.accounts.title, exact: true });
  await expect(table.getByText(searched.email)).toBeVisible();
  await expect(table.getByText('Other Person')).toHaveCount(0);

  await role(page).selectOption('user');
  await page.reload();
  await expect(search(page)).toHaveValue('Findable');
  await expect(role(page)).toHaveValue('user');
  await expect(table.getByText(searched.email)).toBeVisible();
});

test('accounts-english-fields: filtering on role and status puts role=user and status=active in the URL and survives a reload', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  const wanted = await createAccount('user', { name: 'Filtered Person' });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);

  await role(page).selectOption('user');
  await status(page).selectOption('active');
  await expect(page).toHaveURL(/[?&]role=user(&|$)/);
  await expect(page).toHaveURL(/[?&]status=active(&|$)/);
  await page.reload();
  await expect(role(page)).toHaveValue('user');
  await expect(status(page)).toHaveValue('active');
  await search(page).fill(wanted.email);
  const table = page.getByRole('region', { name: copy.accounts.title, exact: true });
  await expect(table.getByText(wanted.email)).toBeVisible();
});

test('lijstpagina/AC-4 and lijstpagina/AC-5: Back restores the filter; without matches "Clear filters" clears everything except the sorting', async ({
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

  await search(page).fill('really-does-not-exist-xyz');
  await expect(page.getByText(copy.accounts.emptyFiltered, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: coreTexts.clearFilters, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${accountPaths.accounts}\\?sort=name-asc$`));
  await expect(search(page)).toBeFocused();
});

test('lijstpagina/AC-6: an invalid URL shows the list with default values, without an error message', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  await signIn(page, admin);
  await page.goto(`${accountPaths.accounts}?sort=onzin&role=koning`);

  await expect(page.getByRole('heading', { level: 1, name: copy.accounts.title, exact: true })).toBeVisible();
  await expect(sort(page)).toHaveValue('newest');
  await expect(role(page)).toHaveValue('');
  await expect(page.getByRole('alert')).toHaveCount(0);
});
