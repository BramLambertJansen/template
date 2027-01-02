import { expect, test, type Locator, type Page } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { trialScreenTexts as trial } from '../src/core/web/copy/trial-screen.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { coreTexts } from './support/language.ts';
import { signIn } from './support/own-account.ts';

// Spec schillen, part D, on what only the template has: the example with groups and counters, the trial screen and the
// accounts page.

const PHONE = { width: 375, height: 812 };

test.use({ viewport: PHONE });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const signInAsAdmin = async (page: Page) => signIn(page, await createAccount('admin', { totp: true }));

async function open(page: Page, url = '/design-system?schil=sidebar&items=groups&vak=schillen'): Promise<void> {
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.mouse.move(0, 0);
}

const box = async (locator: Locator) => {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('not visible');
  return found;
};

const menuBox = (page: Page) => page.locator('[data-bottom-menu]');
const bar = (page: Page) => menuBox(page).locator('nav');
const moreButton = (page: Page) => bar(page).getByRole('button', { name: coreTexts.more });
const list = (page: Page) => page.getByRole('dialog', { name: coreTexts.more });

test('schillen/AC-44: axe finds nothing in the bar and the list, light and dark', async ({ page }) => {
  await signInAsAdmin(page);
  for (const mode of ['light', 'dark'] as const) {
    await open(page);
    await page.evaluate(`localStorage.setItem('thema', '${mode}')`);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
    await expect(bar(page).locator('[data-nav-counter]').first()).toBeVisible();
    await scanAxe(page);
    await moreButton(page).click();
    await expect(list(page).getByRole('group')).toHaveCount(2);
    await scanAxe(page);
    await page.keyboard.press('Escape');
  }
});

const columnRoom = (page: Page) =>
  page.evaluate<string>("getComputedStyle(document.querySelector('main').parentElement).paddingBottom");

test('schillen/AC-45: printed, there is no bar and no room for it', async ({ page }) => {
  await signInAsAdmin(page);
  await open(page);
  await expect(bar(page)).toBeVisible();
  expect(await columnRoom(page)).not.toBe('0px');
  await page.emulateMedia({ media: 'print' });
  await expect(bar(page)).toBeHidden();
  expect(await columnRoom(page)).toBe('0px');
});

const addInput = (type: string) => `(() => {
  const field = document.createElement('input');
  field.type = '${type}';
  field.setAttribute('aria-label', 'Probe ${type}');
  document.querySelector('main').append(field);
  field.focus();
})()`;

test.describe('with a finger', () => {
  test.use({ hasTouch: true });

  test('schillen/AC-49: a checkbox or a range with the focus leaves the bar in view', async ({ page }) => {
    await signInAsAdmin(page);
    await open(page);
    for (const type of ['checkbox', 'range']) {
      await page.evaluate(addInput(type));
      await expect(page.getByLabel(`Probe ${type}`)).toBeFocused();
      await expect(bar(page)).toBeInViewport({ ratio: 1 });
    }
    // The control: a text field does move it.
    await page.evaluate(addInput('text'));
    await expect(bar(page)).not.toBeInViewport();
  });
});

// An opaque colour is written without an alpha part.
const OPAQUE = /^(rgb\([^/]*\)|oklab\([^/]*\)|oklch\([^/]*\)|color\([^/]*\))$/;

test('schillen/AC-51: less transparency and high contrast keep the bar and the list readable', async ({ page }) => {
  await signInAsAdmin(page);
  await open(page, '/design-system?schil=sidebar&items=9&vak=schillen');
  await expect(bar(page)).not.toHaveCSS('background-color', OPAQUE);
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  });
  await expect(bar(page)).toHaveCSS('background-color', OPAQUE);
  await session.send('Emulation.setEmulatedMedia', { features: [] });

  await page.emulateMedia({ forcedColors: 'active' });
  await expect(bar(page)).toHaveCSS('background-color', OPAQUE);
  await expect(bar(page).locator('a[aria-current="page"]')).toHaveCSS('border-top-width', '2px');
  // The last item of the example stands in the list, so there "More" is the current page.
  await open(page, '/design-system?schil=sidebar&items=9&vak=patronen');
  await expect(moreButton(page)).toHaveCSS('border-top-width', '2px');
  await moreButton(page).click();
  await expect(list(page)).toHaveCSS('border-top-width', '1px');
});

