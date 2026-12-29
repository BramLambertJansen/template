import { mailTexts } from '../../src/core/api/mail/texts.ts';
import { afterAll, afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { confirmTokenFrom, NEW_PASSWORD, PASSWORD, waitForMail } from '../api/account-harness.ts';
import { Browser, freshTotp, uniqueEmail } from './harness.ts';
import { createStayApp, IDLE, me, realLoginPolicy, secondsBetween } from './stay-signed-in-harness.ts';

// Spec stay-signed-in, "An admin role is judged at every use": the real database and Better Auth (`pnpm test:db`).
// The login policy is the real one; a test can put something in between, and every question is counted.
type Policy = (userId: string) => Promise<boolean>;
const policy = realLoginPolicy();
const asked: { count: number; instead: Policy | undefined } = { count: 0, instead: undefined };
const t = createStayApp({
  loginRequiresMfa: (userId) => {
    asked.count += 1;
    return (asked.instead ?? policy.ask)(userId);
  },
});

const admins: string[] = [];
async function assignRole(userId: string, role: 'user' | 'admin'): Promise<void> {
  if (role === 'admin') admins.push(userId);
  await t.migrator.query('select app.assign_role($1, $2)', [userId, role]);
}
async function roleOf(userId: string): Promise<string | undefined> {
  const { rows } = await t.migrator.query<{ role: string }>('select role from public.user_roles where user_id = $1', [
    userId,
  ]);
  return rows[0]?.role;
}

afterEach(() => {
  asked.instead = undefined;
});
afterAll(async () => {
  // Other tests count admins. The last admin of a database cannot be demoted; then it stays.
  for (const userId of admins) await assignRole(userId, 'user').catch(() => undefined);
  await Promise.all([t.close(), policy.close()]);
});

const UNAUTHENTICATED = { status: 401, body: { code: 'UNAUTHENTICATED' } };

async function longUser() {
  const account = await t.account('user');
  await t.markLong(account.browser);
  return account;
}

const changePassword = (browser: Browser) =>
  t.call(browser, 'POST /api/auth/change-password', {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    revokeOtherSessions: true,
  });

async function passwordWorks(email: string, password: string): Promise<boolean> {
  const response = await new Browser(t.app).post('/api/auth/sign-in/email', { email, password });
  return response.status === 200;
}

async function admin(withTotp: boolean) {
  const account = await t.account('admin');
  admins.push(account.userId);
  const uri = withTotp ? await t.enableTotp(account.browser) : undefined;
  return { ...account, uri };
}

async function expectNormalAdmin(browser: Browser): Promise<void> {
  const session = await t.row(browser);
  expect(session.marked).toBe(false);
  expect(secondsBetween(session.expiresAt, Date.now())).toBeGreaterThan(IDLE - 15);
  expect(secondsBetween(session.expiresAt, Date.now())).toBeLessThanOrEqual(IDLE + 5);
  expect(await me(browser)).toMatchObject({ status: 200, body: { staySignedIn: false } });
}

describe('an admin who sends the choice', () => {
  test('stay-signed-in/AC-17: with two-step verification: signed in, no mark, the end at I', async () => {
    const { email, userId, uri = '' } = await admin(true);
    const { browser } = await t.passwordStep(email, { staySignedIn: true });

    const response = await browser.post('/api/auth/two-factor/verify-totp', {
      code: freshTotp(uri),
      staySignedIn: true,
    });

    expect(response.status).toBe(200);
    await expectNormalAdmin(browser);
    expect(await t.markedSessions(userId)).toBe(0);
  });

  test('stay-signed-in/AC-18: without two-step verification, with the password and the first code: the same', async () => {
    const { email, userId } = await admin(false);
    const { browser } = await t.passwordStep(email, { staySignedIn: true });
    expect(await t.markedSessions(userId)).toBe(0);
    const enable = await browser.post('/api/auth/two-factor/enable', { password: PASSWORD });
    const { totpURI } = z.object({ totpURI: z.string() }).parse(await enable.json());

    const response = await browser.post('/api/auth/two-factor/verify-totp', {
      code: freshTotp(totpURI),
      staySignedIn: true,
    });

    expect(response.status).toBe(200);
    await expectNormalAdmin(browser);
    expect(await t.markedSessions(userId)).toBe(0);
  });
});

describe('a long session of someone who gets an admin role', () => {
  test.each([
    ['password', false],
    ['mfa', true],
  ])('stay-signed-in/AC-19: with the strength %s: GET /api/me gives 401 UNAUTHENTICATED', async (strength, totp) => {
    const account = await t.account('user');
    if (totp) await t.enableTotp(account.browser);
    await t.markLong(account.browser);
    expect((await t.sessionsOf(account.userId)).map((row) => row.session_strength)).toStrictEqual([strength]);
    expect((await me(account.browser)).status).toBe(200);

    await assignRole(account.userId, 'admin');

    expect(await me(account.browser)).toMatchObject(UNAUTHENTICATED);
  });

  test('stay-signed-in/AC-20: a normal session with two-step verification stays usable', async () => {
    const { browser, userId } = await t.account('user');
    await t.enableTotp(browser);

    await assignRole(userId, 'admin');

    expect((await me(browser)).status).toBe(200);
  });

  test('stay-signed-in/AC-21: change-password as the first request: 401, the old password works, the session is gone', async () => {
    const { browser, email, userId } = await longUser();
    expect((await t.row(browser)).marked).toBe(true);
    await assignRole(userId, 'admin');

    const response = await changePassword(browser);

    expect([response.status, await response.json()]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
    expect(await t.sessionsOf(userId)).toHaveLength(0);
    expect(await passwordWorks(email, PASSWORD)).toBe(true);
  });

  test('stay-signed-in/AC-22: get-session as the first request answers null, and the session is gone', async () => {
    const { browser, userId } = await longUser();
    expect(await t.sessionsOf(userId)).toHaveLength(1);
    await assignRole(userId, 'admin');

    const response = await browser.get('/api/auth/get-session');

    expect(await response.json()).toBeNull();
    expect(await t.sessionsOf(userId)).toHaveLength(0);
  });

  test('stay-signed-in/AC-23: the role changes between the question of makeLong and the mark: GET /api/me gives 401', async () => {
    const { email, userId } = await t.account('user');
    let question = 0;
    asked.instead = async (id) => {
      question += 1;
      if (question !== 2) return policy.ask(id);
      await assignRole(userId, 'admin');
      return false;
    };

    const { browser } = await t.passwordStep(email, { staySignedIn: true });

    // The change happened during this sign-in, and the mark was still written.
    expect(await roleOf(userId)).toBe('admin');
    expect((await t.row(browser)).marked).toBe(true);
    expect(await me(browser)).toMatchObject(UNAUTHENTICATED);
  });

  test('stay-signed-in/AC-24: refused once on /me, then a user again: /me gives 200 with staySignedIn: true', async () => {
    const { browser, userId } = await longUser();
    await assignRole(userId, 'admin');
    expect(await me(browser)).toMatchObject(UNAUTHENTICATED);

    await assignRole(userId, 'user');

    expect(await me(browser)).toMatchObject({ status: 200, body: { staySignedIn: true } });
  });
});

describe('when the role is asked', () => {
  test('stay-signed-in/AC-25: GET /api/me with a long session asks loginRequiresMfa no time', async () => {
    const { browser } = await longUser();
    asked.count = 0;

    expect((await me(browser)).status).toBe(200);
    expect(asked.count).toBe(0);

    // Control: the same session on /api/auth/* over HTTP does ask.
    await browser.get('/api/auth/get-session');
    expect(asked.count).toBe(1);
  });

  test('stay-signed-in/AC-26: change-password with a normal session asks it no time', async () => {
    const normal = await t.account('user');
    asked.count = 0;

    expect((await changePassword(normal.browser)).status).toBe(200);
    expect(asked.count).toBe(0);

    // Control: with a long session the same request does ask.
    const long = await longUser();
    asked.count = 0;
    expect((await changePassword(long.browser)).status).toBe(200);
    expect(asked.count).toBeGreaterThanOrEqual(1);
  });

  test('stay-signed-in/AC-27: confirming both steps of an email change with a long session succeeds without asking', async () => {
    const { browser, email } = await longUser();
    const next = uniqueEmail('stay-new');
    asked.count = 0;
    const request = await t.call(browser, 'POST /api/auth/change-email', { newEmail: next });
    expect(request.status).toBe(200);
    // Control: the request over HTTP does ask.
    expect(asked.count).toBeGreaterThanOrEqual(1);
    const first = await waitForMail(email, mailTexts.confirmOld.subject);

    asked.count = 0;
    const step1 = await t.call(browser, 'POST /api/me/email/bevestigen', { token: confirmTokenFrom(first.text) });
    expect(asked.count).toBe(0);
    expect([step1.status, await step1.json()]).toStrictEqual([200, { stap: 'oud' }]);
    const second = await waitForMail(next, mailTexts.verifyNew.subject);

    asked.count = 0;
    const step2 = await t.call(browser, 'POST /api/me/email/bevestigen', { token: confirmTokenFrom(second.text) });
    expect(asked.count).toBe(0);
    expect([step2.status, await step2.json()]).toStrictEqual([200, { stap: 'nieuw' }]);
  });

  test('stay-signed-in/AC-28: the question fails on change-password with a long session: 500, nothing changed', async () => {
    const { browser, email, userId } = await longUser();
    asked.instead = () => Promise.reject(new Error('no database'));

    const response = await changePassword(browser);

    expect(response.status).toBe(500);
    asked.instead = undefined;
    expect(await t.sessionsOf(userId)).toHaveLength(1);
    expect((await me(browser)).status).toBe(200);
    expect(await passwordWorks(email, PASSWORD)).toBe(true);
  });
});
