import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';

// The upload button in the empty state of /bestanden (spec bestandsopslag, AC-7 and AC-22) in a real browser: after the
// dialog closes the focus is on the upload button in the page header. A user per test.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

// While the list is empty both buttons have the same name; the one in the page header is first in the DOM.
const uploadButtons = (page: Page) => page.getByRole('button', { name: 'Bestand uploaden', exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Bestand uploaden' });

async function openFromEmptyState(page: Page): Promise<void> {
  await signIn(page, await createAccount('user'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Bestanden' }).click();
  await expect(page.getByText('Je hebt nog geen bestanden.')).toBeVisible();
  await expect(uploadButtons(page)).toHaveCount(2);
  await uploadButtons(page).nth(1).click();
  await expect(dialog(page)).toBeVisible();
}

test('files/AC-22: Escape in de dialoog uit de lege staat zet de focus op de uploadknop in de paginakop', async ({
  page,
}) => {
  await openFromEmptyState(page);

  await page.keyboard.press('Escape');

  await expect(dialog(page)).toBeHidden();
  await expect(uploadButtons(page).first()).toBeFocused();
});

test('files/AC-7: uploaden vanuit de lege staat toont de rij en zet de focus op de uploadknop in de paginakop', async ({
  page,
}) => {
  await openFromEmptyState(page);

  await dialog(page)
    .getByLabel('Bestand')
    .setInputFiles({ name: 'eerste.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(1024, 7) });
  await dialog(page).getByRole('button', { name: 'Uploaden', exact: true }).click();

  await expect(page.getByRole('row').filter({ hasText: 'eerste.pdf' })).toBeVisible();
  await expect(dialog(page)).toBeHidden();
  await expect(uploadButtons(page)).toHaveCount(1);
  await expect(uploadButtons(page)).toBeFocused();
});
