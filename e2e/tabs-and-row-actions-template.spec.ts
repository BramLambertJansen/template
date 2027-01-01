import { expect, test, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { addStyle, openSection, readStyles, region, sectionTabs } from './support/app-theme.ts';
import { switchMode } from './support/app-theme-adjust.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { coreTexts, escapeRegExp } from './support/language.ts';
import { signIn } from './support/own-account.ts';

// Spec tabs-and-row-actions: the sliding line of the tabs, the accordion as one box and the actions of a table row, in
// a real browser. Template only: it names the examples of /design-system of the template and measures the default theme.

// The tip of the dots, and the start of their accessible name.
const DOTS_TIP: string = coreTexts.rowActions;

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

async function open(page: Page, section: string): Promise<void> {
  await signIn(page, await createAccount('admin', { totp: true }));
  await openSection({ page, variant: 'standard', mode: 'light' }, section);
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('not visible');
  return found;
}

const styleOf = (locator: Locator, props: readonly string[]) => locator.evaluate(readStyles, props);

// Runs a function, written as text, on the element of the locator: e2e has no DOM types. The value goes as an argument.
async function onElement<Result>(locator: Locator, source: string, value: unknown = null): Promise<Result> {
  await locator.evaluate((element: unknown, argument: unknown) => {
    Reflect.set(globalThis, '__element', element);
    Reflect.set(globalThis, '__argument', argument);
  }, value);
  return locator.page().evaluate<Result>(`(${source})(window.__element, window.__argument)`);
}
const overflow = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');
const transparent = (color: string) => color === 'rgba(0, 0, 0, 0)' || color === 'transparent' || /\/ 0\)$/.test(color);

const twoFrames = (page: Page) =>
  page.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');

async function keyboardFocus(page: Page, locator: Locator) {
  await locator.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(locator).toBeFocused();
}

const TEXT_200 = '/__e2e__/shells/text-200.css';

async function largeText(page: Page): Promise<void> {
  await page.route(`**${TEXT_200}`, (route) =>
    route.fulfill({ path: path.join(import.meta.dirname, 'fixtures/shells/text-200.css'), contentType: 'text/css' }),
  );
  await page.addStyleTag({ url: TEXT_200 });
}

const mark = (locator: Locator, name: string, value: string) =>
  locator.evaluate(
    (element, [attribute, text]) => {
      const set: unknown = Reflect.get(Object(element), 'setAttribute');
      if (typeof set === 'function') Reflect.apply(set, element, [attribute, text]);
    },
    [name, value] as const,
  );

// --- The harness: the real kit components, rendered into the open page (e2e/fixtures/tabs-row-actions-harness.js). ----
const HARNESS = 'e2e/fixtures/tabs-row-actions-harness.js';

async function mount(page: Page, id: string, spec: object): Promise<Locator> {
  await onElement(
    page.locator('body'),
    `async (body, [file, id, spec]) => {
      // Where the dev server has the project: main.tsx imports core by its full path.
      const main = await (await fetch('/main.tsx')).text();
      const root = /\\/@fs[^"']*?(?=\\/src\\/core\\/)/.exec(main)[0];
      const harness = await import(root + '/' + file);
      let host = document.querySelector('[data-harness="' + id + '"]');
      if (host === null) host = body.appendChild(document.createElement('div'));
      harness.render(host, id, spec);
    }`,
    [HARNESS, id, spec],
  );
  return page.locator(`[data-harness="${id}"]`);
}

// --- The lines of the tabs. ------------------------------------------------------------------------------------------
interface Line {
  readonly shown: boolean;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly thickness: number;
  readonly color: string;
}

// The thick line: the ::after of the tablist, in the coordinates of the window.
const THICK_LINE = `(el) => {
  const line = getComputedStyle(el, '::after');
  const own = getComputedStyle(el);
  const box = el.getBoundingClientRect();
  const px = (value) => Number.parseFloat(value) || 0;
  const side = px(line.borderBottomWidth) >= px(line.borderTopWidth) ? 'Bottom' : 'Top';
  const thickness = px(line['border' + side + 'Width']);
  const color = line['border' + side + 'Color'];
  const left = box.left + px(own.borderLeftWidth) + px(line.left);
  const right = box.right - px(own.borderRightWidth) - px(line.right);
  return {
    shown: line.content !== 'none' && line.display !== 'none' && line.visibility === 'visible' &&
      line['border' + side + 'Style'] === 'solid' && thickness > 0 && right - left > 0.5 &&
      color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent',
    left,
    right,
    top: box.top + px(own.borderTopWidth) + px(line.top),
    thickness,
    color,
  };
}`;

const thickLine = (list: Locator) => onElement<Line>(list, THICK_LINE);

// The thin line under the whole row: a border of the tablist or of its ::before. \`start\` and \`bottom\` are how far it
// lies from the start and the bottom of the tablist.
const ROW_LINE = `(el) => {
  const found = [];
  const px = (value) => Number.parseFloat(value);
  const box = el.getBoundingClientRect();
  for (const pseudo of [null, '::before']) {
    const style = getComputedStyle(el, pseudo);
    if (pseudo !== null && style.content === 'none') continue;
    const width = pseudo === null ? box.width : px(style.width);
    const start = pseudo === null ? 0 : px(style.left);
    for (const side of ['Top', 'Bottom']) {
      if (style['border' + side + 'Style'] !== 'solid' || style['border' + side + 'Width'] !== '1px') continue;
      const height = pseudo === null ? box.height : px(style.height);
      const bottom = (pseudo === null ? 0 : px(style.bottom)) + (side === 'Top' ? Math.max(0, height - 1) : 0);
      found.push({ width, start, bottom, color: style['border' + side + 'Color'] });
    }
  }
  return found;
}`;

const chosenTab = (list: Locator) => list.getByRole('tab', { selected: true });

// How far the thick line is from the tab: the larger of the two ends. Infinity while there is no line.
async function offLine(list: Locator, tab: Locator): Promise<number> {
  const [line, found] = [await thickLine(list), await box(tab)];
  if (!line.shown) return Number.POSITIVE_INFINITY;
  return Math.max(Math.abs(line.left - found.x), Math.abs(line.right - found.x - found.width));
}

