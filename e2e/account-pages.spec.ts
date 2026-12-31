import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { coreTexts } from './support/language.ts';
import { signIn } from './support/own-account.ts';
import { checkScreen } from './support/screen-check.ts';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';

// Spec page-buttons, AC-26, AC-27 and AC-33: the account list with page numbers against the real stack. The accounts of
// a test have a prefix of their own, which the search finds; in the order Name A–Z their numbers are their places.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const names = (prefix: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => `${prefix} ${String(from + index).padStart(2, '0')}`);

// Signs in as an admin and opens the list of `count` new accounts, Name A–Z.
async function openList(page: Page, count: number) {
  const admin = await createAccount('admin', { totp: true });
  const prefix = `Pages${Date.now().toString(36)}`;
  for (const name of names(prefix, 1, count)) await createAccount('user', { name });
  await signIn(page, admin);
  await page.goto(`${accountPaths.accounts}?q=${prefix}&sort=name-asc`);
  await expect(status(page, range(1, 25, count))).toBeVisible();
  return prefix;
}

const range = (from: number, to: number, total: number) => coreTexts.pageRange(String(from), String(to), String(total));
const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const pageInAddress = (page: Page) => new URL(page.url()).searchParams.get('page');

async function expectRows(page: Page, expected: readonly string[]) {
  const cells = page.getByRole('region', { name: copy.accounts.title, exact: true }).locator('tbody td:first-child');
  await expect(cells).toHaveText([...expected]);
}

test('page-buttons/AC-26: page 2 of a search has its own address, also in a new tab; another order starts at page 1', async ({
  page,
  context,
}) => {
  const prefix = await openList(page, 30);
  await expectRows(page, names(prefix, 1, 25));

  await link(page, coreTexts.page('2')).click();

  await expect(status(page, range(26, 30, 30))).toBeVisible();
  await expectRows(page, names(prefix, 26, 30));
  expect(pageInAddress(page)).toBe('2');
  const address = page.url();

  await page.goBack();
  await expect(status(page, range(1, 25, 30))).toBeVisible();
  await expectRows(page, names(prefix, 1, 25));
  expect(pageInAddress(page)).toBeNull();

  const tab = await context.newPage();
  await tab.goto(address);
  await expect(status(tab, range(26, 30, 30))).toBeVisible();
  await expectRows(tab, names(prefix, 26, 30));

  await tab.getByLabel(copy.accounts.sort, { exact: true }).selectOption('name-desc');
  await expect(status(tab, range(1, 25, 30))).toBeVisible();
  await expectRows(tab, names(prefix, 6, 30).reverse());
  expect(pageInAddress(tab)).toBeNull();
});

test('page-buttons/AC-27: deleting the only account of page 2 gives page 1, without page buttons, focus on the message', async ({
  page,
}) => {
  const prefix = await openList(page, 26);
  await link(page, coreTexts.page('2')).click();
  await expect(status(page, range(26, 26, 26))).toBeVisible();
  const [name = ''] = names(prefix, 26, 26);
  const pageButtons = page.getByRole('navigation', { name: coreTexts.pagesOf(copy.accounts.title) });
  await expect(pageButtons).toBeVisible();

  await page.getByRole('button', { name: copy.accounts.rowActions(name), exact: true }).click();
  await page.getByRole('menuitem', { name: copy.accounts.delete, exact: true }).click();
  await page
    .getByRole('alertdialog', { name: copy.accounts.deleteDialog.title(name), exact: true })
    .getByRole('button', { name: copy.accounts.deleteDialog.confirm, exact: true })
    .click();

  await expect(status(page, range(1, 25, 25))).toBeVisible();
  await expectRows(page, names(prefix, 1, 25));
  await expect(pageButtons).toHaveCount(0);
  await expect.poll(() => pageInAddress(page)).toBeNull();
  await expect(status(page, copy.accounts.deleted(name))).toBeFocused();
});

test('page-buttons/AC-33: page 2 of the accounts passes the screen check', async ({ page }) => {
  const prefix = await openList(page, 30);
  await link(page, coreTexts.page('2')).click();
  await expectRows(page, names(prefix, 26, 30));

  await checkScreen('accounts-page-2', status(page, range(26, 30, 30)));
});
