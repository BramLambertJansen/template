import { afterAll, afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { NEW_PASSWORD, PASSWORD } from '../api/account-harness.ts';
import { type Browser, freshTotp } from './harness.ts';
import {
  ABSOLUTE,
  createStayApp,
  IDLE,
  lastSessionCookie,
  maxAge,
  me,
  realLoginPolicy,
  secondsBetween,
  type SessionRow,
} from './stay-signed-in-harness.ts';

// Spec stay-signed-in, "Replaced sessions": the real database and Better Auth (`pnpm test:db`).
type Policy = (userId: string) => Promise<boolean>;
const policy = realLoginPolicy();
const asked: { instead: Policy | undefined } = { instead: undefined };
const t = createStayApp({ loginRequiresMfa: (userId) => (asked.instead ?? policy.ask)(userId) });

const admins: string[] = [];
afterEach(() => {
  asked.instead = undefined;
});
afterAll(async () => {
  for (const userId of admins) {
    await t.migrator.query("select app.assign_role($1, 'user')", [userId]).catch(() => undefined);
  }
  await Promise.all([t.close(), policy.close()]);
});

const AGE = 3 * 86_400;
const LEFT = ABSOLUTE - AGE;

// The long session of this browser, made 3 days ago.
async function madeThreeDaysAgo(browser: Browser): Promise<SessionRow> {
  await t.markLong(browser);
  await t.shift(browser, AGE);
  return t.row(browser);
}

async function sessionVersionOf(userId: string): Promise<number> {
  const { rows } = await t.authDb.query<{ v: number }>('select session_version as v from "user" where id = $1', [
    userId,
  ]);
  return rows[0]?.v ?? Number.NaN;
}

const changePassword = (browser: Browser, extra: Record<string, unknown> = {}) =>
  t.call(browser, 'POST /api/auth/change-password', {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    revokeOtherSessions: true,
    ...extra,
  });

async function expectCarriedOver(browser: Browser, response: Response, old: SessionRow): Promise<void> {
  expect(response.status).toBe(200);
  const session = await t.row(browser);
  expect(session.id).not.toBe(old.id);
  expect(session.marked).toBe(true);
  expect(Math.abs(secondsBetween(session.expiresAt, old.createdAt) - ABSOLUTE)).toBeLessThanOrEqual(1);
  // The 7 days are counted from createdAt, so that stays the original one.
  expect(session.createdAt).toStrictEqual(old.createdAt);
  expect(maxAge(lastSessionCookie(response))).toBeGreaterThan(LEFT - 60);
  expect(maxAge(lastSessionCookie(response))).toBeLessThanOrEqual(LEFT);
  expect(await me(browser)).toMatchObject({ status: 200, body: { staySignedIn: true } });
}

describe('a long session that is replaced', () => {
  test('stay-signed-in/AC-33: a change of the password keeps the mark and the original end', async () => {
    const { browser } = await t.account('user');
    const old = await madeThreeDaysAgo(browser);

    const response = await changePassword(browser);

    await expectCarriedOver(browser, response, old);
  });

  test('stay-signed-in/AC-34: turning two-step verification on keeps the mark and the original end', async () => {
    const { browser } = await t.account('user');
    const old = await madeThreeDaysAgo(browser);
    const enable = await browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
    const { totpURI } = z.object({ totpURI: z.string() }).parse(await enable.json());

    const response = await browser.post('/api/auth/two-factor/verify-totp', { code: freshTotp(totpURI) });

    await expectCarriedOver(browser, response, old);
  });

  test('stay-signed-in/AC-35: turning two-step verification off keeps the mark and the original end', async () => {
    const { browser } = await t.account('user');
    await t.enableTotp(browser);
    const old = await madeThreeDaysAgo(browser);

    const response = await browser.post('/api/auth/two-factor/disable', { password: PASSWORD });

    await expectCarriedOver(browser, response, old);
  });

  test('stay-signed-in/AC-36: an admin role that arrives before makeLong asks: the new session is normal', async () => {
    const { browser, userId } = await t.account('user');
    const old = await madeThreeDaysAgo(browser);
    let question = 0;
    asked.instead = async (id) => {
      question += 1;
      if (question !== 1) return policy.ask(id);
      admins.push(userId);
      await t.migrator.query("select app.assign_role($1, 'admin')", [userId]);
      return false;
    };

    const response = await changePassword(browser);

    expect(response.status).toBe(200);
    // Both questions came: the role changed during this request, and makeLong asked after it.
    expect(question).toBe(2);
    const session = await t.row(browser);
    expect(session.id).not.toBe(old.id);
    expect(session.marked).toBe(false);
  });

  test('stay-signed-in/AC-37: a normal session with staySignedIn: true in the body stays normal', async () => {
    const { browser } = await t.account('user');

    const response = await changePassword(browser, { staySignedIn: true });

    expect(response.status).toBe(200);
    const session = await t.row(browser);
    expect(session.marked).toBe(false);
    expect(secondsBetween(session.expiresAt, Date.now())).toBeLessThanOrEqual(IDLE + 5);
    expect(await me(browser)).toMatchObject({ status: 200, body: { staySignedIn: false } });
  });

  test.each([
    ['makeLong succeeds', false],
    ['makeLong fails', true],
  ])('stay-signed-in/AC-38: %s: every other session of the user is gone', async (_, fails) => {
    const { browser, email, userId } = await t.account('user');
    await t.markLong(browser);
    const other = await t.passwordStep(email);
    expect(await t.sessionsOf(userId)).toHaveLength(2);
    let question = 0;
    asked.instead = (id) => {
      question += 1;
      return fails && question === 2 ? Promise.reject(new Error('no database')) : policy.ask(id);
    };

    const version = await sessionVersionOf(userId);

    const response = await changePassword(browser);

    expect(response.status).toBe(200);
    asked.instead = undefined;
    // The second question is the one of makeLong.
    expect(question).toBe(2);
    expect(await t.sessionsOf(userId)).toHaveLength(1);
    expect(await t.findRow(other.browser)).toBeUndefined();
    expect((await t.row(browser)).marked).toBe(!fails);
    // Better Auth itself already deletes the other sessions; only endOpenAccess raises the version.
    expect(await sessionVersionOf(userId)).toBe(version + 1);
  });
});
