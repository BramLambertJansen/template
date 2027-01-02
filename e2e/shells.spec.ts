import { expect, test, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { signIn } from './support/own-account.ts';
import { coreTexts, mainMenu, profileMenu } from './support/language.ts';

// Spec schillen, deel A, against the real stack: SidebarShell and TopbarShell via the shell switch on /design-system
// (?schil=topbalk&items=9). A style variant (shell tokens, text at 200 %) is not in theme.css and is no inline style
// (CSP style-src 'self'): the test serves the file with page.route on the same origin and loads it with
// page.addStyleTag({ url }), as e2e/support/app-theme.ts does.

const FIXTURE_DIR = path.join(import.meta.dirname, 'fixtures/shells');
const FIXTURE_PATH = '/__e2e__/shells/';
type Fixture = 'shell-tokens' | 'text-200';

// The example items of the shell switch, in the order of the bar; an app can give them its own texts.
const items = copy.shells.example;
const NINE = [
  items.shells,
  items.basis,
  items.acties,
  items.formulieren,
  items.meldingen,
  items.tabellen,
  items.kaarten,
  items.layout,
  items.patronen,
];

const topNav = (page: Page) => page.getByRole('navigation', { name: coreTexts.mainNavigation });
// The column of the shell, not every <aside>: locally the panel of the dev role switcher is also on the page, and it
// loads later (src/web/dev/role-switcher.tsx); how many <aside>s exist at measuring time is therefore timing.
// Structural: ShellFrame puts the navigation and the header of the column in one box (src/core/web/ui/shell-frame.tsx).
const shellAside = (page: Page) => page.locator('xpath=//div[aside and header]');
const sideNav = (page: Page) => shellAside(page).getByRole('navigation', { name: coreTexts.mainMenu });
const menuButton = (page: Page) => page.locator('header').getByRole('button', { name: coreTexts.openMenu });
const more = (page: Page) => topNav(page).getByRole('button', { name: coreTexts.more });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

async function signInAsAdmin(page: Page): Promise<void> {
  await page.route(`**${FIXTURE_PATH}*.css`, async (route) => {
    const name = /([\w-]+)\.css$/.exec(new URL(route.request().url()).pathname)?.[1] ?? '';
    await route.fulfill({ path: path.join(FIXTURE_DIR, `${name}.css`), contentType: 'text/css' });
  });
  await signIn(page, await createAccount('admin', { totp: true }));
}

// Loads the page, waits for the heading, loads a style variant if given and puts mouse and focus in a neutral place.
async function open(page: Page, url: string, fixture?: Fixture): Promise<void> {
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  if (fixture !== undefined) await page.addStyleTag({ url: `${FIXTURE_PATH}${fixture}.css` });
  await page.mouse.move(0, 0);
  await page.evaluate('document.activeElement && document.activeElement.blur && document.activeElement.blur()');
}

async function noHorizontalScroll(page: Page, context: string): Promise<void> {
  // As text: the e2e tsconfig has no DOM types.
  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');
  expect(overflow, `horizontal scrolling: ${context}`).toBeLessThanOrEqual(0);
}

async function height(locator: Locator): Promise<number> {
  return (await locator.boundingBox())?.height ?? 0;
}

// Every visible item in the bar (links and buttons) is at least 44 px high.
async function barItemsAtLeast44(page: Page, context: string): Promise<void> {
  const items = page.locator('header').locator('a:visible, button:visible');
  const count = await items.count();
  expect(count, `items in the bar: ${context}`).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    expect(await height(items.nth(index)), `${context}: item ${String(index)}`).toBeGreaterThanOrEqual(44);
  }
}

// Runs in the browser. The node tsconfig of e2e has no DOM types, hence via Reflect and with `unknown` (as
// readStyles in e2e/support/app-theme.ts).
function readCss(element: unknown, property: string): string {
  const read: unknown = Reflect.get(globalThis, 'getComputedStyle');
  if (typeof read !== 'function') throw new Error('getComputedStyle is missing');
  const computed: unknown = Reflect.apply(read, globalThis, [element]);
  if (typeof computed !== 'object' || computed === null) throw new Error('no computed style');
  const value: unknown = Reflect.get(computed, 'getPropertyValue');
  if (typeof value !== 'function') throw new Error('getPropertyValue is missing');
  return String(Reflect.apply(value, computed, [property]));
}

async function cssValue(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(readCss, property);
}

