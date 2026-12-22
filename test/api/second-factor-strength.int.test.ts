import { afterAll, describe, expect, test } from 'vitest';
import { SESSION_IDLE_SECONDS, SESSION_REFRESH_SECONDS } from '../../src/core/shared/limits.ts';
import { type Browser, freshTotp, totp } from '../auth/harness.ts';
import { createAccountTestApp, NEW_PASSWORD } from './account-harness.ts';
import { disableTotp, enableOnly, openAccessSteps, outcome, strengthOf, wrongCode } from './end-open-access-harness.ts';

// Spec eigen-account, strength condition of the after hook (AC-26 to AC-28): an existing session is never raised or
// lowered, also not when Better Auth refreshes it during the request and so puts it into newSession (`pnpm test:db`).
const t = createAccountTestApp();
const s = openAccessSteps(t);
afterAll(async () => {
  await t.close();
});

async function sessionTimes(userId: string) {
  const { rows } = await t.authDb.query<{ updatedAt: Date; expiresAt: Date }>(
    'select "updatedAt", "expiresAt" from session where "userId" = $1',
    [userId],
  );
  expect(rows).toHaveLength(1);
  const [row] = rows;
  if (row === undefined) throw new Error('test session missing');
  return row;
}

// Due for the hourly refresh: less than idle minus refresh left until expiresAt. Returns the check that the refresh
// really happened; without it the test proves nothing.
async function makeDue(userId: string): Promise<() => Promise<void>> {
  await t.authDb.query(
    `update session set "updatedAt" = now() - make_interval(secs => $2), "expiresAt" = now() + make_interval(secs => $3)
       where "userId" = $1`,
    [userId, SESSION_REFRESH_SECONDS + 60, SESSION_IDLE_SECONDS - SESSION_REFRESH_SECONDS - 60],
  );
  const before = await sessionTimes(userId);
  return async () => {
    const after = await sessionTimes(userId);
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(after.expiresAt.getTime()).toBeGreaterThan(before.expiresAt.getTime());
  };
}

async function setStrength(userId: string, strength: 'password' | 'mfa') {
  await t.authDb.query('update session set session_strength = $2 where "userId" = $1', [userId, strength]);
}

const verify = (browser: Browser, code: string) => browser.post('/api/auth/two-factor/verify-totp', { code });

describe('a wrong code on a session that is due for its refresh', () => {
  test.each([
    ['a user with TOTP on', 'user', true],
    ['a user who is enrolling', 'user', false],
    ['an admin who is enrolling', 'admin', false],
  ])('eigen-account/AC-26: %s: 401 INVALID_CODE and the session stays password', async (_, role, on) => {
    const { browser, userId } = await t.account(role);
    const uri = on ? (await s.enrol(browser)).uri : await enableOnly(browser);
    await setStrength(userId, 'password');
    const expectRefreshed = await makeDue(userId);

    const response = await verify(browser, wrongCode(totp(uri)));

    expect(await outcome(response)).toStrictEqual([401, 'INVALID_CODE']);
    await expectRefreshed();
    expect(await strengthOf(browser)).toBe('password');
  });
});

describe('a correct enrolment code on a session that is due for its refresh', () => {
  test.each([['user'], ['admin']])('eigen-account/AC-16: %s: 200 and the new session is mfa', async (role) => {
    const { browser, userId } = await t.account(role);
    const uri = await enableOnly(browser);
    await makeDue(userId);

    const response = await verify(browser, freshTotp(uri));

    expect(response.status).toBe(200);
    expect(await strengthOf(browser)).toBe('mfa');
    expect((await s.userRow(userId)).twoFactorEnabled).toBe(true);
  });
});

describe('a wrong password on disable', () => {
  test('eigen-account/AC-27: due mfa session: 400 INVALID_PASSWORD, TOTP stays on and the session stays mfa', async () => {
    const { browser, userId } = await t.account('user');
    await s.enrol(browser);
    const expectRefreshed = await makeDue(userId);

    const response = await disableTotp(browser, NEW_PASSWORD);

    expect(await outcome(response)).toStrictEqual([400, 'INVALID_PASSWORD']);
    await expectRefreshed();
    expect((await s.userRow(userId)).twoFactorEnabled).toBe(true);
    expect(await strengthOf(browser)).toBe('mfa');
  });
});

describe('a correct code on an existing password session', () => {
  test.each([
    ['user', 'due', true],
    ['user', 'not due', false],
    ['admin', 'due', true],
    ['admin', 'not due', false],
  ])('eigen-account/AC-28: %s, session %s for its refresh: 200 and it stays password', async (role, _, due) => {
    const { browser, userId } = await t.account(role);
    const { uri } = await s.enrol(browser);
    await setStrength(userId, 'password');
    const expectRefreshed = due ? await makeDue(userId) : null;

    const response = await verify(browser, freshTotp(uri));

    expect(response.status).toBe(200);
    await expectRefreshed?.();
    expect(await strengthOf(browser)).toBe('password');
  });
});
