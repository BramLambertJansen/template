import { expect, test, type Locator, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import {
  colorField,
  copyButton,
  hexOf,
  isFocused,
  linesField,
  lookInBothModes,
  NOTHING,
  openAdjust,
  openTab,
  pageBackground,
  pastedWithoutTheme,
  rootValues,
  section,
  select,
  sheetCount,
  startAgain,
  switchMode,
  warning,
} from './support/app-theme-adjust.ts';
import { addStyle, neutral, openSection, region, serveVariants, styles } from './support/app-theme.ts';
import { scanAxe } from './support/axe.ts';
import { coreTexts } from './support/language.ts';
import { signIn } from './support/own-account.ts';

// Spec app-thema, part A, at 375 and 1280 px: AC-2 (--control-radius) and AC-5b measure with their own style variant
// from fixtures/app-theme/. These hold with any theme; the measurements against the theme of the template are in
// e2e/app-theme-template.spec.ts, which stays in the template.
//
// Part D: AC-26, AC-28 and AC-29 set the new values in the test itself.
//
// Part E: the press, the top menu, the bar and "Adjust the look". What a theme may set is set in the test itself first,
// and the rest is compared with values measured on the page.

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
  return page.getByRole('dialog');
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

test.describe('app-thema: the sheet on a phone on its side', () => {
  // Upright a phone has the bottom menu instead of the menu button (spec schillen, part D).
  test.use({ viewport: { width: 667, height: 375 } });

  test('app-thema/AC-28: --dialog-border-width leaves the sheet unchanged', async ({ page }) => {
    await openActions(page);
    await page.getByLabel(coreTexts.openMenu, { exact: true }).click();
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

// --- Part E -----------------------------------------------------------------------------------------------------------
// The scale while the mouse holds the element; released elsewhere, so nothing is clicked.
async function pressed(page: Page, locator: Locator, scale: string) {
  await locator.hover();
  await page.mouse.down();
  await expect(locator).toHaveCSS('scale', scale);
  await page.mouse.move(0, 0);
  await page.mouse.up();
}

async function openPress(page: Page) {
  await openActions(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await addStyle(page, `${OVERRIDE} { --button-press-scale: 0.5; --button-press-scale-icon: 0.7; }`);
  const named = (name: string) => region(page, 'Button').getByRole('button', { name, exact: true });
  const [text, icon] = [named('primary'), named('Notifications')];
  await pressed(page, text, '0.5');
  await pressed(page, icon, '0.7');
  return { text, icon };
}

test('app-thema/AC-33: --button-press-scale 1 stops a pressed text button shrinking', async ({ page }) => {
  const { text, icon } = await openPress(page);
  await addStyle(page, `${OVERRIDE} { --button-press-scale: 1; }`);
  await pressed(page, text, '1');
  await pressed(page, icon, '0.7');
});

test('app-thema/AC-34: --button-press-scale-icon 1 stops a pressed icon button shrinking', async ({ page }) => {
  const { text, icon } = await openPress(page);
  await addStyle(page, `${OVERRIDE} { --button-press-scale-icon: 1; }`);
  await pressed(page, icon, '1');
  await pressed(page, text, '0.5');
});

// The alpha of a computed color; 1 when the notation has none.
function alpha(color: string): number {
  const found = /\/\s*([\d.]+)(%?)\)$/.exec(color) ?? /^rgba\([^)]*,\s*([\d.]+)()\)$/.exec(color);
  if (found === null) return color === 'transparent' ? 0 : 1;
  return Number(found[1]) / (found[2] === '%' ? 100 : 1);
}

test('app-thema/AC-36: --shell-glass-opacity 100% makes the surface of the top menu opaque', async ({ page }) => {
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto('/design-system?schil=topbalk');
  const menu = page.getByRole('navigation', { name: coreTexts.mainNavigation });
  const surface = async () => alpha((await styles(menu))['background-color'] ?? '');

  await addStyle(page, `${OVERRIDE} { --shell-glass-opacity: 50%; }`);
  await expect.poll(surface).toBeCloseTo(0.5, 2);
  await addStyle(page, `${OVERRIDE} { --shell-glass-opacity: 100%; }`);
  await expect.poll(surface).toBe(1);
});

const meterBar = (page: Page) => page.getByRole('meter', { name: 'Tonight', exact: true });
const barHeight = async (page: Page) => (await meterBar(page).boundingBox())?.height;

async function openMeter(page: Page) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await openSection({ page, variant: 'standard', mode: 'light' }, 'gegevens');
}

test('app-thema/AC-39: --meter-height 0.5rem makes the bar of a Meter 8 px high', async ({ page }) => {
  await openMeter(page);
  await addStyle(page, `${OVERRIDE} { --meter-height: 0.5rem; }`);
  await expect.poll(() => barHeight(page)).toBe(8);
});

test('app-thema/AC-60: --density-space 0.5rem makes the bar of a Meter 28 px high', async ({ page }) => {
  await openMeter(page);
  // The default of the height, which an app may have replaced.
  await addStyle(
    page,
    `:root { --density-space: 0.5rem; } ${OVERRIDE} { --meter-height: calc(var(--density-space) * 3.5); }`,
  );
  await expect.poll(() => barHeight(page)).toBe(28);
});

test('app-thema/AC-40: --meter-background-image none takes the stripes away and keeps the color', async ({ page }) => {
  await openMeter(page);
  await addStyle(page, `${OVERRIDE} { --meter-background-image: linear-gradient(var(--primary), var(--primary)); }`);
  await expect(meterBar(page)).toHaveCSS('background-image', /^linear-gradient\(/);
  const color = (await styles(meterBar(page)))['background-color'] ?? '';
  expect(alpha(color)).toBe(1);
  await addStyle(page, `${OVERRIDE} { --meter-background-image: none; }`);
  await expect(meterBar(page)).toHaveCSS('background-image', 'none');
  await expect(meterBar(page)).toHaveCSS('background-color', color);
});

// Choices that differ from any theme in at least the color.
async function chooseAll(page: Page) {
  await colorField(page).fill('#336699');
  await select(page, 'Rounding').selectOption({ index: 2 });
  await select(page, 'Space').selectOption({ index: 5 });
}

test('app-thema/AC-50: the lines pasted in theme.css give the look of the preview, light and dark', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openAdjust(page, 'acties');
  const usual = await lookInBothModes(page);
  await chooseAll(page);
  const lines = await linesField(page).inputValue();
  const preview = await lookInBothModes(page);
  expect(preview.light['button']).not.toStrictEqual(usual.light['button']);

  await page.reload();
  await expect(section(page).getByText(NOTHING, { exact: true })).toBeVisible();
  await addStyle(page, pastedWithoutTheme(lines));
  expect(await lookInBothModes(page)).toStrictEqual(preview);
});

const luminance = (channels: readonly number[]) =>
  channels
    .map((channel) => channel / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, at) => sum + value * ([0.2126, 0.7152, 0.0722][at] ?? 0), 0);

// Black or white, whichever stands out most: contrast with black is (L + 0.05) / 0.05, with white 1.05 / (L + 0.05).
function strongest(background: readonly number[]): string {
  const light = luminance(background);
  return (light + 0.05) / 0.05 > 1.05 / (light + 0.05) ? '#000000' : '#ffffff';
}

async function expectCopied(page: Page) {
  const lines = await linesField(page).inputValue();
  expect(lines).toContain('--primary');
  await page.evaluate("navigator.clipboard.writeText('')");
  await copyButton(page).click();
  await expect.poll(() => page.evaluate<string>('navigator.clipboard.readText()')).toBe(lines);
}

test('app-thema/AC-52: the page background as color warns and can be copied; black or white does not warn', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openAdjust(page, 'acties');
  const background = await pageBackground(page);
  await colorField(page).fill(hexOf(background));
  await expect(warning(page)).toBeVisible();
  await expectCopied(page);

  await colorField(page).fill(strongest(background));
  await expect(warning(page)).toHaveCount(0);
});

test('app-thema/AC-53: a choice changes nothing outside the page and is gone on return', async ({ page }) => {
  // The time stands still: the sign-out on inactivity keeps the time of the last input in localStorage.
  await page.clock.setFixedTime(new Date());
  await openAdjust(page, 'acties');
  // Another screen as it usually is: the home link of the shell, without a reload.
  const home = page.locator('a[href="/"]').filter({ visible: true }).first();
  await home.click();
  await expect(section(page)).toHaveCount(0);
  const usual = { values: await rootValues(page), sheets: await sheetCount(page) };
  await page.goBack();
  await expect(section(page)).toBeVisible();

  // Of `style` only the names: a menu on top writes its own height there.
  const outside = async () => ({
    html: await page.evaluate<string>(
      "[...document.documentElement.attributes].filter((a) => a.name !== 'style').map((a) => a.name + '=' + a.value).join()",
    ),
    styles: await page.evaluate<string[]>('[...document.documentElement.style]'),
    storage: await page.evaluate<string>('JSON.stringify(Object.entries(localStorage).sort())'),
    address: page.url(),
  });
  const before = await outside();
  await chooseAll(page);
  await expect(linesField(page)).toBeVisible();
  expect(await sheetCount(page)).toBe(usual.sheets + 1);
  expect(await outside()).toStrictEqual(before);

  const nothing = section(page).getByText(NOTHING, { exact: true });
  await home.click();
  await expect(section(page)).toHaveCount(0);
  expect({ values: await rootValues(page), sheets: await sheetCount(page) }).toStrictEqual(usual);
  await page.goBack();
  await expect(nothing).toBeVisible();

  await chooseAll(page);
  await page.reload();
  await expect(nothing).toBeVisible();

  await chooseAll(page);
  await startAgain(page).click();
  await expect(nothing).toBeVisible();
  await expect(startAgain(page)).toBeFocused();
  expect(await sheetCount(page)).toBe(usual.sheets);
});

test('app-thema/AC-54: the copy button puts exactly the shown lines on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openAdjust(page, 'acties');
  await chooseAll(page);
  await expectCopied(page);
});

