import { expect, test, type Locator, type Page } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { signIn } from './support/own-account.ts';
import { coreTexts, mainMenu } from './support/language.ts';
import { checkScreen } from './support/screen-check.ts';

// Spec schillen, part D, against the real stack: the bottom menu of both shells on a phone. It also runs in an app, so it
// opens only the shell switch on /design-system and the sign-in screen: an app with its own shell has no bar elsewhere.

const SHELLS = ['sidebar', 'topbalk'] as const;
type Shell = (typeof SHELLS)[number];

const PHONE = { width: 375, height: 900 };
const NORMAL_TEXT = { standard: 16, fixed: 13 };
const LARGE_TEXT = { standard: 32, fixed: 26 };

test.use({ viewport: PHONE });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const signInAsAdmin = async (page: Page) => signIn(page, await createAccount('admin', { totp: true }));

async function open(page: Page, shell: Shell, vak = 'schillen'): Promise<void> {
  await page.goto(`/design-system?schil=${shell}&items=9&vak=${vak}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.mouse.move(0, 0);
}

const box = async (locator: Locator) => {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('not visible');
  return found;
};

const bar = (page: Page) => page.locator('[data-bottom-menu] nav');
const places = (page: Page) => bar(page).locator('a, button');
const moreButton = (page: Page) => bar(page).getByRole('button', { name: coreTexts.more });
const list = (page: Page) => page.getByRole('dialog', { name: coreTexts.more });
const menuButton = (page: Page) => page.locator('header').getByRole('button', { name: coreTexts.openMenu });

// Runs in the browser; the e2e tsconfig has no DOM types.
const ACTIVE_IN_MAIN = `(() => {
  const active = document.activeElement;
  if (active === null || active.closest('main') === null) return null;
  const nav = document.querySelector('[data-bottom-menu] nav');
  return nav.getBoundingClientRect().top - active.getBoundingClientRect().bottom;
})()`;

/** Tabs through the page; no element of main with the focus lies behind the bar. */
async function focusStaysClear(page: Page, context: string): Promise<void> {
  await page.evaluate('window.scrollTo(0, 0)');
  await page.getByRole('heading', { level: 1 }).focus();
  let seen = 0;
  for (let press = 0; press < 40; press += 1) {
    await page.keyboard.press('Tab');
    const room = await page.evaluate<number | null>(ACTIVE_IN_MAIN);
    if (room === null) continue;
    seen += 1;
    expect(room, `${context}, step ${String(press)}`).toBeGreaterThanOrEqual(0);
  }
  expect(seen, context).toBeGreaterThan(10);
}

const LAST_CONTROL = 'main button:enabled, main input:enabled, main a[href]';

async function lastControlAbove(page: Page, context: string): Promise<void> {
  await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
  const last = page.locator(LAST_CONTROL).filter({ visible: true }).last();
  const control = await box(last);
  expect(control.y + control.height, context).toBeLessThanOrEqual((await box(bar(page))).y);
}

async function messageAbove(page: Page, context: string): Promise<void> {
  await page.getByRole('button', { name: 'Show success toast' }).click();
  const message = page.getByRole('status').filter({ hasText: 'Change saved.' }).last();
  await expect(message).toBeVisible();
  await expect
    .poll(
      async () => {
        const [own, over] = [await box(message), await box(bar(page))];
        return over.y - (own.y + own.height);
      },
      { message: context },
    )
    .toBeGreaterThanOrEqual(0);
}

// --- Where the bar shows ---------------------------------------------------------------------------------------------
const WITH_BAR = [
  [320, 900],
  [375, 900],
  [767, 900],
  [375, 384],
] as const;
const WITH_BUTTON = [
  [319, 900],
  [375, 383],
  [667, 375],
] as const;

/** How many of bar, menu button, column and top items are on screen. */
async function shownMenus(page: Page) {
  const parts = {
    bar: bar(page),
    button: menuButton(page),
    column: page.locator('xpath=//div[aside and header]//nav'),
    top: page.locator('header').getByRole('navigation', { name: coreTexts.mainNavigation }),
  };
  const shown: string[] = [];
  for (const [name, locator] of Object.entries(parts)) {
    if ((await locator.filter({ visible: true }).count()) > 0) shown.push(name);
  }
  expect(await mainMenu(page).count(), 'main menus found').toBeLessThanOrEqual(1);
  return shown;
}

test('schillen/AC-32: the bar or the menu button, by the size of the window', async ({ page }) => {
  test.setTimeout(180_000);
  await signInAsAdmin(page);
  const text = await page.context().newCDPSession(page);
  for (const shell of SHELLS) {
    await page.setViewportSize(PHONE);
    await open(page, shell);
    const at = async (width: number, height: number) => {
      await page.setViewportSize({ width, height });
      return shownMenus(page);
    };
    for (const [width, height] of WITH_BAR) {
      expect(await at(width, height), `${shell} at ${String(width)} x ${String(height)}`).toStrictEqual(['bar']);
    }
    for (const [width, height] of WITH_BUTTON) {
      expect(await at(width, height), `${shell} at ${String(width)} x ${String(height)}`).toStrictEqual(['button']);
    }
    for (const width of [768, 1280]) {
      const shown = await at(width, 900);
      expect(shown, `${shell} at ${String(width)}`).toHaveLength(1);
      expect(shown, `${shell} at ${String(width)}`).not.toContain('bar');
    }
    await text.send('Page.setFontSizes', { fontSizes: LARGE_TEXT });
    expect(await at(375, 900), `${shell}, text of 32 px`).toStrictEqual(['button']);
    await text.send('Page.setFontSizes', { fontSizes: NORMAL_TEXT });
  }
});

// --- The list "More" -------------------------------------------------------------------------------------------------
async function openList(page: Page): Promise<void> {
  await moreButton(page).click();
  await expect(list(page)).toBeVisible();
}

async function closedWithFocusBack(page: Page): Promise<void> {
  await expect(list(page)).toBeHidden();
  await expect(moreButton(page)).toBeFocused();
}

test('schillen/AC-37: "More" opens a dialog from below, and every way of closing returns the focus', async ({
  page,
}) => {
  await signInAsAdmin(page);
  await open(page, 'sidebar');
  await openList(page);
  await expect.poll(async () => (await box(list(page))).y + (await box(list(page))).height).toBeCloseTo(900, 0);
  const dialog = await box(list(page));
  expect(dialog.x).toBeCloseTo(0, 0);
  expect(dialog.width).toBeCloseTo(375, 0);
  expect(dialog.height).toBeLessThan(900);

  await page.keyboard.press('Escape');
  await closedWithFocusBack(page);
  await openList(page);
  await page.mouse.click(10, 10);
  await closedWithFocusBack(page);
  await openList(page);
  await list(page).getByRole('button', { name: coreTexts.close }).click();
  await closedWithFocusBack(page);
  await openList(page);
  const before = page.url();
  await list(page).getByRole('link').last().click();
  await closedWithFocusBack(page);
  expect(page.url()).not.toBe(before);
});

// --- Sizes -------------------------------------------------------------------------------------------------------------
const LONG_NAME = 'Reports and analyses across all departments';
const rename = (element: unknown, text: string) => {
  Reflect.set(Object(element), 'textContent', text);
};
const cutOff = (element: unknown) =>
  Number(Reflect.get(Object(element), 'scrollWidth')) - Number(Reflect.get(Object(element), 'clientWidth'));
const fontSize = (element: unknown) => {
  const read: unknown = Reflect.get(globalThis, 'getComputedStyle');
  if (typeof read !== 'function') throw new Error('getComputedStyle is missing');
  return Number.parseFloat(String(Reflect.get(Object(Reflect.apply(read, globalThis, [element])), 'fontSize')));
};
const overflow = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');

test('schillen/AC-38: places of 44 px, labels of 14 px, long names cut off, no sideways scroll', async ({ page }) => {
  test.setTimeout(180_000);
  await signInAsAdmin(page);
  for (const shell of SHELLS) {
    for (const width of [320, 375]) {
      const context = `${shell} at ${String(width)} px`;
      await page.setViewportSize({ width, height: 900 });
      await open(page, shell);
      await expect(places(page)).toHaveCount(4);
      for (let index = 0; index < 4; index += 1) {
        const place = await box(places(page).nth(index));
        expect(place.width, `${context}: width ${String(index)}`).toBeGreaterThanOrEqual(44);
        expect(place.height, `${context}: height ${String(index)}`).toBeGreaterThanOrEqual(44);
        const label = places(page).nth(index).locator('.truncate');
        expect(await label.evaluate(fontSize), `${context}: label ${String(index)}`).toBeGreaterThanOrEqual(14);
      }
      const first = bar(page).locator('a .truncate').first();
      await first.evaluate(rename, LONG_NAME);
      expect(await first.evaluate(cutOff), context).toBeGreaterThan(0);
      await expect(bar(page).getByRole('link', { name: LONG_NAME })).toBeVisible();
      expect(await overflow(page), context).toBeLessThanOrEqual(0);
    }
  }
});

for (const shell of SHELLS) {
  test(`schillen/AC-38: checkScreen finds nothing with "More" open (${shell})`, async ({ page }) => {
    await signInAsAdmin(page);
    await open(page, shell);
    await openList(page);
    await checkScreen(`bottom-menu-more-${shell}`, list(page));
  });
}

// --- The room it takes ---------------------------------------------------------------------------------------------------
test('schillen/AC-39: the last control and every focused element stay above the bar', async ({ page }) => {
  test.setTimeout(180_000);
  await signInAsAdmin(page);
  for (const shell of SHELLS) {
    await open(page, shell, 'formulieren');
    await lastControlAbove(page, shell);
    await focusStaysClear(page, shell);
  }
});

test('schillen/AC-40: a message stands above the bar', async ({ page }) => {
  await signInAsAdmin(page);
  await open(page, 'topbalk', 'meldingen');
  await messageAbove(page, 'at 375 px');
});

const setToken = (page: Page, token: string, value: string) =>
  page.evaluate(`document.documentElement.style.setProperty('${token}', '${value}')`);

test('schillen/AC-42: the height of the bar follows its token, and is never lower than a control', async ({ page }) => {
  test.setTimeout(180_000);
  await signInAsAdmin(page);
  await open(page, 'sidebar', 'meldingen');
  await setToken(page, '--shell-bottom-menu-height', '6rem');
  expect((await box(bar(page))).height).toBeCloseTo(96, 0);
  await messageAbove(page, '6rem');
  await lastControlAbove(page, '6rem');
  await open(page, 'sidebar', 'formulieren');
  await setToken(page, '--shell-bottom-menu-height', '6rem');
  await lastControlAbove(page, '6rem, forms');
  await focusStaysClear(page, '6rem');

  await setToken(page, '--shell-bottom-menu-height', '1rem');
  const nav = await box(bar(page));
  for (let index = 0; index < 4; index += 1) {
    const place = await box(places(page).nth(index));
    expect(place.height).toBeGreaterThanOrEqual(44);
    expect(place.y).toBeGreaterThanOrEqual(nav.y);
    expect(place.y + place.height).toBeLessThanOrEqual(nav.y + nav.height);
  }
});

// What the page keeps free when there is no bar.
const NO_ROOM = `(() => {
  const toaster = document.querySelector('[data-toaster]');
  const main = document.querySelector('main');
  return {
    scroll: getComputedStyle(document.documentElement).scrollPaddingBottom,
    messages: getComputedStyle(toaster).bottom,
    column: main.closest('div') === null ? '0px' : getComputedStyle(main.parentElement).paddingBottom,
  };
})()`;
const FREE = { scroll: 'auto', messages: '16px', column: '0px' };

test('schillen/AC-43: without a bar on the page nothing keeps room for it', async ({ page }) => {
  await page.goto(accountPaths.login);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await page.evaluate(NO_ROOM), 'sign-in at 375 px').toStrictEqual(FREE);

  await signInAsAdmin(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, 'sidebar');
  expect(await page.evaluate(NO_ROOM), 'a shell at 1280 px').toStrictEqual(FREE);

  await page.setViewportSize(PHONE);
  await open(page, 'sidebar');
  // The control: with the bar there is room.
  expect(await page.evaluate(NO_ROOM)).not.toStrictEqual(FREE);
  await page.evaluate("document.querySelector('[data-bottom-menu]').remove()");
  expect(await page.evaluate(NO_ROOM), 'a shell without the box, as an own shell').toStrictEqual(FREE);
});

// --- Typing --------------------------------------------------------------------------------------------------------------
// A text field of the test's own at the end of main, so nothing of the page lies between it and the bar.
const ADD_FIELD = `(() => {
  const field = document.createElement('input');
  field.setAttribute('aria-label', 'Probe');
  document.querySelector('main').append(field);
})()`;

const probe = (page: Page) => page.getByRole('textbox', { name: 'Probe' });
const pageSize = (page: Page) =>
  page.evaluate<[number, number]>('[window.scrollY, document.documentElement.scrollHeight]');

async function openWithField(page: Page): Promise<void> {
  await signInAsAdmin(page);
  await open(page, 'sidebar');
  await page.evaluate(ADD_FIELD);
  await probe(page).scrollIntoViewIfNeeded();
}

test.describe('with a finger', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test('schillen/AC-41: a text field moves the bar out of view, and nothing jumps', async ({ page }) => {
    await openWithField(page);
    await expect(bar(page)).toBeInViewport();
    const before = await pageSize(page);
    await probe(page).focus();
    await expect(bar(page)).not.toBeInViewport();
    expect(await pageSize(page)).toStrictEqual(before);
    await probe(page).blur();
    await expect(bar(page)).toBeInViewport({ ratio: 1 });

    await probe(page).focus();
    await expect(bar(page)).not.toBeInViewport();
    await page.keyboard.press('Tab');
    await expect(places(page).first()).toBeFocused();
    await expect(bar(page)).toBeInViewport({ ratio: 1 });
  });
});

test('schillen/AC-50: with a mouse the bar stays while a text field has the focus', async ({ page }) => {
  await openWithField(page);
  await probe(page).focus();
  await expect(probe(page)).toBeFocused();
  await expect(bar(page)).toBeInViewport({ ratio: 1 });
});

// --- A long list and a turned phone ------------------------------------------------------------------------------------
const scrolls = (element: unknown) =>
  Number(Reflect.get(Object(element), 'scrollHeight')) - Number(Reflect.get(Object(element), 'clientHeight'));

test('schillen/AC-46: a list longer than the window scrolls, and its head stays', async ({ page }) => {
  await signInAsAdmin(page);
  await page.setViewportSize({ width: 375, height: 384 });
  await open(page, 'topbalk');
  // Rows high enough that the list cannot fit.
  await setToken(page, '--density-control', '4rem');
  await openList(page);
  const scroller = list(page).locator('nav').locator('xpath=ancestor::div[contains(@class, "overflow-y-auto")][1]');
  expect(await scroller.evaluate(scrolls)).toBeGreaterThan(0);
  const last = list(page).getByRole('link').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(list(page).getByRole('heading', { name: coreTexts.more })).toBeInViewport({ ratio: 1 });
  await expect(list(page).getByRole('button', { name: coreTexts.close })).toBeInViewport({ ratio: 1 });
});

test('schillen/AC-48: turned to its side with "More" open, the list stays until Close and the menu button works', async ({
  page,
}) => {
  await signInAsAdmin(page);
  await open(page, 'sidebar');
  await openList(page);
  await page.setViewportSize({ width: 667, height: 375 });
  await expect(list(page)).toBeInViewport();
  await list(page).getByRole('button', { name: coreTexts.close }).click();
  await expect(list(page)).toBeHidden();
  await page.evaluate('window.scrollTo(0, 200)');
  expect(await page.evaluate<number>('window.scrollY')).toBeGreaterThan(0);
  await menuButton(page).click();
  await expect(page.getByRole('dialog', { name: coreTexts.mainMenu })).toBeVisible();
});
