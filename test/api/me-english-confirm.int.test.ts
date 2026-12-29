import { afterAll, describe, expect, test } from 'vitest';
import { mailTexts } from '../../src/core/api/mail/texts.ts';
import { type Browser, uniqueEmail } from '../auth/harness.ts';
import { confirmTokenFrom, countMails, createAccountTestApp, json, waitForMail } from './account-harness.ts';

// Spec eigen-account, AC-50 and AC-51 (ADR 0116, OV-10): the confirmation of an email change has the English path
// /api/me/email/confirm and the answer { step: 'old' | 'new' }; the old path is gone (hard switch, no alias). Real
// database, Better Auth and Mailpit (`pnpm test:db`).
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

const confirm = (browser: Browser, token: string) => t.call(browser, 'POST /api/me/email/confirm', { token });

// A signed-in user who requested a change, with the token of step 1.
async function requestedChange() {
  const account = await t.account('user');
  const newEmail = uniqueEmail('new');
  const requested = await t.call(account.browser, 'POST /api/auth/change-email', { newEmail });
  expect(requested.status).toBe(200);
  const mail = await waitForMail(account.email, mailTexts.confirmOld.subject);
  return { ...account, newEmail, token: confirmTokenFrom(mail.text) };
}

async function addressOf(userId: string): Promise<string | undefined> {
  const { rows } = await t.authDb.query<{ email: string }>('select email from "user" where id = $1', [userId]);
  return rows[0]?.email;
}

describe('eigen-account: English names of the email confirmation', () => {
  test('eigen-account/AC-50: both links on /api/me/email/confirm answer { step: old } and { step: new }, then the address has changed', async () => {
    const { browser, userId, email, newEmail, token } = await requestedChange();

    const first = await confirm(browser, token);

    expect([first.status, await json(first)]).toStrictEqual([200, { step: 'old' }]);
    expect(await addressOf(userId)).toBe(email);
    const mail = await waitForMail(newEmail, mailTexts.verifyNew.subject);

    const second = await confirm(browser, confirmTokenFrom(mail.text));

    expect([second.status, await json(second)]).toStrictEqual([200, { step: 'new' }]);
    expect(await addressOf(userId)).toBe(newEmail);
  });

  test('eigen-account/AC-51: the old path /api/me/email/bevestigen is 404 NOT_FOUND, sends no mail and leaves the link usable', async () => {
    const { browser, newEmail, token } = await requestedChange();

    const old = await t.call(browser, 'POST /api/me/email/bevestigen', { token });

    expect([old.status, await json(old)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
    // Read before the new path is used, so a mail here can only come from the old one.
    expect(await countMails(newEmail)).toBe(0);

    const renewed = await confirm(browser, token);

    expect([renewed.status, await json(renewed)]).toStrictEqual([200, { step: 'old' }]);
    await waitForMail(newEmail, mailTexts.verifyNew.subject);
  });
});
