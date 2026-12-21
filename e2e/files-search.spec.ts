import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { signIn } from './support/eigen-account.ts';

// File storage, part D (spec bestandsopslag, files/AC-37): search and sort on /bestanden on the real stack, with the
// keyboard alone and with axe at 375 and 1280 px. The API side is in test/api/files-search-sort.int.test.ts, the
// component side in src/web/features/files/files-search.test.tsx. A user per test.
const PDF = 'application/pdf';

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const pdf = (name: string) => ({ name, mimeType: PDF, buffer: Buffer.alloc(2048, 7) });

async function openFiles(page: Page): Promise<void> {
  await signIn(page, await createAccount('user'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Bestanden' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bestanden' })).toBeVisible();
}

async function uploadViaUi(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Bestand uploaden', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Bestand uploaden' });
  await dialog.getByLabel('Bestand').setInputFiles(pdf(name));
  await dialog.getByRole('button', { name: 'Uploaden', exact: true }).click();
  await expect(dialog).toBeHidden();
  // Wait for the row, not the toast: after a second upload two toasts with the same text can be visible at once.
  await expect(page.getByRole('region', { name: 'Bestanden' }).getByRole('cell', { name, exact: true })).toBeVisible();
}

async function axeAtBothWidths(page: Page): Promise<void> {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
    const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');
    expect(overflow, `horizontal scroll at ${String(width)} px`).toBeLessThanOrEqual(0);
  }
}

async function names(page: Page): Promise<string[]> {
  const cells = page.getByRole('region', { name: 'Bestanden' }).getByRole('row').locator('td:first-child');
  return (await cells.allTextContents()).map((text) => text.trim());
}

test('files/AC-37: search and sort work with the keyboard alone and live in the URL', async ({ page }) => {
  const csp = collectCspViolations(page);
  await openFiles(page);
  for (const name of ['zebra.pdf', 'Appel.pdf', 'appra.pdf', 'middel.pdf']) await uploadViaUi(page, name);
  await expect(page.getByText('4 bestanden getoond.')).toBeVisible();
  // Default sort: newest first.
  expect(await names(page)).toStrictEqual(['middel.pdf', 'appra.pdf', 'Appel.pdf', 'zebra.pdf']);

  const search = page.getByLabel('Zoeken');
  await search.focus();
  await page.keyboard.type('APP');
  await expect(page).toHaveURL(/q=APP/);
  await expect(page.getByText('2 bestanden getoond.')).toBeVisible();
  expect(await names(page)).toStrictEqual(['appra.pdf', 'Appel.pdf']);

  // Tab to the sort select, then change it with the arrow key.
  const sort = page.getByLabel('Sorteren');
  for (let step = 0; step < 4; step += 1) {
    if ((await sort.and(page.locator(':focus')).count()) === 1) break;
    await page.keyboard.press('Tab');
  }
  await expect(sort).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL(/sort=name-asc/);
  await expect(page).toHaveURL(/q=APP/);
  await expect(sort).toHaveValue('name-asc');
  await expect.poll(() => names(page)).toStrictEqual(['Appel.pdf', 'appra.pdf']);

  // After a reload the URL gives the same view.
  await page.reload();
  await expect(page.getByLabel('Zoeken')).toHaveValue('APP');
  await expect(page.getByLabel('Sorteren')).toHaveValue('name-asc');
  await expect.poll(() => names(page)).toStrictEqual(['Appel.pdf', 'appra.pdf']);
  expect(csp).toStrictEqual([]);
});

test('files/AC-37: a search without results and a list without files show different empty states', async ({ page }) => {
  await openFiles(page);
  await expect(page.getByText('Je hebt nog geen bestanden.')).toBeVisible();
  await expect(page.getByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toHaveCount(0);

  await uploadViaUi(page, 'offerte.pdf');
  await page.getByLabel('Zoeken').fill('zzz');
  await expect(page.getByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toBeVisible();
  await expect(page.getByText('Je hebt nog geen bestanden.')).toHaveCount(0);

  await page.getByRole('button', { name: 'Filters wissen' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'offerte.pdf' })).toBeVisible();
  await expect(page).not.toHaveURL(/q=/);
});

test('files/AC-37: /bestanden with the toolbar, a search and the sort name A-Z has no axe violations at 375 and 1280 px', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openFiles(page);
  await uploadViaUi(page, 'Jaarverslag.pdf');
  await uploadViaUi(page, 'jaarplan.pdf');
  await axeAtBothWidths(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByLabel('Sorteren').selectOption('name-asc');
  await page.getByLabel('Zoeken').fill('jaar');
  await expect(page).toHaveURL(/sort=name-asc/);
  await expect(page).toHaveURL(/q=jaar/);
  await expect(page.getByText('2 bestanden getoond.')).toBeVisible();
  await axeAtBothWidths(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByLabel('Zoeken').fill('zzz');
  await expect(page.getByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toBeVisible();
  await axeAtBothWidths(page);
  expect(csp).toStrictEqual([]);
});
