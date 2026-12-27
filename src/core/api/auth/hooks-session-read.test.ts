import { getSessionFromCtx } from 'better-auth/api';
import { expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { createHooks } from './hooks.ts';

vi.mock('better-auth/api', async (original) => ({
  ...(await original<typeof import('better-auth/api')>()),
  getSessionFromCtx: vi.fn(),
}));

// An MFA check without a session refuses by itself and does not leave it to the endpoint, which reads the session again
// (spec eigen-account, AC-14 and AC-19). A session that cannot be read stops earlier: session-guard.test.ts.
test.each([
  '/change-password',
  '/change-email',
  '/two-factor/generate-backup-codes',
  '/two-factor/get-totp-uri',
  '/two-factor/disable',
])('eigen-account/AC-19: %s without a session: the hook itself refuses with 401', async (path) => {
  vi.mocked(getSessionFromCtx).mockResolvedValue(null);
  const { before } = createHooks(null, Date.now, {
    claimOnce: () => Promise.resolve(true),
    resetOwner: () => Promise.resolve(null),
    endOpenAccess: () => Promise.resolve(),
  });
  const ctx = unsafeCast<Parameters<typeof before>[0]>(
    {
      path,
      body: { password: 'x', revokeOtherSessions: true },
      headers: new Headers(),
      context: { secret: 'x', authCookies: { sessionToken: { name: 'session' } } },
    },
    'Unit fixture holds the fields the before hook uses without a session',
  );

  await expect(before(ctx)).rejects.toMatchObject({ statusCode: 401, body: { code: 'UNAUTHORIZED' } });
});
