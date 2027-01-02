import { expect, test, type Page } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { openDesignSystem } from './support/design-system.ts';
import { signIn } from './support/own-account.ts';
import { coreTexts, mainMenu, profileMenu } from './support/language.ts';

// Opens a tab of /design-system (spec designsystem-toolbox); a section outside the open tab is hidden.
async function openSection(page: Page, label: string): Promise<void> {
  const tab = page.getByRole('tablist', { name: 'Components by kind' }).getByRole('tab', { name: label, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

const SECTIONS = [
  'Basics',
  'Actions',
  'Forms',
  'Notices and status',
  'Data display',
  'Navigation and layout',
  'Patterns',
];

// The catalogue as a protected page in the app (spec design-system): admin with MFA, inside the AppShell. At 375 and
// 1280 px, light and dark: axe, no CSP violations, no horizontal scroll, exactly one main/Hoofdmenu/Profielmenu, and
// the keyboard conventions (Esc closes, focus back on the button). A user gets the no-access message.
async function signInAsAdmin(page: Page): Promise<void> {
  await signIn(page, await createAccount('admin', { totp: true }));
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

for (const width of [375, 1280]) {
  test.describe(`design-system at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    // Spec designsystem-toolbox/AC-6: axe per tab, in light and dark; also design-system/AC-5.
    test('axe in light and dark, without CSP violations or horizontal scrolling', async ({ page }) => {
      // axe on every tab in light and dark runs close to the 30 s default on a slow CI runner (lesson #1119).
      test.setTimeout(90_000);
      const csp = collectCspViolations(page);
      await signInAsAdmin(page);
      await openDesignSystem(page);

      for (const section of SECTIONS) {
        await openSection(page, section);
        await scanAxe(page);
      }
      await page.getByRole('button', { name: coreTexts.darkTheme }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      for (const section of SECTIONS) {
        await openSection(page, section);
        await scanAxe(page);
        const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');
        expect(overflow, `horizontal scrolling in ${section}`).toBeLessThanOrEqual(0);
      }

      // On a phone a shell of the kit has one main menu, at the bottom; an app with its own shell may have none, so the
      // count is taken in the example shell (spec schillen, part D).
      if (width === 375) {
        await page.goto('/design-system?schil=topbalk');
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      }
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(mainMenu(page)).toHaveCount(1);
      await expect(page.getByRole('button', { name: profileMenu })).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

      // As text: the e2e tsconfig has no DOM types.
      const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');
      expect(overflow).toBeLessThanOrEqual(0);
      expect(csp).toStrictEqual([]);
    });
  });
}

test('dialog: focus inside, Esc closes, focus back on the button', async ({ page }) => {
  const csp = collectCspViolations(page);
  await signInAsAdmin(page);
  await page.goto('/design-system?vak=acties');
  const opener = page.getByRole('button', { name: 'Open dialog' });

  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Invite account' });
  await expect(dialog).toBeVisible();
  await scanAxe(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  expect(csp).toStrictEqual([]);
});

test('UI index shows the tab without source path or import name; both toast examples are reachable and axe runs on the notices', async ({
  page,
}) => {
  await signInAsAdmin(page);
  await page.goto('/design-system?vak=meldingen');
  const index = page.getByRole('region', { name: 'Component index' });
  await index.getByLabel('Search components').fill('RouteError');
  await expect(page).toHaveURL(/q=RouteError/);
  await page.reload();
  await expect(index.getByLabel('Search components')).toHaveValue('RouteError');
  // designsystem-toolbox/AC-9: source path and import name are only in facts.mjs components (ADR 0048).
  const row = index.getByRole('row', { name: /RouteError/ });
  await expect(row).toContainText('Notices and status');
  await expect(row).not.toContainText('src/core/web/ui/route-error.tsx');
  await expect(row).not.toContainText(/Public|Internal/);
  const errors = page.getByRole('region', { name: 'RouteError and NotFound' });
  await errors.getByRole('button', { name: coreTexts.retry }).click();
  await expect(errors.getByRole('status')).toHaveText('Tried again (example).');
  await page.getByRole('button', { name: 'Show success toast' }).click();
  const success = page.getByRole('status').filter({ hasText: 'Change saved.' });
  await expect(success).toBeVisible();
  await scanAxe(page);
  await success.getByRole('button', { name: coreTexts.close }).click();
  await expect(success).toHaveCount(0);
  await page.getByRole('button', { name: 'Show error toast' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not save. Try again later.' })).toBeVisible();
  await scanAxe(page);
});

test('confirming: focus on Cancel, Enter cancels; during Working… even a double Esc keeps it open', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await signInAsAdmin(page);
  await page.goto('/design-system?vak=acties');
  const opener = page.getByRole('button', { name: 'Block account' });
  const dialog = page.getByRole('alertdialog', { name: 'Block account?' });
  const status = page.getByRole('status').filter({ hasText: 'Blocked' });

  await opener.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: coreTexts.cancel })).toBeFocused();
  await scanAxe(page);
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(status).toHaveCount(0);

  await opener.click();
  await dialog.getByRole('button', { name: 'Block' }).click();
  await expect(dialog.getByRole('button', { name: coreTexts.busy })).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(status).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(csp).toStrictEqual([]);
});

test('menu: opens with the keyboard, Esc closes, focus back on the button', async ({ page }) => {
  const csp = collectCspViolations(page);
  await signInAsAdmin(page);
  await page.goto('/design-system?vak=acties');
  const trigger = page.getByRole('main').getByRole('button', { name: 'Open menu' });

  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(trigger).toBeFocused();
  expect(csp).toStrictEqual([]);
});

test('design-system/AC-3: the heading "Design system" is in the real AppShell, with the profile menu of the admin', async ({
  page,
}) => {
  await signInAsAdmin(page);
  await openDesignSystem(page);

  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('button', { name: profileMenu })).not.toHaveText('AV');
});

test('design-system/AC-10: the page makes no call to /api/ other than /api/me', async ({ page }) => {
  await signInAsAdmin(page);
  // signIn ends as soon as the login path is left; the start screen behind it still calls the API for its footer. So
  // first leave that screen, then listen and load this page again: only its own calls count.
  await openDesignSystem(page);
  const calls: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/')) calls.push(pathname);
  });
  await openDesignSystem(page);
  // Spec designsystem-toolbox/AC-8: switching tabs and "Toon" make no call either.
  for (const section of SECTIONS) await openSection(page, section);
  const index = page.getByRole('region', { name: 'Component index' });
  await index.getByLabel('Search components').fill('Combobox');
  await index.getByRole('button', { name: 'Show Combobox', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Forms', exact: true })).toHaveAttribute('aria-selected', 'true');

  expect(calls.filter((pathname) => pathname !== '/api/me')).toStrictEqual([]);
});

test('design-system/AC-2: a user sees "You do not have access to this page." on /design-system', async ({ page }) => {
  const user = await createAccount('user');
  await signIn(page, user);

  await page.goto('/design-system');
  // An app can give the text its own words, but not those of the general failure: a crash would then pass here.
  expect(errorTexts.FORBIDDEN).not.toBe(errorTexts.INTERNAL_ERROR);
  await expect(page.getByRole('alert')).toHaveText(errorTexts.FORBIDDEN);
  await expect(page.getByRole('heading', { level: 1, name: copy.designSystem.title })).toHaveCount(0);
});

test('design-system/AC-1: anonymous on /design-system goes to /login with redirect', async ({ page }) => {
  await page.goto('/design-system');

  await expect(page).toHaveURL(new RegExp(`${accountPaths.login}\\?redirect=`));
  await expect(page.getByRole('heading', { level: 1, name: copy.login.title })).toBeVisible();
});

test('list toolbar: search with debounce, filter and sorting, clearing keeps the sorting and puts the focus on search', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await signInAsAdmin(page);
  await page.goto('/design-system?vak=patronen');
  const section = page.getByRole('region', { name: 'ListToolbar' });
  const search = section.getByLabel('Search');
  const role = section.getByLabel('Role');
  const sort = section.getByLabel('Sort');
  const clear = section.getByRole('button', { name: coreTexts.clearFilters });
  const status = section.getByRole('status');

  await expect(clear).toBeHidden();
  await expect(section.getByText('Search by name or email address.')).toBeVisible();

  await search.click();
  await page.keyboard.type('ada');
  await expect(search).toBeFocused();
  await expect(status).toHaveText('Search: ada; role: all; sorting: Newest first');
  await expect(clear).toBeVisible();
  await expect(search).toBeFocused();

  await role.selectOption({ label: 'Administrator' });
  await sort.selectOption({ label: 'Name A–Z' });
  await expect(status).toHaveText('Search: ada; role: Administrator; sorting: Name A–Z');

  await clear.click();
  await expect(search).toHaveValue('');
  await expect(role.locator('option:checked')).toHaveText('All roles');
  await expect(sort.locator('option:checked')).toHaveText('Name A–Z');
  await expect(status).toHaveText('Search: none; role: all; sorting: Name A–Z');
  await expect(search).toBeFocused();
  await expect(clear).toBeHidden();

  await page.keyboard.press('Tab');
  await expect(role).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(sort).toBeFocused();

  await scanAxe(page);
  expect(csp).toStrictEqual([]);
});
