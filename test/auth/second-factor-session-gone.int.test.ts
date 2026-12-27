import { afterAll, expect, test, vi } from 'vitest';
import { NEW_PASSWORD, PASSWORD } from '../api/account-harness.ts';
import { type Browser, freshTotp, totp } from './harness.ts';
import { createSessionReadTestApp, outcome, SESSION_COOKIE } from './session-read-failure-harness.ts';

// Spec accountstatus-en-laatste-login, "A second step that started with a session": verify-totp with the live session of
// account A and the waiting sign-in of account U in one browser. Real app, Better Auth and database; only the moment
// between the first and the second session read of the request is chosen.
const t = createSessionReadTestApp();
afterAll(async () => {
  await t.close();
});

const verifyTotp = (browser: Browser, code: string) => browser.post('/api/auth/two-factor/verify-totp', { code });

// Runs the action just before the second findSession of the request. Reads made by the action itself are not counted.
async function atSecondRead(act: () => Promise<void>, run: () => Promise<Response>) {
  const { internalAdapter } = await t.auth.$context;
  const read = internalAdapter.findSession.bind(internalAdapter);
  let reads = 0;
  let acting = false;
  const spy = vi.spyOn(internalAdapter, 'findSession').mockImplementation(async (token) => {
    if (acting) return read(token);
    reads += 1;
    if (reads === 2) {
      acting = true;
      try {
        await act();
      } finally {
        acting = false;
      }
    }
    return read(token);
  });
  try {
    const response = await run();
    return { response, reads };
  } finally {
    spy.mockRestore();
  }
}

// What a sign-out in another tab does, between the two reads. Checked after the request: Better Auth turns an error
// thrown inside findSession into "no session", so an assertion in there could not fail the test.
async function verifyWhileSigningOut(a: { browser: Browser; userId: string }, waiting: Browser, code: string) {
  const otherTab = t.copyOf(a.browser);
  expect(await t.sessionRows(a.userId)).toHaveLength(1);
  const seen: unknown[] = [];
  const { response, reads } = await atSecondRead(
    async () => {
      const signOut = await otherTab.post('/api/auth/sign-out');
      seen.push(signOut.status, await t.sessionRows(a.userId));
    },
    () => verifyTotp(waiting, code),
  );
  expect(seen).toStrictEqual([200, []]);
  expect(reads).toBeGreaterThanOrEqual(2);
  return response;
}

// The waiting sign-in of U in a browser that also holds the session cookie of A.
async function withSessionOf(a: { browser: Browser }, email: string): Promise<Browser> {
  const waiting = await t.challenge(email);
  const cookie = a.browser.cookies.get(SESSION_COOKIE) ?? '';
  expect(cookie).not.toBe('');
  expect([...waiting.cookies.keys()].some((name) => name.endsWith('two_factor'))).toBe(true);
  waiting.cookies.set(SESSION_COOKIE, cookie);
  return waiting;
}

// A is a signed-in user, U has TOTP on (and the session of that enrolment).
async function pair(role = 'user') {
  const a = await t.account(role);
  const u = await t.account('user');
  const factor = await t.enrol(u.browser);
  return { a, u: { ...u, ...factor } };
}

// U signs in completely with this code, in a browser of its own: the code is then used.
async function useCode(email: string, code: string): Promise<void> {
  expect((await verifyTotp(await t.challenge(email), code)).status).toBe(200);
}

// The 401 of the spec: UNAUTHENTICATED, no session cookie and no new session row for U.
async function expectRefused(response: Response, userId: string, before: unknown[]): Promise<void> {
  const cookies = response.headers.getSetCookie().filter((line) => line.startsWith(`${SESSION_COOKIE}=`));
  expect(await outcome(response)).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  expect(cookies.filter((line) => !/max-age=0/i.test(line))).toStrictEqual([]);
  expect(await t.sessionRows(userId)).toStrictEqual(before);
}

test('account-lifecycle/AC-29: a used code and the session of A disappears: the 401', async () => {
  const { a, u } = await pair();
  const code = freshTotp(u.uri);
  await useCode(u.email, code);
  const waiting = await withSessionOf(a, u.email);
  const before = await t.sessionRows(u.userId);
  expect(before).toHaveLength(2);

  const response = await verifyWhileSigningOut(a, waiting, code);

  await expectRefused(response, u.userId, before);
});

