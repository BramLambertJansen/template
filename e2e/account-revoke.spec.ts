import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, endRateLimitWindow, invitationLink, PASSWORD } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { signIn } from './support/own-account.ts';
import { coreTexts } from './support/language.ts';
import { accountPaths } from '../src/shared/account.ts';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy, roleLabels } from '../src/web/copy/ui.ts';

// accounts/AC-15 and accounts/AC-19: UI revocation with CSP and axe. API: test/api/account-revoke.int.test.ts.
// Inviting and revoking are `expensive` calls: a test that makes another one ends the window first.
const { revokeDialog } = copy.accounts;

async function axeAtBothWidths(page: Page): Promise<void> {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

// An invitation through the UI (the mail with the link is then in Mailpit).
async function inviteViaUi(page: Page, name: string, email: string): Promise<void> {
  await page.getByRole('button', { name: copy.accounts.invite, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.inviteDialog.title, exact: true });
  await dialog.getByLabel(copy.inviteDialog.name, { exact: true }).fill(name);
  await dialog.getByLabel(copy.inviteDialog.email, { exact: true }).fill(email);
  await dialog.getByLabel(copy.inviteDialog.role, { exact: true }).selectOption({ label: roleLabels.user });
  await dialog.getByRole('button', { name: copy.inviteDialog.submit, exact: true }).click();
  const sent = page.getByRole('status').filter({ hasText: copy.inviteDialog.sent(email) });
  await expect(sent).toHaveText(copy.inviteDialog.sent(email));
}

const actionsOf = (row: ReturnType<Page['getByRole']>, name: string) =>
  row.getByRole('button', { name: copy.accounts.rowActions(name), exact: true });
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });
const dialogOf = (page: Page) => page.getByRole('alertdialog', { name: revokeDialog.title, exact: true });

async function acceptInvitation(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await page.getByLabel(copy.invitation.passwordLabel, { exact: true }).fill(PASSWORD);
  await page.getByLabel(copy.invitation.repeat, { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: copy.invitation.submit, exact: true }).click();
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('accounts/AC-15: revoking with confirmation; row gone, focus on the table, the link is dead and the address can be used again', async ({
  browser,
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin', { totp: true });
  const email = `revoke-${String(Date.now())}@template.test`;
  await signIn(page, admin);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(accountPaths.accounts);
  await inviteViaUi(page, 'Ivo Revoke', email);
  await endRateLimitWindow(admin.email);
  const link = await invitationLink(email);
  const row = page.getByRole('row').filter({ hasText: email });
  await expect(row).toContainText(copy.accounts.statuses.invited);

  await actionsOf(row, 'Ivo Revoke').click();
  // Spec privacy, part C: `Verwijderen` is the last action on every account except one's own, also when invited.
  await expect(page.getByRole('menuitem')).toHaveText([
    copy.accounts.reinvite,
    copy.accounts.revoke,
    copy.accounts.delete,
  ]);
  await expect(row.getByRole('button', { name: copy.accounts.reinvite, exact: true })).toHaveCount(0);
  await axeAtBothWidths(page);
  await menuItem(page, copy.accounts.revoke).click();

  const dialog = dialogOf(page);
  await expect(dialog).toContainText(revokeDialog.description(email));
  await expect(dialog.getByRole('button', { name: coreTexts.cancel, exact: true })).toBeFocused();
  await expect(dialog.getByRole('button', { name: revokeDialog.confirm, exact: true })).toBeVisible();
  await axeAtBothWidths(page);
  await dialog.getByRole('button', { name: revokeDialog.confirm, exact: true }).click();

  const revoked = page.getByRole('status').filter({ hasText: copy.accounts.revoked(email) });
  await expect(revoked).toHaveText(copy.accounts.revoked(email));
  await endRateLimitWindow(admin.email);
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('region', { name: copy.accounts.title, exact: true })).toBeFocused();

  const invitee = await (await browser.newContext({ extraHTTPHeaders: clientIpHeaders() })).newPage();
  await acceptInvitation(invitee, link);
  await expect(invitee.getByRole('alert')).toHaveText(errorTexts.INVITATION_INVALID);

  await inviteViaUi(page, 'Ivo Again', email);
  await expect(page.getByRole('row').filter({ hasText: email })).toContainText(copy.accounts.statuses.invited);
  expect(csp).toStrictEqual([]);
});

test('accounts/AC-15: filter Status Invited with one row: after revoking the list is empty and the focus is on "Invite account"', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  const email = `empty-${String(Date.now())}@template.test`;
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  await inviteViaUi(page, 'Lea Empty', email);
  await endRateLimitWindow(admin.email);
  await page.getByLabel(copy.accounts.search, { exact: true }).fill(email);
  await page.getByLabel(copy.accounts.status, { exact: true }).selectOption({ label: copy.accounts.statuses.invited });
  await expect(page).toHaveURL(
    ({ searchParams }) => searchParams.get('q') === email && searchParams.get('status') === 'invited',
  );
  await expect(page.getByRole('table')).toHaveAttribute('aria-busy', 'false');
  const row = page.getByRole('row').filter({ hasText: email });
  await expect(row).toHaveCount(1);

  await actionsOf(row, 'Lea Empty').click();
  await menuItem(page, copy.accounts.revoke).click();
  await dialogOf(page).getByRole('button', { name: revokeDialog.confirm, exact: true }).click();

  await expect(page.getByRole('status').filter({ hasText: copy.accounts.revoked(email) })).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('button', { name: copy.accounts.invite, exact: true })).toBeFocused();
});

test('accounts/AC-15: canceling in the dialog revokes nothing; the focus returns to the menu button of the row', async ({
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  const email = `cancel-${String(Date.now())}@template.test`;
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  await inviteViaUi(page, 'Anke Cancel', email);
  const row = page.getByRole('row').filter({ hasText: email });
  const menuButton = actionsOf(row, 'Anke Cancel');
  await menuButton.click();
  await menuItem(page, copy.accounts.revoke).click();
  await dialogOf(page).getByRole('button', { name: coreTexts.cancel, exact: true }).click();

  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(row).toContainText(copy.accounts.statuses.invited);
  await expect(menuButton).toBeFocused();
});

test('accounts/AC-15: revoking while the invitee already accepted: ALREADY_ACTIVE with its own text in the dialog', async ({
  browser,
  page,
}) => {
  const admin = await createAccount('admin', { totp: true });
  const email = `already-active-${String(Date.now())}@template.test`;
  await signIn(page, admin);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(accountPaths.accounts);
  await inviteViaUi(page, 'Aad Accepted', email);
  await endRateLimitWindow(admin.email);
  const link = await invitationLink(email);
  const row = page.getByRole('row').filter({ hasText: email });
  await actionsOf(row, 'Aad Accepted').click();
  await menuItem(page, copy.accounts.revoke).click();
  const dialog = dialogOf(page);

  const invitee = await (await browser.newContext({ extraHTTPHeaders: clientIpHeaders() })).newPage();
  await acceptInvitation(invitee, link);
  await expect(invitee.getByRole('status')).toHaveText(copy.login.passwordSet);

  await dialog.getByRole('button', { name: revokeDialog.confirm, exact: true }).click();

  await expect(dialog.getByRole('alert')).toHaveText(revokeDialog.alreadyActive);
  await axeAtBothWidths(page);
  await dialog.getByRole('button', { name: coreTexts.cancel, exact: true }).click();
  await expect(row).toContainText(copy.accounts.statuses.active);
});
