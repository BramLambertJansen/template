import { expect, test, type Page } from '@playwright/test';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';
import { coreTexts } from './support/language.ts';

// Offline notice and print styles of the AppShell (spec offline-en-print, AC-14) against the real stack. emulateMedia
// fires no beforeprint: only the layout here; app-shell-print.test.tsx tests the light theme when printing (AC-12).
const OFFLINE = coreTexts.offline;
const BACK_ONLINE = coreTexts.backOnline;

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

// As text: e2e has no DOM types.
async function widthOf(page: Page, selector: string): Promise<number> {
  return page.evaluate<number>(`document.querySelector('${selector}').getBoundingClientRect().width`);
}

async function expectPrintLayout(page: Page): Promise<void> {
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('link', { name: coreTexts.skipToContent, includeHidden: true })).toHaveCSS(
    'display',
    'none',
  );
  await expect(page.locator('aside').first()).toHaveCSS('display', 'none');
  await expect(page.locator('header').first()).toHaveCSS('display', 'none');
  await expect(page.getByText(OFFLINE, { exact: true })).toHaveCSS('display', 'none');
  await expect(page.locator('.z-toast').first()).toHaveCSS('display', 'none');
  const main = await widthOf(page, 'main');
  const body = await widthOf(page, 'body');
  expect(Math.abs(main - body)).toBeLessThanOrEqual(1);

  await page.emulateMedia({ media: 'screen' });
  await expect(page.locator('header').first()).toBeVisible();
}

test('offline-en-print/AC-14: offline notice, recovery and print layout at 1280 and 375 px', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const admin = await createAccount('admin', { totp: true });
  await signIn(page, admin);
  await expect(page.getByRole('heading', { level: 1, name: copy.dashboard.title })).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByRole('status').filter({ hasText: OFFLINE })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole('status').filter({ hasText: BACK_ONLINE })).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByRole('status').filter({ hasText: OFFLINE })).toBeVisible();
  await expectPrintLayout(page);

  await page.setViewportSize({ width: 375, height: 900 });
  await expectPrintLayout(page);
  await context.setOffline(false);
});
