import { expect, test } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount, PASSWORD } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';
import { profileMenu } from './support/language.ts';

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
  await page.getByRole('button', { name: copy.files.upload, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.files.uploadDialog.title });
  const file = { name: 'Geheim.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(2048, 7) };
  await dialog.getByLabel(copy.files.uploadDialog.field).setInputFiles(file);
  await dialog.getByRole('button', { name: copy.files.uploadDialog.submit, exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Geheim.pdf' })).toBeVisible();

  // Signing in over the user's session: the login screen redirects a signed-in visitor, so sign out its cookie first.
  const admin = await createAccount('admin');
  const second = await context.newPage();
  await context.clearCookies();
  await second.goto(accountPaths.login);
  await second.getByLabel(copy.login.email).fill(admin.email);
  await second.getByLabel(copy.login.passwordLabel).fill(PASSWORD);
  await second.getByRole('button', { name: copy.login.submit }).click();
  await expect(second.getByRole('heading', { name: copy.totpSetup.title })).toBeVisible();

  await page.bringToFront();
  // Headless pages do not change visibility by themselves; this is the event TanStack Query listens to.
  await page.evaluate("window.dispatchEvent(new Event('visibilitychange'))");

  await expect(page.getByRole('button', { name: copy.login.submit })).toBeVisible();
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
  const detail = page.getByRole('region', { name: 'View and edit details' });
  await detail.getByRole('button', { name: 'Edit contact details' }).click();
  await detail.getByRole('textbox', { name: 'Name', exact: true }).fill('Half getypt');
  const second = await context.newPage();
  await second.goto('/');

  await second.getByRole('button', { name: profileMenu }).click();
  await second.getByRole('menuitem', { name: copy.menu.logout }).click();

  await expect(page.getByRole('button', { name: copy.login.submit })).toBeVisible();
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
  const name = page.getByRole('textbox', { name: copy.account.name.label });
  await expect(name).toHaveValue('Gert Gebruiker');
  await name.fill('Half getypt');

  const next = await createAccount('user', { name: 'Noor Nieuw' });
  const second = await context.newPage();
  await context.clearCookies();
  await signIn(second, next);

  await expect(name).toHaveValue('Noor Nieuw');
  await expect(page.getByRole('button', { name: profileMenu })).toHaveText('NN');
});
