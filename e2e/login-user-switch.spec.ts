import { expect, test } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { clientIpHeaders, createAccount, PASSWORD } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';

// The session cookie is shared between tabs (#1657): when a second tab signs out or signs in, the first tab lets go of
// the previous user. The last two tests leave the first tab visible: no visibility event helps it.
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

test('two visible windows, sign-out in the second: the first goes to the sign-in screen by itself, also with unsaved text', async ({
  context,
  page,
}) => {
  const questions: string[] = [];
  page.on('dialog', (dialog) => {
    questions.push(dialog.type());
    void dialog.accept();
  });
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto('/design-system?vak=patronen');
  const detail = page.getByRole('region', { name: 'Detail bekijken en bewerken' });
  await detail.getByRole('button', { name: 'Contactgegevens bewerken' }).click();
  await detail.getByRole('textbox', { name: 'Naam', exact: true }).fill('Half getypt');
  const second = await context.newPage();
  await second.goto('/');

  await second.getByRole('button', { name: 'Profielmenu' }).click();
  await second.getByRole('menuitem', { name: 'Uitloggen' }).click();

  await expect(page.getByRole('button', { name: 'Inloggen' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${accountPaths.login}\\?(?=.*redirect=)(?=.*sessie=verlopen)`));
  await expect(detail).toHaveCount(0);
  expect(questions).toStrictEqual([]);
});

test('two visible windows, another user signs in through the second: the first shows the new user by itself, without the old name and the typed text', async ({
  context,
  page,
}) => {
  await signIn(page, await createAccount('user', { name: 'Gert Gebruiker' }));
  await page.goto(accountPaths.account);
  const name = page.getByRole('textbox', { name: 'Naam' });
  await expect(name).toHaveValue('Gert Gebruiker');
  await name.fill('Half getypt');

  const next = await createAccount('user', { name: 'Noor Nieuw' });
  const second = await context.newPage();
  await context.clearCookies();
  await signIn(second, next);

  await expect(name).toHaveValue('Noor Nieuw');
  await expect(page.getByRole('button', { name: 'Profielmenu' })).toHaveText('NN');
});
