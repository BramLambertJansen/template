import { expect, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createAccount } from './accounts.ts';
import { neutral, readStyles, region, sectionTabs, styles, type Mode, type Styles } from './app-theme.ts';
import { openDesignSystem } from './design-system.ts';
import { coreTexts, mainMenu } from './language.ts';
import { signIn } from './own-account.ts';

// Spec app-thema, part E: the section "Adjust the look", shared by e2e/app-theme.spec.ts and the spec of the template
// themes. Its texts are fixed English in every app; the texts around it come from the language set.

export const NOTHING = 'Nothing chosen yet.';
export const WARNING = 'Some text in this color is hard to read. Choose a darker or a lighter color.';

export const section = (page: Page) => region(page, 'Adjust the look');
export const colorField = (page: Page, mode: Mode = 'light') =>
  section(page).getByLabel(`Main color in ${mode} mode`, { exact: true });
export const select = (page: Page, name: 'Rounding' | 'Space') =>
  section(page).getByRole('combobox', { name, exact: true });
export const linesField = (page: Page) => section(page).getByRole('textbox', { name: 'Lines for the theme' });
export const startAgain = (page: Page) => section(page).getByRole('button', { name: 'Start again', exact: true });
export const copyButton = (page: Page) => section(page).getByRole('button', { name: coreTexts.copy, exact: true });
export const warning = (page: Page) => section(page).getByText(WARNING, { exact: true });
export const openTab = async (page: Page, name: string) => {
  await sectionTabs(page).getByRole('tab', { name, exact: true }).click();
  await neutral(page);
};

export async function openAdjust(page: Page, tab: string) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await openDesignSystem(page, `?vak=${tab}`);
  await expect(section(page)).toBeVisible();
  await neutral(page);
}

export async function switchMode(page: Page, mode: Mode) {
  const dark = (await page.locator('html').getAttribute('data-theme')) === 'dark';
  if (dark !== (mode === 'dark')) await page.getByRole('button', { name: coreTexts.darkTheme }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
  await neutral(page);
}

// --- The look of the parts that AC-50 and AC-51 name ------------------------------------------------------------------
interface Part {
  readonly name: string;
  readonly tab: string;
  readonly locate: (page: Page) => Locator;
  // Measures the ::after of the element, not the element.
  readonly after?: boolean;
}

const PARTS: readonly Part[] = [
  {
    name: 'button',
    tab: 'Actions',
    locate: (page) => region(page, 'Button').getByRole('button', { name: 'primary', exact: true }),
  },
  // Spec tabs-and-row-actions: the chosen tab has no color of its own; the line under it has the main color.
  { name: 'tab', tab: 'Actions', locate: (page) => sectionTabs(page), after: true },
  {
    name: 'input',
    tab: 'Forms',
    locate: (page) =>
      region(page, 'Form, Field and Input').getByRole('textbox', { name: 'Email address', exact: true }),
  },
  {
    name: 'card',
    tab: 'Data display',
    locate: (page) =>
      region(page, 'Card').getByRole('heading', { name: 'Card title', exact: true }).locator('xpath=../..'),
  },
  {
    name: 'notice',
    tab: 'Notices and status',
    locate: (page) => region(page, 'Notice').getByText('Changes saved.', { exact: true }),
  },
];

const MENU: readonly Part[] = [
  { name: 'menu', tab: 'Actions', locate: (page) => mainMenu(page) },
  { name: 'menu-item', tab: 'Actions', locate: (page) => mainMenu(page).getByRole('link').first() },
];

const EXTRA = ['background-image', 'height', 'width'] as const;

async function measure(page: Page, parts: readonly Part[]): Promise<Record<string, Styles>> {
  const result: Record<string, Styles> = {};
  for (const part of parts) {
    await openTab(page, part.tab);
    const element = part.locate(page);
    // styles() also waits for the transitions, those of a pseudo-element included.
    const own = await styles(element, EXTRA);
    result[part.name] = part.after === true ? await afterStyles(element) : own;
  }
  return result;
}

// As a text: e2e has no DOM types.
const AFTER = `(() => {
  const style = getComputedStyle(window.__element, '::after');
  const names = ['content', 'left', 'width', 'border-top-width', 'border-bottom-width', 'border-top-color',
    'border-bottom-color'];
  return Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)]));
})()`;

async function afterStyles(locator: Locator): Promise<Styles> {
  await locator.evaluate((element: unknown) => {
    Reflect.set(globalThis, '__element', element);
  });
  const read = await locator.page().evaluate<Styles>(AFTER);
  // Without a line the comparison of two looks would say nothing.
  expect(read['content']).not.toBe('none');
  for (const size of ['width', 'border-bottom-width']) expect(Number.parseFloat(read[size] ?? '')).toBeGreaterThan(0);
  return read;
}

// inScope: without the menu of the app, which stands outside the ThemeScope of the page.
export async function lookInBothModes(page: Page, inScope = false) {
  const parts = inScope ? PARTS : [...PARTS, ...MENU];
  await switchMode(page, 'light');
  const light = await measure(page, parts);
  await switchMode(page, 'dark');
  const dark = await measure(page, parts);
  await switchMode(page, 'light');
  return { light, dark };
}

// --- theme.css with the lines at the place the instruction under the lines field names ---------------------------------
const themeCss = () =>
  readFileSync(path.join(import.meta.dirname, '../../src/web/styles/theme.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );

// "below the blocks of the app itself and above the themes"; without themes at the end.
export function pastedWithoutTheme(lines: string): string {
  const css = themeCss();
  const found = css.search(/(\[data-theme=['"]dark['"]\]\s+)?\[data-app-theme=/);
  const at = found === -1 ? css.length : found;
  return `${css.slice(0, at)}\n${lines}\n${css.slice(at)}`;
}

// "below the blocks of this theme".
export function pastedInTheme(lines: string, theme: string): string {
  const css = themeCss();
  const blocks = [...css.matchAll(new RegExp(`[^{}]*\\[data-app-theme=['"]${theme}['"]\\][^{}]*\\{[^{}]*\\}`, 'g'))];
  const last = blocks.at(-1);
  if (last === undefined) throw new Error(`theme.css has no block of ${theme}`);
  const at = last.index + last[0].length;
  return `${css.slice(0, at)}\n${lines}\n${css.slice(at)}`;
}

// --- Small measurements ------------------------------------------------------------------------------------------------
export const sheetCount = (page: Page) => page.evaluate<number>('document.adoptedStyleSheets.length');

export const rootValues = (page: Page) =>
  page.locator('html').evaluate(readStyles, ['--primary', '--radius', '--density-space']);

// The computed background of the page as red, green and blue, through a canvas: any notation of the theme.
export const pageBackground = (page: Page) =>
  page.evaluate<number[]>(`(() => {
    const context = document.createElement('canvas').getContext('2d');
    context.fillStyle = getComputedStyle(document.body).backgroundColor;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  })()`);

export const hexOf = (channels: readonly number[]) =>
  `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;

// Runs in the browser; the e2e tsconfig has no DOM types.
export const isFocused = (element: unknown) =>
  Reflect.get(Object(Reflect.get(Object(element), 'ownerDocument')), 'activeElement') === element;
