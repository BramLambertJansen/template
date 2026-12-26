import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, freshTotpFor, PASSWORD, type TestAccount } from './support/accounts.ts';
import { axeAtBothWidths, expectPath } from './support/eigen-account.ts';
import { accountPaths } from '../src/shared/account.ts';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy } from '../src/web/copy/ui.ts';

// The code after the password against the real stack (brief login messages): an accepted code is not sent again, and a
// pending sign-in that is gone leads back to the password form.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

async function givePassword(page: Page, account: TestAccount): Promise<void> {
  await page.getByLabel(copy.login.email).fill(account.email);
  await page.getByLabel(copy.login.passwordLabel).fill(PASSWORD);
  await page.getByRole('button', { name: copy.login.submit }).click();
}

async function toCode(page: Page): Promise<TestAccount & { readonly totpSecret: string }> {
  const { totpSecret = '', ...admin } = await createAccount('admin', { totp: true });
  await page.goto(accountPaths.login);
  await givePassword(page, admin);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(copy.totp.title);
  return { ...admin, totpSecret };
}

async function giveCode(page: Page, secret: string): Promise<void> {
  await page.getByLabel(copy.totp.code, { exact: true }).fill(freshTotpFor(secret));
  await page.getByRole('button', { name: copy.totp.submit }).click();
}

test('an admin whose /me fails after a correct code presses again and lands on /admin', async ({ page }) => {
  const admin = await toCode(page);
  let verified = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/api/auth/two-factor/verify-totp')) verified += 1;
  });
  // Every /me until the error shows: the query tries three times, with pauses of 1 s and 2 s.
  await page.route('**/api/me', (route) => route.abort());

  await giveCode(page, admin.totpSecret);
  await expect(page.getByRole('alert')).toHaveText(errorTexts.INTERNAL_ERROR, { timeout: 15_000 });

  await page.unroute('**/api/me');
  await page.getByRole('button', { name: copy.totp.submit }).click();

  await expectPath(page, accountPaths.adminHome);
  expect(verified).toBe(1);
});

test('an admin without the cookie of the pending sign-in gets the password form with the notice, and signs in again', async ({
  context,
  page,
}) => {
  const admin = await toCode(page);
  const pending = async () => (await context.cookies()).filter((cookie) => cookie.name.endsWith('two_factor'));
  expect(await pending()).toHaveLength(1);
  await context.clearCookies({ name: /two_factor$/ });
  expect(await pending()).toHaveLength(0);

  await giveCode(page, admin.totpSecret);

  const notice = page.getByRole('status').filter({ hasText: copy.login.sessionExpired });
  await expect(notice).toBeFocused();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(copy.login.title);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await axeAtBothWidths(page);

  await givePassword(page, admin);
  await giveCode(page, admin.totpSecret);

  await expectPath(page, accountPaths.adminHome);
});