// U changes the password from another signed-in browser, which raises session_version.
async function changePassword(u: { email: string; userId: string; backupCode: string }): Promise<void> {
  const version = async () => {
    const result = await t.migrator.query<{ session_version: number }>(
      'select session_version from better_auth."user" where id = $1',
      [u.userId],
    );
    return result.rows[0]?.session_version ?? Number.NaN;
  };
  const other = await t.challenge(u.email);
  const signIn = await other.post('/api/auth/two-factor/verify-backup-code', { code: u.backupCode });
  expect(signIn.status).toBe(200);
  const before = await version();
  const change = await other.post('/api/auth/change-password', {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    revokeOtherSessions: true,
  });
  expect(change.status).toBe(200);
  expect(await version()).toBeGreaterThan(before);
}

test('account-lifecycle/AC-30: a sign-in from before a password change and the session of A disappears: the 401', async () => {
  const { a, u } = await pair();
  const waiting = await withSessionOf(a, u.email);
  await changePassword(u);
  const before = await t.sessionRows(u.userId);
  expect(before).toHaveLength(1);

  const response = await verifyWhileSigningOut(a, waiting, freshTotp(u.uri));

  await expectRefused(response, u.userId, before);
});

test('account-lifecycle/AC-31: a used code and a failing second read: the 401 and the session of A stays', async () => {
  const { a, u } = await pair();
  const code = freshTotp(u.uri);
  await useCode(u.email, code);
  const waiting = await withSessionOf(a, u.email);
  const before = await t.sessionRows(u.userId);
  const sessionsOfA = await t.sessionRows(a.userId);
  expect(sessionsOfA).toHaveLength(1);

  let failed = 0;
  const { response, reads } = await atSecondRead(
    () => {
      failed += 1;
      return Promise.reject(new Error('the session store is away'));
    },
    () => verifyTotp(waiting, code),
  );

  expect([failed, reads >= 2]).toStrictEqual([1, true]);
  await expectRefused(response, u.userId, before);
  expect(await t.sessionRows(a.userId)).toStrictEqual(sessionsOfA);
});

test('account-lifecycle/AC-32: a valid sign-in and code, the session of A disappears: the 401, then 200', async () => {
  const { a, u } = await pair();
  const waiting = await withSessionOf(a, u.email);
  const before = await t.sessionRows(u.userId);
  expect(before).toHaveLength(1);
  const code = freshTotp(u.uri);

  const response = await verifyWhileSigningOut(a, waiting, code);

  await expectRefused(response, u.userId, before);
  waiting.cookies.delete(SESSION_COOKIE);
  expect(await outcome(await verifyTotp(waiting, code))).toMatchObject([401, { code: 'INVALID_TWO_FACTOR_COOKIE' }]);
  await useCode(u.email, code);
  expect(await t.sessionRows(u.userId)).toHaveLength(2);
});

async function lifecycleState(userId: string) {
  const user = await t.migrator.query<{ last_login_at: Date | null; session_version: number }>(
    'select last_login_at, session_version from better_auth."user" where id = $1',
    [userId],
  );
  return { user: user.rows, factor: await t.factorRows(userId), sessions: await t.sessionRows(userId) };
}

test('account-lifecycle/AC-33: A is an admin without TOTP: the 401 and nothing of U changes', async () => {
  const { a, u } = await pair('admin');
  expect(await t.userRows(a.userId)).not.toMatchObject([{ twoFactorEnabled: true }]);
  expect(await t.factorRows(a.userId)).toStrictEqual([]);
  const waiting = await withSessionOf(a, u.email);
  const before = await lifecycleState(u.userId);
  expect(before.sessions).toHaveLength(1);
  expect(before.user[0]?.last_login_at).toBeInstanceOf(Date);
  const failedCodes = await t.authDb.query<{ count: number }>(
    'select coalesce("failedVerificationCount", 0) as count from "twoFactor" where "userId" = $1',
    [u.userId],
  );
  expect(failedCodes.rows).toStrictEqual([{ count: 0 }]);

  const response = await verifyWhileSigningOut(a, waiting, freshTotp(u.uri));

  await expectRefused(response, u.userId, before.sessions);
  expect(await lifecycleState(u.userId)).toStrictEqual(before);
  const other = await u.browser.get('/api/auth/get-session');
  expect(await other.json()).toMatchObject({ user: { id: u.userId } });
});

