import { expect, test } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { clientIpHeaders, createAccount, PASSWORD, freshTotpFor } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';

// Accessible shell (roadmap 3f) against the real stack: page title per screen (WCAG 2.4.2), skip link as the first
// Tab stop (2.4.1) and the focus to the h1 after a route change (2.4.3).

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('titel per scherm, skip-link en focus na navigeren', async ({ page }) => {
  await page.goto(accountPaths.login);
  await expect(page).toHaveTitle(/^Inloggen · /);

  const admin = await createAccount('admin', { totp: true });
  await page.getByLabel('E-mailadres').fill(admin.email);
  await page.getByLabel('Wachtwoord').fill(PASSWORD);
  await page.getByRole('button', { name: 'Inloggen' }).click();
  await page.getByLabel('Code', { exact: true }).fill(freshTotpFor(admin.totpSecret ?? ''));
  await page.getByRole('button', { name: 'Bevestigen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page).toHaveTitle(/^Dashboard · /);

  // Freshly loaded page: the first Tab lands on the skip link, Enter puts the focus in the content.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Naar de inhoud' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  await expect(page).not.toHaveURL(/#/);

  // The links to Accounts and Design system are on the dashboard; back via the main menu.
  const main = page.getByRole('main');
  await main.getByRole('link', { name: 'Accounts' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Accounts' })).toBeFocused();
  await expect(page).toHaveTitle(/^Accounts · /);

  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeFocused();

  // A lazy route (/design-system, own chunk): there too the focus goes to the h1 as soon as the screen is there.
  await main.getByRole('link', { name: 'Design system' }).click();
  const designSystemHeading = page.getByRole('heading', { level: 1, name: 'Design system' });
  await expect(designSystemHeading).toBeVisible();
  await expect(designSystemHeading).toBeFocused();
  await expect(page).toHaveTitle(/^Design system · /);
});

// Spec release-versie, addendum: version (and build if the server gives one) in the shell footer, equal to
// GET /api/health.
test('release-versie/AC-13: de voet toont de versie uit /api/health en axe vindt niets', async ({ page }) => {
  const admin = await createAccount('admin', { totp: true });
  await page.goto(accountPaths.login);
  await page.getByLabel('E-mailadres').fill(admin.email);
  await page.getByLabel('Wachtwoord').fill(PASSWORD);
  await page.getByRole('button', { name: 'Inloggen' }).click();
  await page.getByLabel('Code', { exact: true }).fill(freshTotpFor(admin.totpSecret ?? ''));
  await page.getByRole('button', { name: 'Bevestigen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

  const health = await page.request.get('/api/health');
  expect(health.ok()).toBe(true);
  const body: unknown = await health.json();
  expect(body).toMatchObject({ ok: true, version: expect.any(String) });
  const version = String(Reflect.get(Object(body), 'version'));
  const build: unknown = Reflect.get(Object(body), 'build');
  const expected = typeof build === 'string' ? `Versie ${version} · build ${build.slice(0, 7)}` : `Versie ${version}`;

  await expect(page.getByRole('contentinfo')).toHaveText(expected);
  await scanAxe(page);
});
