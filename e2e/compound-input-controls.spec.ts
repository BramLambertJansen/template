import { expect, test, type Locator } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { readStyles } from './support/app-thema.ts';
import { signIn } from './support/eigen-account.ts';
import { coreTexts } from './support/language.ts';

// The height and the gap follow the theme of the app (--density-control, --density-space); 44 px is the floor (R-UI-06).
async function expectCompoundControl(input: Locator, action: Locator) {
  await expect(input).toBeVisible();
  await expect(action).toBeVisible();
  const [field, button] = await Promise.all([input.boundingBox(), action.boundingBox()]);
  if (field === null || button === null) throw new Error('Invoerveld en knop moeten zichtbaar zijn.');
  const row = await input.locator('..').evaluate(readStyles, ['column-gap']);
  const gap = Number.parseFloat(row['column-gap'] ?? '');
  expect(field.height).toBeGreaterThanOrEqual(44);
  expect(button.height).toBe(field.height);
  expect(button.width).toBeGreaterThanOrEqual(44);
  expect(button.y).toBe(field.y);
  expect(button.x - (field.x + field.width)).toBeCloseTo(gap, 1);
  expect(gap).toBeGreaterThan(0);
}

for (const width of [375, 1280]) {
  test(`samengestelde invoervelden hebben een losse knop op gelijke hoogte op ${String(width)} px`, async ({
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
