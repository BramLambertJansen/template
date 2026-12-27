import { afterAll, describe, expect, test } from 'vitest';
import { type Browser, freshTotp } from './harness.ts';
import {
  createSessionReadTestApp,
  expectUnreadable,
  FIRST,
  outcome,
  SESSION_COOKIE,
} from './session-read-failure-harness.ts';

// Spec accountstatus-en-laatste-login, "A session that cannot be read": verify-totp and verify-backup-code.
const t = createSessionReadTestApp();
afterAll(async () => {
  await t.close();
});

const verifyTotp = (browser: Browser, code: string) => browser.post('/api/auth/two-factor/verify-totp', { code });
const verifyBackupCode = (browser: Browser, code: string) =>
  browser.post('/api/auth/two-factor/verify-backup-code', { code });

// A blocked account whose session still exists, with an enrolment that no code has confirmed yet.
async function blockedInEnrolment() {
  const account = await t.account('user');
  const factor = await t.startEnrolment(account.browser);
  await t.block(account.userId);
  return { ...account, ...factor };
}

describe('a blocked session with an open enrolment while the first read fails', () => {
  test('account-lifecycle/AC-12: a correct TOTP code gives the 500 and TOTP stays off', async () => {
    const { browser, userId, uri } = await blockedInEnrolment();
    const before = await t.stateOf(userId);

    const { result, failed } = await t.withFailingReads(FIRST, () => verifyTotp(browser, freshTotp(uri)));

    expect(failed).toBe(1);
    await expectUnreadable(result);
    expect(await t.stateOf(userId)).toStrictEqual(before);
    expect(await t.userRows(userId)).toMatchObject([{ twoFactorEnabled: false }]);
  });

  test('account-lifecycle/AC-25: a correct backup code gives the 500 and the stored codes are unchanged', async () => {
    const { browser, userId, backupCode } = await blockedInEnrolment();
    const before = await t.stateOf(userId);

    const { result, failed } = await t.withFailingReads(FIRST, () => verifyBackupCode(browser, backupCode));

    expect(failed).toBe(1);
    await expectUnreadable(result);
    expect(await t.stateOf(userId)).toStrictEqual(before);
  });
});

// A user with TOTP and the mfa session of the enrolment.
async function enrolled() {
  const account = await t.account('user');
  const factor = await t.enrol(account.browser);
  return { ...account, ...factor };
}

describe('a usable session while reads fail', () => {
  test.each([1, 2, 3])(
    'account-lifecycle/AC-15: a used TOTP code, the first %i reads fail: the 500, then INVALID_CODE',
    async (count) => {
      const { browser, uri } = await enrolled();
      const code = freshTotp(uri);
      expect((await verifyTotp(browser, code)).status).toBe(200);
      const sameCookie = t.copyOf(browser);

      const { result, failed } = await t.withFailingReads(
        (call) => call <= count,
        () => verifyTotp(browser, code),
      );

      await expectUnreadable(result);
      // The first read and the one lookup of the guard: after that there is no further read.
      expect(failed).toBe(Math.min(count, 2));
      expect(await outcome(await verifyTotp(sameCookie, code))).toMatchObject([401, { code: 'INVALID_CODE' }]);
    },
  );

  test('account-lifecycle/AC-16: an unused backup code is not used up by the 500', async () => {
    const { browser, userId, email, backupCode } = await enrolled();
    const sameCookie = t.copyOf(browser);
    const stored = await t.factorRows(userId);
    expect(stored).toHaveLength(1);

    const { result, failed } = await t.withFailingReads(FIRST, () => verifyBackupCode(browser, backupCode));

    expect(failed).toBe(1);
    await expectUnreadable(result);
    expect(await t.factorRows(userId)).toStrictEqual(stored);
    const again = await outcome(await verifyBackupCode(sameCookie, backupCode));
    expect(again).toMatchObject([400, { code: 'VALIDATION', message: 'Only during sign-in' }]);
    // Not claimed either: the code still signs in.
    expect((await verifyBackupCode(await t.challenge(email), backupCode)).status).toBe(200);
  });

  test('account-lifecycle/AC-26: the 500 does not claim a new TOTP code', async () => {
    const { browser, userId, uri } = await enrolled();
    const sameCookie = t.copyOf(browser);
    const code = freshTotp(uri);
    const before = await t.stateOf(userId);

    const { result, failed } = await t.withFailingReads(FIRST, () => verifyTotp(browser, code));

    expect(failed).toBe(1);
    await expectUnreadable(result);
    expect(await t.stateOf(userId)).toStrictEqual(before);
    expect((await verifyTotp(sameCookie, code)).status).toBe(200);
  });
});

// TOTP on, then the session of that browser deleted or expired; returns the stale cookie and a waiting sign-in that
// carries it.
async function waitingWithStaleCookie(lose: (token: string) => Promise<void>) {
  const account = await t.account('user');
  const factor = await t.enrol(account.browser);
  const [session] = await t.sessionsOf(account.userId);
  const stale = account.browser.cookies.get(SESSION_COOKIE) ?? '';
  expect(stale).not.toBe('');
  await lose(session?.token ?? '');
  const login = await t.challenge(account.email);
  login.cookies.set(SESSION_COOKIE, stale);
  return { ...account, ...factor, login, stale };
}

async function expectUsableSession(browser: Browser, userId: string, stale: string): Promise<void> {
  expect(browser.cookies.get(SESSION_COOKIE)).not.toBe(stale);
  const session = await browser.get('/api/auth/get-session');
  expect(await session.json()).toMatchObject({ user: { id: userId } });
}

const STALE = [
  { kind: 'a deleted session', lose: t.deleteSession },
  { kind: 'an expired session', lose: t.expireSession },
];

describe('a second sign-in step with an old cookie', () => {
  test.each(STALE)('account-lifecycle/AC-19: $kind: a correct TOTP code signs in', async ({ lose }) => {
    const { login, uri, userId, stale } = await waitingWithStaleCookie(lose);

    const response = await login.post('/api/auth/two-factor/verify-totp', { code: freshTotp(uri) });

    expect(response.status).toBe(200);
    await expectUsableSession(login, userId, stale);
  });

  test.each(STALE)('account-lifecycle/AC-27: $kind: a correct backup code signs in', async ({ lose }) => {
    const { login, backupCode, userId, stale } = await waitingWithStaleCookie(lose);

    const response = await login.post('/api/auth/two-factor/verify-backup-code', { code: backupCode });

    expect(response.status).toBe(200);
    await expectUsableSession(login, userId, stale);
  });
});
