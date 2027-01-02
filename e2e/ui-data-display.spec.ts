import { expect, test, type Locator, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { signIn } from './support/own-account.ts';
import { coreTexts } from './support/language.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';

async function openCatalogue(page: Page) {
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto('/design-system?vak=gegevens');
  await page.getByRole('region', { name: 'DataTable', exact: true }).waitFor();
}

// How far an element scrolls sideways; e2e has no DOM types.
const scrollsBy = (locator: Locator) =>
  locator.evaluate(
    (element) => Number(Reflect.get(element, 'scrollWidth')) - Number(Reflect.get(element, 'clientWidth')),
  );

// The example has two selects named "Sort": the toolbar's and the one of the cards, which alone sorts per column.
const cardSorting = (page: Page, section: Locator) =>
  section
    .getByRole('combobox', { name: coreTexts.sort, exact: true })
    .filter({ has: page.locator('option', { hasText: coreTexts.sortDescending('Name') }) });

test.describe('Cards on the phone', () => {
  test.use({ viewport: { width: 375, height: 900 } });
  test.beforeEach(async ({ context }) => {
    await context.setExtraHTTPHeaders(clientIpHeaders());
  });

  async function openCards(page: Page) {
    await openCatalogue(page);
    const section = page.getByRole('region', { name: 'DataTable', exact: true });
    const table = section.getByRole('region', { name: 'Example data', exact: true });
    const cards = table.getByRole('row');
    await expect(cards).toHaveCount(2);
    return { section, table, cards };
  }

  test('ui-data-display/AC-11: each record is a card with its name on top, and nothing scrolls sideways', async ({
    page,
  }) => {
    const { table, cards } = await openCards(page);
    const card = cards.first();
    const name = card.getByRole('cell', { name: 'Anna Vaughan', exact: true });
    const role = card.getByRole('cell', { name: 'Role: User', exact: true });
    const view = card.getByRole('button', { name: 'View', exact: true });
    const [top, below, action] = await Promise.all([name.boundingBox(), role.boundingBox(), view.boundingBox()]);
    if (top === null || below === null || action === null) throw new Error('not drawn');
    expect(below.y).toBeGreaterThanOrEqual(top.y + top.height);
    expect(action.x).toBeGreaterThanOrEqual(top.x + top.width);
    expect(action.y).toBeLessThan(below.y);
    await expect(table.locator('thead')).toBeHidden();
    expect(await scrollsBy(table)).toBeLessThanOrEqual(0);
  });

  test('ui-data-display/AC-24: the select sorts the cards and keeps the focus; Tab reaches no heading', async ({
    page,
  }) => {
    const { section, table, cards } = await openCards(page);
    const sorting = cardSorting(page, section);
    await expect(cards.first()).toContainText('Anna Vaughan');
    await sorting.focus();
    await sorting.selectOption({ label: coreTexts.sortDescending('Name') });
    await expect(cards.first()).toContainText('Clara');
    await expect(cards.nth(1)).toContainText('Bert Johnson');
    await expect(sorting).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(section.getByRole('button', { name: coreTexts.select, exact: true }).first()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(table).toBeFocused();
    // The next stop is in the first card, not a heading.
    await page.keyboard.press('Tab');
    await expect(cards.first().getByRole('button', { name: 'View', exact: true })).toBeFocused();
  });

  test('ui-data-display/AC-28: "Select" shows the tick boxes and "Cancel" takes them away', async ({ page }) => {
    const { section, table, cards } = await openCards(page);
    const all = table.getByRole('checkbox', { name: 'Select all visible rows', exact: true });
    await expect(table.getByRole('checkbox')).toHaveCount(0);
    await section.getByRole('button', { name: coreTexts.select, exact: true }).first().click();
    await expect(all).toBeVisible();
    for (const card of await cards.all()) await expect(card.getByRole('checkbox')).toBeVisible();
    const cancel = section.getByRole('button', { name: coreTexts.cancel, exact: true });
    await expect(cancel).toBeFocused();
    await cancel.click();
    await expect(table.getByRole('checkbox')).toHaveCount(0);
  });
});

for (const width of [375, 1280]) {
  test.describe(`Data display at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 }, hasTouch: true });
    test.beforeEach(async ({ context }) => {
      await context.setExtraHTTPHeaders(clientIpHeaders());
    });

    // ui-data-display/AC-2, ui-data-display/AC-3, ui-data-display/AC-6, ui-data-display/AC-10
    test('AC-2/3/6: sorting, selection, load more and searchable filter chips', async ({ page }) => {
      // On a phone the rows are cards: ticking behind "Select", sorting through a select, no headings.
      const phone = width === 375;
      await openCatalogue(page);
      const section = page.getByRole('region', { name: 'DataTable', exact: true });
      const table = section.getByRole('region', { name: 'Example data', exact: true });
      const result = section.getByRole('status', { name: 'Table result' });
      const sorting = cardSorting(page, section);
      if (phone) await section.getByRole('button', { name: coreTexts.select, exact: true }).first().click();
      await table.getByRole('checkbox', { name: 'Select Anna Vaughan', exact: true }).check();
      await expect(result).toContainText('1 selected');
      await section.getByRole('button', { name: 'Load more', exact: true }).click();
      await expect(result).toContainText('3 results');
      if (phone) {
        await sorting.selectOption({ label: coreTexts.sortDescending('Name') });
        // With the boxes shown the first row is the line with "select all".
        await expect(table.locator('tbody > tr').first()).toContainText('Clara');
      } else {
        await table.getByRole('button', { name: /Name/ }).click();
        await expect(table.getByRole('columnheader').filter({ hasText: 'Name' })).toHaveAttribute(
          'aria-sort',
          'descending',
        );
      }
      const role = section.getByRole('combobox', { name: 'Role', exact: true });
      await role.fill('admin');
      await section.getByRole('option', { name: 'Administrator', exact: true }).tap();
      await expect(result).toHaveText('1 results; 0 selected');
      await expect(table.getByRole('cell', { name: 'Bert Johnson', exact: true })).toBeVisible();
      await section.getByRole('button', { name: coreTexts.removeFilter('Role: Administrator'), exact: true }).click();
      await expect(role).toBeFocused();
      await role.press('Escape');
      const search = section.getByRole('searchbox', { name: 'Search', exact: true });
      await search.fill('unknown');
      await expect(table.getByRole('cell', { name: coreTexts.noResults, exact: true })).toBeVisible();
      await section.getByRole('button', { name: coreTexts.clearFilters, exact: true }).click();
      await expect(search).toBeFocused();
      await expect(result).toHaveText('2 results; 0 selected');
      await section.getByRole('checkbox', { name: 'Table busy', exact: true }).check();
      if (phone) await expect(sorting).toHaveAttribute('aria-disabled', 'true');
      else await expect(table.getByRole('button', { name: /Name/ })).toBeDisabled();
      await section.getByRole('checkbox', { name: 'Table busy', exact: true }).uncheck();
      await table.getByRole('button', { name: 'View', exact: true }).first().click();
      await expect(section.getByRole('status', { name: 'Row action' })).toHaveText('Anna Vaughan');
    });

    // ui-data-display/AC-4, ui-data-display/AC-5, ui-data-display/AC-9, ui-data-display/AC-10
    test('AC-4/5/9/10: tabs, preview, focus, axe and CSP', async ({ page }) => {
      const csp = collectCspViolations(page);
      await openCatalogue(page);
      const tabs = page.getByRole('tablist', { name: 'Example tabs', exact: true });
      const overview = tabs.getByRole('tab', { name: 'Overview', exact: true });
      await overview.focus();
      await overview.press('ArrowRight');
      const details = tabs.getByRole('tab', { name: 'Details', exact: true });
      await expect(details).toBeFocused();
      await expect(details).toHaveAttribute('aria-selected', 'false');
      await details.press('Enter');
      const input = page
        .getByRole('tabpanel', { name: 'Details', exact: true })
        .getByRole('textbox', { name: 'Kept input' });
      await input.fill('Kept');
      await overview.click();
      await expect(input).toBeHidden();
      await details.click();
      await expect(input).toHaveValue('Kept');
      const gallery = page.getByRole('region', { name: 'Gallery', exact: true });
      const opener = gallery.getByRole('button', { name: 'View image: Landscape', exact: true });
      await opener.click();
      const dialog = page.getByRole('dialog', { name: 'Landscape', exact: true });
      await expect(dialog.getByRole('img')).toBeVisible();
      await scanAxe(page);
      await dialog.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
      await expect(gallery.getByRole('status')).toHaveText('Image not available.');
      await scanAxe(page);
      await page.getByRole('button', { name: coreTexts.darkTheme, exact: true }).click();
      await scanAxe(page);
      expect(
        await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth'),
      ).toBeLessThanOrEqual(0);
      expect(csp).toStrictEqual([]);
    });

    // ui-data-display/AC-10
    test('reduced motion: table region scrolls internally, is reachable with the keyboard and the page does not overflow', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await openCatalogue(page);
      // The longest transition on the page in ms; the menu sheet of the shell always has one (duration-normal).
      const longestTransition = () =>
        page.evaluate<number>(
          "Math.max(0, ...[...document.querySelectorAll('*')].flatMap((element) => getComputedStyle(element)" +
            ".transitionDuration.split(',').map((duration) => parseFloat(duration) * 1000)))",
        );
      expect(await longestTransition()).toBeGreaterThan(1);
      // With reduced motion the kit shortens every transition to below 1 ms (src/core/web/styles/index.css).
      await page.emulateMedia({ reducedMotion: 'reduce' });
      expect(await longestTransition()).toBeLessThan(1);
      const section = page.getByRole('region', { name: 'DataTable', exact: true });
      // On a phone the cards do not scroll; the compared columns (cards={false}) do.
      const name = width === 375 ? 'Compared data' : 'Example data';
      const table = section.getByRole('region', { name, exact: true });
      await expect(table).toHaveAttribute('tabindex', '0');
      await table.focus();
      await expect(table).toBeFocused();
      await expect(table).toHaveCSS('overflow-x', 'auto');
      if (width === 375) expect(await scrollsBy(table)).toBeGreaterThan(0);
      expect(
        await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth'),
      ).toBeLessThanOrEqual(0);
    });
  });
}
