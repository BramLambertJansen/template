import pg from 'pg';
import { z } from 'zod';
import { expect, test, type Page, type Request } from '@playwright/test';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy, fileTypeLabels } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';
import { armFileChooser } from './support/file-chooser.ts';
import { coreTexts, format } from './support/language.ts';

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
  await page.getByRole('navigation', { name: coreTexts.mainMenu }).getByRole('link', { name: copy.nav.files }).click();
  await expect(page.getByRole('heading', { level: 1, name: copy.files.title })).toBeVisible();
}

const uploadButton = (page: Page) => page.getByRole('button', { name: copy.files.upload, exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: copy.files.uploadDialog.title });
const fileField = (page: Page) => dialog(page).getByLabel(copy.files.uploadDialog.field);
const submitButton = (page: Page) =>
  dialog(page).getByRole('button', { name: copy.files.uploadDialog.submit, exact: true });
const deleteConfirm = (page: Page) => page.getByRole('alertdialog', { name: copy.files.deleteDialog.title });

// Uploads via the screen with the mouse: dialog, choose a file, confirm; waits for the new row, the toast and the dialog
// to close. Safe to call several times in one test (lesson #1572): toasts stack, so the toast is not unique after the
// first upload, but the row of this file is. The toast is checked with `.first()` for that reason.
async function uploadViaUi(page: Page, file: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  await uploadButton(page).click();
  await fileField(page).setInputFiles(file);
  await submitButton(page).click();
  await expect(page.getByRole('row').filter({ hasText: file.name })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: copy.files.uploaded }).first()).toBeVisible();
  await expect(dialog(page)).toBeHidden();
}

const listAnswer = z.object({ items: z.array(z.object({ id: z.string(), filename: z.string() })) });
const apiFiles = (page: Page) => page.request.get('/api/files');

test('files/AC-7: een user uploadt een PDF en ziet hem met naam, grootte en uploaddatum in de lijst, met de toast "Bestand geüpload."', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openFiles(page);
  await expect(page.getByText(copy.files.empty)).toBeVisible();

  await uploadViaUi(page, pdf('Jaarverslag.pdf', 1_572_864));

  const row = page.getByRole('row').filter({ hasText: 'Jaarverslag.pdf' });
  await expect(row).toBeVisible();
  await expect(row).toContainText(format.bytes(1_572_864));
  await expect(row).toContainText(format.date(new Date().toISOString()));
  await expect(page.getByRole('columnheader').allTextContents()).resolves.toEqual(
    expect.arrayContaining([copy.files.name, copy.files.size, copy.files.uploadedAt]),
  );
  await expect(page.getByText(copy.files.empty)).toHaveCount(0);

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
    row.getByRole('button', { name: copy.files.download }).click(),
  ]);

  expect(download.suggestedFilename()).toBe('Offerte één.pdf');
  await expect(page.getByRole('heading', { level: 1, name: copy.files.title })).toBeVisible();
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

  const help = copy.files.uploadDialog.help(fileTypeLabels[PDF], format.bytes(MAX_BYTES));
  await expect(dialog(page).getByText(help)).toBeVisible();
  await expect(fileField(page)).toHaveAttribute('type', 'file');
  await expect(dialog(page).getByRole('button', { name: copy.files.uploadDialog.cancel })).toBeVisible();
});

test('files/AC-22: uploaden werkt met alleen het toetsenbord (Enter, bestandskiezer, Tab, Enter) en de focus keert terug naar de uploadknop', async ({
  page,
}) => {
  await openFiles(page);
  await uploadButton(page).focus();
  await page.keyboard.press('Enter');

  const field = fileField(page);
  await expect(field).toBeFocused();
  // Enter on the file field opens the browser's file chooser; a keyboard user picks the file there.
  const fileChooser = await armFileChooser(page);
  await page.keyboard.press('Enter');
  const chooser = await fileChooser.opened;
  await chooser.setFiles(pdf('toetsenbord.pdf', 3072));

  const submit = submitButton(page);
  for (let stap = 0; stap < 5; stap += 1) {
    if ((await submit.and(page.locator(':focus')).count()) === 1) break;
    await page.keyboard.press('Tab');
  }
  await expect(submit).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('status').filter({ hasText: copy.files.uploaded })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'toetsenbord.pdf' })).toBeVisible();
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

  await fileField(page).setInputFiles({ name: 'notities.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await submitButton(page).click();

  await expect(dialog(page).getByText(errorTexts.FILE_TYPE_NOT_ALLOWED)).toBeVisible();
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

  await fileField(page).setInputFiles({ name: 'zonder-extensie', mimeType: '', buffer: Buffer.from('x') });
  await submitButton(page).click();

  await expect(dialog(page).getByText(errorTexts.FILE_TYPE_NOT_ALLOWED)).toBeVisible();
  expect(posts).toStrictEqual([]);
});

test('files/AC-9: een bestand boven 10 MB geeft "Dit bestand is te groot." al vóór de request', async ({ page }) => {
  await openFiles(page);
  const posts: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/files')) posts.push(request);
  });
  await uploadButton(page).click();

  await fileField(page).setInputFiles(pdf('groot.pdf', MAX_BYTES + 1));
  await submitButton(page).click();

  await expect(dialog(page).getByText(errorTexts.FILE_TOO_LARGE)).toBeVisible();
  await expect(dialog(page)).toBeVisible();
  expect(posts).toStrictEqual([]);
  await scanAxe(page);
});

test('files/AC-9: precies 10 MB mag wel', async ({ page }) => {
  await openFiles(page);

  await uploadViaUi(page, pdf('precies.pdf', MAX_BYTES));

  await expect(page.getByRole('row').filter({ hasText: 'precies.pdf' })).toContainText(format.bytes(MAX_BYTES));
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
  await row.getByRole('button', { name: copy.files.delete }).click();
  const confirm = deleteConfirm(page);
  await expect(confirm).toContainText(copy.files.deleteDialog.description('weg.pdf'));
  await scanAxe(page);
  await confirm.getByRole('button', { name: copy.files.delete }).click();

  await expect(page.getByRole('status').filter({ hasText: copy.files.deleted })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'weg.pdf' })).toHaveCount(0);
  await expect(page.getByText(copy.files.empty)).toBeVisible();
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

  await page
    .getByRole('row')
    .filter({ hasText: 'blijft.pdf' })
    .getByRole('button', { name: copy.files.delete })
    .click();
  await deleteConfirm(page).getByRole('button', { name: coreTexts.cancel }).click();

  await expect(deleteConfirm(page)).toBeHidden();
  await expect(page.getByRole('row').filter({ hasText: 'blijft.pdf' })).toBeVisible();
});
