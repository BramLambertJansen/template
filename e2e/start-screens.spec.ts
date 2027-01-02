import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, PASSWORD, freshTotpFor, type TestAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { axeAtBothWidths as axeAtBothAccountWidths, signIn as signInFresh } from './support/own-account.ts';
import { accountPaths } from '../src/shared/account.ts';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy, roleLabels } from '../src/web/copy/ui.ts';
import { devTexts } from '../src/web/dev/texts.ts';
import { coreTexts, mainMenu, profileMenu } from './support/language.ts';

// The start screens, the menu and the layout of the app after signing in (spec accountbeheer, AC-2, AC-3, AC-7 and AC-10;
// spec eigen-account, AC-1 and AC-2), split from the account specs (spec account-module, "Closing (PR 7)"): they are of
// the app, which changes or deletes them with its own screens. CSP on, axe at 375/1280 px.

// On horizontal scroll: the outermost elements sticking out of view on the right, with their width and their parent's.
const overflowReport = `(() => {
  const describe = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + '.' + [...el.classList].join('.');
  const wide = [...document.body.querySelectorAll('*')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5);
  return {
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    elements: wide
      .filter((el) => !wide.includes(el.parentElement))
      .map((el) => describe(el) + ' ' + Math.round(el.getBoundingClientRect().width) + 'px in ' +
        describe(el.parentElement) + ' ' + Math.round(el.parentElement.getBoundingClientRect().width) + 'px, ' +
        getComputedStyle(el).overflowX),
  };
})()`;

async function axeAtBothWidths(page: Page): Promise<void> {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
    const { overflow, elements } = await page.evaluate<{ overflow: number; elements: string[] }>(overflowReport);
    expect(overflow, `horizontal scrolling at ${String(width)} px: ${elements.join(' | ')}`).toBeLessThanOrEqual(0);
  }
}

async function signIn(page: Page, account: { email: string }, password = PASSWORD): Promise<void> {
  await page.getByLabel(copy.login.email).fill(account.email);
  await page.getByLabel(copy.login.passwordLabel).fill(password);
  await page.getByRole('button', { name: copy.login.submit }).click();
}

async function signInAsAdmin(page: Page, admin: TestAccount): Promise<void> {
  await page.goto(accountPaths.login);
  await signIn(page, admin);
  await page.getByLabel(copy.totp.code, { exact: true }).fill(freshTotpFor(admin.totpSecret ?? ''));
  await page.getByRole('button', { name: copy.totp.submit }).click();
  await expect(page.getByRole('heading', { level: 1, name: copy.dashboard.title })).toBeVisible();
}

async function openAccount(page: Page): Promise<void> {
  await page.getByRole('button', { name: profileMenu }).click();
  await page.getByRole('menuitem', { name: copy.menu.account }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(copy.account.title);
}

const heading = (page: Page) => page.getByRole('heading', { level: 1 });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('accounts/AC-2 and accounts/AC-10: a user signs in, sees Home and signs out; after that the session is gone', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  const user = await createAccount('user', { name: 'Gert Guest' });
  await page.goto(accountPaths.login);
  await signIn(page, user);

  await expect(heading(page)).toHaveText(copy.home.title);
  await expect(page).toHaveURL(/\/$/);
  await expect(mainMenu(page).getByRole('link')).toHaveText([copy.nav.home, copy.nav.files]);
  await expect(page.getByRole('button', { name: profileMenu })).toHaveText('GG');
  await axeAtBothWidths(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: profileMenu }).click();
  await page.getByRole('menuitem', { name: copy.menu.logout }).click();
  await expect(heading(page)).toHaveText(copy.login.title);
  expect((await page.request.get('/api/me')).status()).toBe(401);
  expect(csp).toStrictEqual([]);
});

test('account-module/AC-38: if the sign-in client does not load when signing out, the session stays; after a reload it does work', async ({
  page,
}) => {
  const user = await createAccount('user');
  await page.goto(accountPaths.login);
  await signIn(page, user);
  await expect(heading(page)).toHaveText(copy.home.title);

  // The Vite dev server serves the client as one module request.
  const client = (url: URL) => url.pathname.endsWith('/src/core/web/lib/auth.ts');
  const blocked: string[] = [];
  await page.route(client, (route) => {
    blocked.push(route.request().url());
    return route.abort();
  });
  await page.goto('/');
  await expect(heading(page)).toHaveText(copy.home.title);
  await page.getByRole('button', { name: profileMenu }).click();
  await page.getByRole('menuitem', { name: copy.menu.logout }).click();

  await expect(page.getByRole('alert')).toHaveText(copy.signOut.notLoaded);
  expect(blocked.length, 'the blocked request for the client').toBeGreaterThan(0);
  await expect(page).toHaveURL(/\/$/);
  expect((await page.request.get('/api/me')).status()).toBe(200);
  await axeAtBothWidths(page);
  // The page did not reload by itself: the message is still there.
  await expect(page.getByRole('alert')).toBeVisible();

  await page.unroute(client);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.reload();
  await page.getByRole('button', { name: profileMenu }).click();
  await page.getByRole('menuitem', { name: copy.menu.logout }).click();
  await expect(heading(page)).toHaveText(copy.login.title);
  await expect(page).toHaveURL(new RegExp(`${accountPaths.login}$`));
  expect((await page.request.get('/api/me')).status()).toBe(401);
});

