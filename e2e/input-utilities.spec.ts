import { expect, test, type Page } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { expectPath, signIn } from './support/eigen-account.ts';
import { coreTexts } from './support/language.ts';

// Opens a tab of /design-system (spec designsystem-toolbox); a section outside the open tab is hidden.
async function openSection(page: Page, label: string): Promise<void> {
  const tab = page.getByRole('tablist', { name: 'Components by kind' }).getByRole('tab', { name: label, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

for (const width of [375, 1280]) {
  test(`input, clipboard and breadcrumbs at ${String(width)} px`, async ({ page, context }) => {
    await context.setExtraHTTPHeaders(clientIpHeaders());
    await page.setViewportSize({ width, height: 900 });
    const csp = collectCspViolations(page);
    await signIn(page, await createAccount('admin', { totp: true }));
    await page.goto('/design-system?vak=formulieren');
    const inputs = page.getByRole('region', { name: 'PasswordInput and DateInput' });
    const password = inputs.getByLabel('Example password', { exact: true });
    const date = inputs.getByLabel('Example date', { exact: true });
    await inputs.getByRole('button', { name: 'Send example' }).click();
    await expect(password).toBeFocused();
    await expect(date).toHaveAttribute('aria-invalid', 'true');
    await expect(date).toHaveAttribute('type', 'date');
    await password.fill('example-value');
    await date.fill('2026-10-20');
    const toggle = inputs.getByRole('button', { name: coreTexts.visibilityToggle, exact: true }).first();
    await toggle.press('Space');
    await expect(password).toHaveAttribute('type', 'text');
    await expect(toggle).toBeFocused();
    await toggle.press('Enter');
    await expect(password).toHaveAttribute('type', 'password');
    await inputs.getByRole('button', { name: 'Send example' }).click();
    await expect(inputs.getByRole('status')).toHaveText('Example sent.');
    await inputs.getByRole('button', { name: 'Clear' }).click();
    await expect(password).toHaveValue('');
    await expect(date).toHaveValue('');
    await expect(inputs.getByLabel('Disabled date')).toBeDisabled();
    await expect(inputs.getByLabel('Disabled password')).toBeDisabled();
    await openSection(page, 'Actions');
    const copy = page.getByRole('region', { name: 'CopyButton', exact: true });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const copyButton = copy.getByRole('button', { name: 'Copy email address' });
    await copyButton.press('Enter');
    await expect(copy.getByRole('status').first()).toHaveText(coreTexts.copied);
    expect(await page.evaluate<string>('navigator.clipboard.readText()')).toBe('anna@example.test');
    await expect(copyButton).toBeFocused();
    await openSection(page, 'Navigation and layout');
    const breadcrumbs = page.getByRole('navigation', { name: 'Example breadcrumbs' });
    await expect(breadcrumbs.locator('[aria-current="page"]')).toHaveText('Account details with a long description');
    await scanAxe(page);
    await page.getByRole('button', { name: coreTexts.darkTheme }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await scanAxe(page);
    expect(await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')).toBeLessThanOrEqual(
      0,
    );
    await breadcrumbs.getByRole('link', { name: 'Accounts', exact: true }).click();
    await expectPath(page, accountPaths.accounts);
    expect(csp).toStrictEqual([]);
  });
}
