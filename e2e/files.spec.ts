import pg from 'pg';
import { z } from 'zod';
import { expect, test, type Locator, type Page, type Request } from '@playwright/test';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy, fileTypeLabels } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/own-account.ts';
import { armFileChooser } from './support/file-chooser.ts';
import { coreTexts, format, mainMenu } from './support/language.ts';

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
  await mainMenu(page).getByRole('link', { name: copy.nav.files }).click();
  await expect(page.getByRole('heading', { level: 1, name: copy.files.title })).toBeVisible();
}

const uploadButton = (page: Page) => page.getByRole('button', { name: copy.files.upload, exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: copy.files.uploadDialog.title });
const fileField = (page: Page) => dialog(page).getByLabel(copy.files.uploadDialog.field);
const submitButton = (page: Page) =>
  dialog(page).getByRole('button', { name: copy.files.uploadDialog.submit, exact: true });
const deleteConfirm = (page: Page) => page.getByRole('alertdialog', { name: copy.files.deleteDialog.title });
const dots = (within: Locator, filename: string) =>
  within.getByRole('button', { name: copy.files.rowActions(filename), exact: true });

// Delete stands behind the three dots of the row (spec tabs-and-row-actions).
async function chooseDelete(page: Page, within: Locator, filename: string): Promise<void> {
  await dots(within, filename).click();
  await page.getByRole('menuitem', { name: copy.files.delete, exact: true }).click();
}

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

test('files/AC-7: a user uploads a PDF and sees it with name, size and upload date in the list, with the toast "File uploaded."', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openFiles(page);
  await expect(page.getByText(copy.files.empty)).toBeVisible();

  await uploadViaUi(page, pdf('Annual report.pdf', 1_572_864));

  const row = page.getByRole('row').filter({ hasText: 'Annual report.pdf' });
  await expect(row).toBeVisible();
  await expect(row).toContainText(format.bytes(1_572_864));
  await expect(row).toContainText(format.date(new Date().toISOString()));
  await expect(page.getByRole('columnheader').allTextContents()).resolves.toEqual(
    expect.arrayContaining([copy.files.name, copy.files.size, copy.files.uploadedAt]),
  );
  await expect(page.getByText(copy.files.empty)).toHaveCount(0);

  // After a reload it is still there: the file is really completed (complete), not only shown locally.
  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: 'Annual report.pdf' })).toBeVisible();
  expect(csp).toStrictEqual([]);
});

test('files/AC-7: "Download" gives the file as a download under its original name and leaves the page in place', async ({
  page,
}) => {
  await openFiles(page);
  await uploadViaUi(page, pdf('Quote café.pdf', 2048));

  const row = page.getByRole('row').filter({ hasText: 'Quote café.pdf' });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    row.getByRole('button', { name: copy.files.download }).click(),
  ]);

  expect(download.suggestedFilename()).toBe('Quote café.pdf');
  await expect(page.getByRole('heading', { level: 1, name: copy.files.title })).toBeVisible();
});

test('files/AC-22: /bestanden has no axe violations at 375 and 1280 px, also with the dialog open and with a file in the list', async ({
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
  await uploadViaUi(page, pdf('report.pdf', 4096));
  await axeAtBothWidths(page);
  expect(csp).toStrictEqual([]);
});

test('files/AC-22: the help text in the dialog is "Allowed: PDF. At most 10 MB." and the file field has the label "File"', async ({
  page,
}) => {
  await openFiles(page);
  await uploadButton(page).click();

  const help = copy.files.uploadDialog.help(fileTypeLabels[PDF], format.bytes(MAX_BYTES));
  await expect(dialog(page).getByText(help)).toBeVisible();
  await expect(fileField(page)).toHaveAttribute('type', 'file');
  await expect(dialog(page).getByRole('button', { name: copy.files.uploadDialog.cancel })).toBeVisible();
});

test('files/AC-22: uploading works with only the keyboard (Enter, file chooser, Tab, Enter) and the focus returns to the upload button', async ({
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
  await chooser.setFiles(pdf('keyboard.pdf', 3072));

  const submit = submitButton(page);
  for (let step = 0; step < 5; step += 1) {
    if ((await submit.and(page.locator(':focus')).count()) === 1) break;
    await page.keyboard.press('Tab');
  }
  await expect(submit).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('status').filter({ hasText: copy.files.uploaded })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'keyboard.pdf' })).toBeVisible();
  await expect(uploadButton(page)).toBeFocused();
});