test('accounts/AC-3: an admin with TOTP lands on the dashboard with the Accounts link after password and code', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin', { totp: true });
  await page.goto(accountPaths.login);
  await signIn(page, admin);

  await expect(heading(page)).toHaveText(copy.totp.title);
  await axeAtBothWidths(page);
  await page.getByLabel(copy.totp.code, { exact: true }).fill(freshTotpFor(admin.totpSecret ?? ''));
  await page.getByRole('button', { name: copy.totp.submit }).click();

  await expect(heading(page)).toHaveText(copy.dashboard.title);
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('link', { name: copy.dashboard.accounts })).toBeVisible();
  await axeAtBothWidths(page);
  expect(csp).toStrictEqual([]);
});

test('AC-7: a user on /admin sees the spec text and gets FORBIDDEN from the API', async ({ page }) => {
  const user = await createAccount('user');
  await page.goto(accountPaths.login);
  await signIn(page, user);
  await expect(heading(page)).toHaveText(copy.home.title);

  await page.goto('/admin');
  await expect(page.getByRole('alert')).toHaveText(errorTexts.FORBIDDEN);
  const response = await page.request.get('/api/accounts');
  expect([response.status(), await response.json()]).toMatchObject([403, { code: 'FORBIDDEN' }]);
});

test('dev role switcher: on every screen a tab on the right that opens a panel with the roles', async ({ page }) => {
  const user = await createAccount('user');
  await page.goto(accountPaths.login);
  const tab = page.getByRole('button', { name: devTexts.open });
  await expect(tab).toBeVisible();

  await signIn(page, user);
  await expect(heading(page)).toHaveText(copy.home.title);
  await expect(tab).toBeVisible();
  await tab.click();
  const panel = page.getByRole('complementary', { name: devTexts.panel });
  await expect(panel.getByRole('button', { name: roleLabels.user })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('button', { name: roleLabels.admin })).toHaveAttribute('aria-pressed', 'false');
  await scanAxe(page);
  await page.keyboard.press('Escape');
  await expect(tab).toBeFocused();
  await expect(tab).toHaveAttribute('aria-expanded', 'false');
});

test('narrow screen: the main menu slides over the screen from the left; Esc, the strip next to it and a link close it', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  const user = await createAccount('user');
  // A phone on its side: upright it has the bottom menu instead of the menu button (spec schillen, part D).
  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto(accountPaths.login);
  await signIn(page, user);
  await expect(heading(page)).toHaveText(copy.home.title);
  const opener = page.getByRole('button', { name: coreTexts.openMenu });
  const sheet = page.getByRole('dialog', { name: coreTexts.mainMenu });

  await opener.click();
  // Exact: the name of the app above the items is a link too.
  await expect(sheet.getByRole('link', { name: copy.nav.home, exact: true })).toBeVisible();
  // Against the left edge, full height, with a strip of the page on the right. Poll: sliding in takes 200 ms (a
  // measurement during the transition gave x = -288 in CI).
  await expect.poll(async () => sheet.boundingBox()).toMatchObject({ x: 0, y: 0, height: 375 });
  expect((await sheet.boundingBox())?.width).toBeLessThan(375);
  await scanAxe(page);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.click();
  await page.mouse.click(500, 190);
  await expect(sheet).toBeHidden();

  await opener.click();
  await sheet.getByRole('link', { name: copy.nav.home, exact: true }).click();
  await expect(sheet).toBeHidden();
  expect(csp).toStrictEqual([]);
});

test('theme switch in the topbar: dark stays after a reload, axe in dark; a link to the design system, no sidebar item', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin', { totp: true });
  await signInAsAdmin(page, admin);
  const toggle = page.getByRole('banner').getByRole('button', { name: coreTexts.darkTheme });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await axeAtBothWidths(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(mainMenu(page).getByRole('link', { name: copy.dashboard.designSystem })).toHaveCount(0);
  await page.getByRole('link', { name: copy.dashboard.designSystem }).click();
  await expect(page).toHaveURL(/\/design-system$/);
  await expect(page.getByRole('heading', { level: 1, name: copy.designSystem.title })).toBeVisible();
  expect(csp).toStrictEqual([]);
});

test('eigen-account/AC-1 and eigen-account/AC-2: through the profile menu to /account; changing the name carries through to the menu and /api/me', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  const user = await createAccount('user', { name: 'Gert Guest' });
  await signInFresh(page, user);
  await openAccount(page);
  await expect(page).toHaveURL(new RegExp(`${accountPaths.account}$`));
  await axeAtBothAccountWidths(page);

  const name = page.getByRole('textbox', { name: copy.account.name.label });
  await expect(name).toHaveValue('Gert Guest');
  await name.fill('New Name');
  await name.press('Enter');

  await expect(page.getByRole('status')).toHaveText(copy.account.name.saved);
  await expect(page.getByRole('button', { name: profileMenu })).toHaveText('NN');
  expect(await (await page.request.get('/api/me')).json()).toMatchObject({ name: 'New Name' });
  expect(csp).toStrictEqual([]);
});
