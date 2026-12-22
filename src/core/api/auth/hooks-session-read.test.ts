import { getSessionFromCtx } from 'better-auth/api';
import { expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { createHooks } from './hooks.ts';

vi.mock('better-auth/api', async (original) => ({
  ...(await original<typeof import('better-auth/api')>()),
  getSessionFromCtx: vi.fn(),
}));

// Better Auth answers null when reading the session failed, not only when there is none. An MFA check then refuses
// itself: the endpoint reads the session again, and that read can succeed (spec eigen-account, AC-14 and AC-19).
test.each([
  '/change-password',
  '/change-email',
  '/two-factor/generate-backup-codes',
  '/two-factor/get-totp-uri',
  '/two-factor/disable',
])('eigen-account/AC-19: %s with an unreadable session: the hook itself refuses with 401', async (path) => {
  vi.mocked(getSessionFromCtx).mockResolvedValue(null);
  const { before } = createHooks(null, Date.now, {
    claimOnce: () => Promise.resolve(true),
    resetOwner: () => Promise.resolve(null),
    endOpenAccess: () => Promise.resolve(),
  });
  const ctx = unsafeCast<Parameters<typeof before>[0]>(
    { path, body: { password: 'x', revokeOtherSessions: true }, headers: new Headers(), context: {} },
    'Unit fixture holds the fields the before hook uses without a session',
  );

  await expect(before(ctx)).rejects.toMatchObject({ statusCode: 401, body: { code: 'UNAUTHORIZED' } });
});
