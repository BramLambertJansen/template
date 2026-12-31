import { expect, test, type Page } from '@playwright/test';
import {
  base32Decode,
  clientIpHeaders,
  createAccount,
  invitationLink,
  PASSWORD,
  freshTotpFor,
  type TestAccount,
} from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { expectPath, signIn } from './support/own-account.ts';
import { mainMenu, profileMenu } from './support/language.ts';
import { accountPaths } from '../src/shared/account.ts';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy, roleLabels } from '../src/web/copy/ui.ts';

// Account management on the real stack (spec accountbeheer, AC-1, AC-3 through AC-6 and AC-8): CSP on, axe at
// 375/1280 px. The start screens and the menu of the app are in e2e/start-screens.spec.ts.
// An invite goes via the mail outbox (spec mail-outbox, outbox/AC-27): the worker runs every 5 s, plus sending itself.
const MAIL_WITHIN_MS = 12_000;

// On horizontal scroll: the outermost elements sticking out of view on the right, with their width and their parent's.
const overflowReport = `(() => {
  const describe = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + '.' + [...el.classList].join('.');
  const wide = [...document.body.querySelectorAll('*')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5);
  return {
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    elements: wide
      .filter((el) => !wide.includes(el.parentElement))
      .map((el) => describe(el) + ' ' + Math.round(el.getBoundingClientRect().width) + 'px in ' +
        describe(el.parentElement) + ' ' + Math.round(el.parentElement.getBoundingClientRect().width) + 'px, ' +
        getComputedStyle(el).overflowX),
  };
})()`;

async function axeAtBothWidths(page: Page): Promise<void> {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
    const { overflow, elements } = await page.evaluate<{ overflow: number; elements: string[] }>(overflowReport);
    expect(overflow, `horizontal scrolling at ${String(width)} px: ${elements.join(' | ')}`).toBeLessThanOrEqual(0);
  }
}

// Fills the sign-in form that is already there: for a sign-in that stops at a step or keeps the screen's message.
async function submitSignIn(page: Page, account: { email: string }): Promise<void> {
  await page.getByLabel(copy.login.email, { exact: true }).fill(account.email);
  await page.getByLabel(copy.login.passwordLabel, { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: copy.login.submit, exact: true }).click();
}

async function openInviteDialog(page: Page, admin: TestAccount) {
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  await expect(heading(page)).toHaveText(copy.accounts.title);
  await page.getByRole('button', { name: copy.accounts.invite, exact: true }).click();
  return page.getByRole('dialog', { name: copy.inviteDialog.title, exact: true });
}

const heading = (page: Page) => page.getByRole('heading', { level: 1 });

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('accounts/AC-1: anonymous to /login, without sidebar or topbar', async ({ page }) => {
  const csp = collectCspViolations(page);
  await page.goto(accountPaths.account);

  await expect(page).toHaveURL(new RegExp(`${accountPaths.login}\\?redirect=`));
  await expect(heading(page)).toHaveText(copy.login.title);
  await expect(mainMenu(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: profileMenu })).toHaveCount(0);
  await axeAtBothWidths(page);
  expect(csp).toStrictEqual([]);
});

test('accounts/AC-3: a wrong code gives the spec text and no session', async ({ page }) => {
  const admin = await createAccount('admin', { totp: true });
  await page.goto(accountPaths.login);
  await submitSignIn(page, admin);
  await page.getByLabel(copy.totp.code, { exact: true }).fill('000000');
  await page.getByRole('button', { name: copy.totp.submit, exact: true }).click();

  await expect(page.getByRole('alert')).toHaveText(errorTexts.INVALID_TOTP);
  expect((await page.request.get('/api/me')).status()).toBe(401);
});

test('AC-4: an admin without TOTP must set it up first; until then MFA_REQUIRED', async ({ page }) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin');
  await page.goto(accountPaths.login);
  await submitSignIn(page, admin);

  await expect(heading(page)).toHaveText(copy.totpSetup.title);
  await expect(page.getByRole('img', { name: copy.totpSetup.qrLabel, exact: true })).toBeVisible();
  const blocked = await page.request.get('/api/accounts');
  expect([blocked.status(), await blocked.json()]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
  await axeAtBothWidths(page);

  await page.getByRole('button', { name: copy.totpSetup.showKey, exact: true }).click();
  const secret = (await page.locator('code').textContent()) ?? '';
  await page.getByLabel(copy.totp.code, { exact: true }).fill(freshTotpFor(base32Decode(secret)));
  await page.getByRole('button', { name: copy.totpSetup.submit, exact: true }).click();
  // Since spec accountbeheer-uitbreiding accounts/AC-17 the enrolment shows the backup codes first.
  await expect(heading(page)).toHaveText(copy.backupCodes.title);
  await page.getByRole('button', { name: copy.backupCodes.saved, exact: true }).click();

  await expectPath(page, accountPaths.adminHome);
  expect((await page.request.get('/api/accounts')).status()).toBe(200);
  expect(csp).toStrictEqual([]);
});

