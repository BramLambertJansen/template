import { expect, test, type Locator, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import {
  addStyle,
  neutral,
  openSection,
  readStyles,
  region,
  serveVariants,
  styles,
  sectionTabs,
  type Mode,
  type Run,
  type Styles,
  type Variant,
} from './support/app-theme.ts';
import { scanAxe } from './support/axe.ts';
import { openDesignSystem } from './support/design-system.ts';
import { signIn } from './support/own-account.ts';
import { coreTexts } from './support/language.ts';
import { themeLabels } from '../src/web/copy/ui.ts';

// Spec app-thema and semantische-tokens: the tests that need the theme of the template. This spec and its fixtures stay
// out of the starter, so an app with its own theme does not run them.
//
// app-thema, part A: the computed style of each component in the first set, at 375 and 1280 px, light and dark,
// without a style variant (AC-1) and with the style variant fixtures/app-theme/semantic.css (AC-18), against the
// baseline of main in fixtures/app-theme-baseline.json. AC-2 (--button-radius) compares with that baseline too.
// Recording mode: if the baseline is missing, every test fails and logs its part of the
// measurement on one line between APP_THEMA_BASELINE_BEGIN and APP_THEMA_BASELINE_END, in the shape of the file
// ({ "<width>": { "<variant>": … } }); the four lines merged (deep) form app-theme-baseline.json.

const BASELINE_FILE = path.join(import.meta.dirname, 'fixtures/app-theme-baseline.json');

type Measurement = Record<Mode, Record<string, Styles>>;

interface Target {
  readonly name: string;
  readonly locate: (page: Page) => Locator;
  readonly extra?: readonly string[];
}

const buttons: Target[] = ['primary', 'secondary', 'outline', 'ghost', 'destructive'].map((variant) => ({
  name: `button-${variant}`,
  locate: (page) => region(page, 'Button').getByRole('button', { name: variant, exact: true }),
  extra: ['height', 'min-height'],
}));

const ACTIONS: readonly Target[] = [
  ...buttons,
  { name: 'tabs-selected', locate: (page) => sectionTabs(page).getByRole('tab', { name: 'Actions', exact: true }) },
  { name: 'tabs-unselected', locate: (page) => sectionTabs(page).getByRole('tab', { name: 'Basics', exact: true }) },
];

const FORMS: readonly Target[] = [
  {
    name: 'control-input',
    locate: (page) =>
      region(page, 'Form, Field and Input').getByRole('textbox', { name: 'Email address', exact: true }),
    extra: ['height', 'min-height'],
  },
  {
    name: 'control-select',
    locate: (page) => region(page, 'Form, Field and Input').getByRole('combobox', { name: 'Role', exact: true }),
    extra: ['height', 'min-height'],
  },
];

const NOTICES: Target[] = [
  ['info', 'Invitation sent to anna@example.test.'],
  ['error', 'Something went wrong. Try again later.'],
  ['success', 'Changes saved.'],
  ['warning', 'Your session expires in 5 minutes.'],
].map(([tone = '', text = '']) => ({
  name: `notice-${tone}`,
  locate: (page) => region(page, 'Notice').getByText(text, { exact: true }),
}));

const BADGES: Target[] = [
  ['neutral', 'Invited'],
  ['accent', 'Active'],
  ['destructive', 'Blocked'],
  ['success', 'Completed'],
  ['warning', 'Expires soon'],
].map(([tone = '', text = '']) => ({
  name: `badge-${tone}`,
  locate: (page) => region(page, 'StatusBadge').getByText(text, { exact: true }),
}));

const table = (page: Page) => page.getByRole('region', { name: 'Example table', exact: true });

const DATA: readonly Target[] = [
  { name: 'table-wrapper', locate: table },
  { name: 'table-header', locate: (page) => table(page).locator('thead') },
  { name: 'table-header-cell', locate: (page) => table(page).getByRole('columnheader', { name: 'Name', exact: true }) },
  { name: 'table-row', locate: (page) => table(page).getByRole('row').nth(1) },
  { name: 'table-cell', locate: (page) => table(page).getByRole('cell', { name: 'Anna Vaughan', exact: true }) },
  {
    name: 'card',
    // "Card title" is in CardHeader, which sits directly in Card.
    locate: (page) =>
      region(page, 'Card').getByRole('heading', { name: 'Card title', exact: true }).locator('xpath=../..'),
    extra: ['max-width'],
  },
];

function readBaseline(): unknown {
  return existsSync(BASELINE_FILE) ? JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) : undefined;
}

function pick(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([entry]) => entry === key)?.[1];
}

