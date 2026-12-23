import pg from 'pg';
import { z } from 'zod';
import { expect, test, type Page, type Request } from '@playwright/test';
import { format } from '../src/core/web/lib/format.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';
import { armFileChooser } from './support/file-chooser.ts';

// File storage, part B (spec bestandsopslag, AC-7, AC-17, AC-22 and the UI messages of AC-8 and AC-9): /bestanden on
// the real stack, CSP on and the local adapter behind /api/dev/files/<token>; axe at 375 and 1280 px. A user per test.
const PDF = 'application/pdf';
const MAX_BYTES = 10_485_760;
const migratorUrl = process.env['MIGRATOR_DATABASE_URL'] ?? '';
const migrator = new pg.Pool({ connectionString: migratorUrl, max: 1 });

test.afterAll(async () => {
  await migrator.end();
});
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const pdf = (name: string, size: number) => ({ name, mimeType: PDF, buffer: Buffer.alloc(size, 7) });

// To /bestanden via the menu (at desktop width the main menu is in view).
async function openFiles(page: Page): Promise<void> {
  await signIn(page, await createAccount('user'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('navigation', { name: 'Hoofdmenu' }).getByRole('link', { name: 'Bestanden' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bestanden' })).toBeVisible();
}

// The upload button in the page header: first in the DOM; an empty list shows a second one with the same label.
const uploadButton = (page: Page) => page.getByRole('button', { name: 'Bestand uploaden', exact: true }).first();
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Bestand uploaden' });

// Uploads via the screen with the mouse: dialog, choose a file, confirm; waits for the new row, the toast and the dialog
// to close. Safe to call several times in one test (lesson #1572): toasts stack, so the toast is not unique after the
// first upload, but the row of this file is. The toast is checked with `.first()` for that reason.
async function uploadViaUi(page: Page, file: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  await uploadButton(page).click();
  await dialog(page).getByLabel('Bestand').setInputFiles(file);
  await dialog(page).getByRole('button', { name: 'Uploaden', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: file.name })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Bestand geüpload.' }).first()).toBeVisible();
  await expect(dialog(page)).toBeHidden();
}

// Tab from the file field to the submit button of the dialog and press Enter.
async function submitWithKeyboard(page: Page): Promise<void> {
  const submit = dialog(page).getByRole('button', { name: 'Uploaden', exact: true });
  for (let stap = 0; stap < 5; stap += 1) {
    if ((await submit.and(page.locator(':focus')).count()) === 1) break;
    await page.keyboard.press('Tab');
  }
  await expect(submit).toBeFocused();
  await page.keyboard.press('Enter');
}

const listAnswer = z.object({ items: z.array(z.object({ id: z.string(), filename: z.string() })) });
const apiFiles = (page: Page) => page.request.get('/api/files');

test('files/AC-7: een user uploadt een PDF en ziet hem met naam, grootte en uploaddatum in de lijst, met de toast "Bestand geüpload."', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openFiles(page);
  await expect(page.getByText('Je hebt nog geen bestanden.')).toBeVisible();

  await uploadViaUi(page, pdf('Jaarverslag.pdf', 1_572_864));

  const row = page.getByRole('row').filter({ hasText: 'Jaarverslag.pdf' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('1,5 MB');
  await expect(row).toContainText(format.date(new Date().toISOString()));
  await expect(page.getByRole('columnheader').allTextContents()).resolves.toEqual(
    expect.arrayContaining(['Naam', 'Grootte', 'Geüpload op']),
  );
  await expect(page.getByText('Je hebt nog geen bestanden.')).toHaveCount(0);

  // After a reload it is still there: the file is really completed (complete), not only shown locally.
  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: 'Jaarverslag.pdf' })).toBeVisible();
  expect(csp).toStrictEqual([]);
});

test('files/AC-7: "Downloaden" geeft het bestand als download onder zijn oorspronkelijke naam en laat de pagina staan', async ({
  page,
}) => {
  await openFiles(page);
  await uploadViaUi(page, pdf('Offerte één.pdf', 2048));

  const row = page.getByRole('row').filter({ hasText: 'Offerte één.pdf' });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    row.getByRole('button', { name: 'Downloaden' }).click(),
  ]);

  expect(download.suggestedFilename()).toBe('Offerte één.pdf');
  await expect(page.getByRole('heading', { level: 1, name: 'Bestanden' })).toBeVisible();
});

