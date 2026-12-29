import { mailTexts } from '../../src/core/api/mail/texts.ts';
import { afterAll, describe, expect, test } from 'vitest';
import { SESSION_ABSOLUTE_SECONDS } from '../../src/core/shared/limits.ts';
import {
  confirmTokenFrom,
  countMails,
  mailCountNow,
  NEW_PASSWORD,
  PASSWORD,
  waitForMail,
} from '../api/account-harness.ts';
import { Browser, inviteAndSend, latestMailTo, tokenFrom, uniqueEmail } from './harness.ts';
import {
  createSessionReadTestApp,
  EVERY,
  expectUnreadable,
  FIRST,
  outcome,
  SESSION_COOKIE,
} from './session-read-failure-harness.ts';

// Spec accountstatus-en-laatste-login, "A session that cannot be read": the guard itself. The second factor paths are in
// session-read-failure-second-factor.int.test.ts.
const t = createSessionReadTestApp();
afterAll(async () => {
  await t.close();
});

const SUBJECT_OLD = mailTexts.confirmOld.subject;
const SUBJECT_NEW = mailTexts.verifyNew.subject;

const changePassword = (browser: Browser) =>
  browser.post('/api/auth/change-password', {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    revokeOtherSessions: true,
  });

interface Action {
  readonly path: string;
  readonly totp: boolean;
  readonly body: (newEmail: string) => Record<string, unknown>;
}

const password = () => ({ password: PASSWORD });

const ACTIONS: readonly Action[] = [
  { path: '/two-factor/enable', totp: false, body: password },
  { path: '/two-factor/disable', totp: true, body: password },
  { path: '/two-factor/get-totp-uri', totp: true, body: password },
  { path: '/two-factor/generate-backup-codes', totp: true, body: password },
  {
    path: '/change-password',
    totp: false,
    body: () => ({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD, revokeOtherSessions: true }),
  },
  { path: '/change-email', totp: false, body: (newEmail) => ({ newEmail }) },
];

async function blockedFor(action: Action) {
  const account = await t.account('user');
  if (action.totp) await t.enrol(account.browser);
  await t.block(account.userId);
  return account;
}

describe('a blocked session while the first read fails', () => {
  test.each(ACTIONS)('account-lifecycle/AC-11: $path gives the 500 and changes nothing', async (action) => {
    const { browser, email, userId } = await blockedFor(action);
    const newEmail = uniqueEmail('unread');
    const before = await t.stateOf(userId);
    const mails = await mailCountNow(email);

    const { result, failed } = await t.withFailingReads(FIRST, () =>
      browser.post(`/api/auth${action.path}`, action.body(newEmail)),
    );

    expect(failed).toBe(1);
    await expectUnreadable(result);
    expect(await t.stateOf(userId)).toStrictEqual(before);
    expect(await countMails(email)).toBe(mails);
  });
});

async function withOneSession(role = 'user') {
  const account = await t.account(role);
  const [session] = await t.sessionsOf(account.userId);
  return { ...account, token: session?.token ?? '' };
}

const REJECTIONS = [
  {
    kind: 'deactivated account',
    reject: async (userId: string) => {
      await t.migrator.query('update better_auth."user" set deactivated_at = now() where id = $1', [userId]);
    },
  },
  {
    kind: 'session older than 7 days',
    reject: async (_userId: string, token: string) => {
      await t.ageSession(token, SESSION_ABSOLUTE_SECONDS + 1);
    },
  },
  {
    kind: 'session with an old session_version',
    reject: async (userId: string) => {
      await t.migrator.query('update better_auth."user" set session_version = session_version + 1 where id = $1', [
        userId,
      ]);
    },
  },
];

describe('a rejected session while the first read fails', () => {
  test.each(REJECTIONS)('account-lifecycle/AC-13: $kind: the 500 and no twoFactor row', async ({ reject }) => {
    const { browser, userId, token } = await withOneSession();
    await reject(userId, token);
    const sameCookie = t.copyOf(browser);

    const { result, failed } = await t.withFailingReads(FIRST, () =>
      browser.post('/api/auth/two-factor/enable', { password: PASSWORD }),
    );

    expect(failed).toBe(1);
    await expectUnreadable(result);
    expect(await t.factorRows(userId)).toStrictEqual([]);
    // The session really was rejected: with working reads it gets the 401.
    const again = await sameCookie.post('/api/auth/two-factor/enable', { password: PASSWORD });
    expect(await outcome(again)).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });

  test('account-lifecycle/AC-14: the same cookie with working reads then gives 401 and the row is gone', async () => {
    const { browser, userId } = await withOneSession();
    await t.block(userId);
    const sameCookie = t.copyOf(browser);

    const first = await t.withFailingReads(FIRST, () =>
      browser.post('/api/auth/two-factor/enable', { password: PASSWORD }),
    );

    expect(first.failed).toBe(1);
    await expectUnreadable(first.result);
    expect(await t.sessionRows(userId)).toHaveLength(1);
    const again = await sameCookie.post('/api/auth/two-factor/enable', { password: PASSWORD });
    expect(await outcome(again)).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
    expect(await t.sessionRows(userId)).toStrictEqual([]);
  });
});

describe('a usable session while the first read fails', () => {
  test('account-lifecycle/AC-17: change-password: the 500, nothing changed, and the same request then works', async () => {
    const { browser, userId } = await t.account('user');
    const sameCookie = t.copyOf(browser);
    const before = await t.stateOf(userId);

    const { result, failed } = await t.withFailingReads(FIRST, () => changePassword(browser));

    expect(failed).toBe(1);
    await expectUnreadable(result);
    expect(await t.stateOf(userId)).toStrictEqual(before);
    expect((await changePassword(sameCookie)).status).toBe(200);
  });
});

