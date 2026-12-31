import { expect, test, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { addStyle, readStyles, region } from './support/app-theme.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { openDesignSystem } from './support/design-system.ts';
import { coreTexts } from './support/language.ts';
import { signIn } from './support/own-account.ts';

// Spec field-as-one: the styled dropdown and the button inside the field, in a real browser. Template only: it names
// the examples of /design-system of the template and measures the default theme.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const signInAsAdmin = async (page: Page) => signIn(page, await createAccount('admin', { totp: true }));

async function openTab(page: Page, tab: string): Promise<void> {
  await signInAsAdmin(page);
  await openDesignSystem(page, `?vak=${tab}`);
}
const openForms = (page: Page) => openTab(page, 'formulieren');

const states = (page: Page) => region(page, 'Form: states');
// In a form, without a value: "Choose a role" is chosen.
const roleSelect = (page: Page) => states(page).getByRole('combobox', { name: 'Role', exact: true });
// Four options, "Success" chosen.
const outcomeSelect = (page: Page) => states(page).getByRole('combobox', { name: 'Outcome of sending', exact: true });
const loose = (page: Page) => region(page, 'Input and Select: disabled and invalid');
// Uncontrolled, so a test can add options and attributes without a new render.
// By id: with multiple or a size it is no combobox, and hidden it has no role.
const looseSelect = (page: Page) => page.locator('#example-select-invalid');
const looseInput = (page: Page) => loose(page).getByLabel('Name: invalid', { exact: true });
const comboRole = (page: Page) => page.locator('#combobox-role');
const comboRoleField = (page: Page) => page.locator('label[for="combobox-role"]').locator('..');
const comboPreference = (page: Page) => page.locator('#combobox-preference');
const inputsRegion = (page: Page) => region(page, 'PasswordInput and DateInput');

// Runs a function, written as text, on the element of the locator: e2e has no DOM types. A value goes in as its second
// argument, never into the text.
async function onElement<Result>(locator: Locator, source: string, value: unknown = null): Promise<Result> {
  await locator.evaluate((element: unknown, given: unknown) => {
    Reflect.set(globalThis, '__element', element);
    Reflect.set(globalThis, '__value', given);
  }, value);
  return locator.page().evaluate<Result>(`(${source})(window.__element, window.__value)`);
}

const isOpen = (select: Locator) => onElement<boolean>(select, "(el) => el.matches(':open')");
const focusedText = (page: Page) => page.evaluate<string>('document.activeElement?.textContent ?? ""');
const focusedTag = (page: Page) => page.evaluate<string>('document.activeElement?.tagName ?? ""');

// An open list of the styled select is in the page: the focus is on one of its options.
async function openList(page: Page, select: Locator): Promise<void> {
  await select.focus();
  await select.press('Space');
  await expect.poll(() => isOpen(select)).toBe(true);
  await expect.poll(() => focusedTag(page)).toBe('OPTION');
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('not visible');
  return found;
}

const styleOf = (locator: Locator, props: readonly string[]) => locator.evaluate(readStyles, props);
const pickerStyle = (select: Locator, props: readonly string[]) =>
  onElement<Record<string, string>>(
    select,
    "(el, props) => { const s = getComputedStyle(el, '::picker(select)'); " +
      'return Object.fromEntries(props.map((n) => [n, s.getPropertyValue(n)])); }',
    props,
  );

const transparent = (color: string) => color === 'rgba(0, 0, 0, 0)' || color === 'transparent' || /\/ 0\)$/.test(color);

const listOf = async (input: Locator) => {
  const id = await input.getAttribute('aria-controls');
  if (id === null) throw new Error('the list is not open');
  return input.page().locator(`[id="${id}"]`);
};

const overflow = (page: Page) => page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth');

async function countSubmits(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(
    "window.__submits = 0; document.addEventListener('submit', () => { window.__submits += 1; }, true)",
  );
  return () => page.evaluate<number>('window.__submits');
}

const twoFrames = (page: Page) =>
  page.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');

