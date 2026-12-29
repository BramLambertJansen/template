import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { SESSION_IDLE_WARNING_SECONDS as WARNING } from '../src/core/shared/limits.ts';
import { accountPaths } from '../src/shared/account.ts';
import { IDLE_SIGN_OUT_SECONDS as IDLE } from '../src/shared/limits.ts';
import { copy } from '../src/web/copy/ui.ts';
import { profileMenu } from './support/language.ts';
import { clientIpHeaders, createAccount, freshTotpFor, PASSWORD, type TestAccount } from './support/accounts.ts';
import { axeAtBothWidths, expectPath } from './support/eigen-account.ts';

// Spec stay-signed-in: the box on the sign-in screen against the real stack. The browser has a fake clock; the server
// clock does not move.
const { idleSignOut } = copy;

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
  await context.clock.install();
});

const boxOn = (page: Page) => page.getByRole('checkbox', { name: copy.login.staySignedIn, exact: true });
const nameOn = (page: Page) => page.getByRole('textbox', { name: copy.account.name.label, exact: true });
const warningOn = (page: Page) => page.getByRole('alertdialog', { name: idleSignOut.title, exact: true });
const submitOn = (page: Page) => page.getByRole('button', { name: copy.login.submit, exact: true });

// As signIn of the support, with the box ticked.
async function signInStaying(page: Page, account: TestAccount): Promise<void> {
  await page.goto(accountPaths.login);
  await expect(boxOn(page)).toBeVisible();
  await boxOn(page).check();
  await page.getByLabel(copy.login.email, { exact: true }).fill(account.email);
  await page.getByLabel(copy.login.passwordLabel, { exact: true }).fill(PASSWORD);
  await submitOn(page).click();
  if (account.totpSecret !== undefined) {
    await page.getByLabel(copy.totp.code, { exact: true }).fill(freshTotpFor(account.totpSecret));
    await page.getByRole('button', { name: copy.totp.submit, exact: true }).click();
  }
  await expect(page).not.toHaveURL((url) => url.pathname === accountPaths.login);
}

async function openAccount(page: Page): Promise<void> {
  await page.goto(accountPaths.account);
  await expect(nameOn(page)).toBeVisible();
}

// Jumps past the idle time and then lets the 5 s check of the clock run.
async function passIdleTime(context: BrowserContext): Promise<void> {
  await context.clock.fastForward((IDLE + 60) * 1000);
  await context.clock.runFor(6000);
}

async function staysOf(page: Page): Promise<unknown> {
  const response = await page.request.get('/api/me');
  expect(response.status()).toBe(200);
  const body: unknown = await response.json();
  return typeof body === 'object' && body !== null && 'staySignedIn' in body ? body.staySignedIn : undefined;
}

test('stay-signed-in/AC-67: past the idle time the screen keeps its unsaved text, and a reload stays signed in', async ({
  context,
  page,
}) => {
  await signInStaying(page, await createAccount('user'));
  await openAccount(page);
  expect(await staysOf(page)).toBe(true);
  await nameOn(page).fill('Half getypt');

  await passIdleTime(context);

  await expect(warningOn(page)).toHaveCount(0);
  await expectPath(page, accountPaths.account);
  await expect(nameOn(page)).toHaveValue('Half getypt');
  await page.reload();
  await expect(nameOn(page)).toBeVisible();
  await expectPath(page, accountPaths.account);
});

test('stay-signed-in/AC-68: signing out in one tab brings the other to the sign-in screen without a click', async ({
  context,
  page,
}) => {
  await signInStaying(page, await createAccount('user'));
  await openAccount(page);
  const second = await context.newPage();
  await openAccount(second);
  await passIdleTime(context);
  await expect(nameOn(second)).toBeVisible();

  await page.getByRole('button', { name: profileMenu }).click();
  // Signing out is the last item of the profile menu; its words are the app's, so a kit spec does not write them out.
  await page.getByRole('menuitem').last().click();

  await expectPath(page, accountPaths.login);
  await expect(submitOn(second)).toBeVisible();
  await expect(second.getByRole('button', { name: profileMenu })).toHaveCount(0);
});

test('stay-signed-in/AC-69: an admin who ticks the box gets the warning at its normal time', async ({
  context,
  page,
}) => {
  await signInStaying(page, await createAccount('admin', { totp: true }));
  await openAccount(page);
  expect(await staysOf(page)).toBe(false);

  await context.clock.fastForward((IDLE - WARNING - 60) * 1000);
  await context.clock.runFor(6000);
  await expect(warningOn(page)).toHaveCount(0);
  await context.clock.fastForward(60 * 1000);
  await context.clock.runFor(6000);

  await expect(warningOn(page)).toBeVisible();
});

test('stay-signed-in/AC-70: the keyboard reaches the box before "Inloggen", space ticks it, and axe is clean', async ({
  page,
}) => {
  await page.goto(accountPaths.login);
  await expect(boxOn(page)).toBeVisible();
  await expect(boxOn(page)).not.toBeChecked();
  const email = page.getByLabel(copy.login.email, { exact: true });
  await expect(email).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(page.getByLabel(copy.login.passwordLabel, { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: copy.login.visibilityLabel, exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(boxOn(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(boxOn(page)).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(submitOn(page)).toBeFocused();

  await axeAtBothWidths(page);
});
