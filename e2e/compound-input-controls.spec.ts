import { expect, test, type Locator } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { readStyles } from './support/app-theme.ts';
import { signIn } from './support/own-account.ts';
import { coreTexts } from './support/language.ts';

// The button stands inside the field, at its end. The size follows the theme of the app (--density-control); 44 px is the
// floor (R-UI-06).
async function expectCompoundControl(input: Locator, action: Locator) {
  await expect(input).toBeVisible();
  await expect(action).toBeVisible();
  const [field, button] = await Promise.all([input.boundingBox(), action.boundingBox()]);
  if (field === null || button === null) throw new Error('Input field and button must be visible.');
  const styles = await input.evaluate(readStyles, ['padding-inline-end']);
  const padding = Number.parseFloat(styles['padding-inline-end'] ?? '');
  expect(field.height).toBeGreaterThanOrEqual(44);
  expect(button.height).toBeGreaterThanOrEqual(44);
  expect(button.width).toBeGreaterThanOrEqual(44);
  expect(button.y).toBeGreaterThanOrEqual(field.y - 0.5);
  expect(button.y + button.height).toBeLessThanOrEqual(field.y + field.height + 0.5);
  const end = field.x + field.width - (button.x + button.width);
  expect(end).toBeGreaterThanOrEqual(-0.5);
  expect(end).toBeLessThanOrEqual(8);
  expect(padding).toBeGreaterThanOrEqual(button.width - 0.5);
}

for (const width of [375, 1280]) {
  test(`field-as-one/AC-19: the button of PasswordInput and DateInput lies inside the field at ${String(width)} px`, async ({
    page,
    context,
  }) => {
    await context.setExtraHTTPHeaders(clientIpHeaders());
    await page.setViewportSize({ width, height: 900 });
    await signIn(page, await createAccount('admin', { totp: true }));
    await page.goto('/design-system?vak=formulieren');
    const inputs = page.getByRole('region', { name: 'PasswordInput and DateInput' });
    const password = inputs.getByLabel('Example password', { exact: true });
    const toggle = inputs.getByRole('button', { name: coreTexts.visibilityToggle, exact: true }).first();
    const date = inputs.getByLabel('Example date', { exact: true });
    const calendar = inputs.getByRole('button', { name: coreTexts.openCalendar, exact: true }).first();
    await expectCompoundControl(password, toggle);
    await expectCompoundControl(date, calendar);
    await date.fill('2026-10-20');
    await calendar.press('Enter');
    await page.keyboard.press('Escape');
    await expect(date).toHaveValue('2026-10-20');
    await expect(inputs.getByRole('status')).toHaveCount(0);
    await expect(inputs.getByRole('button', { name: coreTexts.openCalendar, exact: true }).nth(1)).toBeDisabled();
    await page.getByRole('button', { name: coreTexts.darkTheme }).click();
    await expectCompoundControl(password, toggle);
    await expectCompoundControl(date, calendar);
    expect(await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')).toBeLessThanOrEqual(
      0,
    );
  });
}