test('field-as-one/AC-1: Space opens a list with the base-select appearance and the background, radius and shadow of the Combobox list', async ({
  page,
}) => {
  await openForms(page);
  const select = outcomeSelect(page);
  await openList(page, select);
  const look = ['appearance', 'background-color', 'border-top-left-radius', 'box-shadow', 'margin-top'];
  const list = await pickerStyle(select, look);
  expect((await styleOf(select, ['appearance']))['appearance']).toBe('base-select');
  expect(list['appearance']).toBe('base-select');
  const placed = await onElement<ListBox>(select, LIST_BOX);
  const field = await box(select);
  // The browser may open it above the field when there is more room.
  const distance = placed.top > field.y ? placed.top - field.y - field.height : field.y - placed.bottom;
  await page.keyboard.press('Escape');

  const combo = comboRole(page);
  await combo.click();
  const popup = (await listOf(combo)).locator('..');
  const comboField = await box(combo);
  expect(Math.abs(distance - ((await box(popup)).y - comboField.y - comboField.height))).toBeLessThanOrEqual(1);
  const expected = await styleOf(popup, look.slice(1));
  expect(transparent(expected['background-color'] ?? '')).toBe(false);
  expect(expected['border-top-left-radius']).not.toBe('0px');
  expect(expected['box-shadow']).not.toBe('none');
  expect(expected['margin-top']).not.toBe('0px');
  for (const prop of look.slice(1)) expect(list[prop], prop).toBe(expected[prop]);
});

const ROW_PROPS = [
  'padding-top',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'font-size',
  'font-weight',
  'border-top-left-radius',
];
const rowLook = async (row: Locator) => ({
  height: (await box(row)).height,
  ...(await styleOf(row, ROW_PROPS)),
});
const colors = (row: Locator) => styleOf(row, ['background-color', 'color']);

test('field-as-one/AC-2: an option of Select and one of Combobox are equal in size and type, and in colors when active', async ({
  page,
}) => {
  await openForms(page);
  const select = roleSelect(page);
  await openList(page, select);
  await page.mouse.move(0, 0);
  const option = select.getByRole('option', { name: 'Administrator', exact: true });
  const selectRow = await rowLook(option);
  const selectRest = await colors(option);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(option).toBeFocused();
  const selectActive = await colors(option);
  await page.keyboard.press('Escape');

  const combo = comboPreference(page);
  await combo.focus();
  const row = (await listOf(combo)).getByRole('option', { name: 'Administrator', exact: true });
  const comboRow = await rowLook(row);
  // axe skips the contrast of an option, so the colors at rest are compared here.
  expect(selectRest).toStrictEqual(await colors(row));
  await combo.press('ArrowDown');
  await combo.press('ArrowDown');
  await expect(row).toHaveAttribute('data-active', 'true');
  const comboActive = await colors(row);

  expect(selectRow).toStrictEqual(comboRow);
  expect(selectActive['background-color']).not.toBe(selectRest['background-color']);
  expect(selectActive).toStrictEqual(comboActive);
});

const MARK = `(el) => {
  const mark = getComputedStyle(el, '::checkmark');
  const own = getComputedStyle(el);
  const range = document.createRange();
  range.selectNodeContents(el);
  const content = el.getBoundingClientRect().left + parseFloat(own.borderLeftWidth) + parseFloat(own.paddingLeft);
  return {
    shown: mark.display !== 'none' && mark.visibility === 'visible' && mark.content !== 'none',
    width: parseFloat(mark.width),
    room: parseFloat(mark.marginLeft),
    before:range.getClientRects()[0].left - content,
  };
}`;

test('field-as-one/AC-3: only the chosen option of an open Select has a check mark, at the end of its row', async ({
  page,
}) => {
  await openForms(page);
  const select = outcomeSelect(page);
  await openList(page, select);
  const marks = [];
  for (const option of await select.locator('option').all())
    marks.push(await onElement<{ shown: boolean; width: number; room: number; before: number }>(option, MARK));
  expect(marks.map((mark) => mark.shown)).toStrictEqual([true, false, false, false]);
  expect(marks[0]?.width).toBeGreaterThan(0);
  // The free room of the row stands before the mark, so the mark is at the end and not behind the text.
  expect(marks[0]?.room).toBeGreaterThan(24);
  // Every label starts at the content edge: no mark stands before it.
  for (const mark of marks) expect(Math.abs(mark.before)).toBeLessThanOrEqual(1);

  const size = ['box-sizing', 'width', 'height', 'border-bottom-width'];
  const checkmark = await onElement<string[]>(
    select.locator('option').first(),
    "(el, props) => props.map((prop) => getComputedStyle(el, '::checkmark').getPropertyValue(prop))",
    size,
  );
  await page.keyboard.press('Escape');
  const combo = comboRole(page);
  await combo.click();
  const same = await styleOf((await listOf(combo)).locator('[aria-selected="true"] > [aria-hidden]'), size);
  expect(checkmark).toStrictEqual(size.map((prop) => same[prop]));
});

