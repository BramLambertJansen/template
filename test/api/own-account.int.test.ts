import { afterAll, describe, expect, test } from 'vitest';
import { Browser, inviteAndSend, latestMailTo, uniqueEmail } from '../auth/harness.ts';
import { MAX_NAME_LENGTH } from '../../src/core/shared/limits.ts';
import { createAccountTestApp, json, NEW_PASSWORD, PASSWORD } from './account-harness.ts';

// Spec eigen-account: name and password through the whole pipeline, against the real database (`pnpm test:db`).
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

describe('PATCH /api/me (name)', () => {
  test('AC-2: a user changes their name; /api/me shows the new name', async () => {
    const { browser } = await t.account('user', 'Old Name');
    const response = await t.call(browser, 'PATCH /api/me', { name: '  New Name  ' });

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    expect(await json(await browser.get('/api/me'))).toMatchObject({ name: 'New Name' });
  });

  test('not signed in: 401 UNAUTHENTICATED', async () => {
    const response = await t.call(new Browser(t.app), 'PATCH /api/me', { name: 'Someone' });

    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });

  test('admin without MFA: 403 MFA_REQUIRED and the name stays', async () => {
    const { browser, userId } = await t.account('admin', 'Admin One');
    const response = await t.call(browser, 'PATCH /api/me', { name: 'Other Name' });

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    const { rows } = await t.authDb.query<{ name: string }>('select name from "user" where id = $1', [userId]);
    expect(rows[0]?.name).toBe('Admin One');
  });

  test.each([
    ['empty', { name: '   ' }],
    ['too long', { name: 'a'.repeat(MAX_NAME_LENGTH + 1) }],
    ['unknown field (image)', { name: 'Someone', image: 'https://example.test/x.png' }],
    ['another account via the input', { name: 'Someone', id: 'other' }],
  ])('invalid input (%s): 400 VALIDATION', async (_, body) => {
    const { browser } = await t.account('user');
    const response = await t.call(browser, 'PATCH /api/me', body);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
  });

  test('POST /api/auth/update-user is closed (404)', async () => {
    const { browser } = await t.account('user');
    const response = await browser.post('/api/auth/update-user', { name: 'Via Better Auth' });

    expect(response.status).toBe(404);
  });
});

describe('POST /api/auth/change-password', () => {
  test('AC-3: other session gone, still signed in yourself, no token in the response, only the new password works', async () => {
    const { browser, email } = await t.account('user');
    const other = await t.signIn(email);

    const response = await browser.post('/api/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });
    const body = await json(response);

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ user: { email } });
    expect(body).not.toHaveProperty('token');
    expect((await browser.get('/api/me')).status).toBe(200);
    expect((await other.get('/api/me')).status).toBe(401);
    await expect(t.signIn(email, PASSWORD)).rejects.toThrow();
    await expect(t.signIn(email, NEW_PASSWORD)).resolves.toBeInstanceOf(Browser);
  });

  test('AC-4: admin with MFA: new session mfa with the same createdAt; /api/accounts without a new code', async () => {
    const { browser, userId } = await t.account('admin');
    await t.enableTotp(browser);
    const before = (await t.sessionsOf(userId)).find((session) => session.session_strength === 'mfa');
    expect(before).toBeDefined();

    const response = await browser.post('/api/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });
    expect(response.status).toBe(200);

    const after = await t.sessionsOf(userId);
    expect(after).toHaveLength(1);
    expect(after[0]?.token).not.toBe(before?.token);
    expect(after[0]?.session_strength).toBe('mfa');
    expect(after[0]?.createdAt.toISOString()).toBe(before?.createdAt.toISOString());
    expect((await browser.get('/api/accounts')).status).toBe(200);
  });

  test('AC-5: wrong current password: INVALID_PASSWORD (WRONG_PASSWORD in the app) and nothing changed', async () => {
    const { browser, email } = await t.account('user');
    const other = await t.signIn(email);
    const response = await browser.post('/api/auth/change-password', {
      currentPassword: NEW_PASSWORD,
      newPassword: 'ef-'.repeat(6),
      revokeOtherSessions: true,
    });

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'INVALID_PASSWORD' }]);
    expect((await other.get('/api/me')).status).toBe(200);
    await expect(t.signIn(email, PASSWORD)).resolves.toBeInstanceOf(Browser);
  });

  test.each([
    ['without revokeOtherSessions', {}],
    ['with revokeOtherSessions false', { revokeOtherSessions: false }],
  ])('eigen-account/AC-12: %s: 400 VALIDATION; password and other sessions unchanged', async (_, extra) => {
    const { browser, email } = await t.account('user');
    const other = await t.signIn(email);
    const response = await browser.post('/api/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      ...extra,
    });

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
    expect((await other.get('/api/me')).status).toBe(200);
    await expect(t.signIn(email, PASSWORD)).resolves.toBeInstanceOf(Browser);
  });

  test('eigen-account/AC-14: user with TOTP and a password session: 403 MFA_REQUIRED and nothing changed', async () => {
    const { browser, email, userId } = await t.account('user');
    await t.enableTotp(browser);
    await t.authDb.query(`update session set session_strength = 'password' where "userId" = $1`, [userId]);
    const sessions = await t.sessionsOf(userId);

    const response = await browser.post('/api/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect(await t.sessionsOf(userId)).toStrictEqual(sessions);
    const signIn = await new Browser(t.app).post('/api/auth/sign-in/email', { email, password: PASSWORD });
    expect(await json(signIn)).toMatchObject({ twoFactorRedirect: true });
  });

  test('too short new password: 400 PASSWORD_TOO_SHORT (VALIDATION in the app)', async () => {
    const { browser } = await t.account('user');
    const response = await browser.post('/api/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: 'tiny',
      revokeOtherSessions: true,
    });

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'PASSWORD_TOO_SHORT' }]);
  });

  test('not signed in: 401', async () => {
    const response = await new Browser(t.app).post('/api/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });

    expect(response.status).toBe(401);
  });

  test('too many attempts with a wrong password: 429 (3 per 10 s per IP and path)', async () => {
    const { browser } = await t.account('user');
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await browser.post('/api/auth/change-password', {
        currentPassword: NEW_PASSWORD,
        newPassword: 'ef-'.repeat(6),
        revokeOtherSessions: true,
      });
      statuses.push(response.status);
    }

    expect(statuses).toStrictEqual([400, 400, 400, 429]);
  });
});

describe('closed paths (eigen-account/AC-13)', () => {
  test.each(['/update-session', '/list-sessions', '/revoke-session', '/revoke-sessions', '/revoke-other-sessions'])(
    'POST /api/auth%s with a session: 404',
    async (path) => {
      const { browser } = await t.account('user');
      const response = await browser.post(`/api/auth${path}`, {});

      expect(response.status).toBe(404);
    },
  );

  test('GET /api/auth/verify-email: 404', async () => {
    const response = await new Browser(t.app).get('/api/auth/verify-email?token=x');

    expect(response.status).toBe(404);
  });

  test('anonymous: send-verification-email for an invited account gives 404 and no mail', async () => {
    const email = uniqueEmail('invited');
    await inviteAndSend(t.auth, { name: 'Invited', email });
    const invitation = await latestMailTo(email);

    const response = await new Browser(t.app).post('/api/auth/send-verification-email', { email });

    expect(response.status).toBe(404);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect((await latestMailTo(email)).subject).toBe(invitation.subject);
  });
});
