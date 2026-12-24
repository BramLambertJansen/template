import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, PASSWORD } from './support/accounts.ts';
import { openAccount, signIn } from './support/eigen-account.ts';

// Two tabs share the session cookie (#1657). The faults one level lower are in src/web/session-user-switch.test.tsx;
// this shows that the real API answers in the way that test assumes.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const heading = (page: Page) => page.getByRole('heading', { level: 1 });

test('een beheerder zonder tweede stap in een tweede tab: de eerste tab toont niets meer van de vorige gebruiker', async ({
  context,
  page: first,
}) => {
  const user = await createAccount('user', { name: 'Gert Gebruiker' });
  const admin = await createAccount('admin');
  await signIn(first, user);
  await openAccount(first);
  await first.getByRole('textbox', { name: 'Naam', exact: true }).fill('Half getypt');

  const second = await context.newPage();
  await second.goto('/');
  await second.getByRole('button', { name: 'Profielmenu' }).click();
  await second.getByRole('menuitem', { name: 'Uitloggen' }).click();
  await expect(heading(second)).toHaveText('Inloggen');
  await second.getByLabel('E-mailadres').fill(admin.email);
  await second.getByLabel('Wachtwoord').fill(PASSWORD);
  await second.getByRole('button', { name: 'Inloggen' }).click();
  await expect(heading(second)).toHaveText('Tweestapsverificatie instellen');

  // Until here the first tab knows nothing; a headless tab never becomes hidden, so the return to it is an event.
  await expect(first.getByRole('textbox', { name: 'Naam', exact: true })).toHaveValue('Half getypt');
  await first.evaluate("window.dispatchEvent(new Event('visibilitychange'))");

  await expect(heading(first)).toHaveText('Inloggen');
  await expect(first).toHaveURL(/\/login\?/);
  await expect(first.getByText('Je sessie is verlopen. Log opnieuw in.')).toBeVisible();
  await expect(first.getByRole('textbox', { name: 'Naam', exact: true })).toHaveCount(0);
  await expect(first.getByRole('button', { name: 'Profielmenu' })).toHaveCount(0);
});
