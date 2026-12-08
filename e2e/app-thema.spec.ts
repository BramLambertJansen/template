import { expect, test, type Locator, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { signIn } from './support/eigen-account.ts';

// Spec app-thema, part A: the computed style of each component in the first set, at 375 and 1280 px, light and dark,
// without a style variant (AC-1) and with the style variant fixtures/app-thema/semantisch.css (AC-18), against the
// baseline of main in fixtures/app-thema-baseline.json. AC-2 and AC-5b measure with their own style variant from
// fixtures/app-thema/. Recording mode: if the baseline is missing, every test fails and logs its part of the
// measurement on one line between APP_THEMA_BASELINE_BEGIN and APP_THEMA_BASELINE_END, in the shape of the file
// ({ "<width>": { "<variant>": … } }); the four lines merged (deep) form app-thema-baseline.json.
// A style variant is not in theme.css and is not an inline style (CSP style-src 'self'): the test serves the file
// with page.route on the same origin and loads it with page.addStyleTag({ url }) (spec, "Style variants in e2e").

const BASELINE_FILE = path.join(import.meta.dirname, 'fixtures/app-thema-baseline.json');
const VARIANT_DIR = path.join(import.meta.dirname, 'fixtures/app-thema');
const VARIANT_PATH = '/__e2e__/app-thema/';
const variantUrl = (name: string) => `${VARIANT_PATH}${name}.css`;

const PROPS = [
  'border-radius',
  'box-shadow',
  'font-weight',
  'font-family',
  'padding-left',
  'padding-right',
  'padding-top',
  'padding-bottom',
  'border-top-width',
  'border-bottom-width',
  'text-transform',
  'background-color',
  'color',
] as const;

// standaard = no style variant; the other names are a file in fixtures/app-thema/.
type Variant = 'standaard' | 'semantisch' | 'button-radius' | 'control-radius' | 'dichtheid';
type Mode = 'licht' | 'donker';
type Styles = Record<string, string>;
type Measurement = Record<Mode, Record<string, Styles>>;

interface Target {
  readonly name: string;
  readonly locate: (page: Page) => Locator;
  readonly extra?: readonly string[];
}

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const vakTabs = (page: Page) => page.getByRole('tablist', { name: 'Onderdelen per soort' });

const buttons: Target[] = ['primary', 'secondary', 'outline', 'ghost', 'destructive'].map((variant) => ({
  name: `button-${variant}`,
  locate: (page) => region(page, 'Button').getByRole('button', { name: variant, exact: true }),
  extra: ['height', 'min-height'],
}));

const ACTIES: readonly Target[] = [
  ...buttons,
  { name: 'tabs-selected', locate: (page) => vakTabs(page).getByRole('tab', { name: 'Acties', exact: true }) },
  { name: 'tabs-unselected', locate: (page) => vakTabs(page).getByRole('tab', { name: 'Basis', exact: true }) },
];

const FORMULIEREN: readonly Target[] = [
  {
    name: 'control-input',
    locate: (page) => region(page, 'Form, Field en Input').getByRole('textbox', { name: 'E-mailadres', exact: true }),
    extra: ['height', 'min-height'],
  },
  {
    name: 'control-select',
    locate: (page) => region(page, 'Form, Field en Input').getByRole('combobox', { name: 'Rol', exact: true }),
    extra: ['height', 'min-height'],
  },
];

const NOTICES: Target[] = [
  ['info', 'Uitnodiging verstuurd naar anna@example.test.'],
  ['error', 'Er ging iets mis. Probeer het later opnieuw.'],
  ['success', 'Wijzigingen opgeslagen.'],
  ['warning', 'Je sessie verloopt over 5 minuten.'],
].map(([tone = '', text = '']) => ({
  name: `notice-${tone}`,
  locate: (page) => region(page, 'Notice').getByText(text, { exact: true }),
}));

const BADGES: Target[] = [
  ['neutral', 'Uitgenodigd'],
  ['accent', 'Actief'],
  ['destructive', 'Geblokkeerd'],
  ['success', 'Voltooid'],
  ['warning', 'Verloopt binnenkort'],
].map(([tone = '', text = '']) => ({
  name: `badge-${tone}`,
  locate: (page) => region(page, 'StatusBadge').getByText(text, { exact: true }),
}));

const table = (page: Page) => page.getByRole('region', { name: 'Voorbeeldtabel', exact: true });

const GEGEVENS: readonly Target[] = [
  { name: 'table-wrapper', locate: table },
  { name: 'table-header', locate: (page) => table(page).locator('thead') },
  { name: 'table-header-cell', locate: (page) => table(page).getByRole('columnheader', { name: 'Naam', exact: true }) },
  { name: 'table-row', locate: (page) => table(page).getByRole('row').nth(1) },
  { name: 'table-cell', locate: (page) => table(page).getByRole('cell', { name: 'Anna de Vries', exact: true }) },
  {
    name: 'card',
    // "Kaarttitel" is in CardHeader, which sits directly in Card.
    locate: (page) =>
      region(page, 'Card').getByRole('heading', { name: 'Kaarttitel', exact: true }).locator('xpath=../..'),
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

// Runs in the browser. The node tsconfig of e2e has no DOM types, hence via Reflect and with `unknown` (like
// setText in stappenformulier-lange-titel.spec.ts).
function readStyles(element: unknown, props: readonly string[]): Record<string, string> {
  const read: unknown = Reflect.get(globalThis, 'getComputedStyle');
  if (typeof read !== 'function') throw new Error('getComputedStyle ontbreekt');
  const computed: unknown = Reflect.apply(read, globalThis, [element]);
  if (typeof computed !== 'object' || computed === null) throw new Error('geen berekende stijl');
  const value: unknown = Reflect.get(computed, 'getPropertyValue');
  if (typeof value !== 'function') throw new Error('getPropertyValue ontbreekt');
  return Object.fromEntries(props.map((prop) => [prop, String(Reflect.apply(value, computed, [prop]))]));
}

// Waits until every running CSS transition is done. A transition only ends at a next frame; until then
// getComputedStyle gives the old value. With prefers-reduced-motion none starts (src/core/web/styles/index.css sets
// transition-duration to 0s); this catches a transition that a style switch (a style variant via addStyleTag,
// light/dark) starts anyway, for example without that preference.
async function transitionsDone(page: Page) {
  await page.evaluate(
    'Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => undefined))).then(() => undefined)',
  );
}

async function styles(locator: Locator, extra: readonly string[] = []): Promise<Styles> {
  await expect(locator).toBeVisible();
  await transitionsDone(locator.page());
  return locator.evaluate(readStyles, [...PROPS, ...extra]);
}

interface Run {
  readonly page: Page;
  readonly variant: Variant;
  readonly mode: Mode;
}

async function measureAll(page: Page, targets: readonly Target[], into: Record<string, Styles>) {
  for (const target of targets) into[target.name] = await styles(target.locate(page), target.extra);
}

// Serves each file from fixtures/app-thema/ on the same origin (CSP style-src 'self').
async function serveVariants(page: Page) {
  await page.route(`**${VARIANT_PATH}*.css`, async (route) => {
    const name = /([\w-]+)\.css$/.exec(new URL(route.request().url()).pathname)?.[1] ?? '';
    await route.fulfill({ path: path.join(VARIANT_DIR, `${name}.css`), contentType: 'text/css' });
  });
}

// No hover and no focus on a measured element: the mouse to the corner, the focus back to the document.
async function neutral(page: Page) {
  await page.mouse.move(0, 0);
  await page.evaluate('document.activeElement && document.activeElement.blur && document.activeElement.blur()');
}

// Opens a tab of the catalogue via the URL (no hover on a tab) and loads the style variant again.
async function openVak({ page, variant, mode }: Run, vak: string) {
  await page.goto(`/design-system?vak=${vak}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible();
  await expect(vakTabs(page).getByRole('tab', { selected: true })).toBeVisible();
  if (variant !== 'standaard') await page.addStyleTag({ url: variantUrl(variant) });
  if (mode === 'donker') await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await neutral(page);
}

async function measureDialogAndToast(run: Run, into: Record<string, Styles>) {
  const { page } = run;
  await region(page, 'Dialog').getByRole('button', { name: 'Dialoog openen', exact: true }).click();
  into['dialog'] = await styles(page.getByRole('dialog', { name: 'Account uitnodigen' }), ['max-width']);
  await page.keyboard.press('Escape');
  await neutral(page);

  await openVak(run, 'meldingen');
  await measureAll(page, [...NOTICES, ...BADGES], into);
  await region(page, 'Toast').getByRole('button', { name: 'Toon succes-toast', exact: true }).click();
  const toast = page.getByRole('status').filter({ hasText: /^Wijziging opgeslagen\.$/ });
  // Held with the mouse: otherwise a toast disappears by itself. Hence measured last; the toast has no hover style.
  await toast.hover();
  into['toast'] = await styles(toast, ['max-width']);
}

async function measureMode(run: Run): Promise<Record<string, Styles>> {
  const result: Record<string, Styles> = {};
  await openVak(run, 'acties');
  await measureAll(run.page, ACTIES, result);
  await measureDialogAndToast(run, result);
  await openVak(run, 'formulieren');
  await measureAll(run.page, FORMULIEREN, result);
  await openVak(run, 'gegevens');
  await measureAll(run.page, GEGEVENS, result);
  return result;
}

async function measure(page: Page, variant: Variant): Promise<Measurement> {
  await serveVariants(page);
  await signIn(page, await createAccount('admin', { totp: true }));
  const licht = await measureMode({ page, variant, mode: 'licht' });
  await page.getByRole('button', { name: 'Donker thema' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const donker = await measureMode({ page, variant, mode: 'donker' });
  return { licht, donker };
}

function expectBaseline(width: number, variant: Variant, measurement: Measurement) {
  const baseline = readBaseline();
  if (baseline === undefined) {
    const fragment = JSON.stringify({ [String(width)]: { [variant]: measurement } });
    console.log(`APP_THEMA_BASELINE_BEGIN${fragment}APP_THEMA_BASELINE_END`);
    throw new Error(
      `Opnamemodus: ${path.relative(process.cwd(), BASELINE_FILE)} ontbreekt. De meting (${String(width)} px, ${variant}) ` +
        'staat in de log tussen APP_THEMA_BASELINE_BEGIN en APP_THEMA_BASELINE_END; voeg de vier delen samen tot dat bestand.',
    );
  }
  expect(measurement).toStrictEqual(pick(pick(baseline, String(width)), variant));
}

// AC-2: the baseline without a variant, with the radius of each Button variant replaced; the rest must stay equal.
function entriesOf(value: unknown): [string, unknown][] {
  return typeof value === 'object' && value !== null ? Object.entries(value) : [];
}

function withButtonRadius(standaard: unknown, radius: string): Record<string, Record<string, unknown>> {
  const replace = (name: string, value: unknown) =>
    name.startsWith('button-') ? Object.fromEntries([...entriesOf(value), ['border-radius', radius]]) : value;
  return Object.fromEntries(
    entriesOf(standaard).map(([mode, components]) => [
      mode,
      Object.fromEntries(entriesOf(components).map(([name, value]) => [name, replace(name, value)])),
    ]),
  );
}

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
  test.describe(`app-thema op ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('app-thema/AC-1: zonder stijlvariant is de berekende stijl gelijk aan de nulmeting, licht en donker', async ({
      page,
    }) => {
      test.setTimeout(120_000);
      expectBaseline(width, 'standaard', await measure(page, 'standaard'));
    });

    test('app-thema/AC-18: met alleen semantische tokens op :root is de stijl gelijk aan de nulmeting met die variant', async ({
      page,
    }) => {
      test.setTimeout(120_000);
      expectBaseline(width, 'semantisch', await measure(page, 'semantisch'));
    });

    test('app-thema/AC-2: --button-radius geeft elke Button-variant die radius en verandert geen ander component', async ({
      page,
    }) => {
      test.setTimeout(120_000);
      const expected = withButtonRadius(pick(pick(readBaseline(), String(width)), 'standaard'), '20px');
      expect(await measure(page, 'button-radius')).toStrictEqual(expected);
    });

    test('app-thema/AC-2: --control-radius geeft Input, Select, Textarea, Combobox, DateInput en PasswordInput dezelfde radius', async ({
      page,
    }) => {
      await serveVariants(page);
      await signIn(page, await createAccount('admin', { totp: true }));
      await openVak({ page, variant: 'control-radius', mode: 'licht' }, 'formulieren');
      const radii = await controlRadii(page);
      expect(Object.keys(radii)).toEqual(
        expect.arrayContaining(['input:email', 'select', 'textarea', 'combobox', 'input:date', 'input:password']),
      );
      expect(Object.values(radii).flat()).toStrictEqual(Object.values(radii).map(() => '14px'));
    });

    test('app-thema/AC-5b: met --density-control 2rem en --density-focus-ring 1px is Button 44 px hoog en de focusring 2 px', async ({
      page,
    }) => {
      await serveVariants(page);
      await signIn(page, await createAccount('admin', { totp: true }));
      await openVak({ page, variant: 'dichtheid', mode: 'licht' }, 'acties');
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

// Spec app-thema, part C: the theme picker on /design-system (AC-16) and ThemeScope inside a document theme (AC-14),
// with the two bundled themes from src/web/styles/theme.css. Strak: --radius 0 (button, dialog, toast 0 px), --primary
// zinc; zacht: --radius 0.875rem (button 12 px, dialog 14 px) and own --background. Standaard: button and toast 6 px.
const themeSelect = (page: Page) => page.getByRole('combobox', { name: 'Thema', exact: true });
const primaryButton = (page: Page) => region(page, 'Button').getByRole('button', { name: 'primary', exact: true });

async function openCatalogue(page: Page, vak: string) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto(`/design-system?vak=${vak}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible();
  await neutral(page);
}

async function showToast(page: Page): Promise<Locator> {
  await vakTabs(page).getByRole('tab', { name: 'Meldingen en status', exact: true }).click();
  await region(page, 'Toast').getByRole('button', { name: 'Toon succes-toast', exact: true }).click();
  const toast = page.getByRole('status').filter({ hasText: /^Wijziging opgeslagen\.$/ });
  await toast.hover();
  return toast;
}

test('app-thema/AC-16: de kiezer toont Standaard, Strak en Zacht; de voorbeelden wisselen mee, meldingen en <html> niet', async ({
  page,
}) => {
  await openCatalogue(page, 'acties');
  const select = themeSelect(page);
  await expect(select.getByRole('option')).toHaveText(['Standaard', 'Strak', 'Zacht']);
  await expect(primaryButton(page)).toHaveCSS('border-radius', '6px');

  // With the focus on the picker: a theme switch does not move the focus.
  await select.focus();
  await select.selectOption({ label: 'Strak' });
  await expect(primaryButton(page)).toHaveCSS('border-radius', '0px');
  await select.selectOption({ label: 'Zacht' });
  await expect(primaryButton(page)).toHaveCSS('border-radius', '12px');
  await expect(select).toBeFocused();
  await expect(page.locator('html')).not.toHaveAttribute('data-app-theme');

  // The toast is outside the scope (ToastProvider) and follows the document: the default radius.
  await expect(await showToast(page)).toHaveCSS('border-radius', '6px');

  // Back to "Acties": showToast opened the "Meldingen en status" tab, where Button is hidden.
  await vakTabs(page).getByRole('tab', { name: 'Acties', exact: true }).click();
  await select.selectOption({ label: 'Standaard' });
  await expect(primaryButton(page)).toHaveCSS('border-radius', '6px');
  await expect(page.locator('html')).not.toHaveAttribute('data-app-theme');
});

test('app-thema/AC-14: ThemeScope met zacht in een document met strak rekent binnen met zacht en erbuiten met strak', async ({
  page,
}) => {
  // The document theme as setAppTheme stores it; applyStoredTheme sets it on load.
  await page.addInitScript("window.localStorage.setItem('app-thema', 'strak')");
  await openCatalogue(page, 'acties');
  await expect(page.locator('html')).toHaveAttribute('data-app-theme', 'strak');
  const select = themeSelect(page);

  // Scope equal to the document: the button gets the --primary of strak.
  await select.selectOption({ label: 'Strak' });
  const strakPrimary = (await styles(primaryButton(page)))['background-color'];
  await select.selectOption({ label: 'Zacht' });

  // Inside: the radius of zacht; zacht does not set --primary, so it inherits from strak (the document).
  const inside = await styles(primaryButton(page));
  expect([inside['border-radius'], inside['background-color']]).toStrictEqual(['12px', strakPrimary]);
  // Outside (the picker itself): the control radius of strak.
  await expect(select).toHaveCSS('border-radius', '0px');

  // ThemeScope adds no box.
  await expect(page.locator("[data-app-theme='zacht']")).toHaveCSS('display', 'contents');

  // A Dialog that opens inside the scope also uses zacht.
  await region(page, 'Dialog').getByRole('button', { name: 'Dialoog openen', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Account uitnodigen' })).toHaveCSS('border-radius', '14px');
  await page.keyboard.press('Escape');

  // Zacht only sets --background; the derived --control-bg uses it inside the scope, the picker outside does not.
  await vakTabs(page).getByRole('tab', { name: 'Formulieren', exact: true }).click();
  const input = region(page, 'Form, Field en Input').getByRole('textbox', { name: 'E-mailadres', exact: true });
  const tokens = await input.evaluate(readStyles, ['--control-bg', '--background', 'background-color']);
  const outside = await select.evaluate(readStyles, ['--control-bg', 'background-color']);
  expect(tokens['--control-bg']).toBe(tokens['--background']);
  expect(tokens['--control-bg']).not.toBe(outside['--control-bg']);
  expect(tokens['background-color']).not.toBe(outside['background-color']);

  // The toast follows the document (strak), not the scope.
  await expect(await showToast(page)).toHaveCSS('border-radius', '0px');
});
