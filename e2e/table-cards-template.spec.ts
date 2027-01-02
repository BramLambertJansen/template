import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { addStyle } from './support/app-theme.ts';
import { scanAxe } from './support/axe.ts';
import { coreTexts } from './support/language.ts';
import { secondDevice, signIn } from './support/own-account.ts';

// Spec ui-data-display, "Cards on the phone", in a real browser. Template only: it measures the default theme, the
// screens of the template and its examples.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const PHONE = { width: 375, height: 812 };

// Runs a function, written as text, on the element of the locator: e2e has no DOM types.
async function onElement<Result>(locator: Locator, source: string, value: unknown = null): Promise<Result> {
  await locator.evaluate((element: unknown, argument: unknown) => {
    Reflect.set(globalThis, '__element', element);
    Reflect.set(globalThis, '__argument', argument);
  }, value);
  return locator.page().evaluate<Result>(`(${source})(window.__element, window.__argument)`);
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('not drawn');
  return found;
}

const styleOf = (locator: Locator, property: string, pseudo: string | null = null) =>
  onElement<string>(locator, `(el, [p, pseudo]) => getComputedStyle(el, pseudo).getPropertyValue(p)`, [
    property,
    pseudo,
  ]);

// --- The harness (e2e/fixtures/table-cards-harness.js). --------------------------------------------------------------
const HARNESS = 'e2e/fixtures/table-cards-harness.js';

async function mount(page: Page, spec: object, into = 'body'): Promise<Locator> {
  await onElement(
    page.locator(into),
    `async (parent, [file, spec]) => {
      // Where the dev server has the project: main.tsx imports core by its full path.
      const main = await (await fetch('/main.tsx')).text();
      const root = /\\/@fs[^"']*?(?=\\/src\\/core\\/)/.exec(main)[0];
      const harness = await import(root + '/' + file);
      let host = document.querySelector('[data-harness="one"]');
      if (host === null) host = parent.appendChild(document.createElement('div'));
      harness.render(host, 'one', spec);
    }`,
    [HARNESS, spec],
  );
  return page.locator('[data-harness="one"]');
}

// The sign-in screen needs no account; only the harness stands on it then.
async function harness(page: Page, spec: object): Promise<Locator> {
  await page.goto(accountPaths.login);
  await expect(page.getByRole('button', { name: copy.login.submit, exact: true })).toBeVisible();
  await onElement(page.locator('main'), '(main) => { main.hidden = true; }');
  return mount(page, spec);
}

// --- What a card and a table look like. ------------------------------------------------------------------------------
const region = (page: Page | Locator, name: string) => page.getByRole('region', { name, exact: true });
const cardsOf = (root: Locator) => root.locator('tbody > tr');
const controlsOf = (root: Locator) => root.locator('xpath=preceding-sibling::div[1]');

async function displays(root: Locator) {
  return {
    table: await styleOf(root.locator('table'), 'display'),
    row: await styleOf(cardsOf(root).first(), 'display'),
    cell: await styleOf(cardsOf(root).first().locator('td').first(), 'display'),
  };
}

// The name before every value of a row, as the browser draws it; null without one.
const namesOf = (row: Locator) =>
  onElement<(string | null)[]>(
    row,
    `(tr) => [...tr.children].map((cell) => {
      const content = getComputedStyle(cell, '::before').content;
      return content === 'none' || content === 'normal' ? null : JSON.parse(content);
    })`,
  );

// How far anything sticks out of a card or the row of controls, or scrolls in it or on the page.
const OUT = `(root) => {
  // The cards, the line with "select all" and the row of controls.
  const boxes = [...root.querySelectorAll('tbody > tr, thead > tr')];
  const before = root.previousElementSibling;
  if (before !== null) boxes.push(before);
  const shown = (node) => node.getClientRects().length > 0 && node.getBoundingClientRect().width > 1;
  const out = boxes.filter(shown).flatMap((container) => {
    const edge = container.getBoundingClientRect();
    return [container.scrollWidth - container.clientWidth, ...[...container.querySelectorAll('*')].filter(shown)
      .flatMap((node) => {
        const own = node.getBoundingClientRect();
        return [own.right - edge.right, edge.left - own.left];
      })];
  });
  return Math.max(0, ...out, root.scrollWidth - root.clientWidth,
    document.documentElement.scrollWidth - window.innerWidth);
}`;