test('schillen/AC-52: with reduced motion the list opens and the bar moves without a transition', async ({ page }) => {
  await signInAsAdmin(page);
  await open(page);
  // The control: without the preference both have a transition.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(menuBox(page)).not.toHaveCSS('transition-duration', '0s');
  await moreButton(page).click();
  await expect(list(page)).not.toHaveCSS('transition-duration', '0s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(menuBox(page)).toHaveCSS('transition-duration', '0s');
  await expect(list(page)).toHaveCSS('transition-duration', '0s');
});

// --- The trial screen --------------------------------------------------------------------------------------------------
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const row = (page: Page, name: string) =>
  region(page, trial.products).getByRole('button', { name: new RegExp(`^${name}`) });
const chosen = (page: Page) => page.getByRole('group', { name: trial.barLabel }).locator('..');
const message = (page: Page) =>
  page
    .getByRole('status')
    .filter({ hasText: trial.undone('Joost van Dam') })
    .last();

const gap = async (above: Locator, below: Locator) => {
  const [own, under] = [await box(above), await box(below)];
  return under.y - (own.y + own.height);
};

// Choose a product, then undo an order of someone else: a message while the bar with the chosen rows is there.
async function chooseAndUndo(page: Page): Promise<void> {
  await signInAsAdmin(page);
  await open(page, '/design-system/example');
  await row(page, 'Cola').click();
  await page.getByRole('button', { name: trial.undoName(4, 'Joost van Dam'), exact: true }).click();
  await expect(message(page)).toBeVisible();
}

test('schillen/AC-53: the chosen rows stand above the bar and a message above them', async ({ page }) => {
  await chooseAndUndo(page);
  const clear = async (context: string) => {
    await expect.poll(() => gap(chosen(page), bar(page)), `${context}: rows above the bar`).toBeGreaterThanOrEqual(0);
    await expect.poll(() => gap(message(page), chosen(page)), `${context}: message above`).toBeGreaterThanOrEqual(0);
  };
  // The middle of the product list, where the rows stick to the bottom of the window.
  await page.evaluate('window.scrollTo(0, 100)');
  await clear('in the middle');
  await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
  await clear('at the end');
});

const ADD_ROOM = `(() => {
  const room = document.createElement('div');
  room.style.height = '2000px';
  document.querySelector('main').append(room);
})()`;

test('schillen/AC-54: with the chosen rows scrolled up or away, a message stands above the menu', async ({ page }) => {
  await chooseAndUndo(page);
  await page.evaluate(ADD_ROOM);
  // The rows end where the box that holds them ends: scroll that end into the upper half, then out of view.
  const holder = await box(chosen(page).locator('..'));
  const end = holder.y + holder.height + (await page.evaluate<number>('window.scrollY'));
  for (const [below, context] of [
    [200, 'in the upper half'],
    [-100, 'out of view'],
  ] as const) {
    await page.evaluate(`window.scrollTo(0, ${String(end - below)})`);
    // The bar writes its room on a scroll: measure once it says that it reaches none of the window any more.
    await expect
      .poll(
        () => page.evaluate<string>("document.documentElement.style.getPropertyValue('--bottom-bar-room')"),
        context,
      )
      .toBe('calc(0px + 0.75rem)');
    await expect.poll(async () => (await box(chosen(page))).y, context).toBeLessThan(PHONE.height / 2);
    await expect.poll(() => gap(message(page), bar(page)), context).toBeGreaterThanOrEqual(0);
  }
});

test('schillen/AC-55: at the end of the accounts page the footer stands above the bar', async ({ page }) => {
  await signInAsAdmin(page);
  await open(page, accountPaths.accounts);
  const footer = page.getByRole('contentinfo');
  // A row of the list (on a phone there is none of headings): the list is there, so the page has its length.
  await expect(page.getByRole('row').first()).toBeVisible();
  await expect
    .poll(async () => {
      await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
      return gap(footer, bar(page));
    })
    .toBeGreaterThanOrEqual(0);
});

// A button of the test's own in the fade: from 6 px above the bar, over the 12 px the box draws there.
const ADD_UNDER_FADE = `(() => {
  const top = document.querySelector('[data-bottom-menu] nav').getBoundingClientRect().top;
  const button = document.createElement('button');
  button.textContent = 'Probe';
  Object.assign(button.style, { position: 'fixed', left: '100px', top: (top - 8) + 'px', height: '6px', width: '80px' });
  button.addEventListener('click', () => { button.textContent = 'Clicked'; });
  document.querySelector('main').append(button);
  return top - 5;
})()`;

test('schillen/AC-57: a button under the fade takes a click', async ({ page }) => {
  await signInAsAdmin(page);
  await open(page);
  const y = await page.evaluate<number>(ADD_UNDER_FADE);
  await page.mouse.click(140, y);
  await expect(page.getByRole('main').getByRole('button', { name: 'Clicked' })).toBeAttached();
});
