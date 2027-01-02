import { expect, test, type Locator, type Page } from '@playwright/test';
import { trialScreenTexts as texts } from '../src/core/web/copy/trial-screen.ts';
import { themes } from '../src/web/styles/themes.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { readStyles } from './support/app-theme.ts';
import { coreTexts } from './support/language.ts';
import { signIn } from './support/own-account.ts';
import { checkScreen } from './support/screen-check.ts';

// Spec trial-screen: the example work screen at /design-system/example, in a real browser.

const PHONE = { width: 375, height: 812 };
const NORMAL_TEXT = { standard: 16, fixed: 13 };
const LARGE_TEXT = { standard: 32, fixed: 26 };

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

async function open(page: Page, search = ''): Promise<void> {
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto(`/design-system/example${search}`);
  await expect(page.getByRole('heading', { level: 1, name: texts.title })).toBeVisible();
}

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const row = (page: Page, name: string) =>
  region(page, texts.products).getByRole('button', { name: new RegExp(`^${name}`) });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const bar = (page: Page) => page.getByRole('group', { name: texts.barLabel }).locator('..');
const member = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name });

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('not visible');
  return found;
}

async function textSize(page: Page, fontSizes: typeof NORMAL_TEXT): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send('Page.setFontSizes', { fontSizes });
}

// --- Keyboard ------------------------------------------------------------------------------------------------------------
// Runs in the browser; the e2e tsconfig has no DOM types.
const isFocused = (element: unknown) =>
  Reflect.get(Object(Reflect.get(Object(element), 'ownerDocument')), 'activeElement') === element;

/** What the element with focus draws differently from the same element without it. */
const FOCUS_SHOWS = `(() => {
  const element = document.activeElement;
  const look = () => {
    const style = getComputedStyle(element);
    return [style.outlineStyle, style.outlineWidth, style.boxShadow].join('|');
  };
  const withFocus = look();
  element.blur();
  const without = look();
  element.focus({ preventScroll: true });
  return withFocus !== without;
})()`;

async function focusedAndVisible(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeFocused();
  await expect.poll(() => page.evaluate<boolean>(FOCUS_SHOWS), 'the focus shows').toBe(true);
}

async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let press = 0; press < 80; press += 1) {
    await page.keyboard.press('Tab');
    if ((await target.count()) === 1 && (await target.evaluate(isFocused))) {
      await focusedAndVisible(page, target);
      return;
    }
  }
  throw new Error(`Tab never reaches ${String(target)}`);
}

async function enterOn(page: Page, target: Locator): Promise<void> {
  await tabTo(page, target);
  await page.keyboard.press('Enter');
}

test('trial-screen/AC-5: the task works with the keyboard alone, and the focus never gets lost', async ({ page }) => {
  await open(page);
  const cola = row(page, 'Cola');
  const oneLess = button(page, texts.oneLess('Cola'));
  const choose = button(page, texts.chooseMember);

  await enterOn(page, cola);
  await enterOn(page, oneLess);
  await focusedAndVisible(page, cola);

  await page.keyboard.press('Enter');
  await enterOn(page, button(page, texts.clear));
  await focusedAndVisible(page, region(page, texts.products));

  await enterOn(page, cola);
  await enterOn(page, choose);
  await page.keyboard.press('Escape');
  await focusedAndVisible(page, choose);
  // The dialog tells the screen in a queued close event; a key that comes before it would be lost.
  await page.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');

  await page.keyboard.press('Enter');
  await enterOn(page, member(page, 'Lisa Bakker'));
  await focusedAndVisible(page, region(page, texts.products));
  await expect(page.getByRole('status').filter({ hasText: texts.ordered('Lisa Bakker') })).toBeVisible();

  const undo = button(page, texts.undoName(5, 'Lisa Bakker'));
  await enterOn(page, undo);
  await expect(undo).toHaveCount(0);
  await focusedAndVisible(page, region(page, texts.latest));
});

