import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, PASSWORD, freshTotpFor, type TestAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { createInvitedAccount, mailCount } from './support/rate-limit.ts';
import { accountPaths } from '../src/shared/account.ts';

// Rate limit against the real stack (spec rate-limit/AC-6): the real limit of `duur` (10 per 60 s), no test button or
// separate e2e limit. CSP on, axe at 375 and 1280 px with the RATE_LIMITED message visible.
const DUUR = 10;
const TOO_MANY = 'Te veel pogingen. Probeer het over een paar minuten opnieuw.';

async function signInAsAdmin(page: Page, admin: TestAccount): Promise<void> {
  await page.goto(accountPaths.login);
  await page.getByLabel('E-mailadres').fill(admin.email);
  await page.getByLabel('Wachtwoord').fill(PASSWORD);
  await page.getByRole('button', { name: 'Inloggen' }).click();
  await page.getByLabel('Code', { exact: true }).fill(freshTotpFor(admin.totpSecret ?? ''));
  await page.getByRole('button', { name: 'Bevestigen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('AC-6: na 10 keer "Opnieuw uitnodigen" geeft de 11e de melding, en er staan hooguit 10 mails in Mailpit (outbox)', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  // A new admin: its own counter, apart from other tests.
  const admin = await createAccount('admin', { totp: true });
  const invited = await createInvitedAccount();
  await signInAsAdmin(page, admin);
  await page.goto(accountPaths.accounts);
  // Spec accountbeheer-uitbreiding: "Opnieuw uitnodigen" is an item in the row's menu "Acties voor {naam}".
  const actions = page
    .getByRole('row')
    .filter({ hasText: invited.email })
    .getByRole('button', { name: 'Acties voor Nog Niet Actief' });

  const statuses: number[] = [];
  for (let i = 0; i <= DUUR; i += 1) {
    await actions.click();
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/reinvite')),
      page.getByRole('menuitem', { name: 'Opnieuw uitnodigen', exact: true }).click(),
    ]);
    statuses.push(response.status());
    await expect(actions).toBeEnabled();
  }

  expect(statuses).toStrictEqual([...Array.from({ length: DUUR }, () => 200), 429]);
  await expect(page.getByRole('alert')).toHaveText(TOO_MANY);
  // Changed by spec mail-outbox (deel B): a reinvite puts a row in the outbox and adds none while one is pending
  // (outbox/AC-7); so the number of mails depends on the timing of the worker: at least one, at most 10.
  await expect.poll(() => mailCount(invited.email), { timeout: 15_000 }).toBeGreaterThan(0);
  // Let one worker round (5 s) pass: after that the row is sent and no late mail follows the refused attempt.
  await page.waitForTimeout(7000);
  const settled = await mailCount(invited.email);
  expect(settled).toBeLessThanOrEqual(DUUR);
  await page.waitForTimeout(500);
  expect(await mailCount(invited.email)).toBe(settled);

  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole('alert')).toHaveText(TOO_MANY);
    await scanAxe(page);
  }
  expect(csp).toStrictEqual([]);
});
