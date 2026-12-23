import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { signIn } from './support/eigen-account.ts';
import { armFileChooser } from './support/file-chooser.ts';

// The upload button in the empty state of /bestanden on the real stack: same dialog as the header button, and the focus
// ends on the header button. A user per test, so the list starts empty.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

// DOM order: the header button is first, the empty-state button is last.
const uploadButtons = (page: Page) => page.getByRole('button', { name: 'Bestand uploaden', exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Bestand uploaden' });

async function openFromEmptyState(page: Page): Promise<void> {
  await signIn(page, await createAccount('user'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Bestanden' }).click();
  await expect(page.getByText('Je hebt nog geen bestanden.')).toBeVisible();
  await expect(uploadButtons(page)).toHaveCount(2);
  await scanAxe(page);
  await uploadButtons(page).last().focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
}

test('cancelling the dialog opened from the empty state moves the focus to the header upload button', async ({
  page,
}) => {
  await openFromEmptyState(page);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(uploadButtons(page).first()).toBeFocused();

  await uploadButtons(page).last().focus();
  await page.keyboard.press('Enter');
  await dialog(page).getByRole('button', { name: 'Annuleren' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(uploadButtons(page).first()).toBeFocused();
});

test('a keyboard upload from the empty state ends with the focus on the header upload button', async ({ page }) => {
  await openFromEmptyState(page);
  await expect(dialog(page).getByLabel('Bestand')).toBeFocused();
  const fileChooser = await armFileChooser(page);
  await page.keyboard.press('Enter');
  const chooser = await fileChooser.opened;
  await chooser.setFiles({ name: 'first.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(3072, 7) });

  const submit = dialog(page).getByRole('button', { name: 'Uploaden', exact: true });
  for (let step = 0; step < 5; step += 1) {
    if ((await submit.and(page.locator(':focus')).count()) === 1) break;
    await page.keyboard.press('Tab');
  }
  await expect(submit).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('row').filter({ hasText: 'first.pdf' })).toBeVisible();
  await expect(dialog(page)).toBeHidden();
  await expect(uploadButtons(page)).toHaveCount(1);
  await expect(uploadButtons(page)).toBeFocused();
});
