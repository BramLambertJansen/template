import { expect, test, type Locator, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { openSection, readStyles, region } from './support/app-theme.ts';
import { scanAxe } from './support/axe.ts';
import { coreTexts } from './support/language.ts';
import { signIn } from './support/own-account.ts';

// The owner's look (design track, piece 7), with the theme of the template: like app-theme-template.spec.ts this spec
// stays out of the starter, so an app with its own look does not run it.

const PROPS = [
  'font-family',
  'box-shadow',
  'background-image',
  'background-color',
  'border-top-color',
  'border-top-width',
  'border-bottom-width',
  'color',
  'opacity',
  'scale',
  'width',
  'height',
] as const;

const look = (locator: Locator) => locator.evaluate(readStyles, PROPS);

async function open(page: Page, section: string) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await openSection({ page, variant: 'standard', mode: 'light' }, section);
}

const button = (page: Page, name: string) => region(page, 'Button').getByRole('button', { name, exact: true });
const VARIANTS = ['primary', 'secondary', 'outline', 'ghost', 'destructive'];

// A state on the real element: the recipe styles the attribute, whoever set it.
const set = (locator: Locator, attribute: 'disabled' | 'aria-disabled', on: boolean) =>
  locator.evaluate(
    (element, [name, value]) => {
      const node: unknown = element;
      if (typeof node !== 'object' || node === null) return;
      const method: unknown = Reflect.get(node, value ? 'setAttribute' : 'removeAttribute');
      if (typeof method === 'function') Reflect.apply(method, node, value ? [name, 'true'] : [name]);
    },
    [attribute, on] as const,
  );

// Onto the element with the keyboard, so :focus-visible applies.
async function keyboardFocus(page: Page, locator: Locator) {
  await locator.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(locator).toBeFocused();
}

// The thick line of a tablist. Through an argument of the page: e2e has no DOM types.
async function tabLine(tabs: Locator) {
  await tabs.evaluate((element: unknown) => {
    Reflect.set(globalThis, '__element', element);
  });
  return tabs.page().evaluate<{ width: string; color: string; left: string }>(`(() => {
    const style = getComputedStyle(window.__element, '::after');
    return { width: style.borderBottomWidth === '0px' ? style.borderTopWidth : style.borderBottomWidth,
      color: style.borderBottomWidth === '0px' ? style.borderTopColor : style.borderBottomColor, left: style.left };
  })()`);
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('body and h1 compute to Figtree, which the app serves itself', async ({ page }) => {
  const fonts: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'font') fonts.push(new URL(request.url()).origin);
  });
  await open(page, 'acties');
  for (const element of [page.locator('body'), page.getByRole('heading', { level: 1 })])
    await expect(element).toHaveCSS('font-family', /^"?Figtree Variable"?,/);
  await page.evaluate('document.fonts.ready');
  expect(await page.evaluate("[...document.fonts].some((f) => f.status === 'loaded')")).toBe(true);
  expect(fonts.length).toBeGreaterThan(0);
  expect(new Set(fonts)).toStrictEqual(new Set([new URL(page.url()).origin]));
});

test('only the primary button has a shadow and a highlight', async ({ page }) => {
  await open(page, 'acties');
  for (const variant of VARIANTS) {
    const measured = await look(button(page, variant));
    const primary = variant === 'primary';
    expect([variant, measured['box-shadow'] !== 'none'], variant).toStrictEqual([variant, primary]);
    expect([variant, measured['background-image'] !== 'none'], variant).toStrictEqual([variant, primary]);
  }
  await scanAxe(page);
});

test('app-thema/AC-32: a button shrinks slightly on press, an icon button more, unless the user asks for less motion', async ({
  page,
}) => {
  await open(page, 'acties');
  for (const [motion, textScale, iconScale] of [
    ['no-preference', '0.985', '0.96'],
    ['reduce', 'none', 'none'],
  ] as const) {
    await page.emulateMedia({ reducedMotion: motion });
    for (const [name, scale] of [
      ['primary', textScale],
      ['Notifications', iconScale],
    ] as const) {
      await button(page, name).hover();
      await page.mouse.down();
      await expect(button(page, name)).toHaveCSS('scale', scale);
      await page.mouse.up();
    }
  }
});

