import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, endRateLimitWindow, setInvitationState } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { signIn } from './support/own-account.ts';
import type { UiLanguage } from '../src/core/shared/language.ts';
import { accountPaths } from '../src/shared/account.ts';
import { APP_LANGUAGE } from '../src/shared/app.ts';
import { copy, roleLabels } from '../src/web/copy/ui.ts';

// Status of the invitation in the account list (spec mail-outbox, part C: outbox/AC-30, AC-31 and AC-33) on the real
// stack: CSP on, axe at 375 and 1280 px. The worker runs every 5 s; so we fix the state of an invitation in the outbox
// (setInvitationState) and reload the list (the list does not refresh by itself).

const TEXT = {
  queued: copy.accounts.invitationQueued,
  sent: copy.accounts.statuses.invited,
  failed: copy.accounts.invitationFailed,
} as const;
const STATES = ['queued', 'sent', 'failed'] as const;

// A notice from before the outbox claimed that the mail had already left. No set holds that wording any more, so the
// claim is written here per language; a new language is a type error until it has one.
const CLAIMS_SENT: RegExp = ({ en: /\bsent to\b/i, nl: /verstuurd naar/i } satisfies Record<UiLanguage, RegExp>)[
  APP_LANGUAGE
];

async function inviteViaUi(page: Page, name: string, email: string): Promise<void> {
  await page.getByRole('button', { name: copy.accounts.invite, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.inviteDialog.title, exact: true });
  await dialog.getByLabel(copy.inviteDialog.name, { exact: true }).fill(name);
  await dialog.getByLabel(copy.inviteDialog.email, { exact: true }).fill(email);
  await dialog.getByLabel(copy.inviteDialog.role, { exact: true }).selectOption({ label: roleLabels.user });
  await dialog.getByRole('button', { name: copy.inviteDialog.submit, exact: true }).click();
  const sent = page.getByRole('status').filter({ hasText: copy.inviteDialog.sent(email) });
  await expect(sent).toHaveText(copy.inviteDialog.sent(email));
  await expect(dialog).toBeHidden();
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('outbox/AC-30, outbox/AC-31 and outbox/AC-33: the list shows per state the text from the text table, the notice after inviting (again), and axe is clean at 375 and 1280 px', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin', { totp: true });
  const tag = String(Date.now());
  const people = {
    queued: { name: 'Wies Queue', email: `queued-${tag}@template.test` },
    sent: { name: 'Vera Sent', email: `sent-${tag}@template.test` },
    failed: { name: 'Mo Failed', email: `failed-${tag}@template.test` },
  } as const;
  await signIn(page, admin);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(accountPaths.accounts);

  // AC-31 (inviting): the message is the new text; the old one appears nowhere. Each invitation is an `expensive` call and
  // another one follows (the re-invitation below), so the window ends after each.
  for (const { name, email } of Object.values(people)) {
    await inviteViaUi(page, name, email);
    await endRateLimitWindow(admin.email);
  }
  await expect(page.getByText(CLAIMS_SENT)).toHaveCount(0);

  for (const state of STATES) await setInvitationState(people[state].email, state);
  await page.reload();
  await page.getByLabel(copy.accounts.search, { exact: true }).fill(tag);

  // AC-30: the text per state, verbatim. For "sent" it shows only the status, without a suffix.
  for (const state of STATES) {
    const row = page.getByRole('row').filter({ hasText: people[state].email });
    await expect(row).toHaveCount(1);
    await expect(row.getByRole('cell', { name: TEXT[state], exact: true })).toHaveCount(1);
  }
  const sentRow = page.getByRole('row').filter({ hasText: people.sent.email });
  await expect(sentRow).not.toContainText(TEXT.queued);
  await expect(sentRow).not.toContainText(TEXT.failed);

  // AC-33: axe without errors with the three states in view, at both widths.
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  // AC-30: for "failed" the row's action menu has the re-invitation; AC-31 (re-inviting): new message.
  const failedRow = page.getByRole('row').filter({ hasText: people.failed.email });
  await failedRow.getByRole('button', { name: copy.accounts.rowActions(people.failed.name), exact: true }).click();
  const reinvite = page.getByRole('menuitem', { name: copy.accounts.reinvite, exact: true });
  await expect(reinvite).toBeVisible();
  await scanAxe(page);
  await reinvite.click();

  const resent = page.getByRole('status').filter({ hasText: copy.inviteDialog.sent(people.failed.email) });
  await expect(resent).toHaveText(copy.inviteDialog.sent(people.failed.email));
  await expect(page.getByText(CLAIMS_SENT)).toHaveCount(0);
  expect(csp).toStrictEqual([]);
});