test('files/AC-8: a type outside the allowed ones gives "This file type is not allowed." in the dialog and no request goes to /api/files', async ({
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

test('files/AC-8: a file without a recognizable type (empty type) gives the same message before the request', async ({
  page,
}) => {
  await openFiles(page);
  const posts: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/files')) posts.push(request);
  });
  await uploadButton(page).click();

  await fileField(page).setInputFiles({ name: 'without-extension', mimeType: '', buffer: Buffer.from('x') });
  await submitButton(page).click();

  await expect(dialog(page).getByText(errorTexts.FILE_TYPE_NOT_ALLOWED)).toBeVisible();
  expect(posts).toStrictEqual([]);
});

test('files/AC-9: a file above 10 MB gives "This file is too large." already before the request', async ({ page }) => {
  await openFiles(page);
  const posts: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/files')) posts.push(request);
  });
  await uploadButton(page).click();

  await fileField(page).setInputFiles(pdf('large.pdf', MAX_BYTES + 1));
  await submitButton(page).click();

  await expect(dialog(page).getByText(errorTexts.FILE_TOO_LARGE)).toBeVisible();
  await expect(dialog(page)).toBeVisible();
  expect(posts).toStrictEqual([]);
  await scanAxe(page);
});

test('files/AC-9: exactly 10 MB is allowed', async ({ page }) => {
  await openFiles(page);

  await uploadViaUi(page, pdf('exact.pdf', MAX_BYTES));

  await expect(page.getByRole('row').filter({ hasText: 'exact.pdf' })).toContainText(format.bytes(MAX_BYTES));
});

test('files/AC-17: deleting after confirmation: gone from the list, toast "File deleted.", key in app.file_deletions and download gives NOT_FOUND', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  await openFiles(page);
  await uploadViaUi(page, pdf('gone.pdf', 1024));
  const listed = listAnswer.parse(await (await apiFiles(page)).json());
  const id = listed.items.find((item) => item.filename === 'gone.pdf')?.id ?? '';
  expect(id).not.toBe('');

  const row = page.getByRole('row').filter({ hasText: 'gone.pdf' });
  await chooseDelete(page, row, 'gone.pdf');
  const confirm = deleteConfirm(page);
  await expect(confirm).toContainText(copy.files.deleteDialog.description('gone.pdf'));
  await scanAxe(page);
  await confirm.getByRole('button', { name: copy.files.delete }).click();

  await expect(page.getByRole('status').filter({ hasText: copy.files.deleted })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'gone.pdf' })).toHaveCount(0);
  await expect(page.getByText(copy.files.empty)).toBeVisible();
  const queued = await migrator.query('select count(*)::int as n from app.file_deletions where storage_key = $1', [
    `files/${id}`,
  ]);
  expect(queued.rows).toStrictEqual([{ n: 1 }]);
  const download = await page.request.get(`/api/files/${id}/download`);
  expect([download.status(), await download.json()]).toMatchObject([404, { code: 'NOT_FOUND' }]);
  expect(csp).toStrictEqual([]);
});

const started = z.object({
  id: z.string(),
  upload: z.object({ url: z.string(), headers: z.record(z.string(), z.string()) }),
});

