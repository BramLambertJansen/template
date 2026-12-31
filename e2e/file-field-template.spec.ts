import { expect, test, type Locator, type Page, type Request } from '@playwright/test';
import { copy } from '../src/web/copy/ui.ts';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { readStyles } from './support/app-theme.ts';
import { signIn } from './support/own-account.ts';
import { coreTexts, mainMenu } from './support/language.ts';

// The file field (Input type="file") on the real stack: its look on /design-system, its behaviour in the upload dialog
// of /bestanden. A user per test.
const PDF = 'application/pdf';
const pdf = (name: string) => ({ name, mimeType: PDF, buffer: Buffer.alloc(1024, 7) });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const dialog = (page: Page) => page.getByRole('dialog', { name: copy.files.uploadDialog.title });
const fileField = (page: Page) => dialog(page).getByLabel(copy.files.uploadDialog.field);
const cross = (page: Page) => dialog(page).getByRole('button', { name: coreTexts.removeFile });
const emptyText = (page: Page) => dialog(page).getByText(coreTexts.noFileChosen);
const submitButton = (page: Page) =>
  dialog(page).getByRole('button', { name: copy.files.uploadDialog.submit, exact: true });

async function openDialog(page: Page): Promise<void> {
  await signIn(page, await createAccount('user'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await mainMenu(page).getByRole('link', { name: copy.nav.files }).click();
  await page.getByRole('button', { name: copy.files.upload, exact: true }).click();
  await expect(emptyText(page)).toBeVisible();
}

// How much wider the content is than the box. Through Reflect: e2e has no DOM types.
const hiddenWidth = (locator: Locator) =>
  locator.evaluate(
    (element: unknown) =>
      Number(Reflect.get(Object(element), 'scrollWidth')) - Number(Reflect.get(Object(element), 'clientWidth')),
  );

function uploadRequests(page: Page): Request[] {
  const posts: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/files')) posts.push(request);
  });
  return posts;
}

test('the file field is as high as a text field, shows the focus ring with the keyboard and a red border on an error', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, await createAccount('admin', { totp: true }));
  await page.goto('/design-system?vak=formulieren');
  const inputs = page.getByRole('region', { name: 'PasswordInput and DateInput' });
  const field = inputs.getByLabel('Example file', { exact: true });
  const textField = inputs.getByLabel('Example password', { exact: true });
  const [fileBox, textBox] = await Promise.all([field.boundingBox(), textField.boundingBox()]);
  expect(fileBox?.height).toBe(textBox?.height);
  expect(fileBox?.height).toBeGreaterThanOrEqual(44);

  await expect(field).toHaveCSS('box-shadow', 'none');
  await field.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(field).toBeFocused();
  await expect(field).not.toHaveCSS('box-shadow', 'none');

  const errorColor = await inputs.getByText('This file type is not allowed.').evaluate(readStyles, ['color']);
  const invalid = inputs.getByLabel('File with error', { exact: true });
  await expect(invalid).toHaveCSS('border-top-color', errorColor['color'] ?? '');
  await expect(field).not.toHaveCSS('border-top-color', errorColor['color'] ?? '');

  // High contrast forces the colour of the native text back: then only that text shows, never ours on top of it.
  await expect(inputs.getByText(coreTexts.noFileChosen).first()).toBeVisible();
  await page.emulateMedia({ forcedColors: 'active' });
  await expect(inputs.getByText(coreTexts.noFileChosen).first()).toBeHidden();
});

test('a long file name is cut off and widens nothing at 320 px', async ({ page }) => {
  await openDialog(page);
  await page.setViewportSize({ width: 320, height: 700 });
  const before = await fileField(page).boundingBox();
  const name = `${'a-very-long-file-name-'.repeat(8)}.pdf`;
  await fileField(page).setInputFiles(pdf(name));

  const shown = dialog(page).getByText(name);
  await expect(shown).toBeVisible();
  expect(await hiddenWidth(shown)).toBeGreaterThan(0);
  const [field, text, button] = await Promise.all([
    fileField(page).boundingBox(),
    shown.boundingBox(),
    cross(page).boundingBox(),
  ]);
  if (before === null || field === null || text === null || button === null) throw new Error('not visible');
  expect(field.width).toBe(before.width);
  expect(text.x + text.width).toBeLessThanOrEqual(button.x);
  expect(button.width).toBeGreaterThanOrEqual(44);
  expect(button.height).toBeGreaterThanOrEqual(44);
  expect(await hiddenWidth(dialog(page))).toBeLessThanOrEqual(0);
  expect(await page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')).toBeLessThanOrEqual(
    0,
  );
});

test('the cross takes the file away: "No file chosen yet" shows, the field has the focus, and sending gives the required message without a request', async ({
  page,
}) => {
  await openDialog(page);
  const posts = uploadRequests(page);
  await expect(cross(page)).toHaveCount(0);
  await fileField(page).setInputFiles(pdf('report.pdf'));
  await expect(dialog(page).getByText('report.pdf')).toBeVisible();

  await cross(page).press('Enter');

  await expect(emptyText(page)).toBeVisible();
  await expect(dialog(page).getByText('report.pdf')).toHaveCount(0);
  await expect(cross(page)).toHaveCount(0);
  await expect(fileField(page)).toBeFocused();
  await expect(fileField(page)).toHaveValue('');
  await submitButton(page).click();
  await expect(dialog(page).getByText(copy.files.uploadDialog.required)).toBeVisible();
  expect(posts).toStrictEqual([]);
});

test('after the cross the same file can be chosen again and is sent', async ({ page }) => {
  await openDialog(page);
  await fileField(page).setInputFiles(pdf('again.pdf'));
  await cross(page).click();
  await expect(fileField(page)).toHaveValue('');

  await fileField(page).setInputFiles(pdf('again.pdf'));
  await expect(dialog(page).getByText('again.pdf')).toBeVisible();
  await submitButton(page).click();

  await expect(page.getByRole('row').filter({ hasText: 'again.pdf' })).toBeVisible();
  await expect(dialog(page)).toBeHidden();
});

test('a file field that its caller hides shows no text and no icon either, and takes no space', async ({ page }) => {
  await openDialog(page);
  const run = (code: string) =>
    page.evaluate<number>(
      `(() => { const input = document.querySelector('dialog[open] input[type=file]'); return ${code}; })()`,
    );
  const icon = dialog(page).locator('input[type=file] ~ div > svg');
  await expect(icon).toBeVisible();
  for (const [hide, show] of [
    ["input.classList.add('sr-only')", "input.classList.remove('sr-only')"],
    ["input.classList.add('hidden')", "input.classList.remove('hidden')"],
    ['input.hidden = true', 'input.hidden = false'],
  ] as const) {
    await run(hide);
    await expect(emptyText(page)).toBeHidden();
    await expect(icon).toBeHidden();
    expect(await run('input.parentElement.offsetWidth')).toBeLessThanOrEqual(1);
    expect(await run('input.parentElement.offsetHeight')).toBeLessThanOrEqual(1);
    await run(show);
    await expect(emptyText(page)).toBeVisible();
  }
});

test('a native form reset empties the field and its text', async ({ page }) => {
  await openDialog(page);
  await fileField(page).setInputFiles(pdf('reset.pdf'));
  await expect(dialog(page).getByText('reset.pdf')).toBeVisible();

  await page.evaluate("document.querySelector('dialog[open] form').reset()");

  await expect(emptyText(page)).toBeVisible();
  await expect(dialog(page).getByText('reset.pdf')).toHaveCount(0);
  await expect(cross(page)).toHaveCount(0);
  await expect(fileField(page)).toHaveValue('');
});