async function largeText(page: Page): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send('Page.enable');
  await session.send('Page.setFontSizes', { fontSizes: { standard: 32 } });
}

const focused = (page: Page) => page.locator(':focus');

async function hasVisibleFocus(page: Page): Promise<void> {
  const ring = await styleOf(focused(page), 'box-shadow');
  const outline = await styleOf(focused(page), 'outline-style');
  expect(ring !== 'none' || outline !== 'none', 'a focus ring').toBe(true);
}

// --- The real screens. -----------------------------------------------------------------------------------------------
async function openAccounts(page: Page, width: number): Promise<{ list: Locator; name: string; email: string }> {
  const mark = `m${String(Date.now())}x`;
  const user = await createAccount('user', { name: `Ada Aalders ${mark}` });
  await page.setViewportSize({ width, height: 900 });
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto(`${accountPaths.accounts}?q=${mark}`);
  const list = region(page, copy.accounts.title);
  await expect(cardsOf(list)).toHaveCount(1);
  return { list, name: user.name, email: user.email };
}

async function openSessions(page: Page, browser: Browser, width: number): Promise<Locator> {
  await page.setViewportSize({ width, height: 900 });
  const user = await createAccount('user');
  await signIn(page, user);
  await secondDevice(browser, user);
  await page.goto(accountPaths.account);
  const list = region(page, copy.account.sessions.title);
  await expect(cardsOf(list)).toHaveCount(2);
  return list;
}

async function openFiles(page: Page, names: readonly string[]): Promise<Locator> {
  await signIn(page, await createAccount('user'));
  await page.goto('/bestanden');
  for (const name of names) {
    await page.getByRole('button', { name: copy.files.upload, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: copy.files.uploadDialog.title });
    await dialog
      .getByLabel(copy.files.uploadDialog.field)
      .setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.alloc(64, 7) });
    await dialog.getByRole('button', { name: copy.files.uploadDialog.submit, exact: true }).click();
    await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible();
    await expect(dialog).toBeHidden();
  }
  return region(page, copy.files.title);
}

async function openExample(page: Page): Promise<Locator> {
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto('/design-system?vak=gegevens');
  const list = region(region(page, 'DataTable'), 'Example data');
  await expect(cardsOf(list)).toHaveCount(2);
  return list;
}

// --- The criteria. ---------------------------------------------------------------------------------------------------
async function isPlainTable(list: Locator): Promise<void> {
  expect(await displays(list)).toStrictEqual({ table: 'table', row: 'table-row', cell: 'table-cell' });
  await expect(list.locator('thead')).toBeVisible();
  expect(new Set(await namesOf(cardsOf(list).first()))).toStrictEqual(new Set([null]));
}

for (const width of [768, 1280]) {
  const at = `ui-data-display/AC-12: at ${String(width)} px`;
  test(`${at} the account list is a table with headings, without names`, async ({ page }) => {
    await isPlainTable((await openAccounts(page, width)).list);
  });

  test(`${at} the sessions are a table with headings, without names`, async ({ page, browser }) => {
    await isPlainTable(await openSessions(page, browser, width));
  });

  test(`${at} the example is a table with headings, without names or controls`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const example = await openExample(page);
    await isPlainTable(example);
    await expect(controlsOf(example)).toBeHidden();
  });
}