// --- Kinds ---------------------------------------------------------------------------------------------------------------
const productRows = (page: Page) => region(page, texts.products).getByRole('listitem');

test('trial-screen/AC-6: the kind stands in the address', async ({ page }) => {
  await open(page);
  await row(page, 'Cola').click();
  await button(page, texts.kinds.beer).click();
  await expect(page).toHaveURL(/\?kind=beer$/);
  await expect(productRows(page)).toHaveCount(3);
  await expect(button(page, texts.kinds.beer)).toHaveAttribute('aria-pressed', 'true');

  await button(page, texts.kinds.wine).click();
  await expect(page).toHaveURL(/\?kind=wine$/);
  await expect(productRows(page)).toHaveCount(1);
  // Chosen products of another kind stay counted.
  await expect(bar(page).getByRole('status')).toContainText('1 product');

  await page.goBack();
  await expect(page).toHaveURL(/\?kind=beer$/);
  await expect(productRows(page)).toHaveCount(3);

  await page.goto('/design-system/example?kind=cheese');
  await expect(productRows(page)).toHaveCount(8);
  await expect(button(page, texts.kinds.all)).toHaveAttribute('aria-pressed', 'true');
});

test('trial-screen/AC-6: the kind stands in the address: choosing one keeps the place on the page', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await open(page);
  const kinds = page.getByRole('group', { name: texts.kindsLabel });
  const scrolled = () => page.evaluate<number>('window.scrollY');
  await page.evaluate(`window.scrollTo(0, ${String((await box(kinds)).y - 100)})`);
  const before = await scrolled();
  expect(before).toBeGreaterThan(0);

  await button(page, texts.kinds.beer).click();
  await expect(page).toHaveURL(/\?kind=beer$/);
  await expect(productRows(page)).toHaveCount(3);
  expect(await scrolled()).toBe(before);
  await expect(kinds).toBeInViewport({ ratio: 1 });
});

// --- Phone, bar and messages ---------------------------------------------------------------------------------------------
async function barInView(page: Page, context: string): Promise<void> {
  const window = page.viewportSize() ?? PHONE;
  await expect
    .poll(async () => {
      const own = await box(bar(page));
      return own.y >= 0 && own.y + own.height <= window.height;
    }, `${context}: the bar is in view`)
    .toBe(true);
}

// The screen ends with the choice of a theme, in an app without themes with the last Undo.
const withThemes = Object.keys(themes).length > 0;

/** Tabs through the whole screen; no element with focus outside the bar may lie under it. */
async function nothingUnderTheBar(page: Page, context: string): Promise<void> {
  const last = withThemes
    ? page.getByRole('combobox', { name: coreTexts.appTheme, exact: true })
    : region(page, texts.latest).getByRole('button').last();
  await page.getByRole('heading', { level: 1 }).focus();
  for (let press = 0; press < 80; press += 1) {
    await page.keyboard.press('Tab');
    const focused = page.locator('main :focus');
    if ((await focused.count()) === 0) break;
    if ((await bar(page).locator(':focus').count()) === 1) continue;
    const [own, over] = [await box(focused), await box(bar(page))];
    const apart = own.y + own.height <= over.y || own.y >= over.y + over.height;
    const name = (await focused.textContent()) ?? '';
    expect(apart, `${context}: the bar covers ${name}`).toBe(true);
    if (await last.evaluate(isFocused)) return;
  }
  throw new Error(`${context}: the last element before the bar never had focus`);
}