// 200, the session cookie (still or again) belongs to A, and U has no new session row. Both reads are of A's session.
async function expectStepOfA(waiting: Browser, uri: string, ids: { a: string; u: string }): Promise<void> {
  const before = await t.sessionRows(ids.u);
  expect(before).toHaveLength(1);
  const response = await verifyTotp(waiting, freshTotp(uri));

  expect(response.status).toBe(200);
  const session = await waiting.get('/api/auth/get-session');
  expect(await session.json()).toMatchObject({ user: { id: ids.a } });
  expect(await t.sessionRows(ids.u)).toStrictEqual(before);
  expect(await t.userRows(ids.a)).toMatchObject([{ twoFactorEnabled: true }]);
}

test('account-lifecycle/AC-34: A turning TOTP on keeps working next to a waiting sign-in of U', async () => {
  const { a, u } = await pair();
  const factor = await t.startEnrolment(a.browser);
  expect(await t.userRows(a.userId)).toMatchObject([{ twoFactorEnabled: false }]);
  const waiting = await withSessionOf(a, u.email);

  await expectStepOfA(waiting, factor.uri, { a: a.userId, u: u.userId });
});

test('account-lifecycle/AC-35: a step-up of A keeps working next to a waiting sign-in of U', async () => {
  const { a, u } = await pair();
  const factor = await t.enrol(a.browser);
  const waiting = await withSessionOf(a, u.email);

  await expectStepOfA(waiting, factor.uri, { a: a.userId, u: u.userId });
});

// A code outside the accepted window.
function wrongCode(uri: string): string {
  const accepted = [-30_000, 0, 30_000, 60_000].map((offset) => totp(uri, Date.now() + offset));
  const code = ['000000', '111111', '222222', '333333', '444444'].find((value) => !accepted.includes(value));
  return code ?? '555555';
}

test('account-lifecycle/AC-36: a wrong code: INVALID_CODE and the sign-in of U keeps waiting', async () => {
  const { a, u } = await pair();
  const waiting = await withSessionOf(a, u.email);
  const before = await t.sessionRows(u.userId);
  expect(before).toHaveLength(1);

  const response = await verifyWhileSigningOut(a, waiting, wrongCode(u.uri));

  expect(await outcome(response)).toMatchObject([401, { code: 'INVALID_CODE' }]);
  expect(await t.sessionRows(u.userId)).toStrictEqual(before);
  waiting.cookies.delete(SESSION_COOKIE);
  expect((await verifyTotp(waiting, freshTotp(u.uri))).status).toBe(200);
  expect(await t.sessionRows(u.userId)).toHaveLength(2);
});

test('account-lifecycle/AC-37: without a waiting sign-in the answer stays INVALID_TWO_FACTOR_COOKIE', async () => {
  const a = await t.account('user');
  const factor = await t.enrol(a.browser);
  const request = t.copyOf(a.browser);
  expect([...request.cookies.keys()].some((name) => name.endsWith('two_factor'))).toBe(false);

  const response = await verifyWhileSigningOut(a, request, freshTotp(factor.uri));

  expect(await outcome(response)).toMatchObject([401, { code: 'INVALID_TWO_FACTOR_COOKIE' }]);
});

test('account-lifecycle/AC-38: U is blocked while the sign-in waits: the same 401, not that the account is blocked', async () => {
  const { a, u } = await pair();
  const waiting = await withSessionOf(a, u.email);
  await t.block(u.userId);
  const before = await t.sessionRows(u.userId);
  expect(before).toHaveLength(1);

  const response = await verifyWhileSigningOut(a, waiting, freshTotp(u.uri));

  await expectRefused(response, u.userId, before);
});