// Regression check: the browser's own type-ahead on a closed select.
test('field-as-one/AC-5: typing the first letters on a closed Select chooses that option without opening', async ({
  page,
}) => {
  await openForms(page);
  const select = outcomeSelect(page);
  await select.focus();
  await page.keyboard.press('s');
  await page.keyboard.press('t');
  await expect(select).toHaveValue('pending');
  // In an open list the focus is on an option (openList); it stayed on the field.
  await expect(select).toBeFocused();
});

test('field-as-one/AC-6: typing in an open Select and Enter chooses it, closes the list, keeps the focus and sends no form', async ({
  page,
}) => {
  await openForms(page);
  const select = roleSelect(page);
  const submits = await countSubmits(page);
  await openList(page, select);
  await page.keyboard.press('a');
  await expect.poll(() => focusedText(page)).toBe('Administrator');
  await page.keyboard.press('Enter');
  await expect(select).toHaveValue('admin');
  await expect.poll(() => isOpen(select)).toBe(false);
  await expect(select).toBeFocused();
  await twoFrames(page);
  expect(await submits()).toBe(0);
  // The same counter does see the form being sent.
  await states(page).getByRole('button', { name: 'Send example', exact: true }).click();
  await expect.poll(submits).toBe(1);
});

test('field-as-one/AC-7: arrows and then Escape in an open Select keep the old value', async ({ page }) => {
  await openForms(page);
  const select = outcomeSelect(page);
  await openList(page, select);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => focusedText(page)).toBe('Server error on Name');
  await page.keyboard.press('Escape');
  await expect.poll(() => isOpen(select)).toBe(false);
  await expect(select).toHaveValue('success');
  await expect(select).toBeFocused();
});

const ON_TOP = `(el) => {
  const r = el.getBoundingClientRect();
  return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
}`;

test('field-as-one/AC-8: in a Dialog the list lies above it, an option can be clicked, and Escape closes the list and then the dialog', async ({
  page,
}) => {
  await signInAsAdmin(page);
  await page.goto(accountPaths.accounts);
  await page.getByRole('button', { name: copy.accounts.invite, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.inviteDialog.title, exact: true });
  const select = dialog.getByLabel(copy.inviteDialog.role, { exact: true });
  const other = select.locator('option:not(:checked)').first();
  const value = await other.getAttribute('value');
  if (value === null) throw new Error('no second role');

  await openList(page, select);
  expect(await onElement<boolean>(other, ON_TOP)).toBe(true);
  await other.click();
  await expect(select).toHaveValue(value);

  await openList(page, select);
  await page.keyboard.press('Escape');
  await expect.poll(() => isOpen(select)).toBe(false);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

const ADD_OPTIONS = `(el) => {
  for (let index = 1; index <= 60; index += 1) {
    const option = document.createElement('option');
    option.value = 'extra-' + index;
    option.textContent = 'Extra option ' + index;
    el.append(option);
  }
}`;

// The box of the list: its first option at the top (nothing scrolled), the padding and the border above it.
const LIST_BOX = `(el) => {
  const list = getComputedStyle(el, '::picker(select)');
  const first = el.options[0].getBoundingClientRect();
  const top = first.top - parseFloat(list.paddingTop) - parseFloat(list.borderTopWidth);
  return {
    top,
    bottom: top + parseFloat(list.height),
    height: parseFloat(list.height),
    boxSizing: list.boxSizing,
    window: window.innerHeight,
    rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
  };
}`;

interface ListBox {
  readonly top: number;
  readonly bottom: number;
  readonly height: number;
  readonly boxSizing: string;
  readonly window: number;
  readonly rem: number;
}

for (const height of [900, 360]) {
  test(`field-as-one/AC-9: 60 options at the bottom edge of a window of ${String(height)} px stay inside it, at most 24rem, and scroll`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height });
    await openForms(page);
    const select = looseSelect(page);
    await onElement(select, ADD_OPTIONS);
    await onElement(select, "(el) => el.scrollIntoView({ block: 'end' })");
    const field = await box(select);
    expect(Math.abs(field.y + field.height - height)).toBeLessThanOrEqual(2);

    await openList(page, select);
    const list = await onElement<ListBox>(select, LIST_BOX);
    expect(list.boxSizing).toBe('border-box');
    expect(list.height).toBeGreaterThan(100);
    expect(list.top).toBeGreaterThanOrEqual(-0.5);
    expect(list.bottom).toBeLessThanOrEqual(list.window + 0.5);
    expect(list.height).toBeLessThanOrEqual(24 * list.rem + 0.5);
    const last = select.locator('option').last();
    expect((await box(last)).y).toBeGreaterThan(list.bottom);

    await page.keyboard.press('End');
    await expect(last).toBeFocused();
    await expect
      .poll(async () => {
        const row = await box(last);
        return row.y >= list.top - 0.5 && row.y + row.height <= list.bottom + 0.5;
      })
      .toBe(true);
    expect((await box(select.locator('option').first())).y).toBeLessThan(list.top);
  });
}

