import { expect, test, type Locator, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { accountPaths } from '../src/shared/account.ts';
import { screens } from './screens.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { checkScreen } from './support/screen-check.ts';
import {
  colorField,
  linesField,
  lookInBothModes,
  openAdjust,
  pastedInTheme,
  section,
  switchMode,
  warning,
} from './support/app-theme-adjust.ts';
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
import { copy, themeLabels } from '../src/web/copy/ui.ts';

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
// with the bundled theme Podium from src/web/styles/theme.css. Podium keeps the default --radius and sets
// --button-radius itself: it is told apart from the default look by its colors, its fonts and that radius.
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

// The color a token has where `parent` stands, set through the CSSOM: the CSP takes no style attribute.
const tokenColor = (page: Page, parent: string, token: string) =>
  page.evaluate<string>(`(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(${token})';
    document.querySelector(${JSON.stringify(parent)}).append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  })()`);
const SCOPE = "div[data-app-theme='podium']";
const fontAndColor = async (locator: Locator) => {
  const found = await locator.evaluate(readStyles, ['font-family', 'background-color', 'color']);
  return { font: found['font-family'] ?? '', background: found['background-color'] ?? '', color: found['color'] ?? '' };
};

test('app-thema/AC-16: the picker shows Default and Podium; the examples switch along, notices and <html> do not', async ({
  page,
}) => {
  await openCatalogue(page, 'acties');
  const select = themeSelect(page);
  await expect(select.getByRole('option')).toHaveText([coreTexts.defaultAppTheme, themeLabels.podium]);
  await expect(primaryButton(page)).toHaveCSS('border-radius', '19980px');
  const usual = (await styles(primaryButton(page)))['background-color'] ?? '';

  // With the focus on the picker: a theme switch does not move the focus.
  await select.focus();
  await select.selectOption({ label: themeLabels.podium });
  await expect(primaryButton(page)).not.toHaveCSS('background-color', usual);
  await expect(primaryButton(page)).toHaveCSS('border-radius', '14px');
  await expect(select).toBeFocused();
  await expect(page.locator('html')).not.toHaveAttribute('data-app-theme');

  // The toast is outside the scope (ToastProvider) and follows the document: its font and colors.
  const toast = await showToast(page);
  expect((await fontAndColor(toast)).font).toBe((await fontAndColor(page.locator('body'))).font);
  expect((await toast.evaluate(readStyles, ['--primary']))['--primary']).toBe(
    (await page.locator('body').evaluate(readStyles, ['--primary']))['--primary'],
  );

  // Back to "Actions": showToast opened the "Notices and status" tab, where Button is hidden.
  await sectionTabs(page).getByRole('tab', { name: 'Actions', exact: true }).click();
  await select.selectOption({ label: coreTexts.defaultAppTheme });
  await expect(primaryButton(page)).toHaveCSS('background-color', usual);
  await expect(page.locator('html')).not.toHaveAttribute('data-app-theme');
});

// A theme of this test itself: squared, with colors that Podium does not have. Only the attribute on <html>, after
// loading: the registry does not know it, so a stored choice would be cleared.
const SQUARED = `[data-app-theme='squared'] {
  --radius: 0rem;
  --primary: rgb(0, 0, 0);
  --background: rgb(240, 240, 255);
  --card: rgb(255, 240, 240);
  --popover: rgb(240, 255, 240);
}`;

test('app-thema/AC-14: ThemeScope with podium in a squared document uses podium inside and squared outside', async ({
  page,
}) => {
  await openCatalogue(page, 'acties');
  const select = themeSelect(page);
  await select.selectOption({ label: themeLabels.podium });
  const podiumPrimary = (await styles(primaryButton(page)))['background-color'] ?? '';
  const podiumPopover = await tokenColor(page, SCOPE, '--popover');

  await addStyle(page, SQUARED);
  await page.evaluate("document.documentElement.setAttribute('data-app-theme', 'squared')");

  // Inside: the colors of podium and its own --button-radius. Podium sets no --radius, so that one is inherited from
  // the document, and so is the radius of a tab, which the default derives from it.
  await expect(primaryButton(page)).toHaveCSS('background-color', podiumPrimary);
  await expect(primaryButton(page)).toHaveCSS('border-radius', '14px');
  expect((await page.locator(SCOPE).evaluate(readStyles, ['--radius']))['--radius']).toBe('0rem');
  await expect(sectionTabs(page).getByRole('tab', { name: 'Actions', exact: true })).toHaveCSS('border-radius', '0px');
  // Outside (the picker itself): squared.
  await expect(select).toHaveCSS('border-radius', '0px');
  expect((await select.evaluate(readStyles, ['--primary']))['--primary']).toBe('rgb(0, 0, 0)');

  // ThemeScope adds no box.
  await expect(page.locator(SCOPE)).toHaveCSS('display', 'contents');

  // A Dialog that opens inside the scope also uses podium.
  await region(page, 'Dialog').getByRole('button', { name: 'Open dialog', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Invite account' })).toHaveCSS('background-color', podiumPopover);
  await page.keyboard.press('Escape');

  // Podium only sets the semantic --card and --muted-foreground; the derived --table-header-bg and --table-header-fg
  // follow inside the scope, where both differ from the document. Its own --control-bg is the color of --popover.
  for (const token of ['--card', '--popover', '--muted-foreground'])
    expect(await tokenColor(page, SCOPE, token)).not.toBe(await tokenColor(page, 'body', token));
  expect(await tokenColor(page, SCOPE, '--table-header-bg')).toBe(await tokenColor(page, SCOPE, '--card'));
  expect(await tokenColor(page, SCOPE, '--table-header-fg')).toBe(await tokenColor(page, SCOPE, '--muted-foreground'));
  await sectionTabs(page).getByRole('tab', { name: 'Forms', exact: true }).click();
  const input = region(page, 'Form, Field and Input').getByRole('textbox', { name: 'Email address', exact: true });
  await expect(input).toHaveCSS('background-color', podiumPopover);

  // The toast follows the document (squared), not the scope.
  const toast = await showToast(page);
  expect((await toast.evaluate(readStyles, ['--primary']))['--primary']).toBe('rgb(0, 0, 0)');
  expect((await fontAndColor(toast)).font).not.toContain('Sofia');
});

test('app-thema/AC-14: plain text inside a ThemeScope has the font and text color of its theme', async ({ page }) => {
  await openCatalogue(page, 'acties');
  await themeSelect(page).selectOption({ label: themeLabels.podium });
  await page.evaluate(
    `document.querySelector("${SCOPE}").append(Object.assign(document.createElement('p'), { textContent: 'Plain text' }))`,
  );
  const plain = page.getByText('Plain text', { exact: true });
  for (const mode of ['light', 'dark']) {
    await page.evaluate(`document.documentElement.setAttribute('data-theme', '${mode}')`);
    await expect.soft(plain, `${mode}: font`).toHaveCSS('font-family', /^"Sofia Sans Variable"/);
    const own = await tokenColor(page, SCOPE, '--foreground');
    expect(own, `${mode}: podium has its own text color`).not.toBe(await tokenColor(page, 'body', '--foreground'));
    await expect.soft(plain, `${mode}: color`).toHaveCSS('color', own);
  }
});

// The trial screen is where the theme of the whole app is chosen (spec trial-screen).
const mainMenu = (page: Page) => page.getByRole('navigation', { name: coreTexts.mainNavigation });

// The page, the main menu and the profile menu, which is a portal in <body>.
async function appLook(page: Page) {
  // Before the profile menu opens: an open menu hides the rest from assistive technology.
  const bar = await fontAndColor(mainMenu(page));
  await page.getByRole('button', { name: new RegExp(`^${coreTexts.profileMenuLabel('')}`) }).click();
  const menu = page.getByRole('menu');
  const look = {
    page: await fontAndColor(page.locator('body')),
    menu: await fontAndColor(menu),
    mainMenu: bar.font,
  };
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  return look;
}

async function openTrialScreen(page: Page) {
  await page.goto('/design-system/example');
  await expect(themeSelect(page)).toBeVisible();
}

test('app-thema: Podium chosen on the trial screen is the whole app, menus included, until Default', async ({
  page,
}) => {
  await signIn(page, await createAccount('admin', { totp: true }));
  await openTrialScreen(page);
  const usual = await appLook(page);

  await themeSelect(page).selectOption({ label: themeLabels.podium });
  const podium = await appLook(page);
  expect(podium.page.background).not.toBe(usual.page.background);
  // The surface of the menu is white in the light look of both; its text color is the theme's own.
  expect(podium.menu.color).not.toBe(usual.menu.color);
  for (const font of [podium.page.font, podium.menu.font, podium.mainMenu])
    expect(font).toContain('Sofia Sans Variable');

  // Another screen without loading the page again, and then a reload.
  await mainMenu(page).getByRole('link', { name: copy.nav.dashboard, exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  expect(await appLook(page)).toStrictEqual(podium);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'podium');
  expect(await appLook(page)).toStrictEqual(podium);

  await openTrialScreen(page);
  await themeSelect(page).selectOption({ label: coreTexts.defaultAppTheme });
  expect(await appLook(page)).toStrictEqual(usual);
  await page.reload();
  await expect(themeSelect(page)).toHaveValue('');
  await expect(page.locator('html')).not.toHaveAttribute('data-app-theme');
});

// The chosen theme as setAppTheme stores it; applyStoredTheme sets it on load.
const storePodium = (page: Page) => page.addInitScript("window.localStorage.setItem('app-thema', 'podium')");

test('app-thema: the trial screen in Podium passes checkScreen', async ({ page, browser }) => {
  await storePodium(page);
  const shows = await screens['/design-system/example']({ page, browser });
  await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'podium');
  await checkScreen('trial-screen-podium', shows);
});

test('app-thema: the account list in Podium passes checkScreen', async ({ page }) => {
  await storePodium(page);
  await signIn(page, await createAccount('admin', { totp: true }));
  // Found by a name that only this account has; without the letter the router reads a mark such as 1234e567 as a number.
  const mark = `m${randomUUID().slice(0, 8)}`;
  await createAccount('user', { name: `Ada Aalders ${mark}` });
  await page.goto(`${accountPaths.accounts}?q=${mark}`);
  await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'podium');
  await checkScreen('accounts-podium', page.getByRole('row').filter({ hasText: mark }));
});

// The fonts the browser really drew the first match with.
async function drawnFonts(page: Page, selector: string): Promise<string[]> {
  const session = await page.context().newCDPSession(page);
  await session.send('DOM.enable');
  await session.send('CSS.enable');
  const { root } = await session.send('DOM.getDocument');
  const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { fonts: drawn } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
  await session.detach();
  return drawn.map((font) => font.familyName);
}

test('app-thema: the fonts of Podium are fetched and drawn in Podium only', async ({ page }) => {
  const fetched: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('sofia-sans')) fetched.push(request.url());
  });
  await signIn(page, await createAccount('admin', { totp: true }));
  await openTrialScreen(page);
  await page.evaluate('document.fonts.ready');
  expect(await drawnFonts(page, 'h1')).toStrictEqual([expect.stringContaining('Figtree')]);
  expect(await drawnFonts(page, 'main p')).toStrictEqual([expect.stringContaining('Figtree')]);
  expect(fetched, 'the default look asks for no file of them').toStrictEqual([]);

  await themeSelect(page).selectOption({ label: themeLabels.podium });
  await expect
    .poll(() => drawnFonts(page, 'h1'))
    .toStrictEqual([expect.stringContaining('Sofia Sans Extra Condensed')]);
  await expect.poll(() => drawnFonts(page, 'main p')).toStrictEqual([expect.stringMatching(/^Sofia Sans(?! Extra)/)]);
  expect(fetched.sort()).toStrictEqual([
    expect.stringContaining('sofia-sans-extra-condensed-latin-wght-normal'),
    expect.stringContaining('sofia-sans-latin-wght-normal'),
  ]);

  await themeSelect(page).selectOption({ label: coreTexts.defaultAppTheme });
  await expect.poll(() => drawnFonts(page, 'h1')).toStrictEqual([expect.stringContaining('Figtree')]);
  await expect.poll(() => drawnFonts(page, 'main p')).toStrictEqual([expect.stringContaining('Figtree')]);
});

