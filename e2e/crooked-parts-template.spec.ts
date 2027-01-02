import { expect, test, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import { accountPaths } from '../src/shared/account.ts';
import { APP_NAME } from '../src/shared/app.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { coreTexts } from './support/language.ts';
import { expectPath, signIn } from './support/own-account.ts';

// Spec schillen (the name of the app), spec lijstpagina (the toolbar) and the radio group, on the screens of the template
// and its /design-system. Template only: an app has its own screens and examples.

const LONG_NAME = 'The long name of an application that does many different things for its users';
const TEXT_200 = '/__e2e__/shells/text-200.css';
const homeName = coreTexts.homeLink(APP_NAME);

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const signInAsAdmin = async (page: Page) => signIn(page, await createAccount('admin', { totp: true }));

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('not visible');
  return found;
}

// Runs in the browser; the e2e tsconfig has no DOM types.
const rename = (element: unknown, text: string) => {
  Reflect.set(Object(element), 'textContent', text);
};
const hide = (element: unknown) => {
  Reflect.set(Object(element), 'hidden', true);
};
const cutOff = (element: unknown) =>
  Number(Reflect.get(Object(element), 'scrollWidth')) - Number(Reflect.get(Object(element), 'clientWidth'));
const overflow = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');

test('a click on the name in the sheet closes it and opens the start screen, and the focus goes to its heading', async ({
  page,
}) => {
  // A phone on its side: upright it has the bottom menu instead of the menu button (spec schillen, part D).
  await page.setViewportSize({ width: 667, height: 375 });
  await signIn(page, await createAccount('user'));
  await page.goto(accountPaths.account);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(copy.account.title);
  await page.locator('header').getByRole('button', { name: coreTexts.openMenu }).click();
  const sheet = page.getByRole('dialog', { name: coreTexts.mainMenu });
  await scanAxe(page);
  await sheet.getByRole('link', { name: homeName, exact: true }).click();
  await expect(sheet).toBeHidden();
  await expectPath(page, '/');
  await expect(page.getByRole('heading', { level: 1, name: copy.home.title })).toBeFocused();
});

test('with unsaved input a click on the name asks first, as a menu item does', async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto('/design-system?vak=patronen');
  const detail = page.getByRole('region', { name: 'View and edit details' });
  await detail.getByRole('button', { name: 'Edit contact details' }).click();
  await detail.getByRole('textbox', { name: 'Name', exact: true }).fill('Bert');
  const home = page.getByRole('banner').getByRole('link', { name: homeName, exact: true });

  await home.click();
  const leave = page.getByRole('alertdialog', { name: 'Leave page?' });
  await expect(leave).toBeVisible();
  await leave.press('Escape');
  await expect(leave).toBeHidden();
  await expectPath(page, '/design-system');
  await expect(detail.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Bert');

  await home.click();
  await leave.getByRole('button', { name: 'Discard changes and leave' }).click();
  await expectPath(page, '/');
});

// The name is cut off, is large enough to press, lies on no other control of the bar and widens nothing.
async function nameFitsBar(page: Page, context: string): Promise<void> {
  const link = page.locator('header [data-app-name]');
  const own = await box(link);
  expect(await link.getByText(LONG_NAME).evaluate(cutOff), `${context}: cut off`).toBeGreaterThan(0);
  expect(own.width, `${context}: width`).toBeGreaterThanOrEqual(44);
  expect(own.height, `${context}: height`).toBeGreaterThanOrEqual(44);
  const others = page.locator('header').locator('button:visible, a:visible:not([data-app-name])');
  const count = await others.count();
  expect(count, `${context}: controls beside the name`).toBeGreaterThan(1);
  for (let index = 0; index < count; index += 1) {
    const other = await box(others.nth(index));
    const apart =
      own.x + own.width <= other.x ||
      other.x + other.width <= own.x ||
      own.y + own.height <= other.y ||
      other.y + other.height <= own.y;
    expect(apart, `${context}: the name covers control ${String(index)}`).toBe(true);
    expect(other.x + other.width, `${context}: control ${String(index)} in view`).toBeLessThanOrEqual(
      page.viewportSize()?.width ?? 0,
    );
  }
  expect(await overflow(page), `${context}: horizontal scrolling`).toBeLessThanOrEqual(0);
}