const expectLineUnder = async (list: Locator, tab: Locator) => {
  await expect.poll(() => offLine(list, tab)).toBeLessThanOrEqual(1);
  const [line, found] = [await thickLine(list), await box(tab)];
  expect(line.top).toBeGreaterThanOrEqual(found.y + found.height - 0.5);
};

const exampleTabs = (page: Page, name = 'Example tabs') =>
  region(page, 'Tabs').getByRole('tablist', { name, exact: true });

const BORDERS = ['top', 'right', 'bottom', 'left'].map((side) => `border-${side}-width`);
const FLAT = ['background-color', 'background-image', 'box-shadow', ...BORDERS];
const NOTHING_DRAWN = {
  'background-color': 'rgba(0, 0, 0, 0)',
  'background-image': 'none',
  'box-shadow': 'none',
  ...Object.fromEntries(BORDERS.map((name) => [name, '0px'])),
};

test('tabs-and-row-actions/AC-1: tabs have no fill, border or shadow, a 1px line under the row and a 3px line under the chosen one', async ({
  page,
}) => {
  await open(page, 'gegevens');
  await addStyle(page, ':root { --border: rgb(7, 8, 9); }');
  for (const list of [sectionTabs(page), exampleTabs(page)]) {
    const chosen = chosenTab(list);
    const other = list.getByRole('tab', { selected: false }).first();
    await page.mouse.move(0, 0);
    expect(await styleOf(chosen, FLAT)).toStrictEqual(NOTHING_DRAWN);
    expect(await styleOf(other, FLAT)).toStrictEqual(NOTHING_DRAWN);
    for (const tab of [other, chosen]) {
      await tab.hover();
      await expect.poll(() => styleOf(tab, FLAT)).toStrictEqual(NOTHING_DRAWN);
    }

    const row = await onElement<{ width: number; start: number; bottom: number; color: string }[]>(list, ROW_LINE);
    expect(row).toHaveLength(1);
    expect(row[0]?.color).toBe('rgb(7, 8, 9)');
    expect(row[0]?.start).toBeCloseTo(0, 0);
    expect(row[0]?.bottom).toBeCloseTo(0, 0);
    const widths = await onElement<number[]>(list.locator('xpath=..'), '(el) => [el.clientWidth, el.scrollWidth]');
    expect(row[0]?.width).toBeGreaterThanOrEqual(Math.max(...widths) - 0.5);

    await expectLineUnder(list, chosen);
    expect((await thickLine(list)).thickness).toBe(3);
  }
});

// Clicks the tab and reads the line in every frame, for long enough for both ends to arrive.
const SLIDE = `(list, name) => new Promise((done) => {
  const read = ${THICK_LINE};
  const tab = [...list.querySelectorAll('[role="tab"]')].find((each) => each.textContent === name);
  const samples = [read(list)];
  const started = performance.now();
  const frame = () => {
    samples.push(read(list));
    if (performance.now() - started < 1500) requestAnimationFrame(frame);
    else done(samples);
  };
  tab.click();
  requestAnimationFrame(frame);
})`;

test('tabs-and-row-actions/AC-2: the line slides to the new tab, its edge in the direction of travel first', async ({
  page,
}) => {
  await open(page, 'basis');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const list = sectionTabs(page);
  await expectLineUnder(list, chosenTab(list));
  for (const [name, leads, follows] of [
    ['Data display', 'right', 'left'],
    ['Actions', 'left', 'right'],
  ] as const) {
    const samples = await onElement<Line[]>(list, SLIDE, name);
    const [from, to] = [samples[0], samples.at(-1)];
    if (from === undefined || to === undefined) throw new Error('no samples');
    await expect(chosenTab(list)).toHaveText(name);
    await expectLineUnder(list, chosenTab(list));
    const between = samples.filter((line) => {
      const middle = (line.left + line.right) / 2;
      const [start, end] = [(from.left + from.right) / 2, (to.left + to.right) / 2];
      return middle > Math.min(start, end) + 2 && middle < Math.max(start, end) - 2;
    });
    expect(between.length, name).toBeGreaterThan(0);
    const arrives = (edge: 'left' | 'right') => samples.findIndex((line) => Math.abs(line[edge] - to[edge]) <= 0.5);
    expect(arrives(leads), name).toBeGreaterThan(0);
    expect(arrives(leads), name).toBeLessThan(arrives(follows));
  }
});

// The line one frame after a click.
const NEXT_FRAME = `(list, name) => new Promise((done) => {
  const read = ${THICK_LINE};
  [...list.querySelectorAll('[role="tab"]')].find((each) => each.textContent === name).click();
  requestAnimationFrame(() => done(read(list)));
})`;

async function nextFrameOff(list: Locator, name: string): Promise<number> {
  const line = await onElement<Line>(list, NEXT_FRAME, name);
  const tab = await box(list.getByRole('tab', { name, exact: true }));
  if (!line.shown) return Number.POSITIVE_INFINITY;
  return Math.max(Math.abs(line.left - tab.x), Math.abs(line.right - tab.x - tab.width));
}

test('tabs-and-row-actions/AC-3: with reduced motion the line is under the chosen tab in the next frame', async ({
  page,
}) => {
  await open(page, 'basis');
  const list = sectionTabs(page);
  await expectLineUnder(list, chosenTab(list));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await nextFrameOff(list, 'Data display')).toBeLessThanOrEqual(1);
  // The same reading does see a line that is still on its way.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await nextFrameOff(list, 'Actions')).toBeGreaterThan(10);
});

test('tabs-and-row-actions/AC-4: three short tabs are equally wide, together 420px, and the full width of a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, 'gegevens');
  const tabs = exampleTabs(page).getByRole('tab');
  await expect(tabs).toHaveCount(3);
  const widths = async () => Promise.all((await tabs.all()).map(async (tab) => (await box(tab)).width));
  const wide = await widths();
  expect(Math.max(...wide) - Math.min(...wide)).toBeLessThanOrEqual(0.5);
  expect(wide.reduce((sum, width) => sum + width, 0)).toBeCloseTo(420, 0);

  await page.setViewportSize({ width: 375, height: 800 });
  const container = (await box(region(page, 'Tabs').getByRole('tabpanel').first())).width;
  expect(container).toBeLessThan(420);
  const narrow = await widths();
  expect(Math.max(...narrow) - Math.min(...narrow)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(narrow.reduce((sum, width) => sum + width, 0) - container)).toBeLessThanOrEqual(1);
});

