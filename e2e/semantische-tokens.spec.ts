import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { signIn } from './support/eigen-account.ts';

// Spec semantische-tokens/AC-6: with theme.css without an override the default equals the current Tailwind values.
// A Button is 44 px high (--density-control via --control-h) and body has 16 px (--type-base), in light and dark.
// Spec semantische-tokens/AC-8 and AC-17: this suite runs in `pnpm ui:check`, which also compares screenshot baselines;
// AC-17 also checks that the status examples are in the catalogue, with axe in light and dark.
// Spec designsystem-toolbox: the button is in "Acties", the status examples in "Meldingen en status".
async function openCatalog(page: Page, vak: 'acties' | 'meldingen') {
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto(`/design-system?vak=${vak}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible();
}

async function expectDefaults(page: Page) {
  await expect(page.getByRole('button', { name: 'Dialoog openen' })).toHaveCSS('min-height', '44px');
  await expect(page.locator('body')).toHaveCSS('font-size', '16px');
}

async function expectStatusExamples(page: Page) {
  for (const text of [
    'Voltooid',
    'Verloopt binnenkort',
    'Wijzigingen opgeslagen.',
    'Je sessie verloopt over 5 minuten.',
  ])
    await expect(page.getByText(text, { exact: true })).toBeVisible();
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

for (const width of [375, 1280]) {
  test.describe(`semantische tokens op ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('semantische-tokens/AC-6: Button 44 px hoog en body 16 px, in licht en donker', async ({ page }) => {
      await openCatalog(page, 'acties');
      await expectDefaults(page);
      await scanAxe(page);

      await page.getByRole('button', { name: 'Donker thema' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expectDefaults(page);
      await scanAxe(page);
    });

    test('semantische-tokens/AC-17: statusvoorbeelden staan in de catalogus, axe schoon in licht en donker', async ({
      page,
    }) => {
      await openCatalog(page, 'meldingen');
      await expectStatusExamples(page);
      await scanAxe(page);

      await page.getByRole('button', { name: 'Donker thema' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expectStatusExamples(page);
      await scanAxe(page);
    });
  });
}
