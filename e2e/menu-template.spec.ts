import { expect, test, type Locator, type Page } from '@playwright/test';
import { APP_NAME } from '../src/shared/app.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { coreTexts } from './support/language.ts';
import { signIn } from './support/own-account.ts';

// Spec schillen, part C: the example with groups and counters (/design-system?items=groups, only through the URL), which
// only the template has. Template only: an app has its own example data.

const LONG_NAME = 'The long name of an application that does many different things for its users';
const SHELLS = ['sidebar', 'topbalk'] as const;
type Shell = (typeof SHELLS)[number];

test.use({ viewport: { width: 1280, height: 900 } });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const signInAsAdmin = async (page: Page) => signIn(page, await createAccount('admin', { totp: true }));
const menu = (page: Page, shell: Shell) =>
  page.getByRole('navigation', { name: shell === 'sidebar' ? coreTexts.mainMenu : coreTexts.mainNavigation });

async function open(page: Page, shell: Shell): Promise<void> {
  await page.goto(`/design-system?schil=${shell}&items=groups&vak=schillen`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(menu(page, shell)).toBeVisible();
  await page.mouse.move(0, 0);
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('not visible');
  return found;
}

// Runs in the browser; the e2e tsconfig has no DOM types.
const rename = (element: unknown, text: string) => {
  Reflect.set(Object(element), 'textContent', text);
};
const overflow = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');
const cutOff = (element: unknown) =>
  Number(Reflect.get(Object(element), 'scrollWidth')) - Number(Reflect.get(Object(element), 'clientWidth'));
const tooHigh = (element: unknown) =>
  Number(Reflect.get(Object(element), 'scrollHeight')) - Number(Reflect.get(Object(element), 'clientHeight'));
const hide = (element: unknown) => {
  Reflect.set(Object(element), 'hidden', true);
};
// The example action is a ghost button; a primary one has this background instead.
const asPrimary = (element: unknown) => {
  const classes = String(Reflect.get(Object(element), 'className'));
  Reflect.set(Object(element), 'className', classes.replace('bg-transparent', 'bg-primary'));
};

// The name stands in every menu of the shell; this is the one on screen.
const shownName = (page: Page) => page.getByText(APP_NAME, { exact: true }).filter({ visible: true });

// The name stands on one line and covers no item of the menu.
async function nameFits(page: Page, shell: Shell): Promise<void> {
  const own = await box(page.getByText(LONG_NAME));
  expect(own.height, 'one line').toBeLessThanOrEqual(32);
  const links = menu(page, shell).getByRole('link');
  for (let index = 0; index < (await links.count()); index += 1) {
    const link = await box(links.nth(index));
    const apart =
      own.x + own.width <= link.x ||
      link.x + link.width <= own.x ||
      own.y + own.height <= link.y ||
      link.y + link.height <= own.y;
    expect(apart, `the name covers item ${String(index)}`).toBe(true);
  }
}

// The collapsed column: a line for each heading, the counter on the icon and inside the column.
async function collapsedColumnFits(page: Page): Promise<void> {
  await open(page, 'sidebar');
  await page.getByRole('button', { name: coreTexts.collapseMenu }).click();
  await expect.poll(async () => (await box(page.locator('xpath=//div[aside and header]'))).width).toBeCloseTo(72, 0);
  const counters = menu(page, 'sidebar').locator('[data-nav-counter]:visible');
  expect(await counters.count()).toBeGreaterThan(1);
  for (let index = 0; index < (await counters.count()); index += 1) {
    const counter = await box(counters.nth(index));
    expect(counter.x + counter.width).toBeLessThanOrEqual(72);
  }
  await expect(menu(page, 'sidebar').getByRole('group')).toHaveCount(2);
  await scanAxe(page);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
}

test('schillen/AC-30: groups, counters and a long name fit in both menus', async ({ page }) => {
  test.setTimeout(120_000);
  await signInAsAdmin(page);
  for (const mode of ['light', 'dark'] as const) {
    await page.goto('/design-system');
    await page.evaluate(`localStorage.setItem('thema', '${mode}')`);
    for (const shell of SHELLS) {
      await open(page, shell);
      await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
      await expect(menu(page, shell).getByRole('group')).toHaveCount(shell === 'sidebar' ? 2 : 0);
      await expect(page.locator('[data-nav-counter]:visible').first()).toBeVisible();
      await scanAxe(page);
      if (shell === 'topbalk') {
        await menu(page, shell).getByRole('button', { name: coreTexts.more }).click();
        await expect(page.getByRole('menu')).toBeVisible();
        await scanAxe(page);
        await page.keyboard.press('Escape');
      }
      expect(await overflow(page), `${shell}, ${mode}`).toBeLessThanOrEqual(0);
      await shownName(page).evaluate(rename, LONG_NAME);
      expect(await overflow(page), `${shell}, ${mode}, long name`).toBeLessThanOrEqual(0);
      await nameFits(page, shell);
    }
  }
  await collapsedColumnFits(page);
});

// With five items, "More" and an app with only the theme switch at the end, the bar shows its items from about 960 px.
test('schillen/AC-30: groups, counters and a long name fit in both menus: no label is cut on a medium width', async ({
  page,
}) => {
  await signInAsAdmin(page);
  await open(page, 'topbalk');
  const name = shownName(page);
  const labels = menu(page, 'topbalk').locator('a > span.truncate');
  const noLabelCut = async (context: string) => {
    await expect(labels).toHaveCount(5);
    for (let index = 0; index < 5; index += 1) {
      await expect
        .poll(() => labels.nth(index).evaluate(cutOff), `${context}, ${String(index)}`)
        .toBeLessThanOrEqual(0);
    }
  };
  // With a wide button at the end there is still room for the name; a long one gives way before the labels do.
  expect((await box(name)).width).toBeGreaterThan(20);
  await noLabelCut('1280');
  await name.evaluate(rename, LONG_NAME);
  await noLabelCut('1280, long name');

  await page.reload();
  await page.getByRole('link', { name: copy.shells.normalNavigation }).evaluate(hide);
  await page.setViewportSize({ width: 1024, height: 900 });
  await noLabelCut('1024');
  // Out of sight here, still there for a screen reader.
  await expect.poll(async () => (await box(name)).width).toBeLessThanOrEqual(1);

  // Items that need more room than there is: they are cut, and the tile keeps its place before them.
  for (let index = 0; index < 5; index += 1) await labels.nth(index).evaluate(rename, LONG_NAME);
  // The first child: the name beside the tile is hidden from screen readers too, the link says it itself.
  const tile = await box(page.locator('header [data-app-name] > [aria-hidden]:first-child'));
  const first = await box(menu(page, 'topbalk').getByRole('link').first());
  expect(tile.width).toBeGreaterThanOrEqual(44);
  expect(tile.x + tile.width).toBeLessThanOrEqual(first.x);
});

test('schillen/AC-30: groups, counters and a long name fit in both menus: a primary action keeps its background', async ({
  page,
}) => {
  await signInAsAdmin(page);
  await open(page, 'topbalk');
  // An app puts its own buttons at the end of the bar; this one gets the colour of a primary button.
  const action = page.getByRole('link', { name: copy.shells.normalNavigation });
  await action.evaluate(asPrimary);
  const primary = await page.evaluate<string>(
    "getComputedStyle(document.querySelector('header a[aria-current=page]')).backgroundColor",
  );
  await expect(action).toHaveCSS('background-color', primary);
});

// Rows twice as high, so the list is longer than the window and ends below it.
const TALL_ROWS = ':root, [data-app-theme] { --density-control: 6rem; }';

test('schillen/AC-24: collapsed the column is 72 px and the content gets the space: only the list scrolls', async ({
  page,
}) => {
  await page.route('**/__e2e__/tall-rows.css', (route) => route.fulfill({ body: TALL_ROWS, contentType: 'text/css' }));
  await signInAsAdmin(page);
  await page.setViewportSize({ width: 1280, height: 660 });
  await open(page, 'sidebar');
  await page.addStyleTag({ url: '/__e2e__/tall-rows.css' });
  const column = page.locator('xpath=//div[aside and header]');
  const lastCounter = menu(page, 'sidebar').locator('[data-nav-counter]').last();
  for (const state of ['wide', 'collapsed']) {
    if (state === 'collapsed') await page.getByRole('button', { name: coreTexts.collapseMenu }).click();
    expect((await box(lastCounter)).y, `${state}: a counter below the window`).toBeGreaterThan(660);
    await expect.poll(() => column.evaluate(tooHigh), `${state}: the column does not scroll`).toBe(0);
  }
});

// An opaque colour is written without an alpha part.
const OPAQUE = /^(rgb\([^/]*\)|oklab\([^/]*\)|oklch\([^/]*\)|color\([^/]*\))$/;

test('schillen/AC-31: high contrast and less transparency keep the menus readable', async ({ page }) => {
  await signInAsAdmin(page);
  await open(page, 'topbalk');
  const surface = menu(page, 'topbalk');
  // The control: without a preference the surface is see-through.
  await expect(surface).not.toHaveCSS('background-color', OPAQUE);
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  });
  await expect(surface).toHaveCSS('background-color', OPAQUE);
  await expect(surface).toHaveCSS('backdrop-filter', 'none');
  await session.send('Emulation.setEmulatedMedia', { features: [] });

  await page.emulateMedia({ forcedColors: 'active' });
  await expect(surface).toHaveCSS('backdrop-filter', 'none');
  await expect(surface).toHaveCSS('background-color', OPAQUE);
  for (const shell of SHELLS) {
    await open(page, shell);
    const current = menu(page, shell).locator('a[aria-current="page"]');
    const other = menu(page, shell).locator('a:not([aria-current="page"])').first();
    await expect(current).toHaveCount(1);
    await expect(current, shell).not.toHaveCSS('border-top-width', '0px');
    await expect(other, shell).toHaveCSS('border-top-width', '0px');
  }
});