test('ui-data-display/AC-13: each account is a card, and a cancelled dialog gives the focus back to its dots', async ({
  page,
}) => {
  const { list, name, email } = await openAccounts(page, PHONE.width);
  const card = cardsOf(list);
  expect((await displays(list)).row).toBe('flex');
  await expect(list.locator('thead')).toBeHidden();
  await expect(card.locator('td').first()).toHaveText(name);
  await expect(card.locator('td').nth(1)).toHaveText(email);
  const labels = copy.accounts;
  expect(await namesOf(card)).toStrictEqual([
    null,
    `${labels.email}: `,
    `${labels.role}: `,
    `${labels.status}: `,
    `${labels.lastLogin}: `,
    null,
  ]);
  const dots = card.getByRole('button');
  await dots.click();
  await page.getByRole('menuitem', { name: labels.block, exact: true }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByRole('button', { name: coreTexts.cancel, exact: true }).click();
  await expect(dots).toBeFocused();
});

test('ui-data-display/AC-14: each session is a card with its times, and "End" beside the title of another device', async ({
  page,
  browser,
}) => {
  const list = await openSessions(page, browser, PHONE.width);
  const texts = copy.account.sessions;
  const current = cardsOf(list).filter({ hasText: texts.current });
  const other = cardsOf(list).filter({ hasNotText: texts.current });
  for (const card of [current, other]) {
    expect((await namesOf(card)).slice(0, 3)).toStrictEqual([null, `${texts.createdAt}: `, `${texts.lastActive}: `]);
  }
  await expect(current.getByRole('button')).toHaveCount(0);
  const title = await box(other.locator('td').first());
  const end = await box(other.getByRole('button'));
  expect(Math.abs(title.y + title.height / 2 - (end.y + end.height / 2))).toBeLessThanOrEqual(2);
  expect(end.x).toBeGreaterThanOrEqual(title.x + title.width);
});

for (const large of [false, true]) {
  test(`ui-data-display/AC-15: with cards={false} it is a table that scrolls, buttons side by side${large ? ', text at 200 %' : ''}`, async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    if (large) await largeText(page);
    const host = await harness(page, { cards: false, actions: 2, sortable: true, selected: [] });
    const list = region(host, 'Harness rows');
    expect(await displays(list)).toStrictEqual({ table: 'table', row: 'table-row', cell: 'table-cell' });
    expect(await onElement<number>(list, '(el) => el.scrollWidth - el.clientWidth')).toBeGreaterThan(0);
    await expect(host.getByRole('combobox')).toHaveCount(0);
    await expect(host.getByRole('button', { name: coreTexts.select, exact: true })).toHaveCount(0);
    const buttons = cardsOf(list).first().getByRole('button');
    expect((await box(buttons.nth(0))).y).toBe((await box(buttons.nth(1))).y);
  });
}

test('ui-data-display/AC-16: a Table without cards stays a table that scrolls', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const list = region(await harness(page, { kind: 'raw' }), 'Harness rows');
  expect(await displays(list)).toStrictEqual({ table: 'table', row: 'table-row', cell: 'table-cell' });
  expect(await onElement<number>(list, '(el) => el.scrollWidth - el.clientWidth')).toBeGreaterThan(0);
});

async function nothingSticksOut(list: Locator, large: boolean): Promise<void> {
  expect(await onElement<number>(list, OUT)).toBeLessThanOrEqual(0.5);
  const card = cardsOf(list).first();
  const actions = card.locator('td:not([data-label], [data-tick])').nth(1);
  if (!large || (await actions.count()) === 0 || !(await actions.isVisible())) return;
  const value = await box(card.locator('td[data-label]').last());
  expect((await box(actions)).y).toBeGreaterThanOrEqual(value.y + value.height);
}

for (const large of [false, true]) {
  const text = large ? '200' : '100';
  test(`ui-data-display/AC-17: at 320 px with text at ${text} % nothing sticks out of the harness cards`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    if (large) await largeText(page);
    const host = await harness(page, { rich: true, sortable: true, selected: [], actions: 3 });
    await host.getByRole('button', { name: coreTexts.select, exact: true }).click();
    await expect(host.getByRole('combobox', { name: coreTexts.sort, exact: true })).toBeVisible();
    await nothingSticksOut(region(host, 'Harness rows'), large);
    await nothingSticksOut(region(host, 'Sentences'), large);
  });

  test(`ui-data-display/AC-17: at 320 px with text at ${text} % nothing sticks out of the accounts`, async ({
    page,
  }) => {
    if (large) await largeText(page);
    await nothingSticksOut((await openAccounts(page, 320)).list, large);
  });

  test(`ui-data-display/AC-17: at 320 px with text at ${text} % nothing sticks out of the sessions`, async ({
    page,
    browser,
  }) => {
    if (large) await largeText(page);
    await nothingSticksOut(await openSessions(page, browser, 320), large);
  });

  test(`ui-data-display/AC-17: at 320 px with text at ${text} % nothing sticks out of the files`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    if (large) await largeText(page);
    await nothingSticksOut(await openFiles(page, ['a-file-with-a-rather-long-name-to-wrap.pdf']), large);
  });
}

