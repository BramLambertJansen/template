import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  base32Decode,
  clientIpHeaders,
  createAccount,
  freshTotpFor,
  PASSWORD,
  type TestAccount,
} from './support/accounts.ts';
import { collectCspViolations } from './support/axe.ts';
import { axeAtBothWidths, expectPath } from './support/eigen-account.ts';
import { accountPaths } from '../src/shared/account.ts';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy } from '../src/web/copy/ui.ts';

// Backup codes in the UI (spec accountbeheer-uitbreiding, accounts/AC-17 and accounts/AC-18; ADR 0113) against the real
// stack: CSP on, axe at 375 and 1280 px. The API side is in test/auth/backup-codes.int.test.ts.

const CODE_SHAPE = /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/;
const { backupCodes: section } = copy.account;

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

const codeItems = (page: Page) => page.getByRole('listitem').filter({ hasText: CODE_SHAPE });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function readCodes(page: Page): Promise<string[]> {
  await expect(codeItems(page)).toHaveCount(10);
  return (await codeItems(page).allTextContents()).map((code) => code.trim());
}

// Password on the sign-in screen: the sign-in stops at the second step.
async function submitPassword(page: Page, admin: TestAccount): Promise<void> {
  await page.goto(accountPaths.login);
  await page.getByLabel(copy.login.email, { exact: true }).fill(admin.email);
  await page.getByLabel(copy.login.passwordLabel, { exact: true }).fill(PASSWORD);
  await button(page, copy.login.submit).click();
}

// An admin without TOTP enrols: password, key, first code; then the screen with the recovery codes.
async function enrolWithTotp(page: Page, admin: TestAccount): Promise<string[]> {
  await submitPassword(page, admin);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(copy.totpSetup.title);
  await button(page, copy.totpSetup.showKey).click();
  const secret = (await page.locator('code').textContent()) ?? '';
  await page.getByLabel(copy.totp.code, { exact: true }).fill(freshTotpFor(base32Decode(secret)));
  await button(page, copy.totpSetup.submit).click();
  await expect(page.getByRole('heading', { name: copy.backupCodes.title, exact: true })).toBeVisible();
  return readCodes(page);
}

async function submitCode(page: Page, code: string): Promise<void> {
  await page.getByLabel(copy.backupCode.code, { exact: true }).fill(code);
  await button(page, copy.backupCode.submit).click();
}

// A second device (own context and IP): password, then the recovery code step and the code; the page stays on the
// backup code screen so the test can read the result.
async function submitBackupCode(browser: Browser, admin: TestAccount, code: string): Promise<Page> {
  const page = await (await browser.newContext({ extraHTTPHeaders: clientIpHeaders() })).newPage();
  await submitPassword(page, admin);
  await page
    .getByRole('link', { name: copy.totp.useBackupCode, exact: true })
    .or(button(page, copy.totp.useBackupCode))
    .click();
  await expect(page.getByRole('heading', { name: copy.backupCode.title, exact: true })).toBeVisible();
  await submitCode(page, code);
  return page;
}

test('accounts/AC-17: enrolling TOTP shows 10 recovery codes; one code signs in and no longer works after that', async ({
  browser,
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin');

  const codes = await enrolWithTotp(page, admin);

  expect(codes).toHaveLength(10);
  expect(new Set(codes).size).toBe(10);
  expect(codes.filter((code) => CODE_SHAPE.test(code))).toHaveLength(10);
  await expect(page.getByText(copy.backupCodes.explanation, { exact: true })).toBeVisible();
  await axeAtBothWidths(page);
  await button(page, copy.backupCodes.saved).click();
  await expectPath(page, accountPaths.adminHome);

  const [first = ''] = codes;
  const second = await submitBackupCode(browser, admin, first);
  await expectPath(second, accountPaths.adminHome);
  expect((await second.request.get('/api/accounts')).status()).toBe(200);

  const again = await submitBackupCode(browser, admin, first);
  await expect(again.getByRole('alert')).toHaveText(errorTexts.INVALID_BACKUP_CODE);
  expect((await again.request.get('/api/me')).status()).toBe(401);
  await axeAtBothWidths(again);
  expect(csp).toStrictEqual([]);
});

test('accounts/AC-18: new recovery codes on /account with password; the old ones no longer work when signing in', async ({
  browser,
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin');
  const oldCodes = await enrolWithTotp(page, admin);
  await button(page, copy.backupCodes.saved).click();
  await expectPath(page, accountPaths.adminHome);

  await page.goto(accountPaths.account);
  await expect(page.getByRole('heading', { name: section.title, exact: true })).toBeVisible();
  await expect(page.getByText(section.explanation, { exact: true })).toBeVisible();
  await axeAtBothWidths(page);
  // The password section also has a field with this label: the interaction stays inside the recovery code region.
  const region = page.getByRole('region', { name: section.title, exact: true });
  await region.getByLabel(section.current, { exact: true }).fill(PASSWORD);
  await region.getByRole('button', { name: section.submit, exact: true }).click();

  const newCodes = await readCodes(page);
  expect(newCodes.filter((code) => oldCodes.includes(code))).toStrictEqual([]);
  await expect(button(page, section.submit)).toHaveCount(0);
  await axeAtBothWidths(page);
  await button(page, copy.backupCodes.saved).click();
  await expect(button(page, section.submit)).toBeVisible();
  await expect(codeItems(page)).toHaveCount(0);

  const withOld = await submitBackupCode(browser, admin, oldCodes[0] ?? '');
  await expect(withOld.getByRole('alert')).toHaveText(errorTexts.INVALID_BACKUP_CODE);
  expect((await withOld.request.get('/api/me')).status()).toBe(401);
  await submitCode(withOld, newCodes[0] ?? '');
  await expectPath(withOld, accountPaths.adminHome);
  expect(csp).toStrictEqual([]);
});
