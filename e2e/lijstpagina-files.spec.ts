import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';

// Search and sort on /bestanden (spec bestandsopslag, part D, files/AC-37 to AC-39) on the real stack. A user per test.
// File names differ in letters before ".pdf", so the order does not depend on the collation.
const EMPTY = 'Je hebt nog geen bestanden.';
const NOTHING = 'Geen bestanden gevonden. Pas je zoekopdracht aan.';

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

async function openFiles(page: Page): Promise<void> {
  await signIn(page, await createAccount('user'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Bestanden' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bestanden' })).toBeVisible();
}

// Waits for the new row and the closed dialog, so several uploads can follow each other.
async function upload(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Bestand uploaden', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Bestand uploaden' });
  await dialog
    .getByLabel('Bestand')
    .setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.alloc(1024, 7) });
  await dialog.getByRole('button', { name: 'Uploaden', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible();
  await expect(dialog).toBeHidden();
}

// The first cell of each body row.
const names = (page: Page) => page.locator('tbody tr td:first-child');
const search = (page: Page) => page.getByLabel('Zoeken');
const sort = (page: Page) => page.getByLabel('Sorteren');

test('files/AC-37: zoeken en sorteren staan in de URL, Terug herstelt de sortering en herladen houdt alles', async ({
  page,
}) => {
  await openFiles(page);
  await upload(page, 'offertejuni.pdf');
  await upload(page, 'factuur.pdf');
  await upload(page, 'offerteapril.pdf');

  await search(page).fill('offerte');
  await expect(page).toHaveURL(/[?&]q=offerte/);
  await expect(names(page)).toHaveText(['offerteapril.pdf', 'offertejuni.pdf']);

  await search(page).fill('');
  await expect(names(page)).toHaveText(['offerteapril.pdf', 'factuur.pdf', 'offertejuni.pdf']);
  await sort(page).selectOption('name-asc');
  await expect(page).toHaveURL(/[?&]sort=name-asc/);
  await expect(names(page)).toHaveText(['factuur.pdf', 'offerteapril.pdf', 'offertejuni.pdf']);
  await page.goBack();
  await expect(sort(page)).toHaveValue('nieuwste');
  await expect(names(page)).toHaveText(['offerteapril.pdf', 'factuur.pdf', 'offertejuni.pdf']);

  await sort(page).selectOption('name-asc');
  await search(page).fill('offerte');
  await expect(page).toHaveURL(/[?&]q=offerte/);
  await page.reload();
  await expect(search(page)).toHaveValue('offerte');
  await expect(sort(page)).toHaveValue('name-asc');
  await expect(names(page)).toHaveText(['offerteapril.pdf', 'offertejuni.pdf']);

  await page.goto('/bestanden?sort=onzin');
  await expect(sort(page)).toHaveValue('nieuwste');
  await expect(names(page)).toHaveCount(3);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('files/AC-38: twee lege staten; "Filters wissen" houdt de sortering en zet de focus op het zoekveld', async ({
  page,
}) => {
  await openFiles(page);
  await expect(page.getByText(EMPTY)).toBeVisible();

  await sort(page).selectOption('name-asc');
  await search(page).fill('bestaat-niet');
  await expect(page.getByText(NOTHING)).toBeVisible();
  await expect(page.getByText(EMPTY)).toHaveCount(0);

  await page.getByRole('button', { name: 'Filters wissen' }).click();
  await expect(page).toHaveURL(/\/bestanden\?sort=name-asc$/);
  await expect(search(page)).toBeFocused();
  await expect(search(page)).toHaveValue('');
  await expect(page.getByText(EMPTY)).toBeVisible();
});

test('files/AC-39: geen axe-overtredingen op 375 en 1280 px, met en zonder zoekresultaten', async ({ page }) => {
  await openFiles(page);
  await upload(page, 'rapport.pdf');

  await search(page).fill('rapport');
  await expect(page).toHaveURL(/[?&]q=rapport/);
  await expect(page.getByText('1 bestand getoond.')).toBeVisible();
  await axeAtBothWidths(page);

  await search(page).fill('bestaat-niet');
  await expect(page.getByText(NOTHING)).toBeVisible();
  await axeAtBothWidths(page);
});
