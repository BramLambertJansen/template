import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { signIn } from './support/eigen-account.ts';

// File storage, part D (spec bestandsopslag, files/AC-38): search and sort on /bestanden with the keyboard alone, on the
// real stack, with axe at 375 and 1280 px. The API side is in test/api/files-search-sort.int.test.ts, the states in
// src/web/features/files/files-search-sort.test.tsx.
const PDF = 'application/pdf';

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const pdf = (name: string) => ({ name, mimeType: PDF, buffer: Buffer.alloc(2048, 7) });

const table = (page: Page) => page.getByRole('region', { name: 'Bestanden' });

// Uploads via the screen: dialog, choose a file, confirm; waits for the dialog to close and the row to show. Not the
// toast: the toast of the previous upload can still be on screen, so "Bestand geüpload." matches twice (files/AC-7
// covers the toast).
async function uploadViaUi(page: Page, file: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Bestand uploaden' });
  await page.getByRole('button', { name: 'Bestand uploaden', exact: true }).click();
  await dialog.getByLabel('Bestand').setInputFiles(file);
  await dialog.getByRole('button', { name: 'Uploaden', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(table(page).getByRole('cell', { name: file.name, exact: true })).toBeVisible();
}

async function names(page: Page): Promise<string[]> {
  const cells = await table(page).getByRole('row').locator('td:first-child').allTextContents();
  return cells.map((text) => text.trim());
}

for (const width of [375, 1280]) {
  test(`files/AC-38: searching and sorting with the keyboard alone shows the matching files in the chosen order and an empty state, without axe violations at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page, await createAccount('user'));
    await page.goto('/bestanden');
    await expect(page.getByRole('heading', { level: 1, name: 'Bestanden' })).toBeVisible();
    // Not uploaded in alphabetical order: newest first (Brief, Offerte, jaarverslag) differs from name A-Z.
    for (const name of ['jaarverslag.pdf', 'Offerte-2026.pdf', 'Brief.pdf']) await uploadViaUi(page, pdf(name));
    await expect.poll(() => names(page)).toStrictEqual(['Brief.pdf', 'Offerte-2026.pdf', 'jaarverslag.pdf']);
    await expect(page.getByText('3 bestanden getoond.')).toBeVisible();

    // Sort: focus the select by Tab from the search field, then the arrow key picks "Naam A–Z".
    const search = page.getByLabel('Zoeken');
    await search.focus();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Sorteren')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page).toHaveURL(/sort=name-asc/);
    await expect.poll(() => names(page)).toStrictEqual(['Brief.pdf', 'jaarverslag.pdf', 'Offerte-2026.pdf']);
    await scanAxe(page);

    // Search: only the matching file, in the URL, sort kept.
    await search.focus();
    await page.keyboard.type('JAAR');
    await expect(page).toHaveURL(/q=JAAR/);
    await expect(page).toHaveURL(/sort=name-asc/);
    await expect.poll(() => names(page)).toStrictEqual(['jaarverslag.pdf']);
    await expect(page.getByText('1 bestanden getoond.')).toBeVisible();
    await scanAxe(page);

    // A search without results: the empty state of AC-37, not the first-use text.
    await search.fill('');
    await page.keyboard.type('bestaatniet');
    await expect(page.getByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toBeVisible();
    await expect(page.getByText('Je hebt nog geen bestanden.')).toHaveCount(0);
    await scanAxe(page);

    // "Filters wissen" with the keyboard: the search goes, the sort stays and the files are back.
    await page.getByRole('button', { name: 'Filters wissen' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).not.toHaveURL(/q=/);
    await expect(page).toHaveURL(/sort=name-asc/);
    await expect.poll(() => names(page)).toStrictEqual(['Brief.pdf', 'jaarverslag.pdf', 'Offerte-2026.pdf']);
    await scanAxe(page);
  });
}
