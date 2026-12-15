import { afterAll, expect, test } from 'vitest';
import { SESSION_ABSOLUTE_SECONDS } from '../../src/core/shared/limits.ts';
import { createAccountTestApp, NEW_PASSWORD, PASSWORD } from '../api/account-harness.ts';

// Two tests hold a lock: a 250 ms lock_timeout gives 55P03 instead of waiting 5 s for statement_timeout (int runs serially,
// so no other request waits on a lock).
const t = createAccountTestApp({ lockTimeoutMs: 250 });
afterAll(() => t.close());

// Leaves the session in place on purpose: this is the state after a failed revokeAll after the block commit.
async function blocked() {
  const account = await t.account('user');
  await t.migrator.query('update better_auth."user" set blocked_at = now() where id = $1', [account.userId]);
  return account;
}

test('get-session returns no session or token for a blocked account and clears the cookie', async () => {
  const account = await blocked();
  const response = await account.browser.get('/api/auth/get-session');
  expect(response.status).toBe(200);
  expect(await response.json()).toBeNull();
  expect(account.browser.cookies.has('__Host-auth.session_token')).toBe(false);
  expect(await t.sessionsOf(account.userId)).toHaveLength(0);
});

test('a blocked session can no longer change the password via Better Auth', async () => {
  const account = await blocked();
  const response = await account.browser.post('/api/auth/change-password', {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    revokeOtherSessions: true,
  });
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ code: 'UNAUTHENTICATED' });
  await t.migrator.query('update better_auth."user" set blocked_at = null where id = $1', [account.userId]);
  await expect(t.signIn(account.email, PASSWORD)).resolves.toBeDefined();
});

test('a plugin route also refuses the session while the cleanup still fails', async () => {
  const account = await blocked();
  const lock = await t.migrator.connect();
  try {
    await lock.query('begin');
    await lock.query('select id from better_auth.session where "userId" = $1 for update', [account.userId]);
    const response = await account.browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(account.browser.cookies.has('__Host-auth.session_token')).toBe(false);
    expect(await t.sessionsOf(account.userId)).toHaveLength(1);
    const user = await t.authDb.query<{ twoFactorEnabled: boolean | null }>(
      'select "twoFactorEnabled" from "user" where id = $1',
      [account.userId],
    );
    expect(user.rows[0]?.twoFactorEnabled).not.toBe(true);
  } finally {
    await lock.query('rollback');
    lock.release();
  }
}, 20000);

test('get-session does not extend an absolutely expired session and returns null', async () => {
  const account = await t.account('user');
  const [session] = await t.sessionsOf(account.userId);
  await t.ageSession(session?.token ?? '', SESSION_ABSOLUTE_SECONDS + 1);
  const response = await account.browser.get('/api/auth/get-session');
  expect(response.status).toBe(200);
  expect(await response.json()).toBeNull();
  expect(account.browser.cookies.has('__Host-auth.session_token')).toBe(false);
  expect(await t.sessionsOf(account.userId)).toHaveLength(0);
});

test('an absolutely expired session cannot enroll TOTP', async () => {
  const account = await t.account('user');
  const [session] = await t.sessionsOf(account.userId);
  await t.ageSession(session?.token ?? '', SESSION_ABSOLUTE_SECONDS + 1);
  const response = await account.browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ code: 'UNAUTHENTICATED' });
});

test('a valid session can keep using the direct auth routes and sign out', async () => {
  const account = await t.account('user');
  const response = await account.browser.get('/api/auth/get-session');
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ user: { id: account.userId } });
  await t.enableTotp(account.browser);
  expect((await account.browser.post('/api/auth/sign-out')).status).toBe(200);
  expect(await t.sessionsOf(account.userId)).toHaveLength(0);
});

test('signing in again to another account stays possible with an old blocked cookie', async () => {
  const previous = await blocked();
  const next = await t.account('user');
  const response = await previous.browser.post('/api/auth/sign-in/email', { email: next.email, password: PASSWORD });
  expect(response.status).toBe(200);
  const session = await previous.browser.get('/api/auth/get-session');
  expect(await session.json()).toMatchObject({ user: { id: next.userId } });
});

test('get-session keeps returning null while the session row cannot be deleted yet', async () => {
  const account = await blocked();
  const lock = await t.migrator.connect();
  try {
    await lock.query('begin');
    await lock.query('select id from better_auth.session where "userId" = $1 for update', [account.userId]);
    const response = await account.browser.get('/api/auth/get-session');
    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
    expect(account.browser.cookies.has('__Host-auth.session_token')).toBe(false);
    expect(await t.sessionsOf(account.userId)).toHaveLength(1);
  } finally {
    await lock.query('rollback');
    lock.release();
  }
}, 20000);