// Ready files through the API, one after the other, so that the order in which they are made is the order of the list.
// Two writes per file, of the 60 a minute for one person.
async function makeFiles(page: Page, names: readonly string[]): Promise<void> {
  const headers = { origin: new URL(page.url()).origin };
  for (const filename of names) {
    const data = { filename, contentType: PDF, sizeBytes: 16 };
    const start = await page.request.post('/api/files', { headers, data });
    expect(start.status(), filename).toBe(200);
    const { id, upload } = started.parse(await start.json());
    const put = await page.request.put(upload.url, { headers: upload.headers, data: Buffer.alloc(16, 7) });
    expect(put.status(), filename).toBe(201);
    const done = await page.request.post(`/api/files/${id}/complete`, { headers, data: {} });
    expect(done.status(), filename).toBe(200);
  }
}

test('page-buttons/AC-37: deleting the only file of page 2 gives page 1, without page buttons, focus on the table', async ({
  page,
}) => {
  test.slow();
  await signIn(page, await createAccount('user'));
  const names = Array.from({ length: 26 }, (_, index) => `file-${String(index + 1).padStart(2, '0')}.pdf`);
  await makeFiles(page, names);
  await page.goto('/bestanden');

  const range = (from: number, to: number, total: number) =>
    page.getByRole('status').filter({ hasText: coreTexts.pageRange(String(from), String(to), String(total)) });
  const table = page.getByRole('region', { name: copy.files.title, exact: true });
  const cells = table.locator('tbody td:first-child');
  const pageButtons = page.getByRole('navigation', { name: coreTexts.pagesOf(copy.files.title) });
  const pageInAddress = () => new URL(page.url()).searchParams.get('page');

  // Newest first, so the file made first is alone on page 2.
  await expect(range(1, 25, 26)).toBeVisible();
  await page.getByRole('link', { name: coreTexts.page('2'), exact: true }).click();
  await expect(range(26, 26, 26)).toBeVisible();
  await expect(cells).toHaveText(['file-01.pdf']);
  await expect(pageButtons).toBeVisible();
  expect(pageInAddress()).toBe('2');

  await chooseDelete(page, table, 'file-01.pdf');
  await deleteConfirm(page).getByRole('button', { name: copy.files.delete }).click();

  await expect(range(1, 25, 25)).toBeVisible();
  await expect(cells).toHaveText(names.slice(1).reverse());
  await expect(pageButtons).toHaveCount(0);
  await expect.poll(pageInAddress).toBeNull();
  await expect(table).toBeFocused();
});

test('files/AC-17: canceling in the confirmation leaves the file in place', async ({ page }) => {
  await openFiles(page);
  await uploadViaUi(page, pdf('stays.pdf', 1024));

  await chooseDelete(page, page.getByRole('row').filter({ hasText: 'stays.pdf' }), 'stays.pdf');
  await deleteConfirm(page).getByRole('button', { name: coreTexts.cancel }).click();

  await expect(deleteConfirm(page)).toBeHidden();
  await expect(page.getByRole('row').filter({ hasText: 'stays.pdf' })).toBeVisible();
});

test('tabs-and-row-actions/AC-37: with the keyboard only, Download gives the file and Escape on Delete leaves it, focus on the dots', async ({
  page,
}) => {
  await openFiles(page);
  await uploadViaUi(page, pdf('keys.pdf', 2048));
  const row = page.getByRole('row').filter({ hasText: 'keys.pdf' });
  const button = row.getByRole('button', { name: copy.files.download, exact: true });

  await button.focus();
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  expect(download.suggestedFilename()).toBe('keys.pdf');

  // Per row the focus goes from Download to the dots.
  await expect(button).not.toHaveAttribute('aria-disabled', 'true');
  await button.focus();
  await page.keyboard.press('Tab');
  await expect(dots(row, 'keys.pdf')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: copy.files.delete, exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(deleteConfirm(page)).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(deleteConfirm(page)).toBeHidden();
  await expect(row).toBeVisible();
  await expect(dots(row, 'keys.pdf')).toBeFocused();
});
