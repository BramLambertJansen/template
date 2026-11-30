import { expect, test, type Page } from '@playwright/test';
import { clientIpHeaders, createAccount, PASSWORD, freshTotpFor, type TestAccount } from './support/accounts.ts';
import { collectCspViolations, scanAxe } from './support/axe.ts';
import { createInvitedAccount, mailCount } from './support/rate-limit.ts';

// Rate limit tegen de echte stack (spec rate-limit/AC-6): de echte grens van `duur` (10 per 60 s), geen testknop of
// aparte e2e-grens. CSP aan, axe op 375 en 1280 px met de melding van RATE_LIMITED zichtbaar.
const DUUR = 10;
const TOO_MANY = 'Te veel pogingen. Probeer het over een paar minuten opnieuw.';

async function signInAsAdmin(page: Page, admin: TestAccount): Promise<void> {
  await page.goto('/login');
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
  // Een nieuwe admin: een eigen teller, los van andere tests.
  const admin = await createAccount('admin', { totp: true });
  const invited = await createInvitedAccount();
  await signInAsAdmin(page, admin);
  await page.goto('/admin/accounts');
  // Spec accountbeheer-uitbreiding: "Opnieuw uitnodigen" is een item in het menu "Acties voor {naam}" van de rij.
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
  // Gewijzigd door spec mail-outbox (deel B): een herinvite zet een rij in de outbox en voegt er geen toe zolang er een
  // wachtende staat (outbox/AC-7); het aantal mails hangt dus van de timing van de worker af: minstens een, hooguit 10.
  await expect.poll(() => mailCount(invited.email), { timeout: 15_000 }).toBeGreaterThan(0);
  // Eén workerronde (5 s) laten verlopen: daarna staat de rij verstuurd en komt er geen late mail na de geweigerde poging.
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