const TEXT_200 = '/__e2e__/shells/text-200.css';
const LONG = 'A role with a label that is far longer than the field can show on one line, also on a wide phone';

for (const large of [false, true]) {
  const size = large ? '200 %' : '100 %';
  test(`field-as-one/AC-10: at 320 px with text at ${size} a long option leaves the field one line high and wraps in the list`, async ({
    page,
  }) => {
    await page.route(`**${TEXT_200}`, (route) =>
      route.fulfill({
        path: path.join(import.meta.dirname, 'fixtures/shells/text-200.css'),
        contentType: 'text/css',
      }),
    );
    await signInAsAdmin(page);
    await page.setViewportSize({ width: 320, height: 700 });
    await openDesignSystem(page, '?vak=formulieren');
    if (large) await page.addStyleTag({ url: TEXT_200 });
    const select = looseSelect(page);
    await onElement(
      select,
      "(el, text) => { const o = document.createElement('option'); o.value = 'long'; " +
        'o.textContent = text; el.append(o); }',
      LONG,
    );
    await select.selectOption('long');

    const [field, input, chevron] = await Promise.all([
      box(select),
      box(looseInput(page)),
      box(select.locator('..').locator('svg')),
    ]);
    expect(Math.abs(field.height - input.height)).toBeLessThanOrEqual(0.5);
    const closed = await styleOf(select, [
      'white-space',
      'align-items',
      'overflow-x',
      'overflow-clip-margin',
      'padding-right',
      'border-right-width',
    ]);
    expect(closed['white-space']).toBe('nowrap');
    // Otherwise the text stands at the top of the field.
    expect(closed['align-items']).toBe('center');
    expect(closed['overflow-x']).toBe('clip');
    expect(closed['overflow-clip-margin']).toBe('content-box');
    const textEnd =
      field.x +
      field.width -
      Number.parseFloat(closed['padding-right'] ?? '') -
      Number.parseFloat(closed['border-right-width'] ?? '');
    expect(textEnd).toBeLessThanOrEqual(chevron.x + 0.5);
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    await openList(page, select);
    const long = await box(select.locator('option[value="long"]'));
    const short = await box(select.locator('option').nth(1));
    expect(long.height).toBeGreaterThan(short.height * 1.4);
    expect(long.x).toBeGreaterThanOrEqual(0);
    expect(long.x + long.width).toBeLessThanOrEqual(320);
    expect(
      await onElement<number>(select.locator('option[value="long"]'), '(el) => el.scrollWidth - el.clientWidth'),
    ).toBe(0);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}

test('field-as-one/AC-11: a Select in a nested app theme has its own popover, accent and radius in its open list', async ({
  page,
}) => {
  await openForms(page);
  const inside = roleSelect(page);
  await onElement(inside, "(el) => el.parentElement.parentElement.setAttribute('data-app-theme', 'field-probe')");
  await addStyle(
    page,
    "[data-app-theme='field-probe'] { --popover: rgb(1, 2, 3); --accent: rgb(4, 5, 6); --radius: 23px; }",
  );
  const read = async (select: Locator) => {
    await openList(page, select);
    const list = await pickerStyle(select, ['background-color', 'border-top-left-radius']);
    await page.keyboard.press('ArrowDown');
    const active = await styleOf(page.locator('option:focus'), ['background-color']);
    await page.keyboard.press('Escape');
    return {
      popover: list['background-color'],
      radius: list['border-top-left-radius'],
      accent: active['background-color'],
    };
  };
  const own = await read(inside);
  expect(own).toStrictEqual({ popover: 'rgb(1, 2, 3)', radius: '23px', accent: 'rgb(4, 5, 6)' });
  const outside = await read(outcomeSelect(page));
  expect(outside.popover).not.toBe(own.popover);
  expect(outside.radius).not.toBe(own.radius);
  expect(outside.accent).not.toBe(own.accent);
});

const outlined = async (row: Locator) => {
  const style = await styleOf(row, ['outline-style', 'outline-width', 'outline-color']);
  // Ours is solid; the browser's own focus outline on an option is auto and proves nothing.
  return (
    style['outline-style'] === 'solid' &&
    Number.parseFloat(style['outline-width'] ?? '') > 0 &&
    !transparent(style['outline-color'] ?? '')
  );
};

async function expectOutlineOnlyOn(rows: Locator, active: number): Promise<void> {
  const count = await rows.count();
  expect(count).toBeGreaterThan(1);
  const found = [];
  for (let index = 0; index < count; index += 1) found.push(await outlined(rows.nth(index)));
  expect(found).toStrictEqual(Array.from({ length: count }, (_, index) => index === active));
}

test('field-as-one/AC-12: in high contrast only the active row of a Select has an outline', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openForms(page);
  const select = roleSelect(page);
  await openList(page, select);
  await page.mouse.move(0, 0);
  await page.keyboard.press('ArrowDown');
  await expectOutlineOnlyOn(select.locator('option'), 1);
});

test('field-as-one/AC-12: in high contrast only the active row of a Combobox has an outline', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openForms(page);
  const combo = comboPreference(page);
  await combo.focus();
  await combo.press('ArrowDown');
  const list = await listOf(combo);
  await expect(list.getByRole('option').first()).toHaveAttribute('data-active', 'true');
  await expectOutlineOnlyOn(list.getByRole('option'), 0);
});

