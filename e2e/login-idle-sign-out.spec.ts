import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { uiTexts } from '../src/core/web/copy/ui.ts';
import { SESSION_IDLE_WARNING_SECONDS as WARNING } from '../src/core/shared/limits.ts';
import { IDLE_SIGN_OUT_SECONDS as IDLE } from '../src/shared/limits.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount, PASSWORD, type TestAccount } from './support/accounts.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';
import { accountPaths } from '../src/shared/account.ts';

// Spec idle-sign-out: the automatic sign-out against the real stack. The browser has a fake clock (also after a page
// load); the server clock does not move, so its session really lives. All times follow from IDLE_SIGN_OUT_SECONDS.
const EXPIRED_ACCOUNT = new RegExp(
  `${accountPaths.login}\\?(?=.*redirect=${encodeURIComponent(accountPaths.account)})(?=.*sessie=verlopen)`,
);
const { idleSignOut } = copy;

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
  await context.clock.install();
});

// Jumps ahead (a sleeping device) and then lets the 5 s check of the clock run. Only for a moment before the end.
async function pass(context: BrowserContext, seconds: number): Promise<void> {
  await context.clock.fastForward(seconds * 1000);
  await context.clock.runFor(6000);
}

// Past the end nothing but the jump: fastForward fires each overdue timer once, the 5 s check among them, so the end
// is noticed. Running the clock on would also fire the 5 s limit on the sign-out before the server could answer; from
// here the sign-out finishes in real time.
const passTheEnd = (context: BrowserContext) => context.clock.fastForward(IDLE * 1000);

const toWarning = (context: BrowserContext) => pass(context, IDLE - WARNING);
const warningOn = (page: Page) => page.getByRole('alertdialog', { name: idleSignOut.title, exact: true });
const nameOn = (page: Page) => page.getByRole('textbox', { name: copy.account.name.label, exact: true });
const stayOn = (page: Page) => warningOn(page).getByRole('button', { name: idleSignOut.stay, exact: true });

async function onAccount(page: Page, account?: TestAccount): Promise<TestAccount> {
  const user = account ?? (await createAccount('user'));
  await signIn(page, user);
  await page.goto(accountPaths.account);
  await expect(nameOn(page)).toBeVisible();
  return user;
}

async function expectSignInScreen(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: copy.login.submit, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Profielmenu' })).toHaveCount(0);
}

// On the sign-in screen that is already there, so the return path stays in the address.
async function signInHere(page: Page, account: TestAccount): Promise<void> {
  await page.getByLabel(copy.login.email, { exact: true }).fill(account.email);
  await page.getByLabel(copy.login.passwordLabel, { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: copy.login.submit, exact: true }).click();
  await expect(page).not.toHaveURL((url) => url.pathname === accountPaths.login);
}

const blockSignOut = (context: BrowserContext) => context.route('**/api/auth/sign-out', (route) => route.abort());