test.describe('shells at 375 px', () => {
  test.use({ viewport: { width: 375, height: 900 } });

  test('schillen/AC-4: TopbarShell shows the menu button; the sheet has all items and closes after a click', async ({
    page,
  }) => {
    await signInAsAdmin(page);
    // A phone on its side: upright it has the bottom menu instead of the button (part D).
    await page.setViewportSize({ width: 667, height: 375 });
    await open(page, '/design-system?schil=topbalk&items=9');
    await expect(topNav(page)).toBeHidden();
    await menuButton(page).click();
    const sheet = page.getByRole('dialog', { name: coreTexts.mainMenu });
    await expect(sheet).toBeVisible();
    // The items are the links in the menu; the name of the app above it is a link to the start screen.
    await expect(sheet.getByRole('navigation', { name: coreTexts.mainMenu }).getByRole('link')).toHaveText(NINE);
    await sheet.getByRole('link', { name: items.formulieren, exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/[?&]vak=formulieren(&|$)/);
    await expect(page).toHaveURL(/[?&]schil=topbalk(&|$)/);
  });
});

for (const width of [375, 1280]) {
  test.describe(`shells at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('schillen/AC-8: both shells, light and dark: no horizontal scroll, axe finds nothing, items 44 px', async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signInAsAdmin(page);
      for (const mode of ['light', 'dark'] as const) {
        for (const shell of ['sidebar', 'topbalk'] as const) {
          const context = `${shell}, ${mode}, ${String(width)} px`;
          await open(page, `/design-system?schil=${shell}&items=9&vak=schillen`);
          if (mode === 'dark') await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
          await noHorizontalScroll(page, context);
          await barItemsAtLeast44(page, context);
          await scanAxe(page);
        }
        if (mode === 'light') {
          await page.getByRole('button', { name: coreTexts.darkTheme }).click();
          await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        }
      }
    });
  });
}

test.describe('shells at 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('schillen/AC-8: with text at 200 % TopbarShell with nine items shows the menu button, without horizontal scroll', async ({
    page,
  }) => {
    await signInAsAdmin(page);
    await open(page, '/design-system?schil=topbalk&items=9', 'text-200');
    await expect(menuButton(page)).toBeVisible();
    await expect(topNav(page)).toBeHidden();
    await noHorizontalScroll(page, 'text at 200 %');
  });

  test('schillen/AC-6: default sizes: sidebar 256 px, bar at least 56 px, main without a maximum width', async ({
    page,
  }) => {
    await signInAsAdmin(page);
    await open(page, '/design-system?schil=sidebar&items=3');
    expect((await shellAside(page).boundingBox())?.width).toBeCloseTo(256, 0);
    expect(await height(page.locator('header'))).toBeGreaterThanOrEqual(56);
    expect(await cssValue(page.getByRole('main'), 'max-width')).toBe('none');
    await open(page, '/design-system?schil=topbalk&items=3');
    expect(await height(page.locator('header'))).toBeGreaterThanOrEqual(56);
    expect(await cssValue(page.getByRole('main'), 'max-width')).toBe('none');
  });

  test('schillen/AC-6: with the shell tokens sidebar, bar and main follow the computed sizes', async ({ page }) => {
    await signInAsAdmin(page);
    await open(page, '/design-system?schil=sidebar&items=3', 'shell-tokens');
    expect((await shellAside(page).boundingBox())?.width).toBeCloseTo(320, 0);
    expect(await height(page.locator('header'))).toBeGreaterThanOrEqual(80);
    expect(await cssValue(page.getByRole('main'), 'max-width')).toBe('640px');
    expect((await page.getByRole('main').boundingBox())?.width).toBeLessThanOrEqual(640);
    await open(page, '/design-system?schil=topbalk&items=3', 'shell-tokens');
    expect(await height(page.locator('header'))).toBeGreaterThanOrEqual(80);
    expect(await cssValue(page.getByRole('main'), 'max-width')).toBe('640px');
  });

  test('schillen/AC-9: ?schil=topbalk&items=9 and ?schil=sidebar&items=3; elsewhere schil changes nothing', async ({
    page,
  }) => {
    await signInAsAdmin(page);
    await open(page, '/design-system?schil=topbalk&items=9');
    await expect(topNav(page).getByRole('link')).toHaveText(NINE.slice(0, 5));
    await more(page).click();
    await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText(NINE.slice(5));
    await page.keyboard.press('Escape');
    await expect(shellAside(page)).toHaveCount(0);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('link', { name: coreTexts.skipToContent })).toHaveCount(1);
    await scanAxe(page);

    await open(page, '/design-system?schil=sidebar&items=3');
    await expect(sideNav(page).getByRole('link')).toHaveText(NINE.slice(0, 3));
    await expect(topNav(page)).toHaveCount(0);
    await expect(page.getByRole('main')).toHaveCount(1);

    // The menu of the app, on the side or on top: which one it has is its own choice, and schil does not change it.
    await open(page, accountPaths.accounts);
    await expect(mainMenu(page).getByRole('link').first()).toBeVisible();
    const onTop = await topNav(page).count();
    await open(page, `${accountPaths.accounts}?schil=${onTop === 0 ? 'topbalk' : 'sidebar'}&items=9`);
    // The real menu: it has links and none opens the example, so an example menu that leaks to this page is red.
    await expect(mainMenu(page).getByRole('link').first()).toBeVisible();
    await expect(mainMenu(page).locator('a[href*="schil="]')).toHaveCount(0);
    await expect(topNav(page)).toHaveCount(onTop);
  });

  test('schillen/AC-9: after a click on an example item schil and items stay and exactly that item is active', async ({
    page,
  }) => {
    await signInAsAdmin(page);
    await open(page, '/design-system?schil=topbalk&items=9');
    await topNav(page).getByRole('link', { name: items.formulieren, exact: true }).click();
    await expect(page).toHaveURL(/[?&]vak=formulieren(&|$)/);
    await expect(page).toHaveURL(/[?&]schil=topbalk(&|$)/);
    await expect(page).toHaveURL(/[?&]items=9(&|$)/);
    await expect(page.locator('a[aria-current="page"]:visible')).toHaveText([items.formulieren]);

    await more(page).click();
    await page.getByRole('menuitem', { name: items.kaarten, exact: true }).click();
    await expect(page).toHaveURL(/[?&]q=Card(&|$)/);
    await expect(page).toHaveURL(/[?&]schil=topbalk(&|$)/);
    // Only the menu: the search on "Card" also shows the example with page numbers, which marks its own page.
    await expect(topNav(page).locator('a[aria-current="page"]:visible')).toHaveCount(0);
    await expect(more(page)).toHaveAttribute('data-active', 'true');
    await more(page).click();
    await expect(page.getByRole('menuitem', { name: items.kaarten, exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByRole('menuitem', { name: items.tabellen, exact: true })).not.toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

// Spec schillen, part C. The menus of the example navigation: a test of one shell asks for it with ?schil=.
const collapseButton = (page: Page) => shellAside(page).getByRole('button', { name: coreTexts.collapseMenu });
const profileButton = (page: Page) => page.getByRole('button', { name: profileMenu });
const tip = (page: Page) => page.locator('[data-nav-tip]');
const sideLink = (page: Page, name: string) => sideNav(page).getByRole('link', { name, exact: true });
const columnWidth = async (page: Page) => (await shellAside(page).boundingBox())?.width ?? 0;
// Runs in the browser; the e2e tsconfig has no DOM types.
const overflowOf = (element: unknown) =>
  Number(Reflect.get(Object(element), 'scrollWidth')) - Number(Reflect.get(Object(element), 'clientWidth'));

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('not visible');
  return found;
}

async function collapsed(page: Page): Promise<void> {
  await collapseButton(page).click();
  await expect.poll(() => columnWidth(page)).toBeCloseTo(72, 0);
  await page.mouse.move(600, 0);
}

// The tip stands 12 px beside its item (that room belongs to the tip), centred on it.
async function tipBeside(page: Page, item: Locator, name: string): Promise<void> {
  await expect(tip(page)).toBeVisible();
  await expect(tip(page)).toHaveText(name);
  const [link, bubble] = [await box(item), await box(tip(page).locator('span'))];
  expect(bubble.x - (link.x + link.width)).toBeCloseTo(12, 0);
  expect(Math.abs(bubble.y + bubble.height / 2 - (link.y + link.height / 2))).toBeLessThanOrEqual(1);
}

test.describe('the side menu', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('schillen/AC-24: collapsed the column is 72 px and the content gets the space', async ({ page }) => {
    test.setTimeout(120_000);
    await signInAsAdmin(page);
    await open(page, '/design-system?schil=sidebar&items=9');
    await expect.poll(() => columnWidth(page)).toBeCloseTo(256, 0);
    await collapsed(page);
    expect((await box(page.getByRole('main'))).x).toBeCloseTo(72, 0);
    expect((await box(page.getByRole('main'))).width).toBeCloseTo(1280 - 72, 0);
    const parts = shellAside(page).locator('a:visible, button:visible');
    for (let index = 0; index < (await parts.count()); index += 1) {
      const part = await box(parts.nth(index));
      expect(part.x + part.width, `item ${String(index)} inside the column`).toBeLessThanOrEqual(72);
    }
    expect(await shellAside(page).evaluate(overflowOf), 'the column does not scroll sideways').toBe(0);
    for (const mode of ['light', 'dark'] as const) {
      await page.evaluate(`localStorage.setItem('thema', '${mode}')`);
      await page.reload();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
      // The choice survives the reload.
      await expect.poll(() => columnWidth(page)).toBeCloseTo(72, 0);
      await noHorizontalScroll(page, `collapsed, ${mode}`);
      await scanAxe(page);
    }
  });

  test('schillen/AC-25: the name of a collapsed item shows on hover and focus', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 660 });
    await signInAsAdmin(page);
    await open(page, '/design-system?schil=sidebar&items=9');
    await collapsed(page);
    await expect(tip(page)).toHaveCount(0);

    const first = sideLink(page, items.shells);
    await first.hover();
    await tipBeside(page, first, items.shells);
    // Onto the tip, over the gap between the item and the tip.
    const bubble = await box(tip(page).locator('span'));
    await page.mouse.move(bubble.x + bubble.width / 2, bubble.y + bubble.height / 2, { steps: 20 });
    await expect(tip(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tip(page)).toHaveCount(0);
    await page.mouse.move(600, 0);

    // Keyboard: Tab to the item at the end of the list, which scrolls the list.
    const last = sideLink(page, items.patronen);
    const lastBefore = await box(last);
    await first.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await tipBeside(page, first, items.shells);
    for (let step = 1; step < NINE.length; step += 1) await page.keyboard.press('Tab');
    await expect(last).toBeFocused();
    expect((await box(last)).y).toBeLessThan(lastBefore.y);
    await tipBeside(page, last, items.patronen);
    await page.keyboard.press('Escape');
    await expect(tip(page)).toHaveCount(0);
    await expect(last).toBeFocused();

    const expand = shellAside(page).getByRole('button', { name: coreTexts.expandMenu });
    await expand.hover();
    await tipBeside(page, expand, coreTexts.expandMenu);
  });

  test('schillen/AC-26: one profile menu, at the bottom of the column and in view', async ({ page }) => {
    test.setTimeout(120_000);
    await signInAsAdmin(page);
    await open(page, '/design-system?schil=sidebar&items=9&vak=formulieren');
    await expect(profileButton(page)).toHaveCount(1);
    const atBottom = async () => {
      const profile = await box(profileButton(page));
      expect(profile.x).toBeLessThan(256);
      expect(900 - (profile.y + profile.height)).toBeLessThanOrEqual(32);
    };
    await atBottom();
    await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
    expect(await page.evaluate<number>('window.scrollY')).toBeGreaterThan(0);
    await expect(profileButton(page)).toBeInViewport({ ratio: 1 });
    await atBottom();

    await page.setViewportSize({ width: 375, height: 900 });
    await page.evaluate('window.scrollTo(0, 0)');
    await expect(profileButton(page)).toHaveCount(1);
    expect((await box(profileButton(page))).y).toBeLessThan(100);

    await page.setViewportSize({ width: 1280, height: 360 });
    const reachable = async (locator: Locator) => {
      await locator.focus();
      await expect(locator).toBeInViewport({ ratio: 1 });
    };
    for (const state of ['expanded', 'collapsed']) {
      if (state === 'collapsed') await collapsed(page);
      for (const name of NINE) await reachable(sideLink(page, name));
      const button = state === 'collapsed' ? coreTexts.expandMenu : coreTexts.collapseMenu;
      await reachable(shellAside(page).getByRole('button', { name: button }));
      await reachable(profileButton(page));
    }
  });
});

// The room between the lower edge of the bar and the focused element; null when the focus is not in main.
const FOCUS_UNDER_BAR = `(() => {
  const active = document.activeElement;
  if (active === null || active.closest('main') === null) return null;
  return active.getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom;
})()`;

test.describe('the top menu', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('schillen/AC-27: the top bar stays in view and covers no focus', async ({ page }) => {
    test.setTimeout(120_000);
    await signInAsAdmin(page);
    for (const fixture of [undefined, 'shell-tokens'] as const) {
      await open(page, '/design-system?schil=topbalk&items=9&vak=formulieren', fixture);
      if (fixture !== undefined) await expect.poll(() => height(page.locator('header'))).toBeGreaterThanOrEqual(80);
      await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
      expect(await page.evaluate<number>('window.scrollY')).toBeGreaterThan(300);
      expect((await box(page.locator('header'))).y).toBeCloseTo(0, 0);

      await page.getByRole('main').locator('button:enabled, input:enabled').last().focus();
      let seen = 0;
      for (let step = 0; step < 30; step += 1) {
        await page.keyboard.press('Shift+Tab');
        const room = await page.evaluate<number | null>(FOCUS_UNDER_BAR);
        if (room === null) continue;
        seen += 1;
        expect(room, `step ${String(step)}, ${fixture ?? 'default height'}`).toBeGreaterThanOrEqual(0);
      }
      expect(seen).toBeGreaterThan(10);
    }

    await page.setViewportSize({ width: 1280, height: 500 });
    await page.evaluate('window.scrollTo(0, 400)');
    expect((await box(page.locator('header'))).y).toBeLessThan(0);
  });
});
