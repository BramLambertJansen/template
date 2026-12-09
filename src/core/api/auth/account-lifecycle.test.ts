import { APIError } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';
import type { Pool } from 'pg';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { createAccountLifecycle } from './account-lifecycle.ts';
import { dropRejectedSession } from './session-guard.ts';

vi.mock('better-auth/cookies', async (original) => ({
  ...(await original<typeof import('better-auth/cookies')>()),
  deleteSessionCookie: vi.fn(),
}));

const NOW = Date.parse('2026-10-22T12:00:00.000Z');
const USER_ID = 'lifecycle-unit-user';

function setupLifecycle(
  user: object | null = { id: USER_ID, sessionVersion: 2 },
  requiresMfa: (userId: string) => Promise<boolean> = () => Promise.resolve(false),
) {
  const query = vi.fn(() => Promise.resolve({ rowCount: 1 }));
  const database = unsafeCast<Pool>({ query }, 'Unit test pool runs only the sign-in recording query');
  const lifecycle = createAccountLifecycle(database, requiresMfa);
  const deleteSession = vi.fn(() => Promise.resolve());
  const setNewSession = vi.fn();
  const context = {
    path: '/sign-in/email',
    context: {
      internalAdapter: { findUserById: vi.fn(() => Promise.resolve(user)), deleteSession },
      newSession: { user: user ?? { id: USER_ID }, session: { token: 'lifecycle-unit-token' } },
      setNewSession,
    },
  };
  const endpoint = unsafeCast<Parameters<typeof lifecycle.afterEndpoint>[0]>(
    context,
    'Unit test context holds only the endpoint fields that account-lifecycle reads',
  );
  return { lifecycle, query, context, endpoint, deleteSession, setNewSession };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('session creation with a recorded account generation', () => {
  test('takes over the server version and refuses a generation change within the same request', async () => {
    const user = { id: USER_ID, sessionVersion: 2 };
    const setup = setupLifecycle(user);
    const input = { userId: USER_ID };

    await expect(setup.lifecycle.beforeSession(input, setup.context)).resolves.toStrictEqual({
      data: { userId: USER_ID, sessionVersion: 2 },
    });
    user.sessionVersion = 3;

    await expect(setup.lifecycle.beforeSession(input, setup.context)).rejects.toMatchObject({
      body: { code: 'UNAUTHENTICATED' },
    });
  });

  test('a session replacement may not upgrade an old session generation', async () => {
    const setup = setupLifecycle({ id: USER_ID, sessionVersion: 3 });
    const context = {
      context: { ...setup.context.context, session: { session: { sessionVersion: 2 } } },
    };

    await expect(setup.lifecycle.beforeSession({ userId: USER_ID }, context)).rejects.toMatchObject({
      body: { code: 'UNAUTHENTICATED' },
    });
  });

  test('a snapshot for another user cannot be reused', async () => {
    const setup = setupLifecycle();
    await setup.lifecycle.beforeSession({ userId: USER_ID }, setup.context);

    await expect(setup.lifecycle.beforeSession({ userId: 'other-user' }, setup.context)).rejects.toMatchObject({
      body: { code: 'UNAUTHENTICATED' },
    });
  });

  test.each([
    [{ id: USER_ID, sessionVersion: 2, blockedAt: new Date(NOW) }, 'ACCOUNT_BLOCKED'],
    [{ id: USER_ID, sessionVersion: 2, deactivatedAt: new Date(NOW) }, 'ACCOUNT_DEACTIVATED'],
    [{ id: USER_ID, sessionVersion: -1 }, 'UNAUTHENTICATED'],
    [null, 'UNAUTHENTICATED'],
  ] as const)('an unavailable account %j gives a controlled error %s', async (user, code) => {
    const setup = setupLifecycle(user);
    const result = await setup.lifecycle
      .beforeSession({ userId: USER_ID }, setup.context)
      .catch((error: unknown) => error);

    expect(result).toBeInstanceOf(APIError);
    expect(result).toMatchObject({ body: { code } });
  });

  test('script contexts stay supported and existing users start at generation zero', async () => {
    const setup = setupLifecycle({ id: USER_ID });

    await expect(setup.lifecycle.beforeSession({ userId: USER_ID }, null)).resolves.toBeUndefined();
    await expect(setup.lifecycle.beforeSession({ userId: USER_ID }, undefined)).resolves.toBeUndefined();
    await expect(setup.lifecycle.beforeSession({ userId: USER_ID }, setup.context)).resolves.toBeUndefined();
  });
});

describe('recording the last sign-in and cleaning up a failed recording', () => {
  test('writes the recorded account and the generation with the server date', async () => {
    const setup = setupLifecycle();
    await setup.lifecycle.beforeSession({ userId: USER_ID }, setup.context);

    await setup.lifecycle.afterEndpoint(setup.endpoint, NOW);

    expect(setup.query).toHaveBeenCalledExactlyOnceWith(expect.any(String), [USER_ID, 2, new Date(NOW).toISOString()]);
    expect(setup.deleteSession).not.toHaveBeenCalled();
    expect(setup.setNewSession).not.toHaveBeenCalled();
  });

  test('a new sign-in without a snapshot is refused and cleaned up', async () => {
    const setup = setupLifecycle();

    await expect(setup.lifecycle.afterEndpoint(setup.endpoint, NOW)).rejects.toMatchObject({
      body: { code: 'UNAUTHENTICATED' },
    });

    expect(setup.query).not.toHaveBeenCalled();
    expect(deleteSessionCookie).toHaveBeenCalledExactlyOnceWith(setup.endpoint);
    expect(setup.setNewSession).toHaveBeenCalledExactlyOnceWith(null);
    expect(setup.deleteSession).toHaveBeenCalledExactlyOnceWith('lifecycle-unit-token');
  });

  test('the MFA requirement from the roles prevents recording until the verification step', async () => {
    const requiresMfa = vi.fn(() => Promise.resolve(true));
    const setup = setupLifecycle({ id: USER_ID, sessionVersion: 2 }, requiresMfa);
    await setup.lifecycle.beforeSession({ userId: USER_ID }, setup.context);

    await setup.lifecycle.afterEndpoint(setup.endpoint, NOW);

    expect(requiresMfa).toHaveBeenCalledExactlyOnceWith(USER_ID);
    expect(setup.query).not.toHaveBeenCalled();
    setup.context.path = '/two-factor/verify-totp';
    await setup.lifecycle.afterEndpoint(setup.endpoint, NOW);
    expect(setup.query).toHaveBeenCalledOnce();
  });

  test('a user with TOTP gets no sign-in recording yet after the password', async () => {
    const setup = setupLifecycle({ id: USER_ID, sessionVersion: 2, twoFactorEnabled: true });
    await setup.lifecycle.beforeSession({ userId: USER_ID }, setup.context);

    await setup.lifecycle.afterEndpoint(setup.endpoint, NOW);

    expect(setup.query).not.toHaveBeenCalled();
  });

  test('an error while determining the MFA requirement makes the new sign-in unusable', async () => {
    const failure = new Error('Fetching roles failed');
    const setup = setupLifecycle({ id: USER_ID, sessionVersion: 2 }, () => Promise.reject(failure));
    await setup.lifecycle.beforeSession({ userId: USER_ID }, setup.context);

    await expect(setup.lifecycle.afterEndpoint(setup.endpoint, NOW)).rejects.toBe(failure);

    expect(setup.query).not.toHaveBeenCalled();
    expect(deleteSessionCookie).toHaveBeenCalledExactlyOnceWith(setup.endpoint);
    expect(setup.setNewSession).toHaveBeenCalledExactlyOnceWith(null);
    expect(setup.deleteSession).toHaveBeenCalledExactlyOnceWith('lifecycle-unit-token');
  });

  test('a revoked snapshot makes the cookie and the new session unusable', async () => {
    const setup = setupLifecycle();
    await setup.lifecycle.beforeSession({ userId: USER_ID }, setup.context);
    setup.query.mockResolvedValueOnce({ rowCount: 0 });

    await expect(setup.lifecycle.afterEndpoint(setup.endpoint, NOW)).rejects.toMatchObject({
      body: { code: 'UNAUTHENTICATED' },
    });
    expect(deleteSessionCookie).toHaveBeenCalledExactlyOnceWith(setup.endpoint);
    expect(setup.setNewSession).toHaveBeenCalledExactlyOnceWith(null);
    expect(setup.deleteSession).toHaveBeenCalledExactlyOnceWith('lifecycle-unit-token');
  });

  test('the original recording error still holds when the physical cleanup fails too', async () => {
    const setup = setupLifecycle();
    const failure = new Error('Sign-in recording failed');
    await setup.lifecycle.beforeSession({ userId: USER_ID }, setup.context);
    setup.query.mockRejectedValueOnce(failure);
    setup.deleteSession.mockRejectedValueOnce(new Error('Session deletion failed'));

    await expect(setup.lifecycle.afterEndpoint(setup.endpoint, NOW)).rejects.toBe(failure);
    expect(deleteSessionCookie).toHaveBeenCalledExactlyOnceWith(setup.endpoint);
    expect(setup.setNewSession).toHaveBeenCalledExactlyOnceWith(null);
  });

  test('an ordinary session fetch records no sign-in', async () => {
    const setup = setupLifecycle();
    await setup.lifecycle.beforeSession({ userId: USER_ID }, setup.context);
    setup.context.path = '/get-session';

    await setup.lifecycle.afterEndpoint(setup.endpoint, NOW);

    expect(setup.query).not.toHaveBeenCalled();
  });
});

describe('binding the MFA challenge to the original account generation', () => {
  test('stores the snapshot separately with the same expiry date as the challenge', async () => {
    const setup = setupLifecycle();
    const expiresAt = new Date(NOW + 60_000);
    const write = vi.fn(() => Promise.resolve());
    await setup.lifecycle.beforeSession({ userId: USER_ID }, setup.context);

    await setup.lifecycle.bindChallenge(
      { identifier: '2fa-challenge', value: USER_ID, expiresAt },
      setup.context.context,
      write,
    );

    expect(write).toHaveBeenCalledExactlyOnceWith({
      identifier: 'lifecycle:2fa-challenge',
      value: JSON.stringify({ userId: USER_ID, sessionVersion: 2 }),
      expiresAt,
    });
  });

  test.each(['2fa-attempts-challenge', 'password-reset-challenge'])(
    'verification record %s gets no sign-in snapshot',
    async (identifier) => {
      const setup = setupLifecycle();
      const write = vi.fn(() => Promise.resolve());
      await setup.lifecycle.beforeSession({ userId: USER_ID }, setup.context);

      await setup.lifecycle.bindChallenge(
        { identifier, value: USER_ID, expiresAt: new Date(NOW) },
        setup.context.context,
        write,
      );

      expect(write).not.toHaveBeenCalled();
    },
  );

  test('another request or another user does not inherit the snapshot', async () => {
    const setup = setupLifecycle();
    const write = vi.fn(() => Promise.resolve());
    await setup.lifecycle.beforeSession({ userId: USER_ID }, setup.context);

    await setup.lifecycle.bindChallenge(
      { identifier: '2fa-challenge', value: USER_ID, expiresAt: new Date(NOW) },
      {},
      write,
    );
    await setup.lifecycle.bindChallenge(
      { identifier: '2fa-challenge', value: 'other-user', expiresAt: new Date(NOW) },
      setup.context.context,
      write,
    );

    expect(write).not.toHaveBeenCalled();
  });
});

function setupSessionGuard(user: object) {
  const deleteUserSessions = vi.fn(() => Promise.reject(new Error('Cleanup failed')));
  const deleteSession = vi.fn(() => Promise.reject(new Error('Cleanup failed')));
  const warn = vi.fn();
  const context = {
    path: '/get-session',
    context: {
      session: { user, session: { token: 'old-session', createdAt: new Date(NOW), sessionVersion: 2 } },
      internalAdapter: { deleteUserSessions, deleteSession },
      logger: { warn },
    },
  };
  const endpoint = unsafeCast<Parameters<typeof dropRejectedSession>[0]>(
    context,
    'Unit test context holds the existing session and the cleanup functions of the auth guard',
  );
  return { context, endpoint, deleteUserSessions, deleteSession, warn };
}

describe('session refusal still holds when the physical cleanup fails', () => {
  test.each(['blockedAt', 'deactivatedAt'])('a measure %s refuses the session on a cleanup error', async (field) => {
    const setup = setupSessionGuard({ id: USER_ID, sessionVersion: 2, [field]: new Date(NOW) });

    await expect(dropRejectedSession(setup.endpoint, NOW)).resolves.toBe(true);

    expect(setup.context.context.session).toBeNull();
    expect(deleteSessionCookie).toHaveBeenCalledExactlyOnceWith(setup.endpoint);
    expect(setup.deleteUserSessions).toHaveBeenCalledExactlyOnceWith(USER_ID);
    expect(setup.deleteSession).not.toHaveBeenCalled();
    expect(setup.warn).toHaveBeenCalledOnce();
  });

  test('a revoked generation deletes only the old session and stays refused on errors', async () => {
    const setup = setupSessionGuard({ id: USER_ID, sessionVersion: 3 });

    await expect(dropRejectedSession(setup.endpoint, NOW)).resolves.toBe(true);

    expect(setup.context.context.session).toBeNull();
    expect(setup.deleteSession).toHaveBeenCalledExactlyOnceWith('old-session');
    expect(setup.deleteUserSessions).not.toHaveBeenCalled();
    expect(setup.warn).toHaveBeenCalledOnce();
  });

  test('a valid session stays intact without changing the cookie or the database', async () => {
    const setup = setupSessionGuard({ id: USER_ID, sessionVersion: 2 });

    await expect(dropRejectedSession(setup.endpoint, NOW)).resolves.toBe(false);

    expect(setup.context.context.session).not.toBeNull();
    expect(deleteSessionCookie).not.toHaveBeenCalled();
    expect(setup.deleteSession).not.toHaveBeenCalled();
    expect(setup.deleteUserSessions).not.toHaveBeenCalled();
  });
});