// Spec semantische-tokens/AC-6: with theme.css without an override the default of the kit.
// A Button is 48 px high (--density-control via --control-h) and body has 16 px (--type-base), in light and dark.
async function expectDefaults(page: Page) {
  await expect(page.getByRole('button', { name: 'Open dialog' })).toHaveCSS('min-height', '48px');
  await expect(page.locator('body')).toHaveCSS('font-size', '16px');
}

for (const width of [375, 1280]) {
  test.describe(`semantic tokens at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('semantische-tokens/AC-6: Button 48 px high and body 16 px, in light and dark', async ({ page }) => {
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
      await themeSelect(page).selectOption({ label: themeLabels.podium });
      const field = await fontOf(scopedField(page));
      await openTab(page, 'Navigation and layout');
      const others = [heading(page, 1), ...notHeadings(page)];
      const before = await fonts(others);

      await addStyle(page, `[data-app-theme='podium'] { --font-family-heading: ${HEADING_FONT}; }`);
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
      await expect(input).toHaveCSS('border-radius', '16px');

      await addStyle(page, css.replace(EXAMPLE_RULE, '$1'));
      await expect(input).toHaveCSS('border-radius', '16px');
      // Another tab of the same page, so the added style stays.
      await sectionTabs(page).getByRole('tab', { name: 'Actions', exact: true }).click();
      await expect(primaryButton(page)).toHaveCSS('border-radius', '4px');
    });
  });
}

// Spec app-thema, part E: "Adjust the look" with the themes of the template (AC-51, AC-61 to AC-63).
for (const [which, darkColor] of [
  ['only a light color', undefined],
  ['a light and a dark color', '#ffcc66'],
] as const) {
  test(`app-thema/AC-51: in the theme ${themeLabels.podium} the pasted lines give the preview, with ${which}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openAdjust(page, 'acties');
    await themeSelect(page).selectOption({ label: themeLabels.podium });
    const usual = await lookInBothModes(page, true);
    // This theme draws a line under the chosen tab, or the comparison of that part below would say nothing.
    for (const size of ['width', 'border-bottom-width'])
      expect(Number.parseFloat(usual.light['tab']?.[size] ?? '')).toBeGreaterThan(0);
    await colorField(page).fill('#336699');
    await section(page).getByRole('combobox', { name: 'Rounding', exact: true }).selectOption({ index: 5 });
    await section(page).getByRole('combobox', { name: 'Space', exact: true }).selectOption({ index: 5 });
    if (darkColor !== undefined) {
      await switchMode(page, 'dark');
      await colorField(page, 'dark').fill(darkColor);
      await switchMode(page, 'light');
    }
    const lines = await linesField(page).inputValue();
    const preview = await lookInBothModes(page, true);
    expect(preview.light['button']).not.toStrictEqual(usual.light['button']);

    await page.reload();
    await themeSelect(page).selectOption({ label: themeLabels.podium });
    await addStyle(page, pastedInTheme(lines, 'podium'));
    expect(await lookInBothModes(page, true)).toStrictEqual(preview);
  });
}