test('ui-data-display/AC-18: an empty value takes no room and the title row keeps its height', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const list = region(await harness(page, { nulls: true }), 'Harness rows');
  const card = cardsOf(list).first();
  await expect(card.locator('td').nth(2)).toBeHidden();
  const team = await box(card.locator('td').nth(1));
  const city = await box(card.locator('td').nth(3));
  // One gap of 4 px between the values: no name and no line for the empty one.
  expect(Math.abs(city.y - (team.y + team.height) - 4)).toBeLessThanOrEqual(0.5);
  expect((await box(card.locator('td').first())).height).toBeGreaterThanOrEqual(44);
});

interface AxNode {
  readonly ignored?: boolean;
  readonly role?: { readonly value?: unknown };
  readonly name?: { readonly value?: unknown };
}

test('ui-data-display/AC-19: the accessibility tree keeps table, rows and named cells, without headings', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await harness(page, { count: 2 });
  const session = await page.context().newCDPSession(page);
  const { nodes }: { nodes: AxNode[] } = await session.send('Accessibility.getFullAXTree');
  const seen = nodes.filter((node) => node.ignored !== true);
  const ofRole = (role: string) => seen.filter((node) => node.role?.value === role);
  expect(ofRole('table')).toHaveLength(1);
  expect(ofRole('rowgroup').length).toBeGreaterThan(0);
  expect(ofRole('row')).toHaveLength(2);
  expect(ofRole('cell').map((node) => node.name?.value)).toStrictEqual([
    'Record 1',
    'Team: North',
    'Record 2',
    'Team: North',
  ]);
  expect(ofRole('columnheader')).toHaveLength(0);
});

test('ui-data-display/AC-21: an empty table is one card with the empty text in normal weight', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const list = region(await harness(page, { empty: true }), 'Harness rows');
  await expect(cardsOf(list)).toHaveCount(1);
  const cell = cardsOf(list).locator('td');
  await expect(cell).toHaveText(coreTexts.noResults);
  expect(await styleOf(cell, 'font-weight')).toBe('400');
  expect(await styleOf(cardsOf(list), 'display')).toBe('flex');
});

test('ui-data-display/AC-22: every card follows the card tokens, and inside a Card or a dialog it has a border and no shadow', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  const host = await harness(page, {});
  await addStyle(
    page,
    ':root { --card-radius: 13px; --card-shadow: 0 0 0 2px rgb(1, 2, 3); --card-border-width: 3px; }',
  );
  const cards = cardsOf(region(host, 'Harness rows'));
  await expect(cards).toHaveCount(3);
  for (const card of await cards.all()) {
    expect(await styleOf(card, 'border-top-left-radius')).toBe('13px');
    expect(await styleOf(card, 'border-top-width')).toBe('3px');
    expect(await styleOf(card, 'border-bottom-width')).toBe('3px');
    expect(await styleOf(card, 'box-shadow')).toContain('rgb(1, 2, 3)');
  }
  for (const inside of ['card', 'dialog']) {
    await mount(page, { inside });
    await expect(cards).toHaveCount(3);
    for (const card of await cards.all()) {
      expect(await styleOf(card, 'border-top-width'), inside).toBe('1px');
      expect(await styleOf(card, 'border-bottom-width'), inside).toBe('1px');
      expect(await styleOf(card, 'box-shadow'), inside).toBe('none');
    }
  }
});

test('ui-data-display/AC-23: in high contrast mode every card has a border', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.emulateMedia({ forcedColors: 'active' });
  const cards = cardsOf(region(await harness(page, {}), 'Harness rows'));
  await expect(cards).toHaveCount(3);
  // A theme whose cards have no border, as the core default: only the shadow draws them, and that mode takes it away.
  await page.evaluate(
    "document.querySelectorAll('tbody > tr').forEach((row) => row.style.setProperty('--card-border-width', '0px'))",
  );
  for (const card of await cards.all()) {
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(parseFloat(await styleOf(card, `border-${side}-width`))).toBeGreaterThanOrEqual(1);
      expect(await styleOf(card, `border-${side}-style`)).toBe('solid');
    }
  }
});