for (const state of ['disabled', 'aria-disabled'] as const) {
  test(`a ${state} button differs from every variant without lowered opacity, and does not change on hover or press`, async ({
    page,
  }) => {
    await open(page, 'acties');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const flat: string[] = [];
    for (const variant of VARIANTS) {
      const element = button(page, variant);
      await page.mouse.move(0, 0);
      const rest = await look(element);
      await set(element, state, true);
      await expect(element).toHaveCSS('background-image', 'none');
      // The colors have a transition.
      await expect(element).not.toHaveCSS('color', rest['color'] ?? '');
      await page.waitForTimeout(300);
      const off = await look(element);
      expect(off['opacity'], variant).toBe('1');
      expect([off['width'], off['height']], variant).toStrictEqual([rest['width'], rest['height']]);
      expect(off['box-shadow'], variant).toContain('inset');
      flat.push([off['background-color'], off['color'], off['box-shadow']].join(' '));
      const box = await element.boundingBox();
      if (box === null) throw new Error('button has no box');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(300);
      expect(await look(element), variant).toStrictEqual(off);
      await page.mouse.up();
      await set(element, state, false);
    }
    expect(new Set(flat).size).toBe(1);
  });
}

test('the focus ring of a busy button is as visible as that of any button', async ({ page }) => {
  await open(page, 'acties');
  const secondary = button(page, 'secondary');
  await keyboardFocus(page, secondary);
  // Ring offset and ring: the two spreads of the box shadow.
  const spreads = async () => {
    const shadow = (await look(secondary))['box-shadow'] ?? '';
    return ['0px 0px 0px 2px', '0px 0px 0px 4px'].filter((spread) => shadow.includes(spread));
  };
  await expect.poll(spreads).toHaveLength(2);
  await set(secondary, 'aria-disabled', true);
  await expect.poll(spreads).toHaveLength(2);
});