// Which of these has the focus after each Tab, from what stands before the first; other focusable things between them do
// not count.
async function tabOrder(page: Page, parts: readonly (readonly [string, Locator])[]): Promise<string[]> {
  const found: string[] = [];
  await parts[0]?.[1].focus();
  await page.keyboard.press('Shift+Tab');
  for (let press = 0; press < parts.length + 3; press += 1) {
    await page.keyboard.press('Tab');
    for (const [name, locator] of parts) if (await locator.evaluate(isFocused)) found.push(name);
  }
  return [...new Set(found)];
}

test('app-thema/AC-55: at 320 px, dark and in high contrast, nothing sticks out, axe is clean and Tab keeps the order', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openAdjust(page, 'acties');
  await select(page, 'Rounding').selectOption({ index: 8 });
  // A color that warns while the page stays readable, so axe can judge it: the one that stands out most against the
  // background, made weak only on the hover of a table row, with the two tokens of that hover set here. No row is hovered.
  // The text on that card comes along, and a color of its own first, so that the one chosen below is always another.
  await addStyle(
    page,
    `[data-theme='light'] {
       --accent: oklch(0 0 0); --card: oklch(0.9 0 0); --card-foreground: oklch(0.1 0 0);
       --muted-foreground: oklch(0.3 0 0); --primary: oklch(0.4 0.1 250);
     }
     [data-theme='dark'] {
       --accent: oklch(1 0 0); --card: oklch(0.25 0 0); --card-foreground: oklch(1 0 0);
       --muted-foreground: oklch(0.9 0 0); --primary: oklch(0.8 0.1 250);
     }`,
  );

  // High contrast in the light theme: the emulation draws light system colors, and axe cannot judge those over the dark
  // theme, also not with nothing chosen.
  for (const [mode, forcedColors] of [
    ['dark', 'none'],
    ['light', 'active'],
  ] as const) {
    await page.emulateMedia({ forcedColors: 'none' });
    await switchMode(page, mode);
    await colorField(page, mode).fill(strongest(await pageBackground(page)));
    await expect(warning(page)).toBeVisible();
    await page.emulateMedia({ forcedColors });
    const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');
    expect(overflow, forcedColors).toBeLessThanOrEqual(0);
    for (const part of [colorField(page, mode), linesField(page), copyButton(page), warning(page)]) {
      const box = await part.boundingBox();
      expect(box?.x, forcedColors).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 999), forcedColors).toBeLessThanOrEqual(320);
    }
    await scanAxe(page);
    const order = [
      ['color', colorField(page, mode)],
      ['rounding', select(page, 'Rounding')],
      ['space', select(page, 'Space')],
      ['start', startAgain(page)],
      ['lines', linesField(page)],
      ['copy', copyButton(page)],
    ] as const;
    expect(await tabOrder(page, order), forcedColors).toStrictEqual(order.map(([name]) => name));
  }
});

