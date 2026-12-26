import { expect, test, type Page } from '@playwright/test';
import {
  clientIpHeaders,
  createAccount,
  freshTotpFor,
  PASSWORD,
  setInvitationState,
  type TestAccount,
} from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { accountPaths } from '../src/shared/account.ts';

// Status of the invitation in the account list (spec mail-outbox, part C: outbox/AC-30, AC-31 and AC-33) on the real
// stack: CSP on, axe at 375 and 1280 px. The worker runs every 5 s; so we fix the state of an invitation in the outbox
// (setInvitationState) and reload the list (the list does not refresh by itself).

const TEXT = {
  wachtrij: 'Uitgenodigd · mail in de wachtrij',
  verstuurd: 'Uitgenodigd',
  mislukt: 'Uitgenodigd · mail mislukt',
} as const;
const STATES = ['wachtrij', 'verstuurd', 'mislukt'] as const;
const notice = (email: string) => `Uitnodiging voor ${email} staat klaar om te versturen.`;

async function signInAsAdmin(page: Page, admin: TestAccount): Promise<void> {
  await page.goto(accountPaths.login);
  await page.getByLabel('E-mailadres').fill(admin.email);
  await page.getByLabel('Wachtwoord').fill(PASSWORD);
  await page.getByRole('button', { name: 'Inloggen' }).click();
  await page.getByLabel('Code', { exact: true }).fill(freshTotpFor(admin.totpSecret ?? ''));
  await page.getByRole('button', { name: 'Bevestigen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
}

async function inviteViaUi(page: Page, naam: string, email: string): Promise<void> {
  await page.getByRole('button', { name: 'Account uitnodigen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Account uitnodigen' });
  await dialog.getByLabel('Naam').fill(naam);
  await dialog.getByLabel('E-mailadres').fill(email);
  await dialog.getByLabel('Rol').selectOption({ label: 'Gebruiker' });
  await dialog.getByRole('button', { name: 'Uitnodiging versturen' }).click();
  await expect(page.getByRole('status')).toHaveText(notice(email));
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
  await signInAsAdmin(page, admin);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(accountPaths.accounts);

  // AC-31 (inviting): the message is the new text; the old one appears nowhere.
  for (const { naam, email } of Object.values(people)) await inviteViaUi(page, naam, email);
  await expect(page.getByText('Uitnodiging verstuurd naar')).toHaveCount(0);

  for (const state of STATES) await setInvitationState(people[state].email, state);
  await page.reload();
  await page.getByLabel('Zoeken').fill(tag);

  // AC-30: the text per state, verbatim. For "verstuurd" it shows only "Uitgenodigd", without a suffix.
  for (const state of STATES) {
    const row = page.getByRole('row').filter({ hasText: people[state].email });
    await expect(row).toHaveCount(1);
    await expect(row.getByRole('cell', { name: TEXT[state], exact: true })).toHaveCount(1);
  }
  const sentRow = page.getByRole('row').filter({ hasText: people.verstuurd.email });
  await expect(sentRow).not.toContainText('mail in de wachtrij');
  await expect(sentRow).not.toContainText('mail mislukt');

  // AC-33: axe without errors with the three states in view, at both widths.
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await scanAxe(page);
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  // AC-30: for "mislukt" the row's action menu has "Opnieuw uitnodigen"; AC-31 (re-inviting): new message.
  const failedRow = page.getByRole('row').filter({ hasText: people.mislukt.email });
  await failedRow.getByRole('button', { name: `Acties voor ${people.mislukt.naam}` }).click();
  await expect(page.getByRole('menuitem', { name: 'Opnieuw uitnodigen' })).toBeVisible();
  await scanAxe(page);
  await page.getByRole('menuitem', { name: 'Opnieuw uitnodigen' }).click();

  await expect(page.getByRole('status')).toHaveText(notice(people.mislukt.email));
  await expect(page.getByText('Uitnodiging verstuurd naar')).toHaveCount(0);
  expect(csp).toStrictEqual([]);
});