test('idle-sign-out/AC-31: a form with unsaved text ends on the sign-in screen without a question, and the screen is gone', async ({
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
  // The example forms of /design-system are of the kit and have fixed texts.
  const detail = page.getByRole('region', { name: 'Detail bekijken en bewerken' });
  await detail.getByRole('button', { name: 'Contactgegevens bewerken' }).click();
  await detail.getByRole('textbox', { name: 'Naam', exact: true }).fill('Half getypt');

  const signedOut = page.waitForResponse((response) => response.url().endsWith('/api/auth/sign-out'));
  await passTheEnd(context);
  expect((await signedOut).status()).toBe(200);

  await expectSignInScreen(page);
  await expect(page.getByText(copy.login.sessionExpired, { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${accountPaths.login}\\?(?=.*redirect=)(?=.*sessie=verlopen)`));
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(detail).toHaveCount(0);
  expect(questions).toStrictEqual([]);
  expect((await page.request.get('/api/me')).status()).toBe(401);
});

test('idle-sign-out/AC-32: with a living server session, reload, back and the address all end at the sign-in screen', async ({
  context,
  page,
}) => {
  await blockSignOut(context);
  await onAccount(page);

  await passTheEnd(context);
  await expect(page).toHaveURL(EXPIRED_ACCOUNT);
  expect((await page.request.get('/api/me')).status()).toBe(200);

  await page.reload();
  await expectSignInScreen(page);
  await page.goBack();
  await expectSignInScreen(page);
  await page.goto(accountPaths.account);
  await expect(page).toHaveURL(
    new RegExp(`${accountPaths.login}\\?.*redirect=${encodeURIComponent(accountPaths.account)}`),
  );
  await expectSignInScreen(page);
});

test('idle-sign-out/AC-33: after signing in again the user is on the screen of the return path', async ({
  context,
  page,
}) => {
  const user = await onAccount(page);
  await passTheEnd(context);
  await expect(page).toHaveURL(EXPIRED_ACCOUNT);

  await signInHere(page, user);

  await expect(page).toHaveURL(new RegExp(`${accountPaths.account}$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(copy.account.title);
});

test('idle-sign-out/AC-34: typing in one tab keeps a second tab from the warning', async ({ context, page }) => {
  await onAccount(page);
  const second = await context.newPage();
  await second.goto(accountPaths.account);
  await expect(nameOn(second)).toBeVisible();
  await nameOn(page).click();
  await pass(context, IDLE - WARNING - 60);

  await nameOn(page).pressSequentially('x');
  // Without that typing both tabs would now be in the last two minutes.
  await pass(context, WARNING + 30);

  await expect(warningOn(second)).toHaveCount(0);
  await expect(warningOn(page)).toHaveCount(0);
  // The check does see a warning once the typing is long enough ago.
  await pass(context, IDLE - WARNING - 150);
  await expect(warningOn(second)).toBeVisible();
});

test('idle-sign-out/AC-41: an answer to the warning in one tab closes it in the other', async ({ context, page }) => {
  await onAccount(page);
  const second = await context.newPage();
  await second.goto(accountPaths.account);
  await expect(nameOn(second)).toBeVisible();
  await toWarning(context);
  await expect(warningOn(page)).toBeVisible();
  await expect(warningOn(second)).toBeVisible();

  await stayOn(page).click();

  await expect(warningOn(page)).toBeHidden();
  await expect(warningOn(second)).toBeHidden();
});

test('idle-sign-out/AC-35: after "Ingelogd blijven" the focus and the typed text are back in the field', async ({
  context,
  page,
}) => {
  await onAccount(page);
  await nameOn(page).fill('Half getypt');
  await toWarning(context);
  const stay = stayOn(page);
  await expect(stay).toBeFocused();

  await stay.click();

  await expect(warningOn(page)).toBeHidden();
  await expect(nameOn(page)).toBeFocused();
  await expect(nameOn(page)).toHaveValue('Half getypt');
});

test('idle-sign-out/AC-36: Tab stays inside the open warning and axe finds no violation at 375 and 1280 px', async ({
  context,
  page,
}) => {
  await onAccount(page);
  await toWarning(context);
  const warning = warningOn(page);
  await expect(stayOn(page)).toBeFocused();

  for (const name of [idleSignOut.signOut, uiTexts.close, idleSignOut.stay]) {
    await page.keyboard.press('Tab');
    await expect(warning.getByRole('button', { name, exact: true })).toBeFocused();
  }

  await axeAtBothWidths(page);
});

test('idle-sign-out/AC-53: offline at the end only the text is there; back online the sign-in screen loads', async ({
  context,
  page,
}) => {
  await onAccount(page);
  // A fresh load on another screen: nothing of the sign-in screen is in memory.
  await page.reload();
  await expect(nameOn(page)).toBeVisible();
  await context.setOffline(true);

  await passTheEnd(context);

  await expect(page.locator('body')).toHaveText(idleSignOut.ended, { useInnerText: true });

  await context.setOffline(false);

  await expect(page).toHaveURL(EXPIRED_ACCOUNT);
  await expectSignInScreen(page);
});

// As text: e2e has no DOM types.
const REFUSING_STORAGE = `
  for (const name of ['getItem', 'setItem', 'removeItem', 'clear', 'key']) {
    const original = Storage.prototype[name];
    Storage.prototype[name] = function (...args) {
      if (this === window.localStorage) throw new DOMException('refused', 'SecurityError');
      return original.apply(this, args);
    };
  }
`;

test('idle-sign-out/AC-50: without usable storage and a blocked sign-out the sign-in screen stays, and signing in works', async ({
  context,
  page,
}) => {
  await context.addInitScript({ content: REFUSING_STORAGE });
  await blockSignOut(context);
  const user = await onAccount(page);

  await passTheEnd(context);
  await expect(page).toHaveURL(EXPIRED_ACCOUNT);
  await context.clock.runFor(10_000);
  await expect(page).toHaveURL(EXPIRED_ACCOUNT);
  await expectSignInScreen(page);

  await signInHere(page, user);

  await expect(page).toHaveURL(new RegExp(`${accountPaths.account}$`));
  await expect(nameOn(page)).toBeVisible();
});