test('app-thema/AC-56: light and dark each keep their own color, and the lines hold both', async ({ page }) => {
  await openAdjust(page, 'acties');
  await colorField(page).fill('#336699');
  const lightBlock = async () => /^:root\s*\{[^}]*\}/.exec(await linesField(page).inputValue())?.[0] ?? '';
  const before = await lightBlock();
  expect(before).toContain('--primary:');

  await switchMode(page, 'dark');
  await colorField(page, 'dark').fill('#ffcc66');
  await expect(colorField(page, 'dark')).toHaveValue('#ffcc66');
  await switchMode(page, 'light');
  await expect(colorField(page)).toHaveValue('#336699');
  expect(await lightBlock()).toBe(before);
  const lines = await linesField(page).inputValue();
  expect(lines).toMatch(/\[data-theme=['"]dark['"]\]\s*\{[^}]*--primary:/);
  expect(lines.match(/--primary:/g)).toHaveLength(2);
  await switchMode(page, 'dark');
  await expect(colorField(page, 'dark')).toHaveValue('#ffcc66');
});

test('app-thema/AC-59: the table "Componenttokens" follows a chosen rounding', async ({ page }) => {
  await openAdjust(page, 'basis');
  await addStyle(page, `${OVERRIDE} { --card-radius: calc(var(--radius) * 1.4); }`);
  const value = page
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: '--card-radius', exact: true }) })
    .getByRole('cell')
    .nth(3);
  for (const [index, rounding] of [
    [8, '2rem'],
    [1, '0rem'],
  ] as const) {
    await select(page, 'Rounding').selectOption({ index });
    await openTab(page, 'Basics');
    await expect(value).toHaveText(`calc(${rounding} * 1.4)`);
  }
});
