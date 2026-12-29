import { expect, test } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { expectPath, signIn } from './support/eigen-account.ts';
import { coreTexts } from './support/language.ts';

// Spec stappenformulier: AC-15 through AC-17 against the real local stack, on mobile and desktop, light and dark.
for (const width of [375, 1280]) {
  test(`stappenformulier/AC-15 AC-16 AC-17 walkthrough with the keyboard at ${String(width)} px`, async ({
    page,
    context,
  }) => {
    await context.setExtraHTTPHeaders(clientIpHeaders());
    await page.setViewportSize({ width, height: 900 });
    const csp = collectCspViolations(page);
    await signIn(page, await createAccount('admin', { totp: true }));
    await page.goto('/design-system?vak=patronen');
    const wizard = page.getByRole('region', { name: 'Multi-step form' });
    await expect(wizard.getByRole('heading', { name: coreTexts.wizardStepHeading(1, 3, 'Details') })).toBeVisible();
    await wizard.getByRole('button', { name: coreTexts.wizardNext }).click();
    await expect(wizard.getByRole('heading', { name: 'Check your input' }).locator('..')).toBeFocused();
    await scanAxe(page);
    await wizard.getByRole('textbox', { name: 'Name', exact: true }).fill('Anna de Vries');
    const email = wizard.getByRole('textbox', { name: 'Email address', exact: true });
    await email.fill('anna@example.test');
    await email.press('Enter');
    await expect(wizard.getByRole('heading', { name: coreTexts.wizardStepHeading(2, 3, 'Address') })).toBeFocused();
    await wizard.getByRole('textbox', { name: 'Street and house number' }).fill('Dorpsstraat 1');
    await wizard.getByRole('textbox', { name: 'Postcode' }).fill('1234 AB');
    await wizard.getByRole('button', { name: coreTexts.wizardPrevious }).press('Enter');
    await expect(wizard.getByRole('heading', { name: coreTexts.wizardStepHeading(1, 3, 'Details') })).toBeFocused();
    await expect(wizard.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Anna de Vries');
    await email.press('Enter');
    await expect(wizard.getByRole('textbox', { name: 'Postcode' })).toHaveValue('1234 AB');
    const city = wizard.getByRole('textbox', { name: 'City' });
    await city.fill('Voorbeeldstad');
    await city.press('Enter');
    await expect(wizard.getByRole('heading', { name: coreTexts.wizardStepHeading(3, 3, 'Review') })).toBeFocused();
    await expect(wizard.getByText('Voorbeeldstad')).toBeVisible();
    await scanAxe(page);
    expect(await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')).toBeLessThanOrEqual(
      0,
    );
    await wizard.getByRole('checkbox', { name: 'I confirm that these details are correct.' }).press('Space');
    await wizard.getByRole('button', { name: coreTexts.wizardSubmit }).press('Enter');
    const notice = wizard.getByText('Registration sent. This example stores nothing.');
    await expect(notice.locator('..')).toBeFocused();
    await page.getByRole('button', { name: coreTexts.darkTheme }).click();
    await scanAxe(page);
    expect(await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')).toBeLessThanOrEqual(
      0,
    );
    await wizard.getByRole('button', { name: 'New registration' }).click();
    const first = wizard.getByRole('heading', { name: coreTexts.wizardStepHeading(1, 3, 'Details') });
    await expect(first).toBeVisible();
    await expect(first).not.toBeFocused();
    const name = wizard.getByRole('textbox', { name: 'Name', exact: true });
    await expect(name).toHaveValue('');
    await name.fill('Bert');
    await wizard.getByRole('link', { name: 'Back to accounts' }).click();
    const leave = page.getByRole('alertdialog', { name: 'Leave page?' });
    await expect(leave.getByText('You have unsaved changes. They are lost when you leave.')).toBeVisible();
    await leave.getByRole('button', { name: 'Discard changes and leave' }).click();
    await expectPath(page, accountPaths.accounts);
    expect(csp).toStrictEqual([]);
  });
}
