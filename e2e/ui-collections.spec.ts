import { expect, test, type Page } from '@playwright/test';
import { errorTexts } from '../src/web/copy/errors.ts';
import { coreTexts } from './support/language.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';

// Open a tab of /design-system (spec designsystem-toolbox); a section outside the open tab is hidden.
async function openSection(page: Page, label: string): Promise<void> {
  const tab = page.getByRole('tablist', { name: 'Components by kind' }).getByRole('tab', { name: label, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

async function openCatalogue(page: Page) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto('/design-system?vak=formulieren');
  await page.getByRole('region', { name: 'Combobox', exact: true }).waitFor();
}

for (const width of [375, 1280]) {
  test.describe(`UI collections at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 }, hasTouch: true });
    test.beforeEach(async ({ context }) => {
      await context.setExtraHTTPHeaders(clientIpHeaders());
    });

    // ui-collections/AC-2, ui-collections/AC-3, ui-collections/AC-4, ui-collections/AC-9
    test('AC-2/3/4/9: filtering, canceling, choosing, clearing and popup inside Dialog with CSP and axe', async ({
      page,
    }) => {
      const csp = collectCspViolations(page);
      await openCatalogue(page);
      const section = page.getByRole('region', { name: 'Combobox', exact: true });
      const input = section.getByRole('combobox', { name: 'Role', exact: true });
      await expect(input).toHaveValue('User');
      await input.fill('  ADMIN ');
      await expect(section.getByRole('option')).toHaveCount(1);
      await input.press('Escape');
      await expect(input).toHaveValue('User');
      await input.fill('admin');
      await input.press('ArrowDown');
      await input.press('Enter');
      await expect(input).toHaveValue('Administrator');
      await expect(section.getByLabel('Role value')).toHaveText('admin');
      await expect(input).toBeFocused();
      await section.getByRole('button', { name: 'Clear choice', disabled: false }).click();
      await expect(input).toHaveValue('');
      await expect(input).toBeFocused();
      await input.fill('zzzz');
      await expect(section.getByRole('status').filter({ hasText: 'No results.' })).toHaveText('No results.');
      await input.press('Tab');
      await expect(input).toHaveValue('');
      await input.click();
      await section.getByRole('option', { name: 'Administrator' }).tap();
      await expect(input).toHaveValue('Administrator');
      await expect(section.getByRole('combobox', { name: 'Disabled', exact: true })).toBeDisabled();
      await scanAxe(page);
      const opener = section.getByRole('button', { name: 'Combobox in dialog' });
      await opener.click();
      const dialog = page.getByRole('dialog', { name: 'Combobox in dialog' });
      const inside = dialog.getByRole('combobox', { name: 'Role' });
      await expect(inside).toBeFocused();
      await inside.fill('admin');
      await dialog.getByRole('option', { name: 'Administrator' }).click();
      await expect(inside).toHaveValue('Administrator');
      await inside.press('ArrowDown');
      await inside.press('Escape');
      await expect(dialog).toBeVisible();
      await expect(inside).toHaveAttribute('aria-expanded', 'false');
      await scanAxe(page);
      await inside.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
      expect(csp).toStrictEqual([]);
    });

    // ui-collections/AC-5, ui-collections/AC-9
    test('AC-5/9: real form binding, server field error and reset of an equal value', async ({ page }) => {
      await openCatalogue(page);
      const section = page.getByRole('region', { name: 'FormComboboxField', exact: true });
      const role = section.getByRole('combobox', { name: 'Role', exact: true });
      const preference = section.getByRole('combobox', { name: 'Preference', exact: true });
      await section.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(role).toBeFocused();
      await expect(role).toHaveAttribute('aria-invalid', 'true');
      await role.fill('admin');
      await section.getByRole('option', { name: 'Administrator' }).click();
      await section.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(section.locator('output')).toHaveText(JSON.stringify({ role: 'admin', preference: 'user' }));
      await preference.fill('admin');
      await section.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(role).toHaveValue('');
      await expect(preference).toHaveValue('User');
      await section.getByLabel('Outcome of sending').selectOption('field');
      await role.click();
      await section.getByRole('option', { name: 'User' }).click();
      await section.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(section.getByText(errorTexts.ALREADY_EXISTS)).toBeVisible();
      await expect(role).toBeFocused();
      await expect(role).toHaveValue('User');
      await section.getByRole('button', { name: 'Disable fields' }).click();
      await expect(role).toBeDisabled();
      await expect(preference).toBeDisabled();
    });

    // ui-collections/AC-6, ui-collections/AC-7, ui-collections/AC-8, ui-collections/AC-9
    test('AC-6/7/8/9: accordion keeps its content; lists have actions and metadata without overflow', async ({
      page,
    }) => {
      const csp = collectCspViolations(page);
      await openCatalogue(page);
      await openSection(page, 'Data display');
      const section = page.getByRole('region', { name: 'Accordion', exact: true });
      const general = section.getByRole('button', { name: 'General', exact: true }).first();
      const name = section.getByRole('textbox', { name: 'Name' });
      await name.fill('Ada');
      await general.focus();
      await page.keyboard.press('Space');
      await expect(general).toHaveAttribute('aria-expanded', 'false');
      await expect(name).toBeHidden();
      await page.keyboard.press('Enter');
      await expect(name).toHaveValue('Ada');
      const second = section.getByRole('button', { name: 'General', exact: true }).nth(1);
      await second.click();
      await expect(second).toHaveAttribute('aria-expanded', 'true');
      await expect(section.getByRole('button', { name: 'Notifications', exact: true }).nth(1)).toHaveAttribute(
        'aria-expanded',
        'true',
      );
      await expect(section.getByRole('button', { name: 'Disabled', exact: true }).first()).toBeDisabled();
      const list = page.getByRole('region', { name: 'List', exact: true });
      await expect(list.getByRole('list', { name: 'Users' }).getByRole('listitem')).toHaveCount(3);
      await list.getByRole('button', { name: 'View Anna de Vries' }).click();
      await expect(list.getByRole('status')).toHaveText('Anna de Vries');
      const descriptions = page.getByRole('region', { name: 'DescriptionList', exact: true });
      await expect(descriptions.getByRole('term').first()).toHaveText('Name');
      await expect(descriptions.getByRole('definition').first()).toHaveText('Anna de Vries');
      await scanAxe(page);
      await page.getByRole('button', { name: coreTexts.darkTheme }).click();
      await scanAxe(page);
      const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');
      expect(overflow).toBeLessThanOrEqual(0);
      expect(csp).toStrictEqual([]);
    });
  });
}

test.describe('UI collections: local data only', () => {
  test.beforeEach(async ({ context }) => {
    await context.setExtraHTTPHeaders(clientIpHeaders());
  });

  // ui-collections/AC-10
  test('AC-10: operating the examples sends no /api/ request at all', async ({ page }) => {
    await openCatalogue(page);
    // What the page fetches itself on load (session, permissions) is already there; measure only from now on.
    await page.waitForLoadState('networkidle');
    const requests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(`${request.method()} ${request.url()}`);
    });
    const combobox = page.getByRole('region', { name: 'Combobox', exact: true });
    const role = combobox.getByRole('combobox', { name: 'Role', exact: true });
    await role.fill('admin');
    await combobox.getByRole('option', { name: 'Administrator' }).click();
    await expect(role).toHaveValue('Administrator');
    const form = page.getByRole('region', { name: 'FormComboboxField', exact: true });
    await form.getByRole('button', { name: 'Send', exact: true }).click();
    await form.getByRole('button', { name: 'Cancel', exact: true }).click();
    await openSection(page, 'Data display');
    const accordion = page.getByRole('region', { name: 'Accordion', exact: true });
    await accordion.getByRole('button', { name: 'General', exact: true }).first().click();
    const list = page.getByRole('region', { name: 'List', exact: true });
    await list.getByRole('button', { name: 'View Anna de Vries' }).click();
    await expect(list.getByRole('status')).toHaveText('Anna de Vries');
    // networkidle resolves at once when nothing runs at that moment. A fixed quiet period lets the listener really run,
    // so that a delayed query or refetch after the last interaction is noticed too.
    await page.waitForTimeout(1500);

    expect(requests).toStrictEqual([]);
  });
});
