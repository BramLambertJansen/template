import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, endRateLimitWindow, setInvitationState } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { signIn } from './support/eigen-account.ts';
import type { UiLanguage } from '../src/core/shared/language.ts';
import { accountPaths } from '../src/shared/account.ts';
import { APP_LANGUAGE } from '../src/shared/app.ts';
import { copy, roleLabels } from '../src/web/copy/ui.ts';

// Status of the invitation in the account list (spec mail-outbox, part C: outbox/AC-30, AC-31 and AC-33) on the real
// stack: CSP on, axe at 375 and 1280 px. The worker runs every 5 s; so we fix the state of an invitation in the outbox
// (setInvitationState) and reload the list (the list does not refresh by itself).

const TEXT = {
  wachtrij: copy.accounts.invitationQueued,
  verstuurd: copy.accounts.statuses.uitgenodigd,
  mislukt: copy.accounts.invitationFailed,
} as const;
const STATES = ['wachtrij', 'verstuurd', 'mislukt'] as const;

// A notice from before the outbox claimed that the mail had already left. No set holds that wording any more, so the
// claim is written here per language; a new language is a type error until it has one.
const CLAIMS_SENT: RegExp = ({ en: /\bsent to\b/i, nl: /verstuurd naar/i } satisfies Record<UiLanguage, RegExp>)[
  APP_LANGUAGE
];

async function inviteViaUi(page: Page, naam: string, email: string): Promise<void> {
  await page.getByRole('button', { name: copy.accounts.invite, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.inviteDialog.title, exact: true });
  await dialog.getByLabel(copy.inviteDialog.name, { exact: true }).fill(naam);
  await dialog.getByLabel(copy.inviteDialog.email, { exact: true }).fill(email);
  await dialog.getByLabel(copy.inviteDialog.role, { exact: true }).selectOption({ label: roleLabels.user });
  await dialog.getByRole('button', { name: copy.inviteDialog.submit, exact: true }).click();
  await expect(page.getByRole('status')).toHaveText(copy.inviteDialog.sent(email));
  await expect(dialog).toBeHidden();
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('outbox/AC-30, outbox/AC-31 en outbox/AC-33: de lijst toont per toestand de tekst uit de teksttabel, de melding na (opnieuw) uitnodigen, en axe is schoon op 375 en 1280 px', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  const admin = await createAccount('admin', { totp: true });
  const tag = String(Date.now());
  const people = {
    wachtrij: { naam: 'Wies Wachtrij', email: `wachtrij-${tag}@template.test` },
    verstuurd: { naam: 'Vera Verstuurd', email: `verstuurd-${tag}@template.test` },
    mislukt: { naam: 'Mo Mislukt', email: `mislukt-${tag}@template.test` },
  } as const;
  await signIn(page, admin);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(accountPaths.accounts);

  // AC-31 (inviting): the message is the new text; the old one appears nowhere. Each invitation is a `duur` call and
  // another one follows (the re-invitation below), so the window ends after each.
  for (const { naam, email } of Object.values(people)) {
    await inviteViaUi(page, naam, email);
    await endRateLimitWindow(admin.email);
  }
  await expect(page.getByText(CLAIMS_SENT)).toHaveCount(0);

  for (const state of STATES) await setInvitationState(people[state].email, state);
  await page.reload();
  await page.getByLabel(copy.accounts.search, { exact: true }).fill(tag);

  // AC-30: the text per state, verbatim. For "verstuurd" it shows only the status, without a suffix.
  for (const state of STATES) {
    const row = page.getByRole('row').filter({ hasText: people[state].email });
    await expect(row).toHaveCount(1);
    await expect(row.getByRole('cell', { name: TEXT[state], exact: true })).toHaveCount(1);
  }
  const sentRow = page.getByRole('row').filter({ hasText: people.verstuurd.email });
  await expect(sentRow).not.toContainText(TEXT.wachtrij);
  await expect(sentRow).not.toContainText(TEXT.mislukt);

  // AC-33: axe without errors with the three states in view, at both widths.
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  // AC-30: for "mislukt" the row's action menu has the re-invitation; AC-31 (re-inviting): new message.
  const failedRow = page.getByRole('row').filter({ hasText: people.mislukt.email });
  await failedRow.getByRole('button', { name: copy.accounts.rowActions(people.mislukt.naam), exact: true }).click();
  const reinvite = page.getByRole('menuitem', { name: copy.accounts.reinvite, exact: true });
  await expect(reinvite).toBeVisible();
  await scanAxe(page);
  await reinvite.click();

  await expect(page.getByRole('status')).toHaveText(copy.inviteDialog.sent(people.mislukt.email));
  await expect(page.getByText(CLAIMS_SENT)).toHaveCount(0);
  expect(csp).toStrictEqual([]);
});
