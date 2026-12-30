import { expect, test, type Page } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount, PASSWORD, freshTotpFor, type TestAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { coreTexts, escapeRegExp } from './support/language.ts';

// Accessible shell against the real stack: page title per screen (WCAG 2.4.2), skip link as the first
// Tab stop (2.4.1) and the focus to the h1 after a route change (2.4.3).

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

// The start of the document title of the screen with this heading.
const titleOf = (heading: string): RegExp => new RegExp(`^${escapeRegExp(heading)} · `);

async function signInAsAdmin(page: Page, admin: TestAccount): Promise<void> {
  await page.getByLabel(copy.login.email).fill(admin.email);
  await page.getByLabel(copy.login.passwordLabel).fill(PASSWORD);
  await page.getByRole('button', { name: copy.login.submit }).click();
  await page.getByLabel(copy.totp.code, { exact: true }).fill(freshTotpFor(admin.totpSecret ?? ''));
  await page.getByRole('button', { name: copy.totp.submit }).click();
}

test('title per screen, skip link and focus after navigating', async ({ page }) => {
  await page.goto(accountPaths.login);
  await expect(page).toHaveTitle(titleOf(copy.login.title));

  const admin = await createAccount('admin', { totp: true });
  await signInAsAdmin(page, admin);
  await expect(page.getByRole('heading', { level: 1, name: copy.dashboard.title })).toBeVisible();
  await expect(page).toHaveTitle(titleOf(copy.dashboard.title));

  // Freshly loaded page: the first Tab lands on the skip link, Enter puts the focus in the content.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: copy.dashboard.title })).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: coreTexts.skipToContent });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  await expect(page).not.toHaveURL(/#/);

  // The links to Accounts and Design system are on the dashboard; back via the main menu.
  const main = page.getByRole('main');
  await main.getByRole('link', { name: copy.dashboard.accounts }).click();
  await expect(page.getByRole('heading', { level: 1, name: copy.accounts.title })).toBeFocused();
  await expect(page).toHaveTitle(titleOf(copy.accounts.title));

  await page
    .getByRole('navigation', { name: coreTexts.mainMenu })
    .getByRole('link', { name: copy.nav.dashboard })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: copy.dashboard.title })).toBeFocused();

  // A lazy route (/design-system, own chunk): there too the focus goes to the h1 as soon as the screen is there.
  await main.getByRole('link', { name: copy.dashboard.designSystem }).click();
  const designSystemHeading = page.getByRole('heading', { level: 1, name: copy.designSystem.title });
  await expect(designSystemHeading).toBeVisible();
  await expect(designSystemHeading).toBeFocused();
  await expect(page).toHaveTitle(titleOf(copy.designSystem.title));
});

test('a focus lost after the first Tab does not jump back to the h1', async ({ page }) => {
  const admin = await createAccount('admin', { totp: true });
  await page.goto(accountPaths.login);
  await signInAsAdmin(page, admin);
  await page.getByRole('main').getByRole('link', { name: copy.dashboard.accounts }).click();
  const heading = page.getByRole('heading', { level: 1, name: copy.accounts.title });
  await expect(heading).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(heading).not.toBeFocused();
  // The focus is lost and the screen changes, both within the two seconds in which the shell waits for a late h1.
  await page.evaluate(`(async () => {
    document.activeElement.blur();
    document.querySelector('main').append(document.createElement('p'));
    await new Promise((resolve) => setTimeout(resolve));
  })()`);
  await expect(page.locator('body')).toBeFocused();
});

// Spec release-versie, addendum: version (and build if the server gives one) in the shell footer, equal to
// GET /api/health.
test('release-versie/AC-13: the footer shows the version from /api/health and axe finds nothing', async ({ page }) => {
  const admin = await createAccount('admin', { totp: true });
  await page.goto(accountPaths.login);
  await signInAsAdmin(page, admin);
  await expect(page.getByRole('heading', { level: 1, name: copy.dashboard.title })).toBeVisible();

  const health = await page.request.get('/api/health');
  expect(health.ok()).toBe(true);
  const body: unknown = await health.json();
  expect(body).toMatchObject({ ok: true, version: expect.any(String) });
  const version = String(Reflect.get(Object(body), 'version'));
  const build: unknown = Reflect.get(Object(body), 'build');
  const expected = coreTexts.buildInfo(version, typeof build === 'string' ? build.slice(0, 7) : undefined);

  await expect(page.getByRole('contentinfo')).toHaveText(expected);
  await scanAxe(page);
});