const boxesOf = (root: Locator) => root.locator('tbody').getByRole('checkbox');

test('ui-data-display/AC-30: a ticked id shows the boxes, also of another page and after a wide window', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  const host = await harness(page, { selected: ['on-another-page'] });
  await expect(boxesOf(host).first()).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(controlsOf(region(host, 'Harness rows'))).toBeHidden();
  await page.setViewportSize(PHONE);
  await expect(boxesOf(host).first()).toBeVisible();
});

test('ui-data-display/AC-31: the boxes stay when the last tick goes, by the box or by "Clear selection"', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  let host = await harness(page, { selected: ['r1'], bulk: true });
  const first = boxesOf(host).first();
  await first.click();
  await expect(first).not.toBeChecked();
  await expect(first).toBeVisible();
  await expect(first).toBeFocused();

  host = await harness(page, { selected: ['r1'], bulk: true });
  await host.getByRole('button', { name: 'Clear selection', exact: true }).click();
  await expect(host.getByText('0 selected', { exact: true })).toBeAttached();
  for (const tick of await boxesOf(host).all()) {
    await expect(tick).not.toBeChecked();
    await expect(tick).toBeVisible();
  }
});

test('ui-data-display/AC-33: each box can be pressed over 44 by 44 px and its name is not drawn', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const host = await harness(page, { selected: [] });
  await host.getByRole('button', { name: coreTexts.select, exact: true }).click();
  await expect(boxesOf(host)).toHaveCount(3);
  await expect(host.getByRole('checkbox', { name: 'Select Record 1', exact: true })).toBeVisible();
  const target = cardsOf(host).first().locator('label');
  const area = await box(target);
  expect(area.width).toBeGreaterThanOrEqual(44);
  expect(area.height).toBeGreaterThanOrEqual(44);
  expect((await box(target.locator('span'))).width).toBeLessThanOrEqual(1);
});

test('ui-data-display/AC-34: every box that gets the focus lies in view above the bar and the bottom menu', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto('/');
  const menu = page.locator('[data-bottom-menu]');
  await expect(menu).toBeVisible();
  const host = await mount(page, { count: 12, selected: ['r1'], bulk: true }, 'main');
  const ticks = boxesOf(host);
  await expect(ticks).toHaveCount(12);
  await ticks.first().focus();
  for (let index = 0; index < 12; index += 1) {
    const tick = ticks.nth(index);
    await expect(tick).toBeFocused();
    const area = await box(tick);
    const bar = await box(host.getByRole('button', { name: 'Clear selection', exact: true }));
    const edge = Math.min(bar.y, (await box(menu)).y);
    expect(area.y).toBeGreaterThanOrEqual(0);
    expect(area.y + area.height).toBeLessThanOrEqual(edge);
    if (index < 11) await page.keyboard.press('Tab');
  }
});

test('ui-data-display/AC-35: Tab goes sort, "Cancel", region, select all and then per card box and actions', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  const host = await harness(page, { sortable: true, selected: ['r1'], actions: 1, count: 2 });
  const list = region(host, 'Harness rows');
  const order = [
    host.getByRole('combobox', { name: coreTexts.sort, exact: true }),
    host.getByRole('button', { name: coreTexts.cancel, exact: true }),
    list,
    list.getByRole('checkbox', { name: 'Select all visible records', exact: true }),
    list.getByRole('checkbox', { name: 'Select Record 1', exact: true }),
    cardsOf(list).nth(0).getByRole('button'),
    list.getByRole('checkbox', { name: 'Select Record 2', exact: true }),
    cardsOf(list).nth(1).getByRole('button'),
  ];
  await order[0]?.focus();
  await page.keyboard.press('Shift+Tab');
  for (const stop of order) {
    await page.keyboard.press('Tab');
    await expect(stop).toBeFocused();
    await hasVisibleFocus(page);
  }
});

