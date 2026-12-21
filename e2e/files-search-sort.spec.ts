import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';

// File storage, part D (spec bestandsopslag, AC-39): search and sort on /bestanden on the real stack; axe at 375 and
// 1280 px. A user per test.
const PDF = 'application/pdf';

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const pdf = (name: string) => ({ name, mimeType: PDF, buffer: Buffer.alloc(2048, 7) });

async function uploadViaUi(page: Page, file: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  await page.getByRole('button', { name: 'Bestand uploaden', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Bestand uploaden' });
  await dialog.getByLabel('Bestand').setInputFiles(file);
  await dialog.getByRole('button', { name: 'Uploaden', exact: true }).click();
  const toast = page.getByRole('status').filter({ hasText: 'Bestand geüpload.' });
  await expect(toast).toBeVisible();
  await expect(dialog).toBeHidden();
  // The toast stays a few seconds and is not deduplicated: wait until it is gone, so the next upload proves its own toast.
  await expect(toast).toHaveCount(0, { timeout: 10_000 });
}

test('files/AC-39: zoeken op een deel van een naam en dan sorteren op naam toont alleen de treffer, staat in de URL, overleeft herladen en heeft geen axe-schendingen', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await signIn(page, await createAccount('user'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Bestanden' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bestanden' })).toBeVisible();
  await uploadViaUi(page, pdf('Jaarverslag.pdf'));
  await uploadViaUi(page, pdf('Notulen.pdf'));
  await expect(page.getByRole('row').filter({ hasText: 'Notulen.pdf' })).toBeVisible();

  await page.getByLabel('Zoeken').fill('jaar');
  await expect(page).toHaveURL(/[?&]q=jaar/);
  await page.getByLabel('Sorteren').selectOption('name-asc');
  await expect(page).toHaveURL(/[?&]sort=name-asc/);
  await expect(page).toHaveURL(/[?&]q=jaar/);
  await expect(page.getByRole('row').filter({ hasText: 'Jaarverslag.pdf' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Notulen.pdf' })).toHaveCount(0);

  await page.reload();
  await expect(page.getByLabel('Zoeken')).toHaveValue('jaar');
  await expect(page.getByLabel('Sorteren')).toHaveValue('name-asc');
  await expect(page.getByRole('row').filter({ hasText: 'Jaarverslag.pdf' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Notulen.pdf' })).toHaveCount(0);

  await axeAtBothWidths(page);
  expect(csp).toStrictEqual([]);
});