async function measureAll(page: Page, targets: readonly Target[], into: Record<string, Styles>) {
  for (const target of targets) into[target.name] = await styles(target.locate(page), target.extra);
}

async function measureDialogAndToast(run: Run, into: Record<string, Styles>) {
  const { page } = run;
  await region(page, 'Dialog').getByRole('button', { name: 'Open dialog', exact: true }).click();
  into['dialog'] = await styles(page.getByRole('dialog', { name: 'Invite account' }), ['max-width']);
  await page.keyboard.press('Escape');
  await neutral(page);

  await openSection(run, 'meldingen');
  await measureAll(page, [...NOTICES, ...BADGES], into);
  await region(page, 'Toast').getByRole('button', { name: 'Show success toast', exact: true }).click();
  const toast = page.getByRole('status').filter({ hasText: /^Change saved\.$/ });
  // Held with the mouse: otherwise a toast disappears by itself. Hence measured last; the toast has no hover style.
  await toast.hover();
  into['toast'] = await styles(toast, ['max-width']);
}

async function measureMode(run: Run): Promise<Record<string, Styles>> {
  const result: Record<string, Styles> = {};
  await openSection(run, 'acties');
  await measureAll(run.page, ACTIONS, result);
  await measureDialogAndToast(run, result);
  await openSection(run, 'formulieren');
  await measureAll(run.page, FORMS, result);
  await openSection(run, 'gegevens');
  await measureAll(run.page, DATA, result);
  return result;
}

