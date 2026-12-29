import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { coreTexts } from './support/language.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { openDesignSystem } from './support/design-system.ts';
import { signIn } from './support/eigen-account.ts';

// Spec kit-and-app-parts, AC-43: the accessible shell on a kit screen. e2e/shell.spec.ts and offline-en-print.spec.ts
// prove the same on the home page, which an app may replace; they are seed and this spec is kit.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const heading = (page: Page) => page.getByRole('heading', { level: 1, name: copy.designSystem.title, exact: true });
// The column of the shell, not every <aside>: the panel of the dev role switcher is one too.
const sideMenu = (page: Page) => page.locator('xpath=//aside[following-sibling::div[.//main]]');

async function expectSkipLink(page: Page): Promise<void> {
  await page.reload();
  await expect(heading(page)).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: coreTexts.skipToContent });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page).not.toHaveURL(/#/);
}

async function expectFocusAfterNavigation(page: Page): Promise<void> {
  await openDesignSystem(page, '?vak=layout');
  const breadcrumbs = page.getByRole('navigation', { name: 'Example breadcrumbs' });
  await breadcrumbs.getByRole('link', { name: 'Accounts' }).click();
  await expect(page.getByRole('heading', { level: 1, name: copy.accounts.title, exact: true })).toBeFocused();
  await page.goBack();
  await expect(heading(page)).toBeFocused();
  await expect.poll(async () => (await page.title()).startsWith(copy.designSystem.title)).toBe(true);
}

async function expectOfflineNotice(page: Page, context: BrowserContext): Promise<void> {
  await context.setOffline(true);
  await expect(page.getByRole('status').filter({ hasText: coreTexts.offline })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole('status').filter({ hasText: coreTexts.backOnline })).toBeVisible();
}

// As text: e2e has no DOM types.
async function widthOf(page: Page, selector: string): Promise<number> {
  return page.evaluate<number>(`document.querySelector('${selector}').getBoundingClientRect().width`);
}

async function expectPrintLayout(page: Page): Promise<void> {
  await page.emulateMedia({ media: 'print' });
  const skip = page.getByRole('link', { name: coreTexts.skipToContent, includeHidden: true });
  await expect(skip).toHaveCSS('display', 'none');
  await expect(sideMenu(page)).toHaveCSS('display', 'none');
  await expect(page.locator('header').first()).toHaveCSS('display', 'none');
  await expect(page.getByText(coreTexts.offline, { exact: true })).toHaveCSS('display', 'none');
  await expect(page.locator('.z-toast').first()).toHaveCSS('display', 'none');
  expect(Math.abs((await widthOf(page, 'main')) - (await widthOf(page, 'body')))).toBeLessThanOrEqual(1);
  await page.emulateMedia({ media: 'screen' });
  await expect(page.locator('header').first()).toBeVisible();
}

for (const width of [375, 1280]) {
  test(`kit-app-parts/AC-43: /design-system at ${String(width)} px: skip link, focus, offline and print`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page, await createAccount('admin', { totp: true }));
    await openDesignSystem(page);
    await expectSkipLink(page);
    await expectFocusAfterNavigation(page);
    await scanAxe(page);
    await expectOfflineNotice(page, context);
    await context.setOffline(true);
    await expect(page.getByRole('status').filter({ hasText: coreTexts.offline })).toBeVisible();
    await expectPrintLayout(page);
    await context.setOffline(false);
  });
}
