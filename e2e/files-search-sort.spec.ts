import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';

// File storage, part D (spec bestandsopslag, files/AC-38, e2e part): search and sort on /bestanden on the real stack,
// with the keyboard alone, axe at 375 and 1280 px. The files are uploaded through the screen; a user per test.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.alloc(2048, 7) });
const uploadButton = (page: Page) => page.getByRole('button', { name: 'Bestand uploaden', exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Bestand uploaden' });

async function openFiles(page: Page): Promise<void> {
  await signIn(page, await createAccount('user'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Bestanden' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bestanden' })).toBeVisible();
}

async function uploadViaUi(page: Page, name: string): Promise<void> {
  await uploadButton(page).click();
  await dialog(page).getByLabel('Bestand').setInputFiles(pdf(name));
  await dialog(page).getByRole('button', { name: 'Uploaden', exact: true }).click();
  // Several uploads in a row leave several toasts; the row in the table is the unique sign (the toast: files/AC-7).
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('cell', { name, exact: true })).toBeVisible();
}

// The file names in the table, in the order shown.
const shownNames = (page: Page) => page.locator('tbody tr td:first-child').allTextContents();

test('files/AC-38: een user zoekt en sorteert de eigen bestanden met alleen het toetsenbord en ziet alleen de gevonden bestanden in de gekozen volgorde, zonder axe-overtredingen op 375 en 1280 px', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openFiles(page);
  await uploadViaUi(page, 'offerte a.pdf');
  await uploadViaUi(page, 'Offerte B.pdf');
  await uploadViaUi(page, 'Factuur.pdf');
  // Newest first by default.
  await expect.poll(() => shownNames(page)).toStrictEqual(['Factuur.pdf', 'Offerte B.pdf', 'offerte a.pdf']);

  // Keyboard only: upload button -> search field -> sort.
  await uploadButton(page).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Zoeken')).toBeFocused();
  await page.keyboard.type('OFFERTE');
  await expect.poll(() => shownNames(page)).toStrictEqual(['Offerte B.pdf', 'offerte a.pdf']);
  expect(new URL(page.url()).searchParams.get('q')).toBe('OFFERTE');

  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Sorteren')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByLabel('Sorteren')).toHaveValue('name-asc');
  expect(new URL(page.url()).searchParams.get('sort')).toBe('name-asc');
  // Case-insensitive A-Z: "offerte a" before "Offerte B".
  await expect.poll(() => shownNames(page)).toStrictEqual(['offerte a.pdf', 'Offerte B.pdf']);
  await axeAtBothWidths(page);

  // A search without results has its own text.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByLabel('Zoeken').fill('zzz-bestaat-niet');
  await expect(page.getByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toBeVisible();
  await expect(page.getByText('Je hebt nog geen bestanden.')).toHaveCount(0);
  await axeAtBothWidths(page);

  // "Filters wissen" brings the list back and keeps the sort.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: 'Filters wissen' }).click();
  await expect.poll(() => shownNames(page)).toStrictEqual(['Factuur.pdf', 'offerte a.pdf', 'Offerte B.pdf']);
  await expect(page.getByLabel('Sorteren')).toHaveValue('name-asc');
  expect(csp).toStrictEqual([]);
});
