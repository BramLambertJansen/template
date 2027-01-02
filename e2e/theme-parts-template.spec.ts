import { expect, test, type Locator, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { trialScreenTexts } from '../src/core/web/copy/trial-screen.ts';
import { APP_NAME } from '../src/shared/app.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { readStyles, region } from './support/app-theme.ts';
import { openDesignSystem } from './support/design-system.ts';
import { coreTexts } from './support/language.ts';
import { signIn } from './support/own-account.ts';

// Spec app-thema, part F: the tests that need the template's own screens and themes. This spec and its record stay out
// of the starter.
//
// AC-67: the computed style of every part that part F changes, without a theme, at 375 and 1280 px, light and dark,
// against fixtures/theme-parts-baseline.json, made with the kit as it was before the build. The record is not made anew
// for a build. Without the file, and with a difference, the test fails and logs the whole measurement between
// THEME_PARTS_BASELINE_BEGIN and THEME_PARTS_BASELINE_END, in the shape of the file.
const RECORD_FILE = path.join(import.meta.dirname, 'fixtures/theme-parts-baseline.json');

const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
const SIDES = ['top', 'right', 'bottom', 'left'];
const TEXT_PROPS = ['color', 'font-family', 'font-size', 'font-weight', 'line-height'];
const BOX_PROPS = [
  ...TEXT_PROPS,
  'background-color',
  'background-image',
  ...CORNERS.map((corner) => `border-${corner}-radius`),
  ...SIDES.flatMap((side) => [`border-${side}-width`, `border-${side}-style`, `border-${side}-color`]),
  'box-shadow',
  'outline-style',
  'outline-width',
  'outline-color',
  'outline-offset',
  ...SIDES.flatMap((side) => [`padding-${side}`, `margin-${side}`]),
  'row-gap',
  'column-gap',
];

// Nothing is halfway: fonts are there and every animation that ends has ended.
const SETTLED = `Promise.all([document.fonts.ready, ...document.getAnimations()
  .filter((animation) => animation.effect.getTiming().iterations !== Infinity)
  .map((animation) => animation.finished.catch(() => undefined))]).then(() => undefined)`;

// Without a scrollbar, whose width depends on the machine, and without the role switcher of the dev build, which lies
// over a corner. A constructed sheet: the CSP takes no inline <style>.
const STILL_PAGE = `const sheet = new CSSStyleSheet();
  sheet.replaceSync('html { scrollbar-width: none } [aria-controls="dev-rolwisselaar"] { display: none !important }');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];`;

/** What says nothing is left out: no margin, no edge, no shadow, no outline; the rest stays as the browser says it. */
function compact(styles: Record<string, string>): string[] {
  const noEdge = (prop: string) => {
    const side = /^border-(\w+)-(?:width|style|color)$/.exec(prop)?.[1];
    if (side === undefined) return false;
    return styles[`border-${side}-style`] === 'none' || styles[`border-${side}-width`] === '0px';
  };
  return Object.entries(styles).flatMap(([prop, raw]) => {
    const value = raw
      .replace(/rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(?:, )?/g, '')
      .replace(/, "Apple Color Emoji".*$/, '')
      .replace(/, $/, '');
    const nothing =
      noEdge(prop) ||
      (prop.startsWith('outline') && styles['outline-style'] === 'none') ||
      (/^(?:margin|padding)-|radius$/.test(prop) && value === '0px') ||
      (prop === 'background-color' && value === 'rgba(0, 0, 0, 0)') ||
      (/^(?:background-image|box-shadow)$/.test(prop) && (value === 'none' || value === '')) ||
      (/gap$/.test(prop) && value === 'normal');
    if (nothing) return [];
    // A margin that centers follows the width of words, which differs by a fraction between machines.
    return [`${prop}: ${prop.startsWith('margin') ? `${String(Math.round(Number.parseFloat(value)))}px` : value}`];
  });
}

type Part = Record<string, string>;
type Parts = Record<string, Part | 'not shown'>;

const first = (locator: Locator) => locator.first();

/** A box: its styles, its size in whole pixels, and the stroke and size of its first icon. */
async function box(locator: Locator): Promise<Part | 'not shown'> {
  await expect(locator).toHaveCount(1);
  await locator.page().evaluate(SETTLED);
  if (!(await locator.isVisible())) return 'not shown';
  const styles = compact(await locator.evaluate(readStyles, BOX_PROPS));
  const size = await locator.boundingBox();
  const icon = locator.locator('svg').first();
  const drawn =
    (await icon.count()) === 1 ? await icon.evaluate(readStyles, ['stroke-width', 'width', 'height', 'color']) : {};
  return {
    style: styles.join('; '),
    size: `${String(Math.round(size?.width ?? 0))} x ${String(Math.round(size?.height ?? 0))}`,
    ...(Object.keys(drawn).length === 0 ? {} : { icon: Object.values(drawn).join(' ') }),
  };
}

// An amount and other words that the build may wrap in another element: the letters, and where they stand in `frame`.
// Runs in the browser; the e2e tsconfig has no DOM types, hence via Reflect.
function glyphs(element: unknown): number[] {
  const call = (target: unknown, method: string, ...args: unknown[]): unknown => {
    const found: unknown = Reflect.get(Object(target), method);
    if (typeof found !== 'function') throw new Error(`${method} is missing`);
    return Reflect.apply(found, target, args);
  };
  const range = call(Reflect.get(globalThis, 'document'), 'createRange');
  call(range, 'selectNodeContents', element);
  const found = call(range, 'getBoundingClientRect');
  return ['left', 'top', 'width', 'height'].map((side) => Number(Reflect.get(Object(found), side)));
}

async function words(text: Locator, frame: Locator): Promise<Part> {
  await expect(text).toHaveCount(1);
  await text.page().evaluate(SETTLED);
  const [left = 0, top = 0, width = 0, height = 0] = await text.evaluate(glyphs);
  const outer = await frame.boundingBox();
  const right = (outer?.x ?? 0) + (outer?.width ?? 0) - (left + width);
  return {
    style: compact(await text.evaluate(readStyles, TEXT_PROPS)).join('; '),
    letters: `${[width, height].map(Math.round).join(' x ')}, from the right ${String(Math.round(right))}, from the top ${String(Math.round(top - (outer?.y ?? 0)))}`,
  };
}

async function neutral(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate('document.activeElement && document.activeElement.blur && document.activeElement.blur()');
}

// The real keyboard: one step back and one forward, so the browser draws the focus of the keyboard.
async function keyboardOn(page: Page, target: Locator): Promise<void> {
  await target.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(target).toBeFocused();
}

/** At rest, under the pointer and with the focus of the keyboard. */
async function states(name: string, target: Locator, into: Parts): Promise<void> {
  const page = target.page();
  await neutral(page);
  into[name] = await box(target);
  await target.hover();
  into[`${name}, pointer`] = await box(target);
  await page.mouse.move(0, 0);
  await keyboardOn(page, target);
  into[`${name}, focus`] = await box(target);
  await neutral(page);
}

const money = (amount: string) => new RegExp(`^€\\s?${amount.replace('.', '\\.')}$`);

async function trialScreen(page: Page, into: Parts): Promise<void> {
  await page.goto('/design-system/example');
  await expect(page.getByRole('heading', { level: 1, name: trialScreenTexts.title })).toBeVisible();
  await neutral(page);
  const products = region(page, trialScreenTexts.products);
  const row = (name: string) => products.getByRole('button', { name: new RegExp(`^${name}`) });

  await states('action row', row('Cola'), into);
  into['action row, title'] = await box(row('Cola').getByText('Cola', { exact: true }));
  into['action row, description'] = await box(first(row('Cola').getByText(/left$/)));
  into['action row, amount'] = await words(row('Cola').getByText(money('2.00')), row('Cola'));
  into['avatar, icon'] = await box(row('Cola').locator('span[aria-hidden="true"] > span').first());
  const soldOut = row('Orange');
  into['action row, unavailable'] = await box(soldOut);
  await soldOut.hover();
  into['action row, unavailable, pointer'] = await box(soldOut);
  await page.mouse.move(0, 0);

  const latest = region(page, trialScreenTexts.latest);
  const item = latest.getByRole('listitem').first();
  into['list'] = await box(latest.getByRole('list'));
  into['list item'] = await box(item);
  into['list item, title'] = await words(item.getByText('Joost van Dam', { exact: true }), item);
  into['list item, description'] = await words(item.getByText(/·/), item);
  into['list item, amount'] = await words(item.getByText(money('6.80')), item);
  into['avatar, initials'] = await box(item.locator('span.rounded-full'));

  const kinds = page.getByRole('group', { name: trialScreenTexts.kindsLabel });
  into['chip, chosen'] = await box(kinds.locator('button[aria-pressed="true"]'));
  into['chip'] = await box(kinds.locator('button[aria-pressed="false"]').first());

  const heavy = page.locator('[role="group"].hero-surface');
  into['stat tile, heavy'] = await box(heavy);
  for (const [at, what] of ['label', 'value', 'trend'].entries())
    into[`stat tile, heavy, ${what}`] = await box(heavy.locator('p').nth(at));
}

async function catalogue(page: Page, into: Parts): Promise<void> {
  await openDesignSystem(page, '?vak=gegevens');
  await neutral(page);
  into['avatar, photo'] = await box(first(region(page, 'Avatar').locator('img[alt="Anna Vaughan"]')));
  const plain = region(page, 'StatTile').getByRole('group', { name: 'Active accounts' });
  into['stat tile'] = await box(plain);
  for (const [at, what] of ['label', 'value', 'trend'].entries())
    into[`stat tile, ${what}`] = await box(plain.locator('p').nth(at));

  const table = page.locator('#example-data-table table').first();
  const line = table.locator('tbody tr').first();
  into['table card'] = await box(line);
  const cells = line.locator('td');
  for (let at = 0; at < (await cells.count()); at += 1)
    into[`table card, cell ${String(at)}`] = await box(cells.nth(at));

  const card = region(page, 'Card').getByRole('heading', { name: 'Card title', exact: true });
  into['card title'] = await box(card);

  // Under sm the page numbers make way for "Page 2 of 12".
  const numbers = region(page, 'PagedView').locator('nav a');
  into['page number, current'] = await box(region(page, 'PagedView').locator('nav a[aria-current="page"]'));
  into['page number'] = await box(numbers.nth(2));

  await openDesignSystem(page, '?vak=layout');
  await neutral(page);
  into['h1'] = await box(page.getByRole('heading', { level: 1 }));
  for (const level of [2, 3, 4])
    into[`h${String(level)}`] = await box(
      page.getByRole('heading', { level, name: `Level ${String(level)} heading`, exact: true }),
    );

  await openDesignSystem(page, '?vak=acties');
  await region(page, 'Dialog').getByRole('button', { name: 'Open dialog', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite account' });
  into['dialog title'] = await box(dialog.getByRole('heading', { name: 'Invite account', exact: true }));
  await page.keyboard.press('Escape');
}

// The example shells with nine items, in groups: those have icons. The current one is `current`.
async function openShell(page: Page, shell: 'sidebar' | 'topbalk', current: 'basis' | 'layout'): Promise<void> {
  await openDesignSystem(page, `?schil=${shell}&items=groups&vak=${current}`);
  await neutral(page);
}

const link = (menu: Locator, vak: string) => menu.locator(`a[href$="vak=${vak}"]`);

async function items(name: string, menu: Locator, into: Parts): Promise<void> {
  await states(`${name}, item`, link(menu, 'schillen'), into);
  into[`${name}, current item`] = await box(link(menu, 'basis'));
}

async function appName(name: string, holder: Locator, into: Parts): Promise<void> {
  const home = holder.locator('[data-app-name]:visible');
  await expect(home).toHaveCount(1);
  into[`${name}, app name`] = await box(home.getByText(APP_NAME, { exact: true }));
  into[`${name}, app tile`] = await box(home.getByText(Array.from(APP_NAME)[0] ?? '', { exact: true }));
}

// A bar with "More": the bar, its items, and "More" at rest and holding the current page.
async function bar(name: string, menu: Locator, into: Parts): Promise<void> {
  const page = menu.page();
  const more = menu.getByRole('button');
  await openShell(page, 'topbalk', 'basis');
  into[`${name}, bar`] = await box(menu);
  await items(name, menu, into);
  await states(`${name}, More`, more, into);
  await openShell(page, 'topbalk', 'layout');
  into[`${name}, More, current`] = await box(more);
}

async function wideMenus(page: Page, into: Parts): Promise<void> {
  await openShell(page, 'sidebar', 'basis');
  const column = page.locator('aside nav');
  const toggle = page.locator('aside button[aria-expanded]');
  await appName('side menu', page.locator('aside'), into);
  into['side menu, bar'] = await box(column);
  await items('side menu', column, into);
  await states('side menu, collapse button', toggle, into);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('heading', { level: 1 }).click();
  await items('collapsed menu', column, into);
  await states('collapsed menu, collapse button', toggle, into);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  await bar('top bar', page.locator('header nav'), into);
  await appName('top bar', page.locator('header'), into);
}

async function phoneMenus(page: Page, into: Parts): Promise<void> {
  const menu = page.locator('[data-bottom-menu] nav');
  await bar('bottom bar', menu, into);
  await appName('narrow bar', page.locator('header'), into);
  into['bottom bar, around'] = await box(page.locator('[data-bottom-menu]'));
  await menu.getByRole('button').click();
  const list = page.getByRole('dialog').locator('nav');
  await expect(list).toBeVisible();
  into['list More, current item'] = await box(link(list, 'layout'));
  await states('list More, item', link(list, 'patronen'), into);
  await page.keyboard.press('Escape');

  // In a low window the menu button takes the place of the bottom bar; it opens the sheet with all items.
  await page.setViewportSize({ width: 375, height: 360 });
  await openShell(page, 'topbalk', 'basis');
  await page.getByRole('button', { name: coreTexts.openMenu, exact: true }).click();
  const sheet = page.getByRole('dialog').locator('nav');
  await expect(sheet).toBeVisible();
  await items('sheet', sheet, into);
  await appName('sheet', page.locator('dialog[open]'), into);
  await page.keyboard.press('Escape');
}

async function measure(page: Page, width: number): Promise<Parts> {
  const parts: Parts = {};
  await page.setViewportSize({ width, height: 900 });
  await trialScreen(page, parts);
  await catalogue(page, parts);
  await (width === 375 ? phoneMenus(page, parts) : wideMenus(page, parts));
  return parts;
}

function readRecord(): unknown {
  return existsSync(RECORD_FILE) ? JSON.parse(readFileSync(RECORD_FILE, 'utf8')) : undefined;
}

// The amounts and times of the trial screen read the same on every machine.
test.use({ timezoneId: 'Europe/Amsterdam', locale: 'en-GB' });

test('app-thema/AC-67: without a theme the changed parts look as recorded before the build, light and dark', async ({
  page,
  context,
}) => {
  test.setTimeout(600_000);
  await context.setExtraHTTPHeaders(clientIpHeaders());
  await page.addInitScript(STILL_PAGE);
  await signIn(page, await createAccount('admin', { totp: true }));
  const measured: Record<string, Record<string, Parts>> = { '375': {}, '1280': {} };
  for (const mode of ['light', 'dark']) {
    await page.addInitScript(`window.localStorage.setItem('thema', '${mode}')`);
    for (const [width, modes] of Object.entries(measured)) modes[mode] = await measure(page, Number(width));
    await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
  }

  const record = readRecord();
  if (JSON.stringify(record) !== JSON.stringify(measured))
    console.log(`THEME_PARTS_BASELINE_BEGIN\n${JSON.stringify(measured, null, 2)}\nTHEME_PARTS_BASELINE_END`);
  expect(record, `${path.basename(RECORD_FILE)} is missing; the measurement is in the log`).toBeDefined();
  expect(measured).toStrictEqual(record);
});