test('a long name in the narrow bar is cut off at 320 px, and at 375 px with text at 200 %, stays 44 by 44 px or more, covers no button and widens nothing', async ({
  page,
}) => {
  await page.route(`**${TEXT_200}`, (route) =>
    route.fulfill({ path: path.join(import.meta.dirname, 'fixtures/shells/text-200.css'), contentType: 'text/css' }),
  );
  await signInAsAdmin(page);
  for (const [shell, width, large] of [
    ['sidebar', 320, false],
    ['sidebar', 375, true],
    ['topbalk', 320, false],
    ['topbalk', 375, true],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    // The example's own link at the end of the bar is not of an app.
    await page.goto(`/design-system?schil=${shell}&items=3`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (large) await page.addStyleTag({ url: TEXT_200 });
    await page.locator('header').getByRole('link', { name: copy.shells.normalNavigation }).evaluate(hide);
    await page.locator('header [data-app-name]').getByText(APP_NAME, { exact: true }).evaluate(rename, LONG_NAME);
    await nameFitsBar(page, `${shell} at ${String(width)} px${large ? ', text at 200 %' : ''}`);
  }
});

// The parts of the toolbar that holds this search field, grouped into the rows they stand in. In a row every label
// starts at one height, and every field and the button too.
async function rowsLineUp(search: Locator, context: string): Promise<number[]> {
  const parts = search.locator('xpath=../../..').locator('xpath=./*');
  const found = [];
  for (let index = 0; index < (await parts.count()); index += 1) {
    const part = parts.nth(index);
    const label = part.locator('label');
    found.push({
      whole: await box(part),
      label: (await label.count()) === 0 ? null : (await box(label)).y,
      field: (await box(part.locator('input, select, button'))).y,
    });
  }
  const rows: (typeof found)[] = [];
  for (const part of found.sort((a, b) => a.whole.y - b.whole.y)) {
    const row = rows.at(-1);
    if (row?.some((other) => part.whole.y < other.whole.y + other.whole.height) === true) row.push(part);
    else rows.push([part]);
  }
  for (const row of rows) {
    const labels = row.flatMap((part) => (part.label === null ? [] : [part.label]));
    const fields = row.map((part) => part.field);
    for (const tops of [labels, fields]) {
      if (tops.length === 0) continue;
      expect(Math.max(...tops) - Math.min(...tops), `${context}: ${tops.join(', ')}`).toBeLessThanOrEqual(0.5);
    }
  }
  return rows.map((row) => row.length);
}

interface Example {
  readonly label: string;
  readonly typed: string;
  // The text below the search field: a hint or an error.
  readonly below: string;
}

async function toolbarLinesUp(page: Page, { label, typed, below }: Example): Promise<void> {
  await signInAsAdmin(page);
  await page.goto('/design-system?vak=patronen');
  const section = page.getByRole('region', { name: 'ListToolbar' });
  const search = section.getByLabel(label, { exact: true });
  await search.fill(typed);
  await expect(section.getByText(below)).toBeVisible();
  const toolbar = search.locator('xpath=../../..');
  await expect(toolbar.getByRole('button', { name: coreTexts.clearFilters })).toBeVisible();
  for (const width of [768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const rows = await rowsLineUp(search, `${String(width)} px`);
    expect(Math.max(...rows), `${String(width)} px: parts side by side`).toBeGreaterThan(1);
  }
}

test('hint: of the parts that share a row the labels start at one height, and the fields and "Clear filters" at one height, at 768 and 1280 px, with a hint and with an error', async ({
  page,
}) => {
  await toolbarLinesUp(page, { label: 'Search', typed: 'ada', below: 'Search by name or email address.' });
});

test('error: of the parts that share a row the labels start at one height, and the fields and "Clear filters" at one height, at 768 and 1280 px, with a hint and with an error', async ({
  page,
}) => {
  await toolbarLinesUp(page, { label: 'Find', typed: 'a', below: 'Type at least 2 letters.' });
});

test('radio options follow each other without a gap, each at least 44 px high', async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto('/design-system?vak=formulieren');
  const controls = page.getByRole('region', { name: 'Textarea, Checkbox and RadioGroup' });
  const first = await box(controls.getByRole('radio', { name: 'User' }).locator('..'));
  const second = await box(controls.getByRole('radio', { name: 'Administrator' }).locator('..'));
  expect(first.height).toBeGreaterThanOrEqual(44);
  expect(second.height).toBeGreaterThanOrEqual(44);
  expect(Math.abs(second.y - (first.y + first.height))).toBeLessThanOrEqual(0.5);
});
