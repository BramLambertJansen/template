import { afterAll, describe, expect, test } from 'vitest';
import { NEW_PASSWORD, PASSWORD } from '../api/account-harness.ts';
import { Browser } from './harness.ts';
import { ABSOLUTE, createStayApp, IDLE, me, secondsBetween } from './stay-signed-in-harness.ts';

// Spec stay-signed-in, "Switch off means no long session at all": the real database (`pnpm test:db`).
const t = createStayApp({ staySignedIn: false });
const on = createStayApp();
const admins: string[] = [];
afterAll(async () => {
  for (const userId of admins) {
    await t.migrator.query("select app.assign_role($1, 'user')", [userId]).catch(() => undefined);
  }
  await Promise.all([t.close(), on.close()]);
});

const UNAUTHENTICATED = { status: 401, body: { code: 'UNAUTHENTICATED' } };

async function longUser() {
  const account = await t.account('user');
  await t.markLong(account.browser);
  return account;
}

describe('with the switch off', () => {
  test('stay-signed-in/AC-40: a sign-in with the choice gives a normal session', async () => {
    const { email } = await t.account('user');
    // Control: with the switch on the same request gives a long session.
    const control = await on.passwordStep(email, { staySignedIn: true });
    expect((await on.row(control.browser)).marked).toBe(true);

    const { browser } = await t.passwordStep(email, { staySignedIn: true });

    const session = await t.row(browser);
    expect(session.marked).toBe(false);
    expect(secondsBetween(session.expiresAt, Date.now())).toBeLessThanOrEqual(IDLE + 5);
    expect(await me(browser)).toMatchObject({ status: 200, body: { staySignedIn: false } });
  });

  test('stay-signed-in/AC-41: GET /api/me with a session that had the mark: 401, and the session is gone', async () => {
    const { browser, userId } = await longUser();
    expect(await t.sessionsOf(userId)).toHaveLength(1);

    expect(await me(browser)).toMatchObject(UNAUTHENTICATED);

    expect(await t.sessionsOf(userId)).toHaveLength(0);
  });

  test('stay-signed-in/AC-42: change-password as the first request: 401, the password did not change, the session is gone', async () => {
    const { browser, email, userId } = await longUser();

    const response = await t.call(browser, 'POST /api/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });

    expect([response.status, await response.json()]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
    expect(await t.sessionsOf(userId)).toHaveLength(0);
    const again = await new Browser(t.app).post('/api/auth/sign-in/email', { email, password: PASSWORD });
    expect(again.status).toBe(200);
  });

  test.each([
    ['as the first request', false],
    ['after a cleanup', true],
  ])(
    'stay-signed-in/AC-43: %s: a long mfa session of someone who became an admin, idle longer than I: 401',
    async (_, cleanedFirst) => {
      const { browser, userId } = await t.account('user');
      await t.enableTotp(browser);
      admins.push(userId);
      await t.migrator.query("select app.assign_role($1, 'admin')", [userId]);
      await t.shift(browser, IDLE + 3600);
      await t.markLong(browser);
      const session = await t.row(browser);
      expect(secondsBetween(session.expiresAt, Date.now())).toBeGreaterThan(ABSOLUTE - IDLE - 3700);
      if (cleanedFirst) {
        await t.auth.purgeExpired();
        expect(await t.findRow(browser)).toBeUndefined();
      }

      expect(await me(browser)).toMatchObject(UNAUTHENTICATED);
    },
  );
});