test('trial-screen/AC-7: products first on a phone, and the bar and messages cover nothing', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize(PHONE);
  await open(page);
  const first = await box(row(page, 'Lager'));
  expect(first.y + first.height, 'the first product is in the first view').toBeLessThanOrEqual(PHONE.height);

  await row(page, 'Cola').click();
  for (const [width, fontSizes, context] of [
    [375, NORMAL_TEXT, '375 px'],
    [1280, NORMAL_TEXT, '1280 px'],
    [375, LARGE_TEXT, '375 px, text 200 %'],
  ] as const) {
    await page.setViewportSize({ width, height: PHONE.height });
    await textSize(page, fontSizes);
    await page.evaluate('window.scrollTo(0, 0)');
    await barInView(page, `${context}, top`);
    await nothingUnderTheBar(page, context);
    await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
    await barInView(page, `${context}, end`);
    const end = await box(
      withThemes
        ? page.getByText(texts.appThemeScope(coreTexts.defaultAppTheme), { exact: true })
        : region(page, texts.latest).getByRole('button').last(),
    );
    expect(end.y + end.height, `${context}: room below the content`).toBeLessThanOrEqual((await box(bar(page))).y);
  }
});

async function messageClear(page: Page, message: string, context: string): Promise<void> {
  const toast = page.getByRole('status').filter({ hasText: message }).last();
  await expect(toast).toBeVisible();
  await expect
    .poll(async () => {
      const [own, over] = [await box(toast), await box(bar(page))];
      return own.y + own.height <= over.y && own.y >= 0;
    }, `${context}: the message stands above the bar`)
    .toBe(true);
}

test('trial-screen/AC-7: products first on a phone, and the bar and messages cover nothing: a message', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await open(page);
  await row(page, 'Cola').click();
  await button(page, texts.undoName(4, 'Joost van Dam')).click();
  await messageClear(page, texts.undone('Joost van Dam'), 'in the middle of the page');

  await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
  await messageClear(page, texts.undone('Joost van Dam'), 'at the end of the page');
});

// A page shorter than the window: the bar stands under the content and moves with it, without a scroll or a resize.
const TALL = { width: 1280, height: 1300 };

// Directly above, not just apart: a message that stayed where the bar was before also misses it by luck.
async function messagesRest(page: Page, message: string, context: string): Promise<void> {
  await expect(page.getByRole('status').filter({ hasText: message }).last()).toBeVisible();
  await expect
    .poll(async () => {
      const [own, over] = [await box(page.locator('[data-toaster]')), await box(bar(page))];
      const gap = over.y - (own.y + own.height);
      return gap >= 0 && gap <= 24 ? 'on the bar' : `${String(Math.round(gap))} px above the bar`;
    }, `${context}: the messages stand directly above the bar`)
    .toBe('on the bar');
}

async function order(page: Page, product: string, name: string): Promise<void> {
  await row(page, product).click();
  await button(page, texts.chooseMember).click();
  await member(page, name).click();
}

test('trial-screen/AC-7: products first on a phone, and the bar and messages cover nothing: content shrinks', async ({
  page,
}) => {
  await page.setViewportSize(TALL);
  await open(page);
  await button(page, texts.kinds.wine).click();
  await row(page, 'White wine').click();
  await button(page, texts.undoName(4, 'Joost van Dam')).click();
  await messagesRest(page, texts.undone('Joost van Dam'), 'after an Undo');
});

test('trial-screen/AC-7: products first on a phone, and the bar and messages cover nothing: many orders', async ({
  page,
}) => {
  await page.setViewportSize(TALL);
  await open(page);
  for (const name of ['Lisa Bakker', 'Kees Mulder', 'Trombones']) await order(page, 'Cola', name);
  await expect(region(page, texts.latest).getByRole('listitem')).toHaveCount(7);
  await row(page, 'Cola').click();
  await button(page, texts.undoName(4, 'Joost van Dam')).click();
  await messagesRest(page, texts.undone('Joost van Dam'), 'seven orders, after an Undo');
});

test('trial-screen/AC-7: products first on a phone, and the bar and messages cover nothing: another kind', async ({
  page,
}) => {
  await page.setViewportSize(TALL);
  await open(page);
  await row(page, 'Cola').click();
  await button(page, texts.undoName(4, 'Joost van Dam')).click();
  for (const kind of [texts.kinds.wine, texts.kinds.all, texts.kinds.beer]) {
    await button(page, kind).click();
    await messagesRest(page, texts.undone('Joost van Dam'), `kind ${kind}`);
  }
});

