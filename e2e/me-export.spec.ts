import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { clientIpHeaders, createAccount } from './support/accounts.ts';
import { collectCspViolations } from './support/axe.ts';
import { axeAtBothWidths, signIn } from './support/eigen-account.ts';
import { accountPaths } from '../src/shared/account.ts';
import { copy } from '../src/web/copy/ui.ts';

// Spec privacy, deel B (privacy/AC-10): the card with the export on /account against the real stack (CSP on, axe at 375
// and 1280 px, checked download). The texts are in the spec verbatim ("Reuse and UX").
const exportBody = z.looseObject({
  format: z.literal(2),
  createdAt: z.string(),
  core: z.looseObject({
    account: z.looseObject({ name: z.string(), email: z.string(), role: z.string().nullable() }),
    sessions: z.array(z.looseObject({})),
    mails: z.array(z.looseObject({})),
    audit: z.array(z.looseObject({})),
  }),
  app: z.record(z.string(), z.unknown()),
});
const texts = copy.account.export;

// The local date (YYYY-MM-DD) as the browser uses it for the file name.
function localDate(at: Date): string {
  const month = String(at.getMonth() + 1).padStart(2, '0');
  const day = String(at.getDate()).padStart(2, '0');
  return `${String(at.getFullYear())}-${month}-${day}`;
}

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(clientIpHeaders());
});

test('privacy/AC-10: Download data gives my-data-<date>.json with the export, the status notice and no axe violation', async ({
  page,
}) => {
  const csp = collectCspViolations(page);
  const user = await createAccount('user', { name: 'Dora Download' });
  await signIn(page, user);
  await page.goto(accountPaths.account);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(copy.account.title);
  await expect(page.getByText(texts.title, { exact: true })).toBeVisible();
  await expect(page.getByText(texts.description, { exact: true })).toBeVisible();
  const button = page.getByRole('button', { name: texts.download, exact: true });
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();

  const before = new Date();
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const after = new Date();

  expect([texts.filename(localDate(before)), texts.filename(localDate(after))]).toContain(download.suggestedFilename());
  const body = exportBody.parse(JSON.parse(await readFile(await download.path(), 'utf8')));
  expect(body.core.account).toMatchObject({ name: 'Dora Download', email: user.email, role: 'user' });
  expect(body.core.sessions.length).toBeGreaterThanOrEqual(1);
  expect(Number.isNaN(Date.parse(body.createdAt))).toBe(false);

  await expect(page.getByRole('status').filter({ hasText: texts.done })).toBeVisible();
  await axeAtBothWidths(page);
  expect(csp).toStrictEqual([]);
});
