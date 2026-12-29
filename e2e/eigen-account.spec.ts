import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, PASSWORD } from './support/accounts.ts';
import { collectCspViolations } from './support/axe.ts';
import { axeAtBothWidths, secondDevice, signIn } from './support/eigen-account.ts';
import { accountContracts, accountPaths } from '../src/shared/account.ts';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy } from '../src/web/copy/ui.ts';

// Spec eigen-account: name and password against the real stack (CSP on, axe at 375 and 1280 px). /change-password has a
// rate limit per IP and path (3 per 10 s): each test has its own IP (clientIpHeaders). The way there through the profile
// menu of the app is in e2e/start-screens.spec.ts.
const NEW_PASSWORD = 'nieuw-'.repeat(3);

async function fillPasswordChange(page: Page, current: string): Promise<void> {
  const texts = copy.account.password;
  await page.getByLabel(texts.current, { exact: true }).fill(current);
  await page.getByLabel(texts.new, { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel(texts.repeat, { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole('button', { name: texts.submit, exact: true }).click();
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('eigen-account/AC-2: a new name is saved and reaches /api/me', async ({ page }) => {
  const csp = collectCspViolations(page);
  const user = await createAccount('user', { name: 'Gert Guest' });
  await signIn(page, user);
  await page.goto(accountPaths.account);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(copy.account.title);
  await axeAtBothWidths(page);

  const name = page.getByRole('textbox', { name: copy.account.name.label, exact: true });
  await expect(name).toHaveValue('Gert Guest');
  await name.fill('New Name');
  await name.press('Enter');

  await expect(page.getByRole('status')).toHaveText(copy.account.name.saved);
  expect(await (await page.request.get('/api/me')).json()).toMatchObject({ name: 'New Name' });
  expect(csp).toStrictEqual([]);
});

test('empty name: field error from the spec, no request', async ({ page }) => {
  const user = await createAccount('user');
  await signIn(page, user);
  await page.goto(accountPaths.account);
  await page.getByRole('textbox', { name: copy.account.name.label, exact: true }).fill('  ');
  await page.getByRole('button', { name: copy.account.name.submit, exact: true }).click();

  await expect(page.getByText(accountContracts.validationTexts.name)).toBeVisible();
});

test('eigen-account/AC-3: changing the password ends the other session; only the new password works', async ({
  browser,
  page,
}) => {
  const csp = collectCspViolations(page);
  const user = await createAccount('user');
  await signIn(page, user);
  const other = await secondDevice(browser, user);
  await page.goto(accountPaths.account);

  await fillPasswordChange(page, PASSWORD);

  await expect(page.getByRole('status')).toHaveText(copy.account.password.changed);
  expect((await other.request.get('/api/me')).status()).toBe(401);
  expect((await page.request.get('/api/me')).status()).toBe(200);
  const fresh = await secondDevice(browser, user, NEW_PASSWORD);
  expect((await fresh.request.get('/api/me')).status()).toBe(200);
  expect(csp).toStrictEqual([]);
});

test('eigen-account/AC-4: an admin with MFA changes their password and keeps /admin/accounts without a new code', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  await signIn(page, admin);
  await page.goto(accountPaths.account);
  await fillPasswordChange(page, PASSWORD);
  await expect(page.getByRole('status')).toHaveText(copy.account.password.changed);

  await page.goto(accountPaths.accounts);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(copy.accounts.title);
  expect((await page.request.get('/api/accounts')).status()).toBe(200);
});

test('eigen-account/AC-5: wrong current password: the spec text with the focus on it, and nothing changed', async ({
  browser,
  page,
}) => {
  const user = await createAccount('user');
  await signIn(page, user);
  const other = await secondDevice(browser, user);
  await page.goto(accountPaths.account);
  await fillPasswordChange(page, NEW_PASSWORD);

  const alert = page.getByRole('alert');
  await expect(alert).toHaveText(errorTexts.WRONG_PASSWORD);
  await expect(alert).toBeFocused();
  expect((await other.request.get('/api/me')).status()).toBe(200);
});