test('files/AC-22: /bestanden heeft op 375 en 1280 px geen axe-overtredingen, ook met de dialoog open en met een bestand in de lijst', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openFiles(page);
  await axeAtBothWidths(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await uploadButton(page).click();
  await expect(dialog(page)).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 900 });
  await uploadViaUi(page, pdf('rapport.pdf', 4096));
  await axeAtBothWidths(page);
  expect(csp).toStrictEqual([]);
});

test('files/AC-22: de hulptekst in de dialoog is "Toegestaan: PDF. Maximaal 10 MB." en het bestandsveld heeft het label "Bestand"', async ({
  page,
}) => {
  await openFiles(page);
  await uploadButton(page).click();

  await expect(dialog(page).getByText('Toegestaan: PDF. Maximaal 10 MB.')).toBeVisible();
  await expect(dialog(page).getByLabel('Bestand')).toHaveAttribute('type', 'file');
  await expect(dialog(page).getByRole('button', { name: 'Annuleren' })).toBeVisible();
});

test('files/AC-22: uploaden werkt met alleen het toetsenbord (Enter, bestandskiezer, Tab, Enter) en de focus keert terug naar de uploadknop', async ({
  page,
}) => {
  await openFiles(page);
  await uploadButton(page).focus();
  await page.keyboard.press('Enter');

  const field = dialog(page).getByLabel('Bestand');
  await expect(field).toBeFocused();
  // Enter on the file field opens the browser's file chooser; a keyboard user picks the file there.
  const fileChooser = await armFileChooser(page);
  await page.keyboard.press('Enter');
  const chooser = await fileChooser.opened;
  await chooser.setFiles(pdf('toetsenbord.pdf', 3072));

  await submitWithKeyboard(page);

  await expect(page.getByRole('status').filter({ hasText: 'Bestand geüpload.' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'toetsenbord.pdf' })).toBeVisible();
  await expect(uploadButton(page)).toBeFocused();
});

// Opens the dialog with the upload button in the empty state: the last one in the DOM (the header button is first).
async function openFromEmptyState(page: Page): Promise<void> {
  const buttons = page.getByRole('button', { name: 'Bestand uploaden', exact: true });
  await expect(page.getByText('Je hebt nog geen bestanden.')).toBeVisible();
  await expect(buttons).toHaveCount(2);
  await buttons.last().focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
}

test('files/AC-22: cancelling the dialog opened from the empty state moves the focus to the header upload button', async ({
  page,
}) => {
  await openFiles(page);
  await openFromEmptyState(page);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(uploadButton(page)).toBeFocused();

  await openFromEmptyState(page);
  await dialog(page).getByRole('button', { name: 'Annuleren' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(uploadButton(page)).toBeFocused();
});

test('files/AC-22: a keyboard upload from the empty state ends with the focus on the header upload button', async ({
  page,
}) => {
  await openFiles(page);
  await openFromEmptyState(page);
  await expect(dialog(page).getByLabel('Bestand')).toBeFocused();
  const fileChooser = await armFileChooser(page);
  await page.keyboard.press('Enter');
  const chooser = await fileChooser.opened;
  await chooser.setFiles(pdf('first.pdf', 3072));
  await submitWithKeyboard(page);

  await expect(page.getByRole('row').filter({ hasText: 'first.pdf' })).toBeVisible();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Bestand uploaden', exact: true })).toHaveCount(1);
  await expect(uploadButton(page)).toBeFocused();
});

test('files/AC-8: een type buiten de toegestane geeft in de dialoog "Dit bestandstype is niet toegestaan." en er gaat geen request naar /api/files', async ({
  page,
}) => {
  await openFiles(page);
  const posts: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/files')) posts.push(request);
  });
  await uploadButton(page).click();

  await dialog(page)
    .getByLabel('Bestand')
    .setInputFiles({ name: 'notities.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await dialog(page).getByRole('button', { name: 'Uploaden', exact: true }).click();

  await expect(dialog(page).getByText('Dit bestandstype is niet toegestaan.')).toBeVisible();
  await expect(dialog(page)).toBeVisible();
  expect(posts).toStrictEqual([]);
  await scanAxe(page);
});

test('files/AC-8: een bestand zonder herkenbaar type (leeg type) geeft dezelfde melding vóór de request', async ({
  page,
}) => {
  await openFiles(page);
  const posts: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/files')) posts.push(request);
  });
  await uploadButton(page).click();

  await dialog(page)
    .getByLabel('Bestand')
    .setInputFiles({ name: 'zonder-extensie', mimeType: '', buffer: Buffer.from('x') });
  await dialog(page).getByRole('button', { name: 'Uploaden', exact: true }).click();

  await expect(dialog(page).getByText('Dit bestandstype is niet toegestaan.')).toBeVisible();
  expect(posts).toStrictEqual([]);
});