const LONG_NAME = 'Maximiliaan Bartholomeus van den Heuvel tot Beichlingen';
const rename = (element: unknown, text: string) => {
  Reflect.set(Object(element), 'textContent', text);
};

test('trial-screen/AC-7: products first on a phone, and the bar and messages cover nothing: a long name', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await open(page);
  const order = region(page, texts.latest).getByRole('listitem').first();
  const name = order.getByText('Joost van Dam', { exact: true });
  const amount = order.getByText(/6[.,]80/);
  const line = (await box(amount)).height;
  await name.evaluate(rename, LONG_NAME);
  await expect.poll(async () => (await box(order.getByText(LONG_NAME))).height).toBeGreaterThan(line * 1.5);
  expect((await box(amount)).height, 'the amount stays on one line').toBe(line);
  expect(await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')).toBeLessThanOrEqual(
    0,
  );
});

// --- The heavy card ------------------------------------------------------------------------------------------------------
interface TextBox {
  readonly part: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: string;
  readonly min: number;
}

// The scripts below run in the browser as text: the e2e tsconfig has no DOM types. The heavy card is the only hero surface.
const HEAVY = `document.querySelector('.hero-surface')`;

/**
 * The boxes of the lines of text of the card, from its corner, with their color and the contrast each needs. A range
 * gives the box of each line; a wrapped paragraph itself is as wide as the card. The large figure, the second part,
 * needs 3; every other text 4.5, also when it is set large.
 */
const textBoxes = (page: Page) =>
  page.evaluate<TextBox[]>(`(() => {
    const card = ${HEAVY};
    const origin = card.getBoundingClientRect();
    return [...card.children].flatMap((child, part) => {
      const range = document.createRange();
      range.selectNodeContents(child);
      return [...range.getClientRects()].map((line) => ({
        part,
        x: line.x - origin.x,
        y: line.y - origin.y,
        width: line.width,
        height: line.height,
        color: getComputedStyle(child).color,
        min: part === 1 ? 3 : 4.5,
      }));
    });
  })()`);

const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate(`[...${HEAVY}.children].forEach((child) => { child.style.visibility = '${hidden ? 'hidden' : ''}'; })`);

/** For each box the lowest contrast of its color against a pixel of the card without its text. */
async function lowestContrast(page: Page, card: Locator, boxes: readonly TextBox[]): Promise<number[]> {
  await setHidden(page, true);
  const picture = (await card.screenshot()).toString('base64');
  await setHidden(page, false);
  const viewer = await page.context().newPage();
  try {
    return await viewer.evaluate<number[]>(`(async () => {
      const image = new Image();
      image.src = 'data:image/png;base64,${picture}';
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      const light = ([r, gr, b]) => {
        const [x, y, z] = [r, gr, b].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * x + 0.7152 * y + 0.0722 * z;
      };
      const boxes = ${JSON.stringify(boxes)};
      return boxes.map((box) => {
        g.clearRect(0, 0, canvas.width, canvas.height);
        g.fillStyle = box.color;
        g.fillRect(0, 0, 1, 1);
        const text = light(g.getImageData(0, 0, 1, 1).data);
        g.drawImage(image, 0, 0);
        const x = Math.max(0, Math.floor(box.x));
        const y = Math.max(0, Math.floor(box.y));
        const data = g.getImageData(x, y, Math.ceil(box.width), Math.ceil(box.height)).data;
        let lowest = 21;
        for (let at = 0; at < data.length; at += 4) {
          if (data[at + 3] === 0) continue;
          const behind = light(data.subarray(at, at + 3));
          lowest = Math.min(lowest, (Math.max(text, behind) + 0.05) / (Math.min(text, behind) + 0.05));
        }
        return lowest;
      });
    })()`);
  } finally {
    await viewer.close();
  }
}

