import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { openDesignSystem } from './support/design-system.ts';
import { signIn } from './support/own-account.ts';
import { coreTexts } from './support/language.ts';

// Spec semantische-tokens/AC-16: the open sheet dialog (main menu on a narrow screen) uses --motion-normal (0,2 s);
// with prefers-reduced-motion the global rule sets every transition to 0 s (the AC demands ≤ 0,01 ms). The sheet only
// exists below md, and upright a phone has the bottom menu (spec schillen, part D), so on a phone on its side.
async function openSheet(page: Page) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await openDesignSystem(page);
  await page.locator('header').getByRole('button', { name: coreTexts.openMenu }).click();
  const sheet = page.getByRole('dialog', { name: coreTexts.mainMenu });
  await expect(sheet.getByRole('link').first()).toBeVisible();
  return sheet;
}

// Computed transition-duration (a list, one value per transition property) with every value ≤ 0,01 ms: Chromium
// writes 0.01ms as 1e-05s.
const AT_MOST_HUNDREDTH_MS = /^(?:(?:0|1e-05|0\.00001)s(?:,\s*|$))+$/;

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test.describe('semantic tokens: motion on a phone on its side', () => {
  test.use({ viewport: { width: 667, height: 375 } });

  test('semantische-tokens/AC-16: the open sheet dialog takes 0,2 s', async ({ page }) => {
    // playwright.config.ts sets reducedMotion to reduce by default; this test measures without that preference.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const sheet = await openSheet(page);
    await expect(sheet).toHaveCSS('transition-duration', '0.2s');
    await scanAxe(page);
  });

  test('semantische-tokens/AC-16: with reducedMotion reduce the duration is ≤ 0,01 ms', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const sheet = await openSheet(page);
    await expect(sheet).toHaveCSS('transition-duration', AT_MOST_HUNDREDTH_MS);
    await scanAxe(page);
  });
});