// Per tab: the lines its text takes, and whether the text sticks out of it.
const WORDS = `(list) => [...list.querySelectorAll('[role="tab"]')].map((tab) => {
  const range = document.createRange();
  range.selectNodeContents(tab);
  const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
  const own = tab.getBoundingClientRect();
  const text = range.getBoundingClientRect();
  return { lines: lines.size, out: tab.scrollWidth > tab.clientWidth || text.left < own.left - 0.5 ||
    text.right > own.right + 0.5 };
})`;

for (const large of [false, true]) {
  test(`tabs-and-row-actions/AC-5: eight tabs at 375 px with text at ${large ? '200' : '100'} % scroll in their row and keep their words whole`, async ({
    page,
  }) => {
    await open(page, 'basis');
    await page.setViewportSize({ width: 375, height: 800 });
    if (large) await largeText(page);
    const list = sectionTabs(page);
    const tabs = list.getByRole('tab');
    await expect(tabs).toHaveCount(8);
    const words = await onElement<{ lines: number; out: boolean }[]>(list, WORDS);
    expect(words).toStrictEqual(Array.from({ length: 8 }, () => ({ lines: 1, out: false })));
    const row = list.locator('xpath=..');
    const [shown, all] = await onElement<number[]>(row, '(el) => [el.clientWidth, el.scrollWidth]');
    expect(all).toBeGreaterThan((shown ?? 0) + 50);
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    await keyboardFocus(page, chosenTab(list));
    await page.keyboard.press('End');
    await expect(tabs.last()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
    await expectLineUnder(list, tabs.last());
    const [frame, last, line] = [await box(row), await box(tabs.last()), await thickLine(list)];
    expect(last.x).toBeGreaterThanOrEqual(frame.x - 0.5);
    expect(last.x + last.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5);
    // Inside the scrolling part, so it moves along with the row and is not cut off below.
    expect(line.top + line.thickness).toBeLessThanOrEqual(frame.y + frame.height + 0.5);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}

const background = (page: Page) => page.evaluate<string>('getComputedStyle(document.body).backgroundColor');

test('tabs-and-row-actions/AC-6: in high contrast mode the line is 3px, also with a thickness of 0px', async ({
  page,
}) => {
  await open(page, 'basis');
  const list = sectionTabs(page);
  await expectLineUnder(list, chosenTab(list));
  await addStyle(page, ':root { --tabs-indicator-width: 0px; }');
  await expect.poll(async () => (await thickLine(list)).shown).toBe(false);

  await page.emulateMedia({ forcedColors: 'active' });
  await expectLineUnder(list, chosenTab(list));
  const line = await thickLine(list);
  expect(line.thickness).toBe(3);
  expect(line.color).not.toBe(await background(page));
});

test('tabs-and-row-actions/AC-7: right-to-left, the line ends exactly under the tab chosen next', async ({ page }) => {
  await open(page, 'basis');
  await page.evaluate("document.documentElement.setAttribute('dir', 'rtl')");
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const list = sectionTabs(page);
  await expectLineUnder(list, chosenTab(list));
  for (const name of ['Data display', 'Actions']) {
    await list.getByRole('tab', { name, exact: true }).click();
    await expect(chosenTab(list)).toHaveText(name);
    await expectLineUnder(list, chosenTab(list));
  }
});

test('tabs-and-row-actions/AC-8: every row of tabs has its line under its own chosen tab, also one inside a panel', async ({
  page,
}) => {
  await open(page, 'gegevens');
  const lists = [sectionTabs(page), exampleTabs(page), exampleTabs(page, 'Controlled tabs')];
  for (const list of lists) await expectLineUnder(list, chosenTab(list));
  await exampleTabs(page).getByRole('tab', { name: 'Details', exact: true }).click();
  await expect(chosenTab(exampleTabs(page))).toHaveText('Details');
  for (const list of lists) await expectLineUnder(list, chosenTab(list));
});

const LETTERS = [
  { id: 'a', label: 'Alpha' },
  { id: 'b', label: 'Bravo' },
  { id: 'c', label: 'Charlie' },
];

test('tabs-and-row-actions/AC-9: a value that no tab has gives no thick line', async ({ page }) => {
  await open(page, 'basis');
  const host = await mount(page, 'tabs', {
    tabs: [
      { label: 'Nothing', items: LETTERS, value: 'none' },
      { label: 'Something', items: LETTERS, value: 'b' },
    ],
  });
  const something = host.getByRole('tablist', { name: 'Something', exact: true });
  await expectLineUnder(something, chosenTab(something));
  const nothing = host.getByRole('tablist', { name: 'Nothing', exact: true });
  await expect(nothing.getByRole('tab', { selected: true })).toHaveCount(0);
  await twoFrames(page);
  expect((await thickLine(nothing)).shown).toBe(false);
  for (const tab of await nothing.getByRole('tab').all()) expect(await styleOf(tab, FLAT)).toStrictEqual(NOTHING_DRAWN);
});

test('tabs-and-row-actions/AC-46: from nothing chosen the line is under the chosen tab at once, also with motion', async ({
  page,
}) => {
  await open(page, 'basis');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const host = await mount(page, 'tabs', { tabs: [{ label: 'Nothing', items: LETTERS, value: 'none' }] });
  const list = host.getByRole('tablist');
  await expect(list.getByRole('tab')).toHaveCount(3);
  await list.scrollIntoViewIfNeeded();
  expect(await nextFrameOff(list, 'Charlie')).toBeLessThanOrEqual(1);
  // From a chosen tab it does slide.
  expect(await nextFrameOff(list, 'Alpha')).toBeGreaterThan(10);
});

for (const [criterion, title, items] of [
  ['tabs-and-row-actions/AC-54', 'disappears', LETTERS.filter((item) => item.id !== 'b')],
  ['tabs-and-row-actions/AC-47', 'becomes disabled', LETTERS.map((item) => ({ ...item, disabled: item.id === 'b' }))],
] as const) {
  test(`${criterion}: when the chosen tab ${title}, the line is under the tab that takes over`, async ({ page }) => {
    await open(page, 'basis');
    const tabs = { label: 'Changing', items: LETTERS, defaultValue: 'b' };
    const host = await mount(page, 'tabs', { tabs: [tabs] });
    const list = host.getByRole('tablist');
    await expectLineUnder(list, list.getByRole('tab', { name: 'Bravo', exact: true }));
    await mount(page, 'tabs', { tabs: [{ ...tabs, items }] });
    await expect(chosenTab(list)).toHaveText('Alpha');
    await expectLineUnder(list, list.getByRole('tab', { name: 'Alpha', exact: true }));
  });
}

test('tabs-and-row-actions/AC-48: every tab of the default look is at least 48px high, with room beside its words', async ({
  page,
}) => {
  await open(page, 'gegevens');
  for (const list of [sectionTabs(page), exampleTabs(page), exampleTabs(page, 'Controlled tabs')])
    for (const tab of await list.getByRole('tab').all()) {
      expect((await box(tab)).height).toBeGreaterThanOrEqual(48);
      const room = await styleOf(tab, ['padding-inline-start', 'padding-inline-end']);
      for (const side of Object.values(room)) expect(Number.parseFloat(side)).toBeGreaterThanOrEqual(12);
    }
});

// What the eye sees of an element: its own opacity times that of everything around it.
const SEEN = `(el) => {
  let seen = 1;
  for (let node = el; node !== null; node = node.parentElement) seen *= Number(getComputedStyle(node).opacity);
  return seen;
}`;

test('tabs-and-row-actions/AC-53: a disabled tab is half visible and has no fill or line of its own', async ({
  page,
}) => {
  await open(page, 'gegevens');
  const list = exampleTabs(page);
  const disabled = list.getByRole('tab', { name: 'Disabled', exact: true });
  await expect(disabled).toBeDisabled();
  expect(await onElement<number>(disabled, SEEN)).toBeCloseTo(0.5, 2);
  expect(await onElement<number>(list.getByRole('tab', { name: 'Overview', exact: true }), SEEN)).toBe(1);
  expect(await styleOf(disabled, FLAT)).toStrictEqual(NOTHING_DRAWN);
});

test('tabs-and-row-actions/AC-10: a nested app theme sets thickness, color, ring radius and width of its own tabs only', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, 'gegevens');
  const inside = exampleTabs(page);
  const outside = exampleTabs(page, 'Controlled tabs');
  await mark(inside.locator('xpath=../..'), 'data-app-theme', 'tabs-probe');
  await addStyle(
    page,
    "[data-app-theme='tabs-probe'] { --tabs-indicator-width: 7px; --tabs-indicator-color: rgb(1, 2, 3); " +
      '--tabs-radius: 11px; --tabs-row-width: 100%; }',
  );
  const read = async (list: Locator) => {
    const line = await thickLine(list);
    const container = await box(list.locator('xpath=../..'));
    return {
      thickness: line.thickness,
      color: line.color,
      radius: (await styleOf(chosenTab(list), ['border-top-left-radius']))['border-top-left-radius'],
      width: (await box(list)).width,
      container: container.width,
    };
  };
  await expectLineUnder(inside, chosenTab(inside));
  const own = await read(inside);
  expect(own).toMatchObject({ thickness: 7, color: 'rgb(1, 2, 3)', radius: '11px' });
  expect(Math.abs(own.width - own.container)).toBeLessThanOrEqual(1);
  const other = await read(outside);
  expect(other.thickness).toBe(3);
  expect(other.color).not.toBe(own.color);
  expect(other.radius).not.toBe(own.radius);
  expect(other.width).toBeCloseTo(420, 0);
});

// The focus ring as drawn: inside the element (an inset shadow, or an outline drawn inwards) and nothing outside it.
const RING = `(el) => {
  const style = getComputedStyle(el);
  const seen = (color) => color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)' && !color.endsWith('/ 0)');
  const layers = style.boxShadow === 'none' ? [] : style.boxShadow.split(/,(?![^(]*\\))/).map((layer) => layer.trim());
  const drawn = layers.filter((layer) => {
    const color = /^[a-z-]+\\([^)]*\\)/.exec(layer)?.[0] ?? '';
    return seen(color) && (layer.match(/-?[\\d.]+px/g) ?? []).some((size) => Number.parseFloat(size) !== 0);
  });
  const width = Number.parseFloat(style.outlineWidth);
  const outline = style.outlineStyle !== 'none' && width > 0 && seen(style.outlineColor);
  const offset = Number.parseFloat(style.outlineOffset);
  return {
    inside: drawn.some((layer) => layer.endsWith('inset')) || (outline && offset <= -width),
    outside: drawn.some((layer) => !layer.endsWith('inset')) || (outline && offset > -width),
  };
}`;

test('tabs-and-row-actions/AC-11: the focus ring lies inside the first, the last and the chosen tab, above the thick line', async ({
  page,
}) => {
  await open(page, 'basis');
  const list = sectionTabs(page);
  const tabs = list.getByRole('tab');
  await list.getByRole('tab', { name: 'Forms', exact: true }).click();
  const chosen = chosenTab(list);
  await expectLineUnder(list, chosen);
  const check = async (tab: Locator) => {
    await expect(tab).toBeFocused();
    await expect.poll(() => onElement(tab, RING)).toStrictEqual({ inside: true, outside: false });
    const [found, line, frame] = [await box(tab), await thickLine(list), await box(list.locator('xpath=..'))];
    expect(line.top).toBeGreaterThanOrEqual(found.y + found.height - 0.5);
    expect(found.y).toBeGreaterThanOrEqual(frame.y - 0.5);
  };
  await keyboardFocus(page, chosen);
  await check(chosen);
  await page.keyboard.press('Home');
  await check(tabs.first());
  await page.keyboard.press('End');
  await check(tabs.last());
});

// --- The accordion. ---------------------------------------------------------------------------------------------------
const triggers = (page: Page) => region(page, 'Accordion').locator('button[aria-controls]');
// Around the trigger stand its h3, its item and the box with the items.
const boxOf = (trigger: Locator) => trigger.locator('xpath=../../..');
const panelOf = async (trigger: Locator) =>
  trigger.page().locator(`[id="${(await trigger.getAttribute('aria-controls')) ?? ''}"]`);

// Where the first text of an element starts.
const TEXT_START = `(el) => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node !== null && node.textContent.trim() === '') node = walker.nextNode();
  const range = document.createRange();
  range.selectNodeContents(node);
  return range.getClientRects()[0].left;
}`;

const UNDERLINED = `(el) => [el, ...el.querySelectorAll('*')].some((node) =>
  getComputedStyle(node).textDecorationLine.includes('underline'))`;

async function innerWidth(locator: Locator): Promise<number> {
  return onElement<number>(locator, '(el) => el.clientWidth');
}

test('tabs-and-row-actions/AC-15: a heading fills its box, has no background and starts its title where the content starts', async ({
  page,
}) => {
  await open(page, 'gegevens');
  const all = triggers(page);
  expect(await all.count()).toBeGreaterThanOrEqual(5);
  for (const trigger of await all.all()) {
    await page.mouse.move(0, 0);
    expect(Math.abs((await box(trigger)).width - (await innerWidth(boxOf(trigger))))).toBeLessThanOrEqual(0.5);
    expect((await styleOf(trigger, ['background-color']))['background-color']).toBe('rgba(0, 0, 0, 0)');
  }
  const first = all.first();
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  const panel = await panelOf(first);
  const titleStart = await onElement<number>(first, TEXT_START);
  expect(Math.abs(titleStart - (await onElement<number>(panel, TEXT_START)))).toBeLessThanOrEqual(0.5);
  expect(await onElement<boolean>(first, UNDERLINED)).toBe(false);
  await first.hover();
  await expect.poll(() => onElement<boolean>(first, UNDERLINED)).toBe(true);
  expect(await styleOf(first, ['background-color', 'background-image'])).toStrictEqual({
    'background-color': 'rgba(0, 0, 0, 0)',
    'background-image': 'none',
  });
});

// How far the chevron is turned, in degrees from 0 to 180.
const TURNED = `(el) => {
  const style = getComputedStyle(el);
  if (style.rotate !== 'none') return Math.abs(Number.parseFloat(style.rotate));
  if (style.transform === 'none') return 0;
  const [a, b] = style.transform.slice(style.transform.indexOf('(') + 1).split(',').map(Number);
  return Math.abs((Math.atan2(b, a) * 180) / Math.PI);
}`;

// The turn one frame after a click on the heading.
const TURN_AFTER_CLICK = `(button) => new Promise((done) => {
  const read = ${TURNED};
  button.click();
  requestAnimationFrame(() => done(read(button.querySelector('svg'))));
})`;

test('tabs-and-row-actions/AC-16: the chevron turns half a turn when the item opens and back when it closes', async ({
  page,
}) => {
  await open(page, 'gegevens');
  const trigger = triggers(page).nth(1);
  const chevron = trigger.locator('svg');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(chevron).toHaveCount(1);
  expect(await onElement<number>(chevron, TURNED)).toBe(0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await onElement<number>(trigger, TURN_AFTER_CLICK)).toBeCloseTo(180, 0);
  expect(await onElement<number>(trigger, TURN_AFTER_CLICK)).toBeCloseTo(0, 0);
  // With motion the same reading finds it still on its way.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await onElement<number>(trigger, TURN_AFTER_CLICK)).toBeLessThan(179);
  await expect.poll(() => onElement<number>(chevron, TURNED)).toBeCloseTo(180, 0);
});

const LONG_TITLE =
  'A very long title about the arbeidsongeschiktheidsverzekering and everything that belongs to it, on a small phone';

// The title, not the icon: the first text node of the button.
const SET_TITLE = `(button, text) => {
  const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
  walker.nextNode().nodeValue = text;
}`;

test('tabs-and-row-actions/AC-19: a long title wraps at 320 px with text at 200 %, the chevron keeps its size', async ({
  page,
}) => {
  await open(page, 'gegevens');
  await page.setViewportSize({ width: 320, height: 800 });
  await largeText(page);
  const trigger = triggers(page).nth(1);
  const chevron = trigger.locator('svg');
  await expect(chevron).toHaveCount(1);
  const [short, icon] = [await box(trigger), await box(chevron)];
  await onElement(trigger, SET_TITLE, LONG_TITLE);

  const [long, after] = [await box(trigger), await box(chevron)];
  expect(long.height).toBeGreaterThan(short.height * 1.5);
  expect([after.width, after.height]).toStrictEqual([icon.width, icon.height]);
  expect(after.x + after.width).toBeLessThanOrEqual(long.x + long.width + 0.5);
  const sticking = '(el) => el.scrollWidth - el.clientWidth';
  expect(await onElement<number>(boxOf(trigger), sticking)).toBeLessThanOrEqual(0);
  expect(await onElement<number>(trigger, sticking)).toBeLessThanOrEqual(0);
  // Other examples of this tab (the QR code, the links of the pages) are wider than 320px at this size, so the page is
  // measured with the Accordion alone.
  await onElement(
    region(page, 'Accordion'),
    `(el) => {
      for (let node = el; node !== document.body; node = node.parentElement)
        for (const other of node.parentElement.children) if (other !== node) other.style.display = 'none';
    }`,
  );
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test('tabs-and-row-actions/AC-20: the heading of a disabled item has no fill or line, is half visible and takes the focus', async ({
  page,
}) => {
  await open(page, 'gegevens');
  const disabled = region(page, 'Accordion').getByRole('button', { name: 'Disabled', exact: true }).first();
  await expect(disabled).toHaveAttribute('aria-disabled', 'true');
  expect(await styleOf(disabled, FLAT)).toStrictEqual(NOTHING_DRAWN);
  expect(await onElement<number>(disabled, SEEN)).toBeCloseTo(0.5, 2);
  expect(await onElement<number>(triggers(page).first(), SEEN)).toBe(1);
  await keyboardFocus(page, disabled);
});

test('tabs-and-row-actions/AC-49: every heading of the default look is at least 64px high', async ({ page }) => {
  await open(page, 'gegevens');
  const all = triggers(page);
  expect(await all.count()).toBeGreaterThanOrEqual(5);
  for (const trigger of await all.all()) expect((await box(trigger)).height).toBeGreaterThanOrEqual(64);
});

// The three items of the first accordion of the catalogue, of which the first is open.
async function threeWithFirstOpen(page: Page): Promise<Locator[]> {
  const first = triggers(page).first();
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  const items = boxOf(first).locator('> *');
  await expect(items).toHaveCount(3);
  await page.mouse.move(0, 0);
  return items.all();
}

const EDGES = ['border-top-width', 'border-bottom-width'];

test('tabs-and-row-actions/AC-50: 1px lines run over the full width between the items only', async ({ page }) => {
  await open(page, 'gegevens');
  const items = await threeWithFirstOpen(page);
  const [first, second, third] = items;
  if (first === undefined || second === undefined || third === undefined) throw new Error('no three items');
  const edges = await Promise.all(items.map((item) => styleOf(item, EDGES)));
  const at = (index: number, side: string) => Number.parseFloat(edges[index]?.[side] ?? '');
  expect(at(0, 'border-bottom-width') + at(1, 'border-top-width')).toBe(1);
  expect(at(1, 'border-bottom-width') + at(2, 'border-top-width')).toBe(1);
  expect(at(2, 'border-bottom-width')).toBe(0);
  const inside = await innerWidth(first.locator('xpath=..'));
  for (const item of items) expect(Math.abs((await box(item)).width - inside)).toBeLessThanOrEqual(0.5);
  const trigger = first.locator('button[aria-controls]');
  const panel = await panelOf(trigger);
  for (const part of [first.locator('h3'), trigger, panel])
    expect(await styleOf(part, EDGES)).toStrictEqual({ 'border-top-width': '0px', 'border-bottom-width': '0px' });
  const [heading, content] = [await box(first.locator('h3')), await box(panel)];
  expect(Math.abs(content.y - heading.y - heading.height)).toBeLessThanOrEqual(0.5);
});

test('tabs-and-row-actions/AC-51: in high contrast mode the lines between the items show', async ({ page }) => {
  await open(page, 'gegevens');
  await page.emulateMedia({ forcedColors: 'active' });
  const items = await threeWithFirstOpen(page);
  const page_ = await background(page);
  for (const [index, item] of items.slice(0, 2).entries()) {
    const next = items[index + 1];
    if (next === undefined) throw new Error('no next item');
    const own = await styleOf(item, ['border-bottom-width', 'border-bottom-color', 'border-bottom-style']);
    const below = await styleOf(next, ['border-top-width', 'border-top-color', 'border-top-style']);
    const [width, color, style] = own['border-bottom-width'] === '0px' ? Object.values(below) : Object.values(own);
    expect([width, style]).toStrictEqual(['1px', 'solid']);
    expect(transparent(color ?? '')).toBe(false);
    expect(color).not.toBe(page_);
  }
});

// --- Row actions. -----------------------------------------------------------------------------------------------------
const PEOPLE = ['Anna', 'Bert', 'Clara'];
const SHOW = 'Show all the details';
const DOWNLOAD = 'Download the whole report';
const SHOWN = [
  { label: SHOW, icon: 'view' },
  { label: DOWNLOAD, icon: 'download' },
];
const dotsName = (name: string) => `${DOTS_TIP} for ${name}`;
const person = (name: string) => ({ name, dots: dotsName(name) });
const TABLE = { rows: PEOPLE.map(person), shown: SHOWN, menu: ['Remove'] };

async function openRows(page: Page, spec: object = TABLE): Promise<Locator> {
  await open(page, 'basis');
  const host = await mount(page, 'rows', spec);
  await host.getByRole('table').scrollIntoViewIfNeeded();
  return host;
}

const dots = (host: Locator, name: string) => host.getByRole('button', { name: dotsName(name), exact: true });
const icon = (host: Locator, label: string, row = 0) => host.getByRole('button', { name: label, exact: true }).nth(row);
// The tip stands beside its button, in the same wrapper.
const tipOf = (button: Locator, text: string) =>
  button.locator('xpath=../*[@aria-hidden="true"]').filter({ hasText: text });
const away = (page: Page) => page.mouse.move(0, 0);

test('tabs-and-row-actions/AC-28: a tip shows on hover and on keyboard focus, not after a click once the pointer left', async ({
  page,
}) => {
  const host = await openRows(page);
  for (const [button, text] of [
    [icon(host, SHOW), SHOW],
    [dots(host, 'Anna'), DOTS_TIP],
  ] as const) {
    const tip = tipOf(button, text);
    await expect(tip).toBeHidden();
    await button.hover();
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText(text);
    await away(page);
    await expect(tip).toBeHidden();
    await keyboardFocus(page, button);
    await expect(tip).toBeVisible();
    // The pointer comes and goes over the focused button: the tip of the focus stays.
    await button.hover();
    await expect(tip).toBeVisible();
    await away(page);
    await twoFrames(page);
    await expect(tip).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(tip).toBeHidden();
  }
  const button = icon(host, SHOW);
  await button.click();
  await expect(host).toHaveAttribute('data-ran', `${SHOW} Anna;`);
  await expect(button).toBeFocused();
  await away(page);
  await expect(tipOf(button, SHOW)).toBeHidden();

  // An item of the menu chosen with the mouse: the tip of the dots does not come back with the closed menu.
  const more = dots(host, 'Bert');
  await more.hover();
  await expect(tipOf(more, DOTS_TIP)).toBeVisible();
  await more.click();
  await page.getByRole('menuitem', { name: 'Remove', exact: true }).click();
  await expect(host).toHaveAttribute('data-ran', `${SHOW} Anna;Remove Bert;`);
  await expect(page.getByRole('menu')).toBeHidden();
  await away(page);
  await twoFrames(page);
  await expect(tipOf(more, DOTS_TIP)).toBeHidden();
});

test('tabs-and-row-actions/AC-29: Escape hides a tip of the pointer and of the focus and leaves the focus', async ({
  page,
}) => {
  const host = await openRows(page);
  const other = icon(host, DOWNLOAD, 2);
  await other.focus();
  const hovered = icon(host, SHOW);
  await hovered.hover();
  await expect(tipOf(hovered, SHOW)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tipOf(hovered, SHOW)).toBeHidden();
  await expect(other).toBeFocused();

  await away(page);
  const focused = dots(host, 'Bert');
  await keyboardFocus(page, focused);
  await expect(tipOf(focused, DOTS_TIP)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tipOf(focused, DOTS_TIP)).toBeHidden();
  await expect(focused).toBeFocused();
});

test('tabs-and-row-actions/AC-40: the tip of the dots is gone while their menu is open', async ({ page }) => {
  const host = await openRows(page);
  const button = dots(host, 'Bert');
  await button.hover();
  await expect(tipOf(button, DOTS_TIP)).toBeVisible();
  await button.click();
  await expect(page.getByRole('menu')).toBeVisible();
  // The button is hidden from the roles while the menu is open: find the tip through the wrapper.
  const wrapped = host.locator(`button[aria-haspopup="menu"][aria-expanded="true"]`);
  await expect(wrapped).toHaveCount(1);
  await expect(tipOf(wrapped, DOTS_TIP)).toBeHidden();
  await twoFrames(page);
  await expect(tipOf(wrapped, DOTS_TIP)).toBeHidden();
});

async function moveOnto(page: Page, locator: Locator): Promise<void> {
  const found = await box(locator);
  await page.mouse.move(found.x + found.width / 2, found.y + found.height / 2, { steps: 12 });
}

test('tabs-and-row-actions/AC-42: the tip stays while the pointer is on it and goes when the pointer leaves both', async ({
  page,
}) => {
  await page.clock.install();
  const host = await openRows(page);
  const button = dots(host, 'Bert');
  const tip = tipOf(button, DOTS_TIP);
  await moveOnto(page, button);
  await expect(tip).toBeVisible();
  await moveOnto(page, tip);
  await expect(tip).toBeVisible();
  await page.clock.runFor(1000);
  await expect(tip).toBeVisible();
  await away(page);
  await page.clock.runFor(1000);
  await expect(tip).toBeHidden();
});

test('tabs-and-row-actions/AC-43: straight up from the dots of a lower row, a click opens the menu of the upper one', async ({
  page,
}) => {
  const host = await openRows(page);
  const [upper, lower] = [dots(host, 'Anna'), dots(host, 'Bert')];
  const [top, bottom] = [await box(upper), await box(lower)];
  // The default look: exactly the room of one tip between the buttons of two rows.
  expect(bottom.y - top.y - top.height).toBeCloseTo(24, 0);
  await moveOnto(page, lower);
  await expect(tipOf(lower, DOTS_TIP)).toBeVisible();
  await page.mouse.move(bottom.x + bottom.width / 2, top.y + top.height - 1, { steps: 30 });
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByRole('menu')).toBeVisible();
  const expanded = host.locator('button[aria-haspopup="menu"]');
  await expect(expanded.nth(0)).toHaveAttribute('aria-expanded', 'true');
  await expect(expanded.nth(1)).toHaveAttribute('aria-expanded', 'false');
});

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;

for (const large of [false, true]) {
  test(`tabs-and-row-actions/AC-44: with text at ${large ? '200' : '100'} % a tip touches its button and covers none of another row`, async ({
    page,
  }) => {
    const host = await openRows(page);
    if (large) await largeText(page);
    await host.getByRole('table').scrollIntoViewIfNeeded();
    const buttonsOf = (row: number) =>
      host
        .getByRole('row')
        .nth(row + 1)
        .getByRole('button');
    const others = [
      ...(await Promise.all((await buttonsOf(0).all()).map(box))),
      ...(await Promise.all((await buttonsOf(2).all()).map(box))),
    ];
    expect(others).toHaveLength(6);
    for (const [button, text] of [
      [icon(host, SHOW, 1), SHOW],
      [icon(host, DOWNLOAD, 1), DOWNLOAD],
      [dots(host, 'Bert'), DOTS_TIP],
    ] as const) {
      await away(page);
      await button.hover();
      const tip = tipOf(button, text);
      await expect(tip).toBeVisible();
      const [found, own] = [await box(tip), await box(button)];
      // Boxes are read after the hover, which may have scrolled.
      const rows = [
        ...(await Promise.all((await buttonsOf(0).all()).map(box))),
        ...(await Promise.all((await buttonsOf(2).all()).map(box))),
      ];
      expect(Math.abs(own.y - found.y - found.height), text).toBeLessThanOrEqual(0.5);
      for (const other of rows) expect(overlaps(found, other), text).toBe(false);
    }
  });
}

const RELABEL = `(el, text) => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  walker.nextNode().nodeValue = text;
}`;

test('tabs-and-row-actions/AC-45: the text of a tip stands on one line, and the name of the dots contains it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const host = await openRows(page);
  const button = dots(host, 'Bert');
  await expect(button).toHaveAccessibleName(new RegExp(escapeRegExp(DOTS_TIP)));
  await button.hover();
  const tip = tipOf(button, DOTS_TIP);
  await expect(tip).toBeVisible();
  expect((await box(tip)).height).toBeCloseTo(24, 0);
  // A text longer than the window stays on one line too.
  const relabelled = button.locator('xpath=../*[@aria-hidden="true"]');
  await onElement(tip, RELABEL, 'A tip that is much longer than a phone is wide, on and on and on');
  await expect(relabelled).toContainText('much longer');
  expect((await box(relabelled)).height).toBeCloseTo(24, 0);
});

// Puts a box of the harness so that the button stands at that edge of the window. An offset, so nothing around it
// becomes a frame of its own.
const TO_EDGE = `(button, edge) => {
  const host = button.closest('[data-harness]');
  host.scrollIntoView({ block: 'center' });
  const found = button.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  host.style.position = 'relative';
  host.style.zIndex = '1000';
  if (edge === 'top') host.style.top = -found.top + 'px';
  if (edge === 'start') host.style.left = -found.left + 'px';
  if (edge === 'end') host.style.left = width - found.right + 'px';
}`;

// Inside the window, not over its button, and on top at its start, middle and end: nothing cuts it off or covers it.
async function expectWholeTip(page: Page, button: Locator, text: string): Promise<void> {
  const tip = tipOf(button, text);
  await expect(tip).toBeVisible();
  const [found, own] = [await box(tip), await box(button)];
  const width = await page.evaluate<number>('document.documentElement.clientWidth');
  const height = await page.evaluate<number>('window.innerHeight');
  expect(found.x).toBeGreaterThanOrEqual(-0.5);
  expect(found.y).toBeGreaterThanOrEqual(-0.5);
  expect(found.x + found.width).toBeLessThanOrEqual(width + 0.5);
  expect(found.y + found.height).toBeLessThanOrEqual(height + 0.5);
  expect(overlaps(found, own)).toBe(false);
  const covered = await onElement<number[]>(
    tip,
    `(el) => {
      const box = el.getBoundingClientRect();
      return [box.left + 2, box.left + box.width / 2, box.right - 2].filter(
        (x) => !el.contains(document.elementFromPoint(x, box.top + box.height / 2)),
      );
    }`,
  );
  expect(covered).toStrictEqual([]);
}

for (const width of [320, 1280]) {
  test(`tabs-and-row-actions/AC-30: at ${String(width)} px a tip at the top, the start and the end of the window is whole`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    await open(page, 'basis');
    for (const edge of ['top', 'start', 'end'] as const) {
      const host = await mount(page, edge, { row: person(edge), shown: SHOWN, menu: ['Remove'] });
      // The dots are the last of the row, so they stand at the end; an icon with a long tip elsewhere.
      const [button, text] =
        edge === 'end' ? ([dots(host, edge), DOTS_TIP] as const) : ([icon(host, SHOW), SHOW] as const);
      await onElement(button, TO_EDGE, edge);
      const own = await box(button);
      const windowWidth = await page.evaluate<number>('document.documentElement.clientWidth');
      const distance = { top: own.y, start: own.x, end: windowWidth - own.x - own.width };
      expect(Math.abs(distance[edge]), edge).toBeLessThanOrEqual(1);
      await away(page);
      await button.hover();
      await expectWholeTip(page, button, text);
      await away(page);
      // Out of the way of the next one.
      await onElement(host, "(el) => { el.style.display = 'none'; }");
    }
  });

  test(`tabs-and-row-actions/AC-30: at ${String(width)} px a tip in a table that scrolls sideways is whole`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    const host = await openRows(page, { ...TABLE, wide: true });
    const frame = host.getByRole('region', { name: 'Harness rows', exact: true });
    const [shown, all] = await onElement<number[]>(frame, '(el) => [el.clientWidth, el.scrollWidth]');
    expect(all).toBeGreaterThan(shown ?? 0);
    await onElement(frame, '(el) => { el.scrollLeft = el.scrollWidth; }');
    for (const [button, text] of [
      [icon(host, SHOW, 0), SHOW],
      [dots(host, 'Anna'), DOTS_TIP],
    ] as const) {
      await away(page);
      await button.hover();
      await expectWholeTip(page, button, text);
    }

    // A frame narrower than the tip, with the button at its start: a tip that the frame holds would be cut off.
    await away(page);
    await onElement(host, "(el) => { el.style.width = '100px'; el.style.marginInline = 'auto'; }");
    const first = icon(host, SHOW, 0);
    const offset = async () => (await box(first)).x - (await box(frame)).x;
    await onElement(frame, '(el, by) => { el.scrollLeft += by; }', (await offset()) - 2);
    const fromStart = await offset();
    expect(fromStart).toBeGreaterThanOrEqual(0);
    expect(fromStart).toBeLessThanOrEqual(12);
    await first.hover();
    expect((await box(tipOf(first, SHOW))).width).toBeGreaterThan((await box(frame)).width);
    await expectWholeTip(page, first, SHOW);
  });
}

