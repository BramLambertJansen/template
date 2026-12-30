import { expect, test } from '@playwright/test';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { signIn } from './support/own-account.ts';
import { createInvitedAccount, mailCount } from './support/rate-limit.ts';
import { accountPaths } from '../src/shared/account.ts';
import { RATE_LIMITS } from '../src/shared/limits.ts';
import { errorTexts } from '../src/web/copy/errors.ts';
import { copy } from '../src/web/copy/ui.ts';

// Rate limit against the real stack (spec rate-limit/AC-6): the real `expensive` limit of the app (10 per 60 s here), no test
// button or separate e2e limit. CSP on, axe at 375 and 1280 px with the RATE_LIMITED message visible.
const EXPENSIVE_LIMIT = RATE_LIMITS.expensive;

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('AC-6: after 10 times "Invite again" the 11th gives the notice, and there are at most 10 mails in Mailpit (outbox)', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  // A new admin: its own counter, apart from other tests.
  const admin = await createAccount('admin', { totp: true });
  const invited = await createInvitedAccount();
  await signIn(page, admin);
  await page.goto(accountPaths.accounts);
  // Spec accountbeheer-uitbreiding: the re-invitation is an item in the action menu of the row.
  const actions = page
    .getByRole('row')
    .filter({ hasText: invited.email })
    .getByRole('button', { name: copy.accounts.rowActions('Not Yet Active'), exact: true });

  const statuses: number[] = [];
  for (let i = 0; i <= EXPENSIVE_LIMIT; i += 1) {
    await actions.click();
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/reinvite')),
      page.getByRole('menuitem', { name: copy.accounts.reinvite, exact: true }).click(),
    ]);
    statuses.push(response.status());
    await expect(actions).toBeEnabled();
  }

  expect(statuses).toStrictEqual([...Array.from({ length: EXPENSIVE_LIMIT }, () => 200), 429]);
  await expect(page.getByRole('alert')).toHaveText(errorTexts.RATE_LIMITED);
  // Changed by spec mail-outbox (deel B): a reinvite puts a row in the outbox and adds none while one is pending
  // (outbox/AC-7); so the number of mails depends on the timing of the worker: at least one, at most the limit.
  await expect.poll(() => mailCount(invited.email), { timeout: 15_000 }).toBeGreaterThan(0);
  // Let one worker round (5 s) pass: after that the row is sent and no late mail follows the refused attempt.
  await page.waitForTimeout(7000);
  const settled = await mailCount(invited.email);
  expect(settled).toBeLessThanOrEqual(EXPENSIVE_LIMIT);
  await page.waitForTimeout(500);
  expect(await mailCount(invited.email)).toBe(settled);

  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole('alert')).toHaveText(errorTexts.RATE_LIMITED);
    await scanAxe(page);
  }
  expect(csp).toStrictEqual([]);
});
