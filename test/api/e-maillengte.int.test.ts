import { mailTexts } from '../../src/core/api/mail/texts.ts';
import { afterAll, describe, expect, test } from 'vitest';
import { MAX_EMAIL_LENGTH } from '../../src/core/shared/limits.ts';
import { Browser } from '../auth/harness.ts';
import { countMails, createAccountTestApp, json, mailCountNow, waitForMail } from './account-harness.ts';

// Spec e-maillengte: /change-email refuses a new address above MAX_EMAIL_LENGTH, after the session requirements and
// before the address-taken response. Real database, Better Auth and Mailpit (`pnpm test:db`).
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

const SUBJECT_OLD = mailTexts.confirmOld.subject;
const SUBJECT_TAKEN = mailTexts.addressTaken.subject;

// Valid per RFC 5321 on every component (local part 64, labels ≤ 63), so only the total length hits the limit.
let counter = 0;
function emailOfLength(length: number): string {
  counter += 1;
  const local = `long-${String(Date.now())}-${String(counter)}-`.padEnd(64, 'a');
  const prefix = `${local}@${'b'.repeat(63)}.${'c'.repeat(63)}.`;
  const suffix = '.test';
  return `${prefix}${'d'.repeat(length - prefix.length - suffix.length)}${suffix}`;
}

async function requestChange(browser: Browser, newEmail: string): Promise<Response> {
  return t.call(browser, 'POST /api/auth/change-email', { newEmail });
}

describe('POST /api/auth/change-email: maximum length of the new address', () => {
  test('the test addresses have exactly the intended length', () => {
    expect(emailOfLength(MAX_EMAIL_LENGTH)).toHaveLength(254);
    expect(emailOfLength(MAX_EMAIL_LENGTH + 1)).toHaveLength(255);
  });

  test('e-maillengte/AC-1: 255 characters: 400 VALIDATION, no mail and the address stays the same', async () => {
    const { browser, email } = await t.account('user');
    const tooLong = emailOfLength(MAX_EMAIL_LENGTH + 1);
    const before = await mailCountNow(email);

    const response = await requestChange(browser, tooLong);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
    expect(await countMails(email)).toBe(before);
    expect(await countMails(tooLong)).toBe(0);
    expect(await json(await browser.get('/api/me'))).toMatchObject({ email });
  });

  test('e-maillengte/AC-2: exactly 254 characters: 200 and the confirmation mail to the old address', async () => {
    const { browser, email } = await t.account('user');
    const longest = emailOfLength(MAX_EMAIL_LENGTH);

    const response = await requestChange(browser, longest);

    expect([response.status, await json(response)]).toStrictEqual([200, { status: true }]);
    expect((await waitForMail(email, SUBJECT_OLD)).text).toContain(longest);
  });

  test('e-maillengte/AC-3: a too long address that is already taken: 400 VALIDATION and no neutral mail', async () => {
    const { browser, email } = await t.account('user');
    const taken = emailOfLength(MAX_EMAIL_LENGTH + 1);
    // Create directly, without an invitation mail: that would go to an address above the SMTP path limit.
    await (
      await t.auth.$context
    ).internalAdapter.createUser({ name: 'Other', email: taken, emailVerified: false }, { method: 'admin' });
    const before = await mailCountNow(email);

    const response = await requestChange(browser, taken);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
    expect(await countMails(email, SUBJECT_TAKEN)).toBe(0);
    expect(await mailCountNow(email)).toBe(before);
  });

  test('e-maillengte/AC-4: a session that is not fresh goes before the length: 403 SESSION_NOT_FRESH', async () => {
    const { browser, userId } = await t.account('user');
    const [session] = await t.sessionsOf(userId);
    await t.ageSession(session?.token ?? '', 11 * 60);

    const response = await requestChange(browser, emailOfLength(MAX_EMAIL_LENGTH + 1));

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'SESSION_NOT_FRESH' }]);
  });

  test('e-maillengte/AC-4: TOTP with a password session goes before the length: 403 MFA_REQUIRED', async () => {
    const { browser, userId } = await t.account('user');
    await t.enableTotp(browser);
    await t.authDb.query(`update session set session_strength = 'password' where "userId" = $1`, [userId]);

    const response = await requestChange(browser, emailOfLength(MAX_EMAIL_LENGTH + 1));

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
  });

  test('e-maillengte/AC-4: without a session 401 goes before the length', async () => {
    const response = await requestChange(new Browser(t.app), emailOfLength(MAX_EMAIL_LENGTH + 1));

    expect(response.status).toBe(401);
  });
});