test('tabs-and-row-actions/AC-31: after a cancelled dialog from the menu the focus is on the dots, by keyboard and by mouse', async ({
  page,
}) => {
  const host = await openRows(page, { ...TABLE, confirm: 'Remove this row' });
  const button = dots(host, 'Bert');
  const dialog = page.getByRole('alertdialog', { name: 'Remove this row', exact: true });
  const item = page.getByRole('menuitem', { name: 'Remove', exact: true });
  const cancel = dialog.getByRole('button', { name: coreTexts.cancel, exact: true });

  await button.focus();
  await page.keyboard.press('Enter');
  await expect(item).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();

  await button.blur();
  await button.click();
  await item.click();
  await cancel.click();
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
});

test('tabs-and-row-actions/AC-32: at 320 px every button of a row is at least 44 by 44 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const host = await openRows(page);
  const buttons = host.getByRole('row').nth(1).getByRole('button');
  await expect(buttons).toHaveCount(3);
  for (const button of await buttons.all()) {
    const found = await box(button);
    expect(found.width).toBeGreaterThanOrEqual(44);
    expect(found.height).toBeGreaterThanOrEqual(44);
  }
});

// The outline of the tip or of what is in it.
const EDGE = `(el) => [el, ...el.querySelectorAll('*')].map((node) => getComputedStyle(node))
  .filter((style) => style.outlineStyle === 'solid' && Number.parseFloat(style.outlineWidth) > 0)
  .map((style) => ({ color: style.outlineColor,
    inwards: Number.parseFloat(style.outlineOffset) <= -Number.parseFloat(style.outlineWidth) }))`;

