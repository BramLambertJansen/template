import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { scanAxe } from './support/axe.ts';
import { signIn } from './support/eigen-account.ts';
import { coreTexts } from './support/language.ts';

// Spec csv-export: the button in the DataTable example on the real stack.
const BOM = '﻿';
const HEADER = 'Name;Role';
const ANNA = 'Anna de Vries;User';
const BERT = 'Bert Jansen;Administrator';
const CLARA = 'Clara with a long example name for responsive data tables;User';

async function openExample(page: Page): Promise<Locator> {
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto('/design-system?vak=gegevens');
  const section = page.locator('#example-data-table');
  await expect(section.getByRole('button', { name: coreTexts.exportCsv })).toBeVisible();
  return section;
}

async function exportCsv(page: Page, start: () => Promise<void>): Promise<{ name: string; bytes: Buffer }> {
  const [download] = await Promise.all([page.waitForEvent('download'), start()]);
  const path = await download.path();
  return { name: download.suggestedFilename(), bytes: await readFile(path) };
}

function lines(bytes: Buffer): string[] {
  const text = bytes.toString('utf8');
  expect(text.startsWith(BOM)).toBe(true);
  return text.slice(BOM.length).split('\r\n');
}

async function expectNoOverflow(page: Page): Promise<void> {
  expect(
    await page.evaluate<number>('(() => document.documentElement.scrollWidth - window.innerWidth)()'),
  ).toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('csv-export/AC-8: the export contains exactly the shown rows, also after "Load more"', async ({ page }) => {
  const section = await openExample(page);
  const button = section.getByRole('button', { name: coreTexts.exportCsv });
  const first = await exportCsv(page, () => button.click());
  expect(lines(first.bytes)).toStrictEqual([HEADER, ANNA, BERT]);
  await expect(section.getByRole('status').filter({ hasText: coreTexts.exportCsvDone })).toBeVisible();
  await section.getByRole('button', { name: 'Load more' }).click();
  const second = await exportCsv(page, () => button.click());
  expect(lines(second.bytes)).toStrictEqual([HEADER, ANNA, BERT, CLARA]);
});

test('csv-export/AC-10: Enter and Space on the focused button start the export; the focus stays on the button', async ({
  page,
}) => {
  const section = await openExample(page);
  const button = section.getByRole('button', { name: coreTexts.exportCsv });
  await button.focus();
  const viaEnter = await exportCsv(page, () => page.keyboard.press('Enter'));
  expect(viaEnter.name).toBe('example-data.csv');
  await expect(button).toBeFocused();
  const viaSpace = await exportCsv(page, () => page.keyboard.press('Space'));
  expect(viaSpace.name).toBe('example-data.csv');
  await expect(button).toBeFocused();
});

for (const width of [375, 1280]) {
  test(`csv-export/AC-12: download example-data.csv with BOM and header row, axe and no overflow at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const section = await openExample(page);
    const result = await exportCsv(page, () => section.getByRole('button', { name: coreTexts.exportCsv }).click());
    expect(result.name).toBe('example-data.csv');
    expect([...result.bytes.subarray(0, 3)]).toStrictEqual([0xef, 0xbb, 0xbf]);
    expect(lines(result.bytes)[0]).toBe(HEADER);
    await section.scrollIntoViewIfNeeded();
    await scanAxe(page);
    await expectNoOverflow(page);
    await page.getByRole('button', { name: coreTexts.darkTheme }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await scanAxe(page);
    await expectNoOverflow(page);
  });
}
