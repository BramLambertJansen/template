import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { coreTexts } from './support/language.ts';
import { signIn } from './support/own-account.ts';

// Spec page-buttons, AC-12 to AC-17 and AC-45: the PagedView example of the catalogue on the real stack. It has 30 rows,
// 4 per page (8 pages), the page in the address, a switch "Show as blocks", ticking with "N selected" and the export.
const BOM = '﻿';
const ADDRESS = '/design-system?vak=gegevens';

async function openExample(page: Page, pageNumber = 1): Promise<Locator> {
  await signIn(page, await createAccount('admin', { totp: true }));
  return visit(page, pageNumber);
}

async function visit(page: Page, pageNumber: number): Promise<Locator> {
  await page.goto(pageNumber === 1 ? ADDRESS : `${ADDRESS}&page=${String(pageNumber)}`);
  const section = page.locator('#example-paged-view');
  await expectRange(section, pageNumber);
  return section;
}

async function expectRange(section: Locator, pageNumber: number): Promise<void> {
  const from = (pageNumber - 1) * 4 + 1;
  const text = coreTexts.pageRange(String(from), String(Math.min(pageNumber * 4, 30)), '30');
  await expect(section.getByRole('status').filter({ hasText: text })).toBeVisible();
}

const pageInAddress = (page: Page) => new URL(page.url()).searchParams.get('page');
const link = (section: Locator, name: string) => section.getByRole('link', { name, exact: true });
const bodyRows = (section: Locator) => section.locator('tbody tr');
// The name of a row is its first column after the checkbox.
const nameCells = (section: Locator) => section.locator('tbody tr td:nth-child(2)');

async function names(section: Locator, count = 4): Promise<string[]> {
  await expect(nameCells(section)).toHaveCount(count);
  return (await nameCells(section).allInnerTexts()).map((text) => text.trim());
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('the element has no box');
  return found;
}

const overflow = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('page-buttons/AC-12: at 375 px previous, "Page 2 of 8" and next on one line; at 1280 px the numbers', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  const section = await openExample(page, 2);
  const rows = await names(section);
  const address = page.url();
  const compact = section.getByText(coreTexts.pageOf('2', '8'), { exact: true });
  const numbers = [1, 2, 3, 8].map((number) =>
    section.getByRole('link', { name: coreTexts.page(String(number)), exact: true, includeHidden: true }),
  );
  const previous = link(section, coreTexts.previousPage);
  const next = link(section, coreTexts.nextPage);

  await expect(compact).toBeVisible();
  for (const number of numbers) await expect(number).toBeHidden();
  const [before, middle, after] = [await box(previous), await box(compact), await box(next)];
  const centre = (area: { y: number; height: number }) => area.y + area.height / 2;
  expect(Math.abs(centre(before) - centre(middle))).toBeLessThanOrEqual(2);
  expect(Math.abs(centre(after) - centre(middle))).toBeLessThanOrEqual(2);
  expect(before.x + before.width).toBeLessThanOrEqual(middle.x);
  expect(middle.x + middle.width).toBeLessThanOrEqual(after.x);
  const nav = await box(section.getByRole('navigation', { name: /./ }));
  const content = await box(section.locator('table').locator('..'));
  const range = await box(section.getByRole('status').filter({ hasText: coreTexts.pageRange('5', '8', '30') }));
  expect(nav.width).toBeGreaterThanOrEqual(content.width - 2);
  expect(nav.y).toBeGreaterThanOrEqual(range.y + range.height - 1);

  await page.setViewportSize({ width: 1280, height: 900 });
  for (const number of numbers) await expect(number).toBeVisible();
  await expect(compact).toBeHidden();
  expect(page.url()).toBe(address);
  expect(await names(section)).toStrictEqual(rows);
});

test('page-buttons/AC-13: with the keyboard to the last page, then Back and a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  const section = await openExample(page);
  const next = link(section, coreTexts.nextPage);
  const table = section.locator('table');
  const tableTop = async () => (await box(table)).y;
  await next.focus();

  for (let pageNumber = 2; pageNumber <= 8; pageNumber += 1) {
    // The button at the top of the window: the table above it is then out of view.
    await page.evaluate("document.activeElement.scrollIntoView({ block: 'start' })");
    await expect.poll(tableTop).toBeLessThan(0);
    await page.keyboard.press('Enter');
    await expectRange(section, pageNumber);
    await expect(next).toBeFocused();
    await expect
      .poll(async () => {
        const top = await tableTop();
        return top >= 0 && top < 500;
      })
      .toBe(true);
  }
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  expect(pageInAddress(page)).toBe('8');
  const seventh = async () => {
    await expectRange(section, 7);
    expect(pageInAddress(page)).toBe('7');
  };

  await page.goBack();
  await seventh();
  await page.reload();
  await seventh();
});