test('tabs-and-row-actions/AC-41: in high contrast mode the tip has a visible edge, drawn inwards', async ({
  page,
}) => {
  const host = await openRows(page);
  const button = dots(host, 'Bert');
  const tip = tipOf(button, DOTS_TIP);
  const edges = () => onElement<{ color: string; inwards: boolean }[]>(tip, EDGE);
  await button.hover();
  await expect(tip).toBeVisible();
  expect((await edges()).filter((edge) => !transparent(edge.color))).toStrictEqual([]);

  await page.emulateMedia({ forcedColors: 'active' });
  const seen = (await edges()).filter((edge) => !transparent(edge.color));
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every((edge) => edge.inwards)).toBe(true);
});

for (const mode of ['light', 'dark'] as const) {
  test(`tabs-and-row-actions/AC-33: tabs, accordion and row actions have no axe violations in ${mode}, also with tip and menu`, async ({
    page,
  }) => {
    const csp = collectCspViolations(page);
    await open(page, 'gegevens');
    await switchMode(page, mode);
    const example = region(page, 'RowActions');
    const button = example.locator('button[aria-haspopup="menu"]').first();
    await expect(region(page, 'Tabs')).toBeVisible();
    await expect(region(page, 'Accordion')).toBeVisible();
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await away(page);
      await button.hover();
      await expect(tipOf(button, DOTS_TIP)).toBeVisible();
      await scanAxe(page);
      await button.click();
      await expect(page.getByRole('menu')).toBeVisible();
      await scanAxe(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toBeHidden();
    }
    expect(csp).toStrictEqual([]);
  });
}
