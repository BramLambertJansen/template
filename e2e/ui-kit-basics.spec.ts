import { expect, test, type Page } from '@playwright/test';
import { copy } from '../src/web/copy/ui.ts';
import { coreTexts } from './support/language.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { signIn } from './support/eigen-account.ts';

// Open a tab of /design-system (spec designsystem-toolbox); a section outside the open tab is hidden.
async function openSection(page: Page, label: string): Promise<void> {
  const tab = page.getByRole('tablist', { name: 'Components by kind' }).getByRole('tab', { name: label, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

async function openCatalog(page: Page) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto('/design-system?vak=formulieren');
  // The route loads its catalogue chunk lazily; wait for the real screen content within the existing test timeout.
  await page.getByRole('region', { name: 'Textarea, Checkbox and RadioGroup' }).waitFor();
  await expect(page.getByRole('heading', { level: 1, name: copy.designSystem.title })).toBeVisible();
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

for (const width of [375, 1280]) {
  test.describe(`UI basics at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });
    // ui-kit-basics/AC-2, ui-kit-basics/AC-3, ui-kit-basics/AC-4, ui-kit-basics/AC-9, ui-kit-basics/AC-10
    test('AC-2/3/4/9/10: native operation, payload, reset and all states with CSP and axe', async ({ page }) => {
      const csp = collectCspViolations(page);
      await openCatalog(page);
      const controls = page.getByRole('region', { name: 'Textarea, Checkbox and RadioGroup' });
      const name = controls.getByLabel('Name', { exact: true });
      const checkbox = controls.getByRole('checkbox', { name: 'Notifications' });
      const user = controls.getByRole('radio', { name: 'User' });
      const admin = controls.getByRole('radio', { name: 'Administrator' });
      await controls.getByRole('button', { name: 'Send' }).click();
      await expect(name).toBeFocused();
      await expect(name).toHaveAttribute('aria-invalid', 'true');
      await expect(controls.getByText('Enter a name.')).toBeVisible();
      await checkbox.focus();
      await page.keyboard.press('Space');
      await expect(checkbox).toBeChecked();
      // One light scan with both the field error and a checked checkbox; disabled/invalid examples are on this page.
      await scanAxe(page);
      await name.fill('Ada\nLovelace');
      await user.focus();
      await page.keyboard.press('ArrowRight');
      await expect(admin).toBeChecked();
      await expect(user).not.toBeChecked();
      await expect(admin).toBeFocused();
      await controls.getByRole('button', { name: 'Send' }).click();
      await expect(controls.locator('output')).toHaveText(
        JSON.stringify({ name: 'Ada\nLovelace', notifications: true, role: 'admin' }),
      );
      await controls.getByRole('button', { name: 'Cancel' }).click();
      await expect(name).toHaveValue('');
      await expect(checkbox).not.toBeChecked();
      await expect(user).toBeChecked();
      await checkbox.locator('..').click();
      await expect(checkbox).toBeChecked();
      const disabled = page.getByRole('region', { name: 'Input fields: disabled' });
      await expect(disabled.getByRole('checkbox')).toBeDisabled();
      const label = disabled.getByRole('checkbox').locator('..');
      await label.scrollIntoViewIfNeeded();
      const bounds = await label.boundingBox();
      if (bounds === null) throw new Error('The checkbox label is not visible.');
      // A real mouse click: locator.click refuses before the browser would activate the label of a disabled input.
      await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await expect(disabled.getByRole('checkbox')).toBeChecked();
      await expect(disabled.getByRole('textbox')).toBeDisabled();
      await expect(disabled.getByRole('radio', { name: 'Administrator' })).toBeDisabled();
      await page.getByRole('button', { name: coreTexts.darkTheme }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await scanAxe(page);
      expect(
        await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth'),
      ).toBeLessThanOrEqual(0);
      expect(csp).toStrictEqual([]);
    });

    // ui-kit-basics/AC-6, ui-kit-basics/AC-7, ui-kit-basics/AC-8
    test('AC-6/7/8: badge, empty action and busy recovery without double activation', async ({ page }) => {
      const csp = collectCspViolations(page);
      await openCatalog(page);
      await openSection(page, 'Notices and status');
      const badges = page.getByRole('region', { name: 'StatusBadge' });
      await expect(badges.getByText('Active', { exact: true })).toBeVisible();
      await expect(badges.getByText('Invited', { exact: true })).toBeVisible();
      await expect(badges.getByText('Blocked', { exact: true })).toBeVisible();
      const empty = page.getByRole('region', { name: 'EmptyState and AsyncView' });
      await empty.getByRole('button', { name: 'Send' }).click();
      await expect(empty.getByRole('status')).toHaveText('Active');
      await openSection(page, 'Actions');
      const buttons = page.getByRole('region', { name: 'Button: busy' });
      const action = buttons.getByRole('button', { name: 'Send' });
      await action.click();
      const busy = buttons.getByRole('button', { name: coreTexts.busy }).first();
      await expect(busy).toBeFocused();
      await expect(busy).toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Space');
      await expect(busy).toBeFocused();
      await expect(busy).toHaveAttribute('aria-busy', 'true');
      await buttons.getByRole('button', { name: 'Cancel' }).click();
      await expect(action).not.toHaveAttribute('aria-busy', 'true');
      await action.click();
      await expect(busy).toHaveAttribute('aria-busy', 'true');
      const menuExample = page.getByRole('region', { name: 'DropdownMenu: busy' });
      const trigger = menuExample.getByRole('button', { name: 'Notifications' });
      await trigger.click();
      await page.getByRole('menuitem', { name: 'Send' }).click();
      await trigger.click();
      const menuBusy = page.getByRole('menuitem', { name: coreTexts.busy }).first();
      // The example also has an item of its own that is always busy; so prove that the chosen item itself is.
      await expect(page.getByRole('menuitem', { name: 'Send' })).toHaveCount(0);
      await menuBusy.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Space');
      await expect(page.getByRole('menu')).toBeVisible();
      await expect(menuBusy).toBeFocused();
      await expect(page.getByRole('menuitem', { name: 'Blocked' })).toHaveAttribute('aria-disabled', 'true');
      await scanAxe(page);
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await trigger.click();
      await page.getByRole('menuitem', { name: 'Cancel' }).click();
      await trigger.click();
      await expect(page.getByRole('menuitem', { name: 'Send' })).not.toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: coreTexts.darkTheme }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await scanAxe(page);
      expect(csp).toStrictEqual([]);
    });
  });
}
