import { expect, test, type Locator, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { addStyle, neutral, openSection, region, serveVariants, styles } from './support/app-theme.ts';
import { scanAxe } from './support/axe.ts';
import { coreTexts } from './support/language.ts';
import { signIn } from './support/own-account.ts';

// Spec app-thema, part A, at 375 and 1280 px: AC-2 (--control-radius) and AC-5b measure with their own style variant
// from fixtures/app-theme/. These hold with any theme; the measurements against the theme of the template are in
// e2e/app-theme-template.spec.ts, which stays in the template.
//
// Part D: AC-26, AC-28 and AC-29 set the new values in the test itself.

// Runs in the browser: the kind of input field (tag, type or combobox role), without DOM types (see readStyles).
function controlKind(element: unknown): string {
  if (typeof element !== 'object' || element === null) return '';
  const getAttribute: unknown = Reflect.get(element, 'getAttribute');
  if (typeof getAttribute !== 'function') return '';
  const attribute = (name: string) => String(Reflect.apply(getAttribute, element, [name]) ?? '');
  const tag = String(Reflect.get(element, 'tagName')).toLowerCase();
  if (attribute('role') === 'combobox') return 'combobox';
  return tag === 'input' ? `input:${attribute('type')}` : tag;
}

const CONTROLS = 'input[type=text], input[type=email], input[type=password], input[type=date], select, textarea';

async function controlRadii(page: Page): Promise<Record<string, string[]>> {
  const controls = page.getByRole('tabpanel').locator(CONTROLS).filter({ visible: true });
  const result: Record<string, string[]> = {};
  for (const control of await controls.all()) {
    const kind = await control.evaluate(controlKind);
    const radius = (await styles(control))['border-radius'] ?? '';
    result[kind] = [...new Set([...(result[kind] ?? []), radius])];
  }
  return result;
}

// Width of the focus ring: the largest spread minus that of the ring offset (Tailwind: offset + ring width).
function ringWidth(boxShadow: string): number {
  const spreads = boxShadow
    .split(/,(?![^(]*\))/)
    .map((shadow) => [...shadow.matchAll(/(-?[\d.]+)px/g)].map((match) => Number(match[1]))[3] ?? 0)
    .filter((spread) => spread > 0)
    .sort((a, b) => b - a);
  return (spreads[0] ?? 0) - (spreads[1] ?? 0);
}

const OVERRIDE = ':root, [data-app-theme]';

// The four border widths: top, right, bottom, left.
async function borders(locator: Locator): Promise<(string | undefined)[]> {
  const measured = await styles(locator, ['border-left-width', 'border-right-width']);
  return ['top', 'right', 'bottom', 'left'].map((side) => measured[`border-${side}-width`]);
}

const all = (width: string) => [width, width, width, width];

async function openActions(page: Page) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await openSection({ page, variant: 'standard', mode: 'light' }, 'acties');
}

