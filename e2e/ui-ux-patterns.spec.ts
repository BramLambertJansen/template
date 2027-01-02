import { expect, test } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';
import { coreTexts } from './support/language.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { expectPath, signIn } from './support/own-account.ts';

for (const width of [375, 1280]) {
  test(`form, refresh and bulk patterns at ${String(width)} px`, async ({ page, context }) => {
    await context.setExtraHTTPHeaders(clientIpHeaders());
    await page.setViewportSize({ width, height: 900 });
    const csp = collectCspViolations(page);
    await signIn(page, await createAccount('admin', { totp: true }));
    await page.goto('/design-system?q=patronen&vak=patronen');
    const detail = page.getByRole('region', { name: 'View and edit details' });
    const edit = detail.getByRole('button', { name: 'Edit contact details' });
    await edit.press('Enter');
    await expect(detail.getByRole('heading', { name: 'Contact details', exact: true })).toBeFocused();
    const name = detail.getByRole('textbox', { name: 'Name', exact: true });
    await name.fill('');
    await detail.getByRole('textbox', { name: 'Email address', exact: true }).fill('invalid');
    await detail.getByRole('button', { name: 'Save contact details' }).click();
    const summary = detail.getByRole('heading', { name: 'Check your input' }).locator('..');
    await expect(summary).toBeFocused();
    await detail.getByRole('button', { name: 'Name: Enter a name.' }).press('Enter');
    await expect(name).toBeFocused();
    await scanAxe(page);
    await detail.getByRole('button', { name: 'Clear changes' }).click();
    await expect(name).toHaveValue('Anna Vaughan');
    await name.fill('Bert');
    await detail.getByRole('link', { name: 'Back to accounts' }).click();
    const leave = page.getByRole('alertdialog', { name: 'Leave page?' });
    await expect(leave.getByRole('button', { name: coreTexts.cancel })).toBeFocused();
    await leave.press('Escape');
    await expect(leave).not.toBeVisible();
    await expect(page).toHaveURL(/design-system\?q=patronen&vak=patronen$/);
    await expect(detail.getByRole('link', { name: 'Back to accounts' })).toBeFocused();
    await detail.getByRole('button', { name: 'Cancel' }).click();
    const discard = page.getByRole('alertdialog', { name: 'Discard changes?' });
    await discard.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await expect(edit).toBeFocused();
    await edit.click();
    await name.fill('Carla');
    await detail.getByRole('button', { name: 'Save contact details' }).click();
    await expect(edit).toBeFocused();
    await expect(detail.getByText('Change saved.')).toBeVisible();
    await expect(page).toHaveURL(/design-system\?q=patronen&vak=patronen$/);
    const refresh = page.getByRole('region', { name: 'Refresh that keeps the content' });
    await refresh.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(refresh.getByText('Refreshing data…')).toBeVisible();
    await expect(refresh.getByText('Existing data')).toBeVisible();
    await refresh.getByRole('button', { name: 'Let refreshing fail' }).click();
    await expect(refresh.getByRole('alert')).toContainText('may be out of date');
    await refresh.getByRole('button', { name: coreTexts.retry }).click();
    await refresh.getByRole('button', { name: 'Finish refreshing' }).click();
    await expect(refresh.getByText('Refreshed data')).toBeVisible();
    const bulk = page.getByRole('region', { name: 'Selection and bulk actions' });
    await expect(bulk.getByRole('button', { name: 'Process' })).toBeDisabled();
    // On a phone the tick boxes show after "Select".
    if (width === 375) await bulk.getByRole('button', { name: coreTexts.select, exact: true }).click();
    await bulk.getByRole('checkbox', { name: 'Select all visible example accounts' }).check();
    await bulk.getByRole('button', { name: 'Process' }).click();
    await expect(bulk.getByRole('button', { name: 'Clear selection' })).toBeDisabled();
    await bulk.getByRole('button', { name: 'Finish' }).click();
    await expect(bulk.getByRole('alert')).toHaveText('1 processed; 1 failed.');
    await expect(bulk.getByRole('checkbox', { name: 'Select Bert Johnson' })).toBeChecked();
    await bulk.getByRole('button', { name: 'Process' }).click();
    await bulk.getByRole('button', { name: 'Finish' }).click();
    await expect(bulk.getByText('0 selected')).toBeVisible();
    await scanAxe(page);
    await page.getByRole('button', { name: coreTexts.darkTheme }).click();
    await scanAxe(page);
    expect(await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')).toBeLessThanOrEqual(
      0,
    );
    await edit.click();
    await name.fill('Not saved');
    await detail.getByRole('link', { name: 'Back to accounts' }).click();
    await page
      .getByRole('alertdialog', { name: 'Leave page?' })
      .getByRole('button', { name: 'Discard changes and leave' })
      .click();
    await expectPath(page, accountPaths.accounts);
    expect(csp).toStrictEqual([]);
  });
}

test('an expired session leaves a form with unsaved changes for the sign-in screen', async ({ page, context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto('/design-system?vak=patronen');
  const detail = page.getByRole('region', { name: 'View and edit details' });
  await detail.getByRole('button', { name: 'Edit contact details' }).click();
  const name = detail.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('Half typed');
  await detail.getByRole('link', { name: 'Back to accounts' }).click();
  const leave = page.getByRole('alertdialog', { name: 'Leave page?' });
  await leave.getByRole('button', { name: coreTexts.cancel }).click();
  await expect(leave).toHaveCount(0);
  await expect(name).toHaveValue('Half typed');

  await context.clearCookies();
  // Headless pages do not change visibility by themselves; this is the event TanStack Query listens to.
  await page.evaluate("window.dispatchEvent(new Event('visibilitychange'))");

  await expect(page.getByText(copy.login.sessionExpired)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${accountPaths.login}\\?`));
  await expect(name).toHaveCount(0);
  await expect(leave).toHaveCount(0);
});