test('field-as-one/AC-12: in high contrast only the active row of a DropdownMenu has an outline', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openTab(page, 'acties');
  await region(page, 'DropdownMenu').getByRole('button', { name: 'Open menu', exact: true }).press('Enter');
  const items = page.getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  await expectOutlineOnlyOn(items, 0);
});

for (const mode of ['light', 'dark'] as const) {
  test(`field-as-one/AC-13: an open Select in ${mode} mode passes axe and reports no CSP violation`, async ({
    page,
  }) => {
    const violations = collectCspViolations(page);
    await openForms(page);
    if (mode === 'dark') await page.getByRole('button', { name: coreTexts.darkTheme }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
    const select = outcomeSelect(page);
    await openList(page, select);
    await scanAxe(page);
    expect(violations).toStrictEqual([]);
    // The same collector does see a violation: an inline style.
    await page.evaluate("document.body.setAttribute('style', 'margin: 0')");
    await expect.poll(() => violations.length).toBeGreaterThan(0);
  });
}

test('field-as-one/AC-14: a select with multiple or size 4 keeps appearance none, with size 1 it is base-select', async ({
  page,
}) => {
  await openForms(page);
  const select = looseSelect(page);
  const appearance = async () => (await styleOf(select, ['appearance']))['appearance'];
  await onElement(select, "(el) => el.setAttribute('size', '1')");
  await expect.poll(appearance).toBe('base-select');
  await onElement(select, "(el) => el.setAttribute('size', '4')");
  await expect.poll(appearance).toBe('none');
  await onElement(select, "(el) => { el.removeAttribute('size'); el.setAttribute('multiple', ''); }");
  await expect.poll(appearance).toBe('none');
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 800 } });

  test('field-as-one/AC-15: a tap on a Select and then on an option chooses it', async ({ page }) => {
    await openForms(page);
    const select = outcomeSelect(page);
    await select.tap();
    const option = select.getByRole('option', { name: 'Server error', exact: true });
    await expect(option).toBeVisible();
    await option.tap();
    await expect(select).toHaveValue('server');
  });
});