async function openModalDialog(page: Page): Promise<Locator> {
  await region(page, 'Dialog').getByRole('button', { name: 'Open dialog', exact: true }).click();
  return page.getByRole('dialog', { name: 'Invite account' });
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

for (const width of [375, 1280]) {
  test.describe(`app-thema at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('app-thema/AC-2: --control-radius gives Input, Select, Textarea, Combobox, DateInput and PasswordInput the same radius', async ({
      page,
    }) => {
      await serveVariants(page);
      await signIn(page, await createAccount('admin', { totp: true }));
      await openSection({ page, variant: 'control-radius', mode: 'light' }, 'formulieren');
      const radii = await controlRadii(page);
      expect(Object.keys(radii)).toEqual(
        expect.arrayContaining(['input:email', 'select', 'textarea', 'combobox', 'input:date', 'input:password']),
      );
      expect(Object.values(radii).flat()).toStrictEqual(Object.values(radii).map(() => '14px'));
    });

    test('app-thema/AC-5b: with --density-control 2rem and --density-focus-ring 1px Button is 44 px high and the focus ring 2 px', async ({
      page,
    }) => {
      await serveVariants(page);
      await signIn(page, await createAccount('admin', { totp: true }));
      await openSection({ page, variant: 'density', mode: 'light' }, 'acties');
      const button = region(page, 'Button').getByRole('button', { name: 'primary', exact: true });
      await expect(button).toHaveCSS('height', '44px');
      await expect(button).toHaveCSS('min-height', '44px');
      // Onto it with the keyboard, so :focus-visible applies.
      await button.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(button).toBeFocused();
      expect(ringWidth((await styles(button))['box-shadow'] ?? '')).toBe(2);
    });

    test('app-thema/AC-26: --button-background-image shows on the primary Button only, at rest; hover keeps its flat color', async ({
      page,
    }) => {
      await openActions(page);
      const button = (name: string) => region(page, 'Button').getByRole('button', { name, exact: true });
      const primary = button('primary');
      const rest = (await styles(primary))['background-color'] ?? '';
      // Without its own color the button would be see-through wherever the image is absent.
      const transparent = 'rgba(0, 0, 0, 0)';
      expect(rest).not.toBe(transparent);
      await primary.hover();
      await expect(primary).not.toHaveCSS('background-color', rest);
      const hover = (await styles(primary))['background-color'] ?? '';
      expect(hover).not.toBe(transparent);
      await neutral(page);

      await addStyle(
        page,
        `${OVERRIDE} { --button-background-image: linear-gradient(var(--primary), var(--primary)); }`,
      );
      await expect(primary).toHaveCSS('background-image', /^linear-gradient\(/);
      await expect(primary).toHaveCSS('background-color', rest);
      for (const variant of ['secondary', 'outline', 'ghost', 'destructive'])
        await expect(button(variant)).toHaveCSS('background-image', 'none');
      await scanAxe(page);

      await primary.hover();
      await expect(primary).toHaveCSS('background-image', 'none');
      await expect(primary).toHaveCSS('background-color', hover);
    });

    test('app-thema/AC-28: --dialog-border-width 0px takes the border off the modal Dialog', async ({ page }) => {
      await openActions(page);
      const dialog = await openModalDialog(page);
      // First another width, so that "no border" is seen to come from the value, with any theme.
      await addStyle(page, `${OVERRIDE} { --dialog-border-width: 3px; }`);
      await expect.poll(() => borders(dialog)).toStrictEqual(all('3px'));
      await addStyle(page, `${OVERRIDE} { --dialog-border-width: 0px; }`);
      await expect.poll(() => borders(dialog)).toStrictEqual(all('0px'));
    });

    test('app-thema/AC-29: --toast-border-width 0px takes the border off the success and the error toast', async ({
      page,
    }) => {
      await signIn(page, await createAccount('admin', { totp: true }));
      await openSection({ page, variant: 'standard', mode: 'light' }, 'meldingen');
      const show = (name: string) => region(page, 'Toast').getByRole('button', { name, exact: true }).click();
      await show('Show success toast');
      await show('Show error toast');
      const success = page.getByRole('status').filter({ hasText: /^Change saved\.$/ });
      const error = page.getByRole('alert').filter({ hasText: 'Could not save. Try again later.' });
      // Held with the mouse: otherwise the success toast disappears by itself.
      await success.hover();
      for (const width of ['3px', '0px']) {
        await addStyle(page, `${OVERRIDE} { --toast-border-width: ${width}; }`);
        await expect.poll(() => borders(success)).toStrictEqual(all(width));
        await expect.poll(() => borders(error)).toStrictEqual(all(width));
      }
    });
  });
}

test.describe('app-thema: the sheet at 375 px', () => {
  test.use({ viewport: { width: 375, height: 900 } });

  test('app-thema/AC-28: --dialog-border-width leaves the sheet unchanged', async ({ page }) => {
    await openActions(page);
    await page.getByRole('button', { name: coreTexts.openMenu, exact: true }).click();
    const sheet = page.getByRole('dialog', { name: coreTexts.mainMenu });
    const before = await borders(sheet);
    for (const width of ['3px', '0px']) {
      await addStyle(page, `${OVERRIDE} { --dialog-border-width: ${width}; }`);
      expect(await borders(sheet)).toStrictEqual(before);
    }
    // The same style does reach the modal Dialog.
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    const modal = await openModalDialog(page);
    await expect.poll(() => borders(modal)).toStrictEqual(all('0px'));
  });
});