test('in high contrast mode card, dialog, toast and notice have a border and the selected tab is recognisable', async ({
  page,
}) => {
  await open(page, 'acties');
  await page.emulateMedia({ forcedColors: 'active' });
  const tabs = page.getByRole('tablist', { name: 'Components by kind' });
  // Spec tabs-and-row-actions: the line under the chosen tab is the ::after of the tablist, drawn with a border.
  const selected = tabs.getByRole('tab', { selected: true });
  const offLine = async () => {
    const line = await tabLine(tabs);
    const [list, tab] = [await tabs.boundingBox(), await selected.boundingBox()];
    if (list === null || tab === null || line.width !== '3px') return Number.POSITIVE_INFINITY;
    return Math.abs(list.x + Number.parseFloat(line.left) - tab.x);
  };
  await expect.poll(offLine).toBeLessThanOrEqual(1);
  expect((await tabLine(tabs)).color).not.toBe(
    await page.evaluate<string>('getComputedStyle(document.body).backgroundColor'),
  );
  await expect(selected).toHaveCSS('border-bottom-width', '0px');
  await expect(tabs.getByRole('tab', { selected: false }).first()).toHaveCSS('border-bottom-width', '0px');

  await region(page, 'Dialog').getByRole('button', { name: 'Open dialog', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCSS('border-top-width', '1px');
  await page.keyboard.press('Escape');

  await openSection({ page, variant: 'standard', mode: 'light' }, 'meldingen');
  const notice = region(page, 'Notice').getByText('Changes saved.', { exact: true });
  await expect(notice).toHaveCSS('border-top-width', '1px');
  await region(page, 'Toast').getByRole('button', { name: 'Show success toast', exact: true }).click();
  const toast = page.getByRole('status').filter({ hasText: /^Change saved\.$/ });
  await expect(toast).toHaveCSS('border-top-width', '1px');

  await openSection({ page, variant: 'standard', mode: 'light' }, 'gegevens');
  const card = region(page, 'Card').getByRole('heading', { name: 'Card title', exact: true }).locator('xpath=../..');
  await expect(card).toHaveCSS('border-top-width', '1px');
});

test('a box inside a card surface has a 1px border and no shadow, and a table there keeps its focus ring', async ({
  page,
}) => {
  await open(page, 'gegevens');
  const table = page.getByRole('region', { name: 'Example table', exact: true });
  // The examples stand in framed sections, which are surfaces themselves.
  const outer = table.locator("xpath=ancestor::*[contains(concat(' ', @class, ' '), ' surface ')][last()]");
  await expect(outer).not.toHaveCSS('box-shadow', 'none');
  await expect(outer).toHaveCSS('border-top-width', '0px');
  await expect(table).toHaveCSS('box-shadow', 'none');
  await expect(table).toHaveCSS('border-top-width', '1px');
  await keyboardFocus(page, table);
  await expect(table).not.toHaveCSS('box-shadow', 'none');
});

// Spec tabs-and-row-actions: the heading fills the box, so its ring is drawn inwards and rounds with the box.
test('tabs-and-row-actions/AC-18: the focus ring of the first and last heading of an accordion lies inside its round box', async ({
  page,
}) => {
  await open(page, 'gegevens');
  const triggers = region(page, 'Accordion').locator('button[aria-controls]');
  for (const [trigger, corner] of [
    [triggers.first(), 'border-top-left-radius'],
    [triggers.last(), 'border-bottom-left-radius'],
  ] as const) {
    const around = trigger.locator('xpath=ancestor::div[contains(@class, "surface")][1]');
    const box = await around.boundingBox();
    await keyboardFocus(page, trigger);
    const inner = await trigger.boundingBox();
    if (box === null || inner === null) throw new Error('no box');
    expect(inner.x).toBeGreaterThanOrEqual(box.x - 0.5);
    expect(inner.x + inner.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
    // The ring is an inset shadow, or an outline drawn inwards; nothing of it is drawn outside the heading.
    await expect.poll(() => ringSides(trigger)).toStrictEqual({ inside: true, outside: false });
    const radius = (await around.evaluate(readStyles, [corner]))[corner];
    expect(radius).not.toBe('0px');
    await expect(trigger).toHaveCSS(corner, radius ?? '');
  }
});

async function ringSides(locator: Locator) {
  const style = await locator.evaluate(readStyles, ['box-shadow', 'outline-style', 'outline-width', 'outline-offset']);
  const shadow = style['box-shadow'] ?? 'none';
  const drawn = (shadow === 'none' ? [] : shadow.split(/,(?![^(]*\))/)).filter(
    (layer) =>
      !/rgba\(0, 0, 0, 0\)|\/ 0\)/.test(layer) &&
      (layer.match(/-?[\d.]+px/g) ?? []).some((size) => Number.parseFloat(size) !== 0),
  );
  const width = style['outline-style'] === 'none' ? 0 : Number.parseFloat(style['outline-width'] ?? '0');
  const offset = Number.parseFloat(style['outline-offset'] ?? '0');
  // A transparent outline is for high contrast mode only and draws nothing here.
  return {
    inside: drawn.some((layer) => layer.trim().endsWith('inset')) || (width > 0 && offset <= -width),
    outside: drawn.some((layer) => !layer.trim().endsWith('inset')),
  };
}

// A new box with a copy of the primary example, after it. As text: e2e has no DOM types.
const addCopy = (page: Page, box: string, { label, before = '' }: { label: string; before?: string }) =>
  page.evaluate(`(() => {
    const source = [...document.querySelectorAll('button')].find((b) => b.textContent === 'primary');
    const box = document.createElement('div');
    box.className = '${box}';
    if ('${before}' !== '') box.append(Object.assign(document.createElement('p'), { textContent: '${before}'.repeat(20) }));
    const copy = box.appendChild(source.cloneNode(true));
    copy.textContent = '${label}';
    copy.dataset.copy = '${box}';
    source.closest('section').append(box);
  })()`);

test('a button label stays on one line next to long text in a row that does not wrap', async ({ page }) => {
  await open(page, 'acties');
  const alone = await look(button(page, 'primary'));
  await addCopy(page, 'flex items-start gap-2', { label: 'Save', before: 'A long explanation next to an action. ' });
  await expect(page.locator('[data-copy]')).toHaveCSS('height', alone['height'] ?? '');
});

test('a button with one long word breaks inside its row and column at 320 px with text at 200 %', async ({ page }) => {
  await open(page, 'acties');
  const text = await page.context().newCDPSession(page);
  await text.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  await page.setViewportSize({ width: 320, height: 900 });
  for (const box of ['flex gap-2', 'flex flex-col gap-2', 'grid gap-2'])
    await addCopy(page, box, { label: 'Arbeidsongeschiktheidsverzekering' });
  const sticking = () =>
    page.evaluate<string[]>(
      "[...document.querySelectorAll('[data-copy]')].filter((b) => b.getBoundingClientRect().right > b.parentElement.getBoundingClientRect().right + 0.5 || b.scrollWidth > b.clientWidth).map((b) => b.dataset.copy)",
    );
  await expect(page.locator('[data-copy]')).toHaveCount(3);
  await expect.poll(sticking).toStrictEqual([]);
});

test('a row of a table is tinted under the pointer', async ({ page }) => {
  await open(page, 'gegevens');
  const row = page.getByRole('region', { name: 'Example table', exact: true }).locator('tbody tr').first();
  const rest = (await look(row))['background-color'] ?? '';
  await row.hover();
  await expect(row).not.toHaveCSS('background-color', rest);
});

test('one long word in an h1 breaks at 320 px with text at 200 %', async ({ page }) => {
  await open(page, 'acties');
  const text = await page.context().newCDPSession(page);
  await text.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  await page.setViewportSize({ width: 320, height: 900 });
  const heading = page.getByRole('heading', { level: 1, name: /.+/ });
  await expect(heading).toBeVisible();
  await heading.evaluate((element) => {
    Reflect.set(element, 'textContent', 'Arbeidsongeschiktheidsverzekering');
  });
  const overflow = () =>
    page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth');
  await expect.poll(overflow).toBe(0);
  // By label: the catalogue has an example button with the same text.
  await expect(page.getByLabel(coreTexts.openMenu, { exact: true })).toBeVisible();
});