test('app-thema/AC-61: a color readable in light and not in dark warns after the switch to dark only', async ({
  page,
}) => {
  await openAdjust(page, 'acties');
  await colorField(page).fill('#1e3a8a');
  await expect(linesField(page)).toBeVisible();
  await expect(warning(page)).toHaveCount(0);
  await switchMode(page, 'dark');
  await expect(warning(page)).toBeVisible();
  await switchMode(page, 'light');
  await expect(warning(page)).toHaveCount(0);
});

const DARK_TOO =
  'This color also counts in dark mode and is often hard to read there. Switch to dark mode and choose a color there too.';
const DARK_TOO_THEME =
  'This color also counts in dark mode, unless this theme has its own there. Switch to dark mode to check it.';

for (const [where, theme, shown, other] of [
  ['without a theme', undefined, DARK_TOO, DARK_TOO_THEME],
  ['in a theme', themeLabels.podium, DARK_TOO_THEME, DARK_TOO],
] as const) {
  test(`app-thema/AC-62: ${where}, the text that a light color also counts in dark mode goes with a dark color`, async ({
    page,
  }) => {
    await openAdjust(page, 'acties');
    if (theme !== undefined) await themeSelect(page).selectOption({ label: theme });
    const text = (value: string) => section(page).getByText(value, { exact: true });
    await expect(text(shown)).toHaveCount(0);
    await colorField(page).fill('#336699');
    await expect(text(shown)).toBeVisible();
    await expect(text(other)).toHaveCount(0);
    // Below the field.
    const field = await colorField(page).boundingBox();
    expect((await text(shown).boundingBox())?.y).toBeGreaterThan(field?.y ?? Infinity);

    await switchMode(page, 'dark');
    await colorField(page, 'dark').fill('#ffcc66');
    await expect(text(shown)).toHaveCount(0);
    await switchMode(page, 'light');
    await expect(colorField(page)).toHaveValue('#336699');
    await expect(text(shown)).toHaveCount(0);
  });
}

test('app-thema/AC-63: in a theme the color field and the warning take the color and surfaces of that theme', async ({
  page,
}) => {
  await openAdjust(page, 'acties');
  // oklch(0.6 0 0) is #808080; black as a color is hard to read only on the black background of the theme.
  await addStyle(page, `[data-app-theme='podium'] { --primary: oklch(0.6 0 0); --background: oklch(0 0 0); }`);
  await expect(colorField(page)).not.toHaveValue('#808080');
  await colorField(page).fill('#000000');
  await expect(linesField(page)).toBeVisible();
  await expect(warning(page)).toHaveCount(0);

  await themeSelect(page).selectOption({ label: themeLabels.podium });
  await expect(colorField(page)).toHaveValue('#808080');
  await colorField(page).fill('#000000');
  await expect(warning(page)).toBeVisible();
});