test('files/AC-9: een bestand boven 10 MB geeft "Dit bestand is te groot." al vóór de request', async ({ page }) => {
  await openFiles(page);
  const posts: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/files')) posts.push(request);
  });
  await uploadButton(page).click();

  await dialog(page)
    .getByLabel('Bestand')
    .setInputFiles(pdf('groot.pdf', MAX_BYTES + 1));
  await dialog(page).getByRole('button', { name: 'Uploaden', exact: true }).click();

  await expect(dialog(page).getByText('Dit bestand is te groot.')).toBeVisible();
  await expect(dialog(page)).toBeVisible();
  expect(posts).toStrictEqual([]);
  await scanAxe(page);
});

test('files/AC-9: precies 10 MB mag wel', async ({ page }) => {
  await openFiles(page);

  await uploadViaUi(page, pdf('precies.pdf', MAX_BYTES));

  await expect(page.getByRole('row').filter({ hasText: 'precies.pdf' })).toContainText('10 MB');
});

test('files/AC-17: verwijderen na bevestiging: weg uit de lijst, toast "Bestand verwijderd.", sleutel in app.file_deletions en download geeft NOT_FOUND', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openFiles(page);
  await uploadViaUi(page, pdf('weg.pdf', 1024));
  const listed = listAnswer.parse(await (await apiFiles(page)).json());
  const id = listed.items.find((item) => item.filename === 'weg.pdf')?.id ?? '';
  expect(id).not.toBe('');

  const row = page.getByRole('row').filter({ hasText: 'weg.pdf' });
  await row.getByRole('button', { name: 'Verwijderen' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Bestand verwijderen?' });
  await expect(confirm).toContainText('"weg.pdf" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt.');
  await scanAxe(page);
  await confirm.getByRole('button', { name: 'Verwijderen' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Bestand verwijderd.' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'weg.pdf' })).toHaveCount(0);
  await expect(page.getByText('Je hebt nog geen bestanden.')).toBeVisible();
  const queued = await migrator.query('select count(*)::int as n from app.file_deletions where storage_key = $1', [
    `files/${id}`,
  ]);
  expect(queued.rows).toStrictEqual([{ n: 1 }]);
  const download = await page.request.get(`/api/files/${id}/download`);
  expect([download.status(), await download.json()]).toMatchObject([404, { code: 'NOT_FOUND' }]);
  expect(csp).toStrictEqual([]);
});

test('files/AC-17: annuleren in de bevestiging laat het bestand staan', async ({ page }) => {
  await openFiles(page);
  await uploadViaUi(page, pdf('blijft.pdf', 1024));

  await page.getByRole('row').filter({ hasText: 'blijft.pdf' }).getByRole('button', { name: 'Verwijderen' }).click();
  await page
    .getByRole('alertdialog', { name: 'Bestand verwijderen?' })
    .getByRole('button', { name: 'Annuleren' })
    .click();

  await expect(page.getByRole('alertdialog', { name: 'Bestand verwijderen?' })).toBeHidden();
  await expect(page.getByRole('row').filter({ hasText: 'blijft.pdf' })).toBeVisible();
});
