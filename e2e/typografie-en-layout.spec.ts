import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { openDesignSystem } from './support/design-system.ts';
import { signIn } from './support/eigen-account.ts';
import { coreTexts } from './support/language.ts';

// Spec typografie-en-layout/AC-11: the examples of Text, Heading, Stack and Inline on /design-system are axe-clean in
// light and dark. This suite runs in `pnpm ui:check`.
async function openCatalog(page: Page) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await openDesignSystem(page, '?vak=layout');
  await expect(page.getByRole('heading', { name: 'Text, Heading, Stack and Inline' })).toBeVisible();
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('typografie-en-layout/AC-11: typografie- en layoutvoorbeelden zijn axe-schoon in licht en donker', async ({
  page,
}) => {
  await openCatalog(page);
  await scanAxe(page);

  await page.getByRole('button', { name: coreTexts.darkTheme }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await scanAxe(page);
});