test('AC-5 and AC-6 and outbox/AC-27: inviting, mail through the worker within a few seconds, setting a password, signing in; status becomes Active', async ({
  browser,
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin', { totp: true });
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  await expect(heading(page)).toHaveText(copy.accounts.title);
  await axeAtBothWidths(page);
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.getByRole('button', { name: copy.accounts.invite, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.inviteDialog.title, exact: true });
  await expect(dialog.getByLabel(copy.inviteDialog.name, { exact: true })).toBeFocused();
  await scanAxe(page);
  await dialog.getByLabel(copy.inviteDialog.name, { exact: true }).fill('New Person');
  await dialog.getByLabel(copy.inviteDialog.email, { exact: true }).fill('nieuw@template.test');
  await dialog.getByLabel(copy.inviteDialog.role, { exact: true }).selectOption({ label: roleLabels.user });
  await dialog.getByRole('button', { name: copy.inviteDialog.submit, exact: true }).click();

  const sent = page.getByRole('status').filter({ hasText: copy.inviteDialog.sent('nieuw@template.test') });
  await expect(sent).toHaveText(copy.inviteDialog.sent('nieuw@template.test'));
  // The route only put a row in the outbox; the mail comes from core.mail (interval MAIL_JOBS_INTERVAL_SECONDS = 5 s).
  const queuedAt = Date.now();
  const row = page.getByRole('row').filter({ hasText: 'nieuw@template.test' });
  await expect(row).toContainText(roleLabels.user);
  await expect(row).toContainText(copy.accounts.statuses.invited);

  // The invitee, in a browser context of its own (no admin session).
  const invitee = await (await browser.newContext({ extraHTTPHeaders: clientIpHeaders() })).newPage();
  const inviteeCsp = collectCspViolations(invitee);
  const link = await invitationLink('nieuw@template.test');
  expect(Date.now() - queuedAt, 'outbox/AC-27: the mail arrives within a few seconds').toBeLessThan(MAIL_WITHIN_MS);
  await invitee.goto(link);
  await expect(invitee.getByRole('heading', { level: 1 })).toHaveText(copy.invitation.title);
  await axeAtBothWidths(invitee);
  await invitee.getByLabel(copy.invitation.passwordLabel, { exact: true }).fill(PASSWORD);
  await invitee.getByLabel(copy.invitation.repeat, { exact: true }).fill(PASSWORD);
  await invitee.getByRole('button', { name: copy.invitation.submit, exact: true }).click();
  await expect(invitee.getByRole('status')).toHaveText(copy.login.passwordSet);
  await submitSignIn(invitee, { email: 'nieuw@template.test' });
  await expectPath(invitee, accountPaths.home);

  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: 'nieuw@template.test' })).toContainText(
    copy.accounts.statuses.active,
  );
  expect([...csp, ...inviteeCsp]).toStrictEqual([]);
});

test('inviting an existing address: field error from the spec', async ({ page }) => {
  const admin = await createAccount('admin', { totp: true });
  const existing = await createAccount('user');
  const dialog = await openInviteDialog(page, admin);
  await dialog.getByLabel(copy.inviteDialog.name, { exact: true }).fill('Duplicate');
  await dialog.getByLabel(copy.inviteDialog.email, { exact: true }).fill(existing.email);
  await dialog.getByRole('button', { name: copy.inviteDialog.submit, exact: true }).click();

  await expect(dialog.getByText(copy.inviteDialog.exists, { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: copy.accounts.invite, exact: true })).toBeFocused();
});

test('AC-8: outside APP_ENV=local /api/dev/login-as does not exist', async ({ page, baseURL }) => {
  const response = await page.request.post('/api/dev/login-as', {
    headers: { origin: baseURL ?? '', 'content-type': 'application/json' },
    data: { role: 'admin' },
  });

  expect(response.status()).toBe(404);
});
