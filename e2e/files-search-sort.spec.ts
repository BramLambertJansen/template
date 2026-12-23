import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';

// File storage, part D (spec bestandsopslag, files/AC-39 and files/AC-40): search and sort on /bestanden on the real
// stack; axe at 375 and 1280 px. A user per test.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

async function openFiles(page: Page): Promise<void> {
  await signIn(page, await createAccount('user'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Bestanden' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bestanden' })).toBeVisible();
}

async function upload(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Bestand uploaden', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Bestand uploaden' });
  await dialog
    .getByLabel('Bestand')
    .setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.alloc(2048, 7) });
  await dialog.getByRole('button', { name: 'Uploaden', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible();
  await expect(dialog).toBeHidden();
}

const names = async (page: Page) =>
  (
    await page.getByRole('region', { name: 'Bestanden' }).getByRole('row').locator('td:first-child').allTextContents()
  ).map((text) => text.trim());

const expectNames = (page: Page, expected: string[]) => expect.poll(() => names(page)).toStrictEqual(expected);

test('files/AC-39: search and sort show the result, keep it in the URL and survive a reload and back', async ({
  page,
}) => {
  await openFiles(page);
  // Uploaded in an order in which newest first differs from name order.
  for (const name of ['factuur.pdf', 'offerte a.pdf', 'offerte b.pdf']) await upload(page, name);

  await page.getByLabel('Zoeken').fill('offerte');
  await expectNames(page, ['offerte b.pdf', 'offerte a.pdf']);
  await expect(page).toHaveURL(/q=offerte/);

  await page.getByLabel('Zoeken').fill('pdf');
  await expect(page).toHaveURL(/q=pdf/);
  await page.getByLabel('Sorteren').selectOption('name-asc');
  await expect(page).toHaveURL(/sort=name-asc/);
  await expectNames(page, ['factuur.pdf', 'offerte a.pdf', 'offerte b.pdf']);

  await page.reload();
  await expect(page.getByLabel('Zoeken')).toHaveValue('pdf');
  await expect(page.getByLabel('Sorteren')).toHaveValue('name-asc');
  await expectNames(page, ['factuur.pdf', 'offerte a.pdf', 'offerte b.pdf']);

  await page.goBack();
  await expect(page.getByLabel('Sorteren')).toHaveValue('newest');
  await expectNames(page, ['offerte b.pdf', 'offerte a.pdf', 'factuur.pdf']);

  await page.getByRole('button', { name: 'Filters wissen' }).click();
  await expect(page.getByLabel('Zoeken')).toBeFocused();
  await expect(page).not.toHaveURL(/q=/);
  await axeAtBothWidths(page);
});

test('files/AC-40: a search without results has its own text', async ({ page }) => {
  await openFiles(page);
  await expect(page.getByText('Je hebt nog geen bestanden.')).toBeVisible();
  await upload(page, 'offerte.pdf');

  await page.getByLabel('Zoeken').fill('niets');

  await expect(page.getByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toBeVisible();
  await expect(page.getByText('Je hebt nog geen bestanden.')).toHaveCount(0);
  await axeAtBothWidths(page);
});
