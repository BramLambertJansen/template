import { expect, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import { openDesignSystem } from './design-system.ts';

// Measuring helpers of spec app-thema, shared by e2e/app-theme.spec.ts and the spec of the template theme. A style
// variant from e2e/fixtures/app-theme/ is not in theme.css and is not an inline style (CSP style-src 'self'): the test
// serves the file with page.route on the same origin and loads it with page.addStyleTag({ url }) (spec, "Style
// variants in e2e").

const VARIANT_DIR = path.join(import.meta.dirname, '../fixtures/app-theme');
const VARIANT_PATH = '/__e2e__/app-theme/';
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

// standard = no style variant; the other names are a file in fixtures/app-theme/.
export type Variant = 'standard' | 'semantic' | 'button-radius' | 'control-radius' | 'density';
export type Mode = 'light' | 'dark';
export type Styles = Record<string, string>;

export const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
export const sectionTabs = (page: Page) => page.getByRole('tablist', { name: 'Components by kind' });

// Runs in the browser. The node tsconfig of e2e has no DOM types, hence via Reflect and with `unknown` (like
// setText in step-form-long-title.spec.ts).
export function readStyles(element: unknown, props: readonly string[]): Record<string, string> {
  const read: unknown = Reflect.get(globalThis, 'getComputedStyle');
  if (typeof read !== 'function') throw new Error('getComputedStyle is missing');
  const computed: unknown = Reflect.apply(read, globalThis, [element]);
  if (typeof computed !== 'object' || computed === null) throw new Error('no computed style');
  const value: unknown = Reflect.get(computed, 'getPropertyValue');
  if (typeof value !== 'function') throw new Error('getPropertyValue is missing');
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

export async function styles(locator: Locator, extra: readonly string[] = []): Promise<Styles> {
  await expect(locator).toBeVisible();
  await transitionsDone(locator.page());
  return locator.evaluate(readStyles, [...PROPS, ...extra]);
}

export interface Run {
  readonly page: Page;
  readonly variant: Variant;
  readonly mode: Mode;
}

// Serves each file from fixtures/app-theme/ on the same origin (CSP style-src 'self').
export async function serveVariants(page: Page) {
  await page.route(`**${VARIANT_PATH}*.css`, async (route) => {
    const name = /([\w-]+)\.css$/.exec(new URL(route.request().url()).pathname)?.[1] ?? '';
    await route.fulfill({ path: path.join(VARIANT_DIR, `${name}.css`), contentType: 'text/css' });
  });
}

// A style written in the test itself, served on the same origin as the variants (CSP style-src 'self').
let written = 0;
export async function addStyle(page: Page, css: string) {
  written += 1;
  const url = `${VARIANT_PATH}written-${String(written)}.css`;
  await page.route(`**${url}`, (route) => route.fulfill({ body: css, contentType: 'text/css' }));
  await page.addStyleTag({ url });
}

// No hover and no focus on a measured element: the mouse to the corner, the focus back to the document.
export async function neutral(page: Page) {
  await page.mouse.move(0, 0);
  await page.evaluate('document.activeElement && document.activeElement.blur && document.activeElement.blur()');
}

// Opens a tab of the catalogue via the URL (no hover on a tab) and loads the style variant again.
export async function openSection({ page, variant, mode }: Run, section: string) {
  await openDesignSystem(page, `?vak=${section}`);
  await expect(sectionTabs(page).getByRole('tab', { selected: true })).toBeVisible();
  if (variant !== 'standard') await page.addStyleTag({ url: variantUrl(variant) });
  if (mode === 'dark') await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await neutral(page);
}
