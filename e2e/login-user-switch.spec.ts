import { expect, test } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { clientIpHeaders, createAccount, PASSWORD } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';

// The session cookie is shared between tabs (#1657): an admin without two-step verification signs in through a second
// tab, and the first tab lets go of the previous user.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('The first tab leaves for the sign-in screen when an unfinished admin signs in through a second tab', async ({
  context,
  page,
}) => {
  await signIn(page, await createAccount('user'));
  await page.goto('/bestanden');
  await page.getByRole('button', { name: 'Bestand uploaden', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Bestand uploaden' });
  const file = { name: 'Geheim.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(2048, 7) };
  await dialog.getByLabel('Bestand').setInputFiles(file);
  await dialog.getByRole('button', { name: 'Uploaden', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Geheim.pdf' })).toBeVisible();

  // Signing in over the user's session: the login screen redirects a signed-in visitor, so sign out its cookie first.
  const admin = await createAccount('admin');
  const second = await context.newPage();
  await context.clearCookies();
  await second.goto(accountPaths.login);
  await second.getByLabel('E-mailadres').fill(admin.email);
  await second.getByLabel('Wachtwoord').fill(PASSWORD);
  await second.getByRole('button', { name: 'Inloggen' }).click();
  await expect(second.getByRole('heading', { name: 'Tweestapsverificatie instellen' })).toBeVisible();

  await page.bringToFront();
  // Headless pages do not change visibility by themselves; this is the event TanStack Query listens to.
  await page.evaluate("window.dispatchEvent(new Event('visibilitychange'))");

  await expect(page.getByRole('button', { name: 'Inloggen' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${accountPaths.login}\\?sessie=verlopen$`));
  await expect(page.getByText('Geheim.pdf')).toHaveCount(0);
});
