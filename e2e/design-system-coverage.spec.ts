import { expect, test, type Page } from '@playwright/test';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { signIn } from './support/own-account.ts';
import { coreTexts } from './support/language.ts';

// Opens a tab of /design-system (spec designsystem-toolbox); a section outside the open tab is hidden.
async function openSection(page: Page, label: string): Promise<void> {
  const tab = page.getByRole('tablist', { name: 'Components by kind' }).getByRole('tab', { name: label, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

async function openCatalogue(page: Page) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto('/design-system');
  // The catalogue loads lazily; the same readiness pattern as the existing UI basics tests.
  await page.getByRole('region', { name: 'Component index' }).waitFor();
  await expect(page.getByRole('heading', { level: 1, name: copy.designSystem.title })).toBeVisible();
}

for (const width of [375, 1280]) {
  test.describe(`catalog coverage at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });
    test.beforeEach(async ({ context }) => {
      await context.setExtraHTTPHeaders(clientIpHeaders());
    });

    // ui-data-display/AC-9
    test('every index item has a working, focusable example; the search is kept', async ({ page }) => {
      await openCatalogue(page);
      const index = page.getByRole('region', { name: 'Component index' });
      // Spec designsystem-toolbox/AC-3: the list is collapsed; "Toon" opens the tab of the example and sets the focus.
      await index.getByRole('button', { name: 'List of all components' }).click();
      const rows = index.getByRole('row');
      const controls = index.getByRole('button', { name: /^Show / });
      const count = await controls.count();
      expect(count).toBeGreaterThan(0);
      expect(count).toBe((await rows.count()) - 1);
      // One click and one wait per item: the limit grows with the catalogue, so a new part does not eat the margin of
      // a slow runner.
      test.setTimeout(30_000 + count * 500);
      for (let i = 0; i < count; i++) {
        const button = controls.nth(i);
        const target = await button.getAttribute('aria-controls');
        expect(target).not.toBeNull();
        await button.click();
        await expect(page.locator(`[id="${target ?? ''}"]`)).toBeFocused();
      }
      await index.getByLabel('Search components').fill('FormRadioGroupField');
      await expect(index.getByRole('button', { name: 'Show FormRadioGroupField', exact: true })).toBeVisible();
      await index.getByRole('button', { name: 'Show FormRadioGroupField', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Form: states' })).toBeFocused();
      await expect(page).toHaveURL(/q=FormRadioGroupField/);
      await expect(page).toHaveURL(/vak=formulieren/);
      await expect(page.getByRole('tab', { name: 'Forms', exact: true })).toHaveAttribute('aria-selected', 'true');
    });

    test('local states, adapter validation and pending stay operable in light and dark', async ({ page }) => {
      const csp = collectCspViolations(page);
      await openCatalogue(page);
      await openSection(page, 'Notices and status');
      const asyncSection = page.getByRole('region', { name: 'AsyncView', exact: true });
      await asyncSection.getByLabel('AsyncView state').selectOption('loading');
      await expect(asyncSection.getByRole('status')).toHaveText(coreTexts.loading);
      await asyncSection.getByLabel('AsyncView state').selectOption('error');
      await expect(asyncSection.getByRole('alert')).toBeVisible();
      await scanAxe(page);
      await asyncSection.getByRole('button', { name: coreTexts.retry }).click();
      await expect(asyncSection.getByText('Example loaded.')).toBeVisible();
      await asyncSection.getByLabel('AsyncView state').selectOption('empty');
      await expect(asyncSection.getByText(coreTexts.empty)).toBeVisible();
      await openSection(page, 'Forms');
      const form = page.getByRole('region', { name: 'Form: states' });
      await form.getByRole('button', { name: 'Send example' }).click();
      await expect(form.getByLabel('Notifications')).toHaveAttribute('aria-invalid', 'true');
      await expect(form.getByText('Choose a preference.')).toBeVisible();
      await form.getByLabel('Name', { exact: true }).fill('Ada');
      await form.getByLabel('Role', { exact: true }).selectOption('user');
      await form.getByLabel('Notifications').check();
      await form.getByRole('radio', { name: 'User' }).check();
      await form.getByLabel('Outcome of sending').selectOption('field');
      await form.getByRole('button', { name: 'Send example' }).click();
      await expect(form.getByText(errorTexts.ALREADY_EXISTS)).toBeVisible();
      await form.getByLabel('Outcome of sending').selectOption('server');
      await form.getByRole('button', { name: 'Send example' }).click();
      await expect(form.getByRole('alert')).toBeFocused();
      await form.getByLabel('Outcome of sending').selectOption('pending');
      await form.getByRole('button', { name: 'Send example' }).click();
      await expect(form.getByRole('button', { name: coreTexts.busy })).toBeDisabled();
      await page.getByRole('button', { name: coreTexts.darkTheme }).click();
      await scanAxe(page);
      await form.getByRole('button', { name: 'Finish' }).click();
      await expect(form.getByRole('status')).toHaveText('Example sent.');
      await form.getByRole('button', { name: 'Disable fields' }).click();
      await expect(form.getByLabel('Name', { exact: true })).toBeDisabled();
      await expect(form.getByLabel('Notifications')).toBeDisabled();
      await expect(form.getByRole('radio', { name: 'User' })).toBeDisabled();
      const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');
      expect(overflow).toBeLessThanOrEqual(0);
      expect(csp).toStrictEqual([]);
    });
  });
}
