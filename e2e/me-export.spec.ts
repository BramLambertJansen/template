import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';
import { accountPaths } from '../src/shared/account.ts';

// Spec privacy, deel B (privacy/AC-10): the card "Mijn gegevens" on /account against the real stack (CSP on, axe at 375
// and 1280 px, checked download). The texts are in the spec verbatim ("Reuse and UX").
const exportBody = z.looseObject({
  formaat: z.literal(1),
  gemaakt: z.string(),
  kern: z.looseObject({
    account: z.looseObject({ naam: z.string(), email: z.string(), rol: z.string().nullable() }),
    sessies: z.array(z.looseObject({})),
    mails: z.array(z.looseObject({})),
    audit: z.array(z.looseObject({})),
  }),
  app: z.record(z.string(), z.unknown()),
});

// The local date (YYYY-MM-DD) as the browser uses it for the file name.
function localDate(at: Date): string {
  const month = String(at.getMonth() + 1).padStart(2, '0');
  const day = String(at.getDate()).padStart(2, '0');
  return `${String(at.getFullYear())}-${month}-${day}`;
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('privacy/AC-10: Gegevens downloaden geeft mijn-gegevens-<datum>.json met de export, de statusmelding en geen axe-schending', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  const user = await createAccount('user', { name: 'Dora Download' });
  await signIn(page, user);
  await page.goto(accountPaths.account);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mijn account');
  await expect(page.getByText('Mijn gegevens', { exact: true })).toBeVisible();
  await expect(page.getByText('Download alles wat deze app over jou bewaart, als JSON-bestand.')).toBeVisible();
  const button = page.getByRole('button', { name: 'Gegevens downloaden' });
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();

  const before = new Date();
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const after = new Date();

  expect([localDate(before), localDate(after)]).toContain(
    /^mijn-gegevens-(\d{4}-\d{2}-\d{2})\.json$/.exec(download.suggestedFilename())?.[1],
  );
  const body = exportBody.parse(JSON.parse(await readFile(await download.path(), 'utf8')));
  expect(body.kern.account).toMatchObject({ naam: 'Dora Download', email: user.email, rol: 'user' });
  expect(body.kern.sessies.length).toBeGreaterThanOrEqual(1);
  expect(Number.isNaN(Date.parse(body.gemaakt))).toBe(false);
  expect(Object.keys(body.app)).toContain('bestanden');

  await expect(page.getByRole('status').filter({ hasText: 'Je gegevens zijn gedownload.' })).toBeVisible();
  await axeAtBothWidths(page);
  expect(csp).toStrictEqual([]);
});