for (const width of [320, 1280]) {
  test(`field-as-one/AC-20: the cross and the chevron lie next to each other inside the Combobox at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openForms(page);
    const field = comboRoleField(page);
    const chevron = field.getByRole('button', { name: coreTexts.showList, exact: true });
    const cross = field.getByRole('button', { name: 'Clear choice', exact: true });
    await expect(chevron).toBeVisible();
    await expect(cross).toBeVisible();
    const [input, first, second] = await Promise.all([box(comboRole(page)), box(cross), box(chevron)]);
    for (const button of [first, second]) {
      expect(button.width).toBeGreaterThanOrEqual(44);
      expect(button.height).toBeGreaterThanOrEqual(44);
      expect(button.x).toBeGreaterThanOrEqual(input.x - 0.5);
      expect(button.x + button.width).toBeLessThanOrEqual(input.x + input.width + 0.5);
      expect(button.y).toBeGreaterThanOrEqual(input.y - 0.5);
      expect(button.y + button.height).toBeLessThanOrEqual(input.y + input.height + 0.5);
    }
    const between = second.x - (first.x + first.width);
    expect(between).toBeGreaterThanOrEqual(-0.5);
    expect(between).toBeLessThanOrEqual(8);
    const padding = (await styleOf(comboRole(page), ['padding-right']))['padding-right'] ?? '';
    expect(Number.parseFloat(padding)).toBeGreaterThanOrEqual(first.width + second.width - 0.5);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}

test('field-as-one/AC-21: with dir rtl the button of PasswordInput lies at the left edge of the field', async ({
  page,
}) => {
  await openForms(page);
  await page.evaluate("document.documentElement.dir = 'rtl'");
  const inputs = inputsRegion(page);
  const [field, button] = await Promise.all([
    box(inputs.getByLabel('Example password', { exact: true })),
    box(inputs.getByRole('button', { name: coreTexts.visibilityToggle, exact: true }).first()),
  ]);
  expect(button.x).toBeGreaterThanOrEqual(field.x - 0.5);
  expect(button.x - field.x).toBeLessThanOrEqual(8);
  expect(button.x + button.width).toBeLessThanOrEqual(field.x + field.width / 2);
});

const crossOfRole = (page: Page) => comboRoleField(page).getByRole('button', { name: 'Clear choice', exact: true });

async function expectCleared(page: Page): Promise<void> {
  const combo = comboRole(page);
  await expect(combo).toHaveValue('');
  await expect(combo).toBeFocused();
  await expect(combo).toHaveAttribute('aria-expanded', 'false');
  await twoFrames(page);
  await expect(comboRoleField(page).getByRole('listbox')).toHaveCount(0);
}

test('field-as-one/AC-23: a click on the cross empties the Combobox, focuses the input and leaves the list closed', async ({
  page,
}) => {
  await openForms(page);
  const combo = comboRole(page);
  await combo.click();
  await expect(comboRoleField(page).getByRole('listbox')).toBeVisible();
  await expect(combo).toHaveValue('User');
  await crossOfRole(page).click();
  await expectCleared(page);
});

test('field-as-one/AC-24: Tab reaches the cross, then the next field, and Enter on the cross empties the Combobox', async ({
  page,
}) => {
  await openForms(page);
  const combo = comboRole(page);
  await combo.focus();
  await expect(comboRoleField(page).getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(crossOfRole(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(comboPreference(page)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(crossOfRole(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expectCleared(page);
});

test('field-as-one/AC-25: "Show list" opens the list with every option, closes it and opens it again, with the focus in the input', async ({
  page,
}) => {
  await openForms(page);
  const combo = comboRole(page);
  const chevron = comboRoleField(page).getByRole('button', { name: coreTexts.showList, exact: true });
  const options = comboRoleField(page).getByRole('option');
  await expect(combo).not.toBeFocused();
  await expect(combo).toHaveAttribute('aria-expanded', 'false');
  await expect(chevron).toBeVisible();

  await chevron.click();
  await expect(combo).toHaveAttribute('aria-expanded', 'true');
  // User, Administrator, Disabled: the sample options.
  await expect(options).toHaveCount(3);
  await expect(combo).toBeFocused();

  await chevron.click();
  await twoFrames(page);
  await expect(combo).toHaveAttribute('aria-expanded', 'false');
  await expect(options).toHaveCount(0);
  await expect(combo).toBeFocused();

  await chevron.click();
  await expect(combo).toHaveAttribute('aria-expanded', 'true');
  await expect(options).toHaveCount(3);
  await expect(combo).toBeFocused();
});

test('field-as-one/AC-28: the button of a disabled PasswordInput has no fill and no line of its own', async ({
  page,
}) => {
  await openForms(page);
  const button = page
    .locator('label[for="disabled-password"]')
    .locator('..')
    .getByRole('button', { name: coreTexts.visibilityToggle, exact: true });
  await expect(button).toBeDisabled();
  const style = await styleOf(button, [
    'background-color',
    'background-image',
    'box-shadow',
    'border-top-width',
    'border-top-color',
    'opacity',
  ]);
  const field = await styleOf(page.locator('#disabled-password'), ['opacity']);
  expect(Number(field['opacity'])).toBeLessThan(1);
  expect(style['opacity']).toBe(field['opacity']);
  expect(transparent(style['background-color'] ?? ''), style['background-color']).toBe(true);
  expect(style['background-image']).toBe('none');
  const line = Number.parseFloat(style['border-top-width'] ?? '') > 0 && !transparent(style['border-top-color'] ?? '');
  expect(line, `${String(style['border-top-width'])} ${String(style['border-top-color'])}`).toBe(false);
  // The line of a disabled button is an inset ring: every layer has to have no size.
  const layers = (style['box-shadow'] ?? '').match(/(?:-?[\d.]+px ?){4}/g) ?? [];
  expect(layers.filter((sizes) => /[1-9]/.test(sizes))).toStrictEqual([]);
  expect(style['box-shadow'] === 'none' || layers.length > 0, style['box-shadow']).toBe(true);
});

interface HiddenCase {
  readonly name: string;
  readonly input: (page: Page) => Locator;
  readonly parts: (page: Page) => readonly Locator[];
}

// The Field around a label of this text: the label, the control and what stands in it.
const inputField = (page: Page, label: string) =>
  inputsRegion(page)
    .locator('label')
    .filter({ hasText: new RegExp(`^${label}$`) })
    .locator('..');

const HIDDEN: readonly HiddenCase[] = [
  {
    name: 'PasswordInput',
    input: (page) => inputsRegion(page).getByLabel('Example password', { exact: true }),
    parts: (page) => [
      inputField(page, 'Example password').getByRole('button', { name: coreTexts.visibilityToggle, exact: true }),
    ],
  },
  {
    name: 'DateInput',
    input: (page) => inputsRegion(page).getByLabel('Example date', { exact: true }),
    parts: (page) => [
      inputField(page, 'Example date').getByRole('button', { name: coreTexts.openCalendar, exact: true }),
    ],
  },
  {
    name: 'Combobox',
    input: comboRole,
    parts: (page) => [
      crossOfRole(page),
      comboRoleField(page).getByRole('button', { name: coreTexts.showList, exact: true }),
    ],
  },
  {
    name: 'Select',
    input: looseSelect,
    // By the label, not by the select: a hidden select has no role, and a locator through it would find nothing.
    parts: (page) => [
      loose(page)
        .locator('label')
        .filter({ hasText: /^Role: invalid$/ })
        .locator('..')
        .locator('svg'),
    ],
  },
];

for (const { name, input, parts } of HIDDEN) {
  test(`field-as-one/AC-29: a hidden ${name} shows neither its field nor its icon or button`, async ({ page }) => {
    await openForms(page);
    const field = input(page);
    // The locator by label or role stops matching a hidden field, so hold on to the element itself.
    await onElement(field, "(el) => el.setAttribute('data-probe', 'field')");
    const own = page.locator('[data-probe="field"]');
    const found = parts(page);
    for (const part of found) await expect(part).toBeVisible();
    for (const [hide, show] of [
      ["(el) => el.classList.add('hidden')", "(el) => el.classList.remove('hidden')"],
      ['(el) => { el.hidden = true; }', '(el) => { el.hidden = false; }'],
    ] as const) {
      await onElement(own, hide);
      await expect(own).toBeHidden();
      for (const part of found) await expect(part).toBeHidden();
      await onElement(own, show);
      for (const part of found) await expect(part).toBeVisible();
    }
  });
}

async function boxes(fields: readonly Locator[]) {
  return Promise.all(fields.map(box));
}

const rootRem = (page: Page) =>
  page.evaluate<number>('parseFloat(getComputedStyle(document.documentElement).fontSize)');

test('field-as-one/AC-31: in a ListToolbar with a Select filter no field moves or changes width when another choice is made', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTab(page, 'patronen');
  const search = region(page, 'ListToolbar').getByLabel('Search', { exact: true });
  const toolbar = search.locator('xpath=../../..');
  const role = toolbar.getByRole('combobox', { name: 'Role', exact: true });
  const sort = toolbar.getByRole('combobox', { name: 'Sort', exact: true });
  await role.selectOption('user');
  await expect(toolbar.getByRole('button', { name: coreTexts.clearFilters })).toBeVisible();
  const before = await boxes([search, role, sort]);
  const fixed = 14 * (await rootRem(page));
  expect(before[1]?.width).toBeCloseTo(fixed, 0);
  expect(before[2]?.width).toBeCloseTo(fixed, 0);

  await role.selectOption('admin');
  await expect(role).toHaveValue('admin');
  expect(await boxes([search, role, sort])).toStrictEqual(before);
  await sort.selectOption('name-desc');
  await expect(sort).toHaveValue('name-desc');
  expect(await boxes([search, role, sort])).toStrictEqual(before);
});

test('field-as-one/AC-31: in a ListToolbar with a searchable filter no field moves or changes width when another choice is made', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTab(page, 'gegevens');
  const role = page.getByRole('tabpanel').getByRole('combobox', { name: 'Role', exact: true });
  const toolbar = role.locator('xpath=ancestor::div[.//input[@type="search"]][1]');
  const search = toolbar.locator('input[type="search"]');
  const sort = toolbar.getByRole('combobox', { name: 'Sort', exact: true });
  const choose = async (label: string) => {
    await role.click();
    await (await listOf(role)).getByRole('option', { name: label, exact: true }).click();
    await expect(role).toHaveValue(label);
  };
  await choose('User');
  await expect(toolbar.getByRole('button', { name: coreTexts.clearFilters })).toBeVisible();
  const before = await boxes([search, role, sort]);
  const fixed = 14 * (await rootRem(page));
  expect(before[1]?.width).toBeCloseTo(fixed, 0);
  expect(before[2]?.width).toBeCloseTo(fixed, 0);

  await choose('Administrator');
  expect(await boxes([search, role, sort])).toStrictEqual(before);
  await sort.selectOption('desc');
  await expect(sort).toHaveValue('desc');
  expect(await boxes([search, role, sort])).toStrictEqual(before);
});

test('field-as-one/AC-32: a required Select shows no error while its list is used, and does when the focus leaves', async ({
  page,
}) => {
  await openForms(page);
  const select = roleSelect(page);
  const error = select.locator('xpath=../..').getByText('Choose a role.', { exact: true });
  await openList(page, select);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await twoFrames(page);
  await expect(error).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect.poll(() => isOpen(select)).toBe(false);
  await twoFrames(page);
  await expect(error).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(error).toBeVisible();
});

for (const key of ['ArrowDown', 'Enter']) {
  test(`field-as-one/AC-34: ${key} on a closed Select opens the list, keeps the value and sends no form`, async ({
    page,
  }) => {
    await openForms(page);
    const select = roleSelect(page);
    await select.selectOption('user');
    const submits = await countSubmits(page);
    await select.press(key);
    await expect.poll(() => isOpen(select)).toBe(true);
    await expect.poll(() => focusedTag(page)).toBe('OPTION');
    await expect(select).toHaveValue('user');
    await twoFrames(page);
    expect(await submits()).toBe(0);
    await page.keyboard.press('Escape');
    await states(page).getByRole('button', { name: 'Send example', exact: true }).click();
    await expect.poll(submits).toBe(1);
  });
}

for (const key of ['Tab', 'Shift+Tab']) {
  test(`field-as-one/AC-35: ${key} in an open Select closes the list, keeps the value and the focus`, async ({
    page,
  }) => {
    await openForms(page);
    const select = outcomeSelect(page);
    await openList(page, select);
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => focusedText(page)).toBe('Server error');
    await page.keyboard.press(key);
    await expect.poll(() => isOpen(select)).toBe(false);
    await expect(select).toHaveValue('success');
    await expect(select).toBeFocused();
  });
}