test('page-buttons/AC-14: ticked rows of two pages are counted together and ticking all leaves the other page', async ({
  page,
}) => {
  const section = await openExample(page);
  const selected = (count: number) =>
    section.getByRole('status').filter({ hasText: new RegExp(`(^|\\D)${String(count)} selected`) });
  const tick = (row: number) => bodyRows(section).nth(row).getByRole('checkbox');
  const all = section.locator('thead').getByRole('checkbox');

  await tick(0).check();
  await expect(selected(1)).toBeVisible();
  await link(section, coreTexts.nextPage).click();
  await expectRange(section, 2);
  await tick(0).check();
  await expect(selected(2)).toBeVisible();

  await link(section, coreTexts.previousPage).click();
  await expectRange(section, 1);
  await expect(tick(0)).toBeChecked();
  await expect(selected(2)).toBeVisible();

  await link(section, coreTexts.nextPage).click();
  await expectRange(section, 2);
  await all.check();
  await expect(selected(5)).toBeVisible();
  await all.uncheck();
  await expect(selected(1)).toBeVisible();
  await link(section, coreTexts.previousPage).click();
  await expectRange(section, 1);
  await expect(tick(0)).toBeChecked();
  for (const row of [1, 2, 3]) await expect(tick(row)).not.toBeChecked();
});

test('ui-data-display/AC-29: on a phone the tick boxes stay over the pages, and "Cancel" clears every page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  const section = await openExample(page);
  const tick = (row: number) => bodyRows(section).nth(row).getByRole('checkbox');
  await section.getByRole('button', { name: coreTexts.select, exact: true }).click();
  await tick(0).check();
  await link(section, coreTexts.nextPage).click();
  await expectRange(section, 2);
  await expect(tick(0)).toBeVisible();

  await section.getByRole('button', { name: coreTexts.cancel, exact: true }).click();

  await expect(section.getByRole('status').filter({ hasText: /(^|\D)0 selected/ })).toBeVisible();
  await expect(section.locator('tbody').getByRole('checkbox')).toHaveCount(0);
  await link(section, coreTexts.previousPage).click();
  await expectRange(section, 1);
  await section.getByRole('button', { name: coreTexts.select, exact: true }).click();
  await expect(tick(0)).not.toBeChecked();
});

test('page-buttons/AC-15: "Export this page" writes the heading and exactly the rows of page 2', async ({ page }) => {
  const section = await openExample(page, 2);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    section.getByRole('button', { name: 'Export this page', exact: true }).click(),
  ]);
  const text = (await readFile(await download.path())).toString('utf8');

  expect(text.startsWith(BOM)).toBe(true);
  expect(text.slice(BOM.length).split('\r\n')).toStrictEqual([
    'Name;Team',
    'Eli Fisher;North',
    'Fay Grant;South',
    'Gus Harper;North',
    'Hana Ito;South',
  ]);
});

test('page-buttons/AC-16: blocks show the same rows, range and address, and page 3 can be chosen there', async ({
  page,
}) => {
  let section = await openExample(page, 3);
  const third = await names(section);
  section = await visit(page, 2);
  const second = await names(section);
  expect(new Set([...second, ...third]).size).toBe(8);
  const address = page.url();
  const shows = async (visible: readonly string[], gone: readonly string[]) => {
    for (const name of visible) await expect(section.getByText(name, { exact: true }).first()).toBeVisible();
    for (const name of gone) await expect(section.getByText(name, { exact: true })).toHaveCount(0);
  };

  await section.getByRole('checkbox', { name: 'Show as blocks', exact: true }).check();

  await expect(section.locator('table')).toHaveCount(0);
  await shows(second, third);
  await expectRange(section, 2);
  expect(page.url()).toBe(address);

  await link(section, coreTexts.page('3')).click();

  await expectRange(section, 3);
  await shows(third, second);
  await expect(section.locator('table')).toHaveCount(0);
  expect(pageInAddress(page)).toBe('3');
});

for (const width of [375, 1280]) {
  test(`page-buttons/AC-17: axe, no overflow and buttons of 44 px at ${String(width)} px, light and dark`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const section = await openExample(page, 4);
    const buttons = section.getByRole('navigation').getByRole('link');
    const check = async () => {
      // Wide: previous, 1 3 4 5 8 and next; narrow: previous and next.
      await expect(buttons).toHaveCount(width === 375 ? 2 : 7);
      for (const button of await buttons.all()) {
        const area = await box(button);
        expect(area.width).toBeGreaterThanOrEqual(44);
        expect(area.height).toBeGreaterThanOrEqual(44);
      }
      await scanAxe(page);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    };

    await check();
    await page.getByRole('button', { name: coreTexts.darkTheme }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await check();
  });
}

test('page-buttons/AC-45: another tab drops the page, and coming back shows page 1', async ({ page }) => {
  const section = await openExample(page, 2);
  const tab = (name: string) =>
    page.getByRole('tablist', { name: 'Components by kind' }).getByRole('tab', { name, exact: true });

  await tab('Actions').click();
  await expect(tab('Actions')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => pageInAddress(page)).toBeNull();

  await tab('Data display').click();
  await expectRange(section, 1);
  expect(pageInAddress(page)).toBeNull();
});
