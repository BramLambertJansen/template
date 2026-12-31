import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { coreTexts } from './support/language.ts';
import { signIn } from './support/own-account.ts';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';

// List page of the accounts against the real stack (spec lijstpagina): AC-3, the UI flow. The API side is in
// test/api/accounts-sort.int.test.ts.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const region = (page: Page) => page.getByRole('region', { name: copy.accounts.title, exact: true });

async function names(page: Page): Promise<string[]> {
  const cells = region(page).getByRole('row').locator('td:first-child');
  return (await cells.allTextContents()).map((text) => text.trim());
}

// lijstpagina/AC-3
test('AC-3: Name A–Z and the next page continue the list, in order and without duplicate or missing rows', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  const prefix = `Sorteer${Date.now().toString(36)}`;
  // Deliberately not created in alphabetical order: the order must come from the sorting.
  const expected = Array.from({ length: 30 }, (_, i) => `${prefix} ${String((i * 7) % 30).padStart(2, '0')}`);
  for (const name of expected) await createAccount('user', { name });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);

  await page.getByLabel(copy.accounts.sort, { exact: true }).selectOption('name-asc');
  await expect(page).toHaveURL(/sort=name-asc/);
  await page.getByLabel(copy.accounts.search, { exact: true }).fill(prefix);
  // Without this wait the unfiltered page (also 25 rows) would already satisfy the count.
  await expect(page).toHaveURL(new RegExp(`q=${prefix}`));
  await expect(region(page).getByRole('cell', { name: prefix }).last()).toBeVisible();
  await expect(region(page).getByRole('row')).toHaveCount(26);
  const first = await names(page);
  expect(first).toHaveLength(25);

  await page.getByRole('link', { name: coreTexts.nextPage, exact: true }).click();
  await expect(region(page).getByRole('row')).toHaveCount(6);
  const all = [...first, ...(await names(page))];

  expect(all).toStrictEqual([...expected].sort());
  expect(new Set(all).size).toBe(all.length);
  await expect(page.getByRole('link', { name: coreTexts.nextPage, exact: true })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});