// The last character class of a cookie does not matter here: the first character of the signature is replaced.
function withWrongSignature(value: string): string {
  const start = value.indexOf('.') + 1;
  const other = value.charAt(start) === 'A' ? 'B' : 'A';
  return `${value.slice(0, start)}${other}${value.slice(start + 1)}`;
}

// Each case leaves the browser without a session, its own way.
const NO_SESSION = [
  {
    kind: 'no cookie',
    lose: (browser: Browser) => {
      browser.cookies.delete(SESSION_COOKIE);
      return Promise.resolve();
    },
  },
  {
    kind: 'a cookie with a wrong signature',
    lose: (browser: Browser) => {
      browser.cookies.set(SESSION_COOKIE, withWrongSignature(browser.cookies.get(SESSION_COOKIE) ?? ''));
      return Promise.resolve();
    },
  },
  { kind: 'a cookie of a deleted session', lose: (_browser: Browser, token: string) => t.deleteSession(token) },
  { kind: 'a cookie of an expired session', lose: (_browser: Browser, token: string) => t.expireSession(token) },
];

const NO_SESSION_PATHS = ['/two-factor/enable', '/change-password'];
const NO_SESSION_CASES = NO_SESSION.flatMap((testCase) => NO_SESSION_PATHS.map((path) => ({ ...testCase, path })));

describe('no session while reading works', () => {
  test.each(NO_SESSION_CASES)('account-lifecycle/AC-18: $kind on $path: 401 as before', async ({ lose, path }) => {
    const { browser, token } = await withOneSession();
    await lose(browser, token);

    const response = await browser.post(`/api/auth${path}`, {
      password: PASSWORD,
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });

    expect(await outcome(response)).toMatchObject([401, { code: 'UNAUTHORIZED' }]);
  });
});

async function invitationToken(): Promise<string> {
  const email = uniqueEmail('invited');
  await inviteAndSend(t.auth, { name: 'Invited', email });
  return tokenFrom((await latestMailTo(email)).text);
}

const RECOVERY = [
  {
    path: '/sign-in/email',
    body: (email: string) => Promise.resolve({ email, password: PASSWORD }),
  },
  { path: '/reset-password', body: async () => ({ token: await invitationToken(), newPassword: NEW_PASSWORD }) },
  { path: '/sign-out', body: () => Promise.resolve({}) },
];

describe('every read fails', () => {
  test.each(RECOVERY)('account-lifecycle/AC-20: $path still gives 200', async ({ path, body }) => {
    const { browser, email } = await t.account('user');
    const input = await body(email);
    const sameCookie = t.copyOf(browser);

    // The get-session afterwards proves that the reads of this block really failed.
    const { result, failed } = await t.withFailingReads(EVERY, async () => {
      const recovery = await browser.post(`/api/auth${path}`, input);
      return { recovery, session: await sameCookie.get('/api/auth/get-session') };
    });

    expect(result.recovery.status).toBe(200);
    expect(failed).toBeGreaterThan(0);
    expect(result.session.status).toBe(500);
  });

  test('account-lifecycle/AC-20: get-session with a live cookie gives the 500', async () => {
    const { browser, userId } = await t.account('user');

    const { result, failed } = await t.withFailingReads(EVERY, () => browser.get('/api/auth/get-session'));

    expect(failed).toBeGreaterThan(0);
    await expectUnreadable(result);
    expect(await t.sessionRows(userId)).toHaveLength(1);
  });
});

const confirm = (browser: Browser, token: string) => t.call(browser, 'POST /api/me/email/confirm', { token });

async function requestedChange() {
  const account = await t.account('user');
  const newEmail = uniqueEmail('new');
  const request = await t.call(account.browser, 'POST /api/auth/change-email', { newEmail });
  expect(request.status).toBe(200);
  const first = confirmTokenFrom((await waitForMail(account.email, SUBJECT_OLD)).text);
  return { ...account, newEmail, first };
}

// The first read of this request is that of the API gateway; the second is the first one of verifyEmail.
const FIRST_OF_VERIFY = (call: number): boolean => call === 2;

async function expectRefusedTwice(browser: Browser, token: string): Promise<void> {
  const { result, failed } = await t.withFailingReads(FIRST_OF_VERIFY, () => confirm(browser, token));
  expect(failed).toBe(1);
  expect(await outcome(result)).toMatchObject([409, { code: 'EMAIL_LINK_INVALID' }]);
  expect(await outcome(await confirm(browser, token))).toMatchObject([409, { code: 'EMAIL_LINK_INVALID' }]);
}

describe('confirming an email change while the first read of verifyEmail fails', () => {
  test('account-lifecycle/AC-21: step 2: EMAIL_LINK_INVALID, address unchanged, link used up', async () => {
    const { browser, email, newEmail, userId, first } = await requestedChange();
    expect((await confirm(browser, first)).status).toBe(200);
    const second = confirmTokenFrom((await waitForMail(newEmail, SUBJECT_NEW)).text);

    await expectRefusedTwice(browser, second);

    expect(await t.userRows(userId)).toMatchObject([{ email }]);
  });

  test('account-lifecycle/AC-28: step 1: EMAIL_LINK_INVALID and no mail to the new address', async () => {
    const { browser, email, newEmail, userId, first } = await requestedChange();

    await expectRefusedTwice(browser, first);

    expect(await countMails(newEmail)).toBe(0);
    expect(await t.userRows(userId)).toMatchObject([{ email }]);
  });
});