async function measure(page: Page, variant: Variant): Promise<Measurement> {
  await serveVariants(page);
  await signIn(page, await createAccount('admin', { totp: true }));
  const light = await measureMode({ page, variant, mode: 'light' });
  await page.getByRole('button', { name: coreTexts.darkTheme }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const dark = await measureMode({ page, variant, mode: 'dark' });
  return { light, dark };
}

function expectBaseline(width: number, variant: Variant, measurement: Measurement) {
  const baseline = readBaseline();
  if (baseline === undefined) {
    const fragment = JSON.stringify({ [String(width)]: { [variant]: measurement } });
    console.log(`APP_THEMA_BASELINE_BEGIN${fragment}APP_THEMA_BASELINE_END`);
    throw new Error(
      `Recording mode: ${path.relative(process.cwd(), BASELINE_FILE)} is missing. The measurement (${String(width)} px, ${variant}) ` +
        'is in the log between APP_THEMA_BASELINE_BEGIN and APP_THEMA_BASELINE_END; merge the four parts into that file.',
    );
  }
  expect(measurement).toStrictEqual(pick(pick(baseline, String(width)), variant));
}

// AC-2: the baseline without a variant, with the radius of each Button variant replaced; the rest must stay equal.
function entriesOf(value: unknown): [string, unknown][] {
  return typeof value === 'object' && value !== null ? Object.entries(value) : [];
}

function withButtonRadius(standard: unknown, radius: string): Record<string, Record<string, unknown>> {
  const replace = (name: string, value: unknown) =>
    name.startsWith('button-') ? Object.fromEntries([...entriesOf(value), ['border-radius', radius]]) : value;
  return Object.fromEntries(
    entriesOf(standard).map(([mode, components]) => [
      mode,
      Object.fromEntries(entriesOf(components).map(([name, value]) => [name, replace(name, value)])),
    ]),
  );
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

for (const width of [375, 1280]) {
  test.describe(`app-thema at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('app-thema/AC-1: without a style variant the computed style equals the baseline, light and dark', async ({
      page,
    }) => {
      test.setTimeout(120_000);
      expectBaseline(width, 'standard', await measure(page, 'standard'));
    });

    test('app-thema/AC-18: with only semantic tokens on :root the style equals the baseline with that variant', async ({
      page,
    }) => {
      test.setTimeout(120_000);
      expectBaseline(width, 'semantic', await measure(page, 'semantic'));
    });

    test('app-thema/AC-2: --button-radius gives every Button variant that radius and changes no other component', async ({
      page,
    }) => {
      test.setTimeout(120_000);
      const expected = withButtonRadius(pick(pick(readBaseline(), String(width)), 'standard'), '20px');
      expect(await measure(page, 'button-radius')).toStrictEqual(expected);
    });
  });
}

// Spec app-thema, part C: the theme picker on /design-system (AC-16) and ThemeScope inside a document theme (AC-14),
// with the two bundled themes from src/web/styles/theme.css. Strak: --radius 0 (button, dialog, toast 0 px), --primary
// zinc; zacht: --radius 0.875rem (button 12 px, dialog 14 px) and own --background. Standaard: button and toast 6 px.
const themeSelect = (page: Page) => page.getByRole('combobox', { name: coreTexts.appTheme, exact: true });
const primaryButton = (page: Page) => region(page, 'Button').getByRole('button', { name: 'primary', exact: true });

async function openCatalogue(page: Page, section: string) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await openDesignSystem(page, `?vak=${section}`);
  await neutral(page);
}

async function showToast(page: Page): Promise<Locator> {
  await sectionTabs(page).getByRole('tab', { name: 'Notices and status', exact: true }).click();
  await region(page, 'Toast').getByRole('button', { name: 'Show success toast', exact: true }).click();
  const toast = page.getByRole('status').filter({ hasText: /^Change saved\.$/ });
  await toast.hover();
  return toast;
}

test('app-thema/AC-16: the picker shows Default, Crisp and Soft; the examples switch along, notices and <html> do not', async ({
  page,
}) => {
  await openCatalogue(page, 'acties');
  const select = themeSelect(page);
  await expect(select.getByRole('option')).toHaveText([
    coreTexts.defaultAppTheme,
    themeLabels.strak,
    themeLabels.zacht,
  ]);
  await expect(primaryButton(page)).toHaveCSS('border-radius', '6px');

  // With the focus on the picker: a theme switch does not move the focus.
  await select.focus();
  await select.selectOption({ label: themeLabels.strak });
  await expect(primaryButton(page)).toHaveCSS('border-radius', '0px');
  await select.selectOption({ label: themeLabels.zacht });
  await expect(primaryButton(page)).toHaveCSS('border-radius', '12px');
  await expect(select).toBeFocused();
  await expect(page.locator('html')).not.toHaveAttribute('data-app-theme');

  // The toast is outside the scope (ToastProvider) and follows the document: the default radius.
  await expect(await showToast(page)).toHaveCSS('border-radius', '6px');

  // Back to "Actions": showToast opened the "Notices and status" tab, where Button is hidden.
  await sectionTabs(page).getByRole('tab', { name: 'Actions', exact: true }).click();
  await select.selectOption({ label: coreTexts.defaultAppTheme });
  await expect(primaryButton(page)).toHaveCSS('border-radius', '6px');
  await expect(page.locator('html')).not.toHaveAttribute('data-app-theme');
});

test('app-thema/AC-14: ThemeScope with zacht in a document with strak uses zacht inside and strak outside', async ({
  page,
}) => {
  // The document theme as setAppTheme stores it; applyStoredTheme sets it on load.
  await page.addInitScript("window.localStorage.setItem('app-thema', 'strak')");
  await openCatalogue(page, 'acties');
  await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'strak');
  const select = themeSelect(page);

  // Scope equal to the document: the button gets the --primary of strak.
  await select.selectOption({ label: themeLabels.strak });
  const tightPrimary = (await styles(primaryButton(page)))['background-color'];
  await select.selectOption({ label: themeLabels.zacht });

  // Inside: the radius of zacht; zacht does not set --primary, so it inherits from strak (the document).
  const inside = await styles(primaryButton(page));
  expect([inside['border-radius'], inside['background-color']]).toStrictEqual(['12px', tightPrimary]);
  // Outside (the picker itself): the control radius of strak.
  await expect(select).toHaveCSS('border-radius', '0px');

  // ThemeScope adds no box.
  await expect(page.locator("[data-app-theme='zacht']")).toHaveCSS('display', 'contents');

  // A Dialog that opens inside the scope also uses zacht.
  await region(page, 'Dialog').getByRole('button', { name: 'Open dialog', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Invite account' })).toHaveCSS('border-radius', '14px');
  await page.keyboard.press('Escape');

  // Zacht only sets --background; the derived --control-bg uses it inside the scope, the picker outside does not.
  await sectionTabs(page).getByRole('tab', { name: 'Forms', exact: true }).click();
  const input = region(page, 'Form, Field and Input').getByRole('textbox', { name: 'Email address', exact: true });
  const tokens = await input.evaluate(readStyles, ['--control-bg', '--background', 'background-color']);
  const outside = await select.evaluate(readStyles, ['--control-bg', 'background-color']);
  expect(tokens['--control-bg']).toBe(tokens['--background']);
  expect(tokens['--control-bg']).not.toBe(outside['--control-bg']);
  expect(tokens['background-color']).not.toBe(outside['background-color']);

  // The toast follows the document (strak), not the scope.
  await expect(await showToast(page)).toHaveCSS('border-radius', '0px');
});

// Spec semantische-tokens/AC-6: with theme.css without an override the default equals the current Tailwind values.
// A Button is 44 px high (--density-control via --control-h) and body has 16 px (--type-base), in light and dark.
async function expectDefaults(page: Page) {
  await expect(page.getByRole('button', { name: 'Open dialog' })).toHaveCSS('min-height', '44px');
  await expect(page.locator('body')).toHaveCSS('font-size', '16px');
}

for (const width of [375, 1280]) {
  test.describe(`semantic tokens at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('semantische-tokens/AC-6: Button 44 px high and body 16 px, in light and dark', async ({ page }) => {
      await signIn(page, await createAccount('admin', { totp: true }));
      await openDesignSystem(page, '?vak=acties');
      await expectDefaults(page);
      await scanAxe(page);

      await page.getByRole('button', { name: coreTexts.darkTheme }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expectDefaults(page);
      await scanAxe(page);
    });
  });
}

// Spec app-thema, part D: the heading typeface (AC-30) and the override example in theme.css (AC-31).
const HEADING_FONT = 'cursive';
const fontOf = async (locator: Locator) => (await styles(locator))['font-family'] ?? '';

const heading = (page: Page, level: number) =>
  level === 1
    ? page.getByRole('heading', { level })
    : page.getByRole('heading', { level, name: `Level ${String(level)} heading`, exact: true });

// Text, a button and a field outside every heading. The paragraph (tab layout) and the tab are inside the ThemeScope
// of the page, the body and the theme picker outside it.
const notHeadings = (page: Page) => [
  page.locator('body'),
  page.getByText('Default text in the base size.', { exact: true }),
  sectionTabs(page).getByRole('tab', { selected: true }),
  themeSelect(page),
];
const scopedField = (page: Page) =>
  region(page, 'Form, Field and Input').getByRole('textbox', { name: 'Email address', exact: true });
// Another tab of the same page, so an added style and the chosen theme stay.
const openTab = (page: Page, name: string) => sectionTabs(page).getByRole('tab', { name, exact: true }).click();

async function fonts(locators: readonly Locator[]): Promise<string[]> {
  const result: string[] = [];
  for (const locator of locators) result.push(await fontOf(locator));
  return result;
}

// theme.css with only the two comment marks around the example rule taken away.
const EXAMPLE_RULE = /\/\*\s*(:root,\s*\[data-app-theme\]\s*\{[^{}]*\})\s*\*\//;
const readThemeCss = () => readFileSync(path.join(import.meta.dirname, '../src/web/styles/theme.css'), 'utf8');

for (const width of [375, 1280]) {
  test.describe(`app-thema part D at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('app-thema/AC-30: --font-family-heading on :root applies to h1 to h4 and to nothing else', async ({
      page,
    }) => {
      await openCatalogue(page, 'layout');
      const before = await fonts(notHeadings(page));
      expect(before.filter((font) => font === HEADING_FONT)).toStrictEqual([]);

      await addStyle(page, `:root { --font-family-heading: ${HEADING_FONT}; }`);
      for (const level of [1, 2, 3, 4]) await expect(heading(page, level)).toHaveCSS('font-family', HEADING_FONT);
      expect(await fonts(notHeadings(page))).toStrictEqual(before);
      await scanAxe(page);
    });

    test('app-thema/AC-30: --font-family-heading in the theme of a ThemeScope applies to the headings inside it only', async ({
      page,
    }) => {
      await openCatalogue(page, 'formulieren');
      await themeSelect(page).selectOption({ label: themeLabels.zacht });
      const field = await fontOf(scopedField(page));
      await openTab(page, 'Navigation and layout');
      const others = [heading(page, 1), ...notHeadings(page)];
      const before = await fonts(others);

      await addStyle(page, `[data-app-theme='zacht'] { --font-family-heading: ${HEADING_FONT}; }`);
      for (const level of [2, 3, 4]) await expect(heading(page, level)).toHaveCSS('font-family', HEADING_FONT);
      expect(await fonts(others)).toStrictEqual(before);
      await openTab(page, 'Forms');
      expect(await fontOf(scopedField(page))).toBe(field);
    });

    test('app-thema/AC-31: the example in theme.css without its comment marks gives Button its radius, not Input', async ({
      page,
    }) => {
      const css = readThemeCss();
      expect(css, 'theme.css holds the example rule inside a comment').toMatch(EXAMPLE_RULE);

      await openCatalogue(page, 'formulieren');
      const input = region(page, 'Form, Field and Input').getByRole('textbox', { name: 'Email address', exact: true });
      await expect(input).toHaveCSS('border-radius', '6px');

      await addStyle(page, css.replace(EXAMPLE_RULE, '$1'));
      await expect(input).toHaveCSS('border-radius', '6px');
      // Another tab of the same page, so the added style stays.
      await sectionTabs(page).getByRole('tab', { name: 'Actions', exact: true }).click();
      await expect(primaryButton(page)).toHaveCSS('border-radius', '4px');
    });
  });
}