test('ui-data-display/AC-36: the skeleton of a table is cards with a title and a line per value', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const host = await harness(page, { kind: 'skeleton', columns: 6 });
  const cards = cardsOf(host);
  await expect(cards).toHaveCount(3);
  for (const card of await cards.all()) await expect(card.locator('[data-skeleton-bar]:visible')).toHaveCount(6);
  await mount(page, { kind: 'skeleton', columns: 6, values: 4 });
  for (const card of await cards.all()) await expect(card.locator('[data-skeleton-bar]:visible')).toHaveCount(5);
  // The sixth cell too, not only its bar: shown, it would take room beside the title with a bar of no width.
  for (const card of await cards.all()) await expect(card.locator('td:visible')).toHaveCount(5);
  await mount(page, { kind: 'skeleton', columns: 6, cards: false });
  expect(await styleOf(cards.first(), 'display')).toBe('table-row');
  await expect(cards.first().locator('[data-skeleton-bar]:visible')).toHaveCount(6);
});

test('ui-data-display/AC-37: the caption stands above the cards, and "Load more" adds cards below', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  const host = await harness(page, { caption: 'All records', more: true });
  const cards = cardsOf(host);
  const caption = await box(host.locator('caption'));
  expect(caption.y + caption.height).toBeLessThanOrEqual((await box(cards.first())).y);
  const last = await box(cards.nth(2));
  await host.getByRole('button', { name: 'Load more', exact: true }).click();
  await expect(cards).toHaveCount(5);
  expect((await box(cards.nth(3))).y).toBeGreaterThanOrEqual(last.y + last.height);
});

test('ui-data-display/AC-38: a phone prints the table, without the controls', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const list = await openExample(page);
  await page.emulateMedia({ media: 'print' });
  expect(await displays(list)).toStrictEqual({ table: 'table', row: 'table-row', cell: 'table-cell' });
  await expect(list.locator('thead')).toBeVisible();
  await expect(controlsOf(list)).toBeHidden();
});

test('ui-data-display/AC-39: after deleting a file from its card the focus is on the list, with a ring', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  const list = await openFiles(page, ['one.pdf', 'two.pdf']);
  const card = cardsOf(list).filter({ hasText: 'one.pdf' });
  // With the keys, so that the browser draws the ring where the focus then goes.
  await card.getByRole('button', { name: copy.files.rowActions('one.pdf'), exact: true }).press('Enter');
  await page.getByRole('menuitem', { name: copy.files.delete, exact: true }).press('Enter');
  await page.getByRole('alertdialog').getByRole('button', { name: copy.files.delete, exact: true }).press('Enter');
  await expect(cardsOf(list)).toHaveCount(1);
  await expect(list).toBeFocused();
  await hasVisibleFocus(page);
});

for (const width of [320, 375]) {
  test(`ui-data-display/AC-40: axe finds nothing on the cards with boxes at ${String(width)} px, light and dark`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openExample(page);
    const section = region(page, 'DataTable');
    await section.getByRole('button', { name: coreTexts.select, exact: true }).click();
    await expect(section.getByRole('checkbox', { name: 'Select all visible rows', exact: true })).toBeVisible();
    await scanAxe(page);
    await page.getByRole('button', { name: coreTexts.darkTheme, exact: true }).click();
    await scanAxe(page);
  });
}

test('ui-data-display/AC-41: without rows there is no control, except "Cancel" while ids are ticked', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  let host = await harness(page, { empty: true, sortable: true, selected: [] });
  await expect(host.getByRole('combobox')).toHaveCount(0);
  await expect(host.getByRole('button')).toHaveCount(0);
  await expect(host.getByRole('checkbox')).toHaveCount(0);
  host = await harness(page, { empty: true, sortable: true, selected: ['gone'] });
  await expect(host.getByRole('combobox')).toHaveCount(0);
  await expect(host.getByRole('checkbox')).toHaveCount(0);
  await host.getByRole('button', { name: coreTexts.cancel, exact: true }).click();
  await expect(host.getByRole('button')).toHaveCount(0);
  await expect(region(host, 'Harness rows')).toBeFocused();
});
