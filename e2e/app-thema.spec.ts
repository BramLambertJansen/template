import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { openSection, region, serveVariants, styles } from './support/app-thema.ts';
import { signIn } from './support/eigen-account.ts';

// Spec app-thema, part A, at 375 and 1280 px: AC-2 (--control-radius) and AC-5b measure with their own style variant
// from fixtures/app-thema/. These hold with any theme; the measurements against the theme of the template are in
// e2e/app-thema-template.spec.ts, which stays in the template.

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
      await openSection({ page, variant: 'control-radius', mode: 'licht' }, 'formulieren');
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
      await openSection({ page, variant: 'dichtheid', mode: 'licht' }, 'acties');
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
  });
}