async function cardFaults(page: Page, card: Locator): Promise<string[]> {
  const boxes = await textBoxes(page);
  const found = await lowestContrast(page, card, boxes);
  return boxes.flatMap((own, index) =>
    (found[index] ?? 0) < own.min
      ? [`part ${String(own.part)}: ${(found[index] ?? 0).toFixed(2)} < ${String(own.min)}`]
      : [],
  );
}

// The role switcher of the dev build floats over a corner of a narrow screen. A constructed sheet: the CSP takes no
// inline <style>.
const hideRoleSwitcher = (page: Page) =>
  page.evaluate(`(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('[aria-controls="dev-rolwisselaar"] { display: none !important }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  })()`);

// The label goes to the top right corner, where the glow is.
const onTheGlow = (page: Page) =>
  page.evaluate(`(() => {
    const card = ${HEAVY};
    card.style.position = 'relative';
    Object.assign(card.firstElementChild.style, { position: 'absolute', top: '0', right: '0' });
  })()`);

test('trial-screen/AC-8: text on the heavy card is readable at every pixel', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  const card = page.getByRole('group', { name: texts.revenue });
  await hideRoleSwitcher(page);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(`document.documentElement.setAttribute('data-theme', '${theme}')`);
    for (const [width, fontSizes] of [
      [320, NORMAL_TEXT],
      [1280, NORMAL_TEXT],
      [320, LARGE_TEXT],
      [1280, LARGE_TEXT],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await textSize(page, fontSizes);
      const context = `${theme}, ${String(width)} px, text ${String(fontSizes.standard)} px`;
      expect(new Set((await textBoxes(page)).map((own) => own.part)).size, context).toBe(3);
      expect(await cardFaults(page, card), context).toStrictEqual([]);
    }
  }
});

test('trial-screen/AC-8: text on the heavy card is readable at every pixel: text on the glow is found', async ({
  page,
}) => {
  await open(page);
  const card = page.getByRole('group', { name: texts.revenue });
  await onTheGlow(page);
  expect(await cardFaults(page, card)).toStrictEqual([expect.stringMatching(/^part 0: /)]);
});

const LONG_LABEL = 'Revenue of the whole bar tonight, members and guests together';

test('trial-screen/AC-8: text on the heavy card is readable at every pixel: a long label stays off the glow', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page);
  await hideRoleSwitcher(page);
  // By its class: the label that names the group changes here.
  const card = page.locator('.hero-surface');
  await card.locator('p').first().evaluate(rename, LONG_LABEL);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(`document.documentElement.setAttribute('data-theme', '${theme}')`);
    for (const [width, fontSizes] of [
      [320, NORMAL_TEXT],
      [320, LARGE_TEXT],
      [1280, NORMAL_TEXT],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await textSize(page, fontSizes);
      const context = `${theme}, ${String(width)} px, text ${String(fontSizes.standard)} px`;
      expect(await cardFaults(page, card), context).toStrictEqual([]);
    }
  }
});

// --- The whole screen ----------------------------------------------------------------------------------------------------
const background = async (locator: Locator) =>
  (await locator.evaluate(readStyles, ['background-color']))['background-color'];

test('trial-screen/AC-12: the screen with an order in progress passes checkScreen', async ({ page }) => {
  await open(page);
  await row(page, 'Cola').click();
  await row(page, 'Cola').click();
  await row(page, 'Ham and cheese toastie').click();
  const choose = button(page, texts.chooseMember);
  await checkScreen('trial-screen', choose);

  await page.emulateMedia({ forcedColors: 'active' });
  const lager = page.getByRole('meter', { name: texts.productNames.lager });
  expect(await background(lager.locator('div'))).not.toBe(await background(lager));
  await expect(lager).not.toHaveCSS('border-top-width', '0px');
  await expect(row(page, 'Cola')).not.toHaveCSS('border-top-width', '0px');
});
