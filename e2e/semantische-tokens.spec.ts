import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { openDesignSystem } from './support/design-system.ts';
import { signIn } from './support/eigen-account.ts';
import { coreTexts } from './support/language.ts';

// Spec semantische-tokens/AC-8 and AC-17: this suite runs in `pnpm ui:check`, which also compares screenshot baselines;
// AC-17 also checks that the status examples are in the catalogue, with axe in light and dark.
// Spec designsystem-toolbox: the status examples are in "Notices and status".
async function openCatalog(page: Page) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await openDesignSystem(page, '?vak=meldingen');
}

async function expectStatusExamples(page: Page) {
  for (const text of ['Completed', 'Expires soon', 'Changes saved.', 'Your session expires in 5 minutes.'])
    await expect(page.getByText(text, { exact: true })).toBeVisible();
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

for (const width of [375, 1280]) {
  test.describe(`semantische tokens op ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('semantische-tokens/AC-17: statusvoorbeelden staan in de catalogus, axe schoon in licht en donker', async ({
      page,
    }) => {
      await openCatalog(page);
      await expectStatusExamples(page);
      await scanAxe(page);

      await page.getByRole('button', { name: coreTexts.darkTheme }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expectStatusExamples(page);
      await scanAxe(page);
    });
  });
}
