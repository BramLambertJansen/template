import { describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Auth } from './auth.ts';
import { AccountAlreadyActiveError, AccountNotFoundError, reinviteUser } from './invitations.ts';
import { createRouteEffects } from '../http/route-effects.ts';

function fixture(options: { user?: boolean; credential?: boolean } = {}) {
  const { user = true, credential = false } = options;
  const calls: string[] = [];
  const deleteMany = vi.fn(() => {
    calls.push('deleteMany');
    return Promise.resolve(1);
  });
  const send = vi.fn(() => {
    calls.push('requestPasswordReset');
    return Promise.resolve({ status: true });
  });
  const auth = unsafeCast<Auth>(
    {
      $context: Promise.resolve({
        internalAdapter: {
          findUserById: () => Promise.resolve(user ? { id: 'u1', email: 'u1@example.test' } : null),
          findCredentialAccount: () => Promise.resolve(credential ? { id: 'c1' } : null),
        },
        adapter: { deleteMany },
      }),
      api: { requestPasswordReset: send },
    },
    'test: only the internal reinvite steps are used',
  );
  return { auth, deleteMany, send, calls };
}

// Changed by spec mail-outbox (part B, outbox/AC-21): reinviteUser deletes the old reset tokens right away, before the
// route's commit, and makes no token or mail itself: the worker does that with sendCoreMail. No afterCommit and no
// lifecycle any more.
describe('reinviteUser', () => {
  test('outbox/AC-21: erases the old tokens at once, without requestPasswordReset', async () => {
    const { auth, deleteMany, send, calls } = fixture();
    await reinviteUser(auth, 'u1');
    expect(deleteMany).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    expect(calls).toStrictEqual(['deleteMany']);
    expect(deleteMany).toHaveBeenCalledWith({
      model: 'verification',
      where: [
        { field: 'value', value: 'u1' },
        { field: 'identifier', operator: 'starts_with', value: 'reset-password:' },
      ],
    });
  });

  test('outbox/AC-21: the tokens are gone before the route transaction commits (no afterCommit needed)', async () => {
    const { auth, deleteMany, send } = fixture();
    const effects = createRouteEffects();
    await effects.run(async () => {
      await reinviteUser(auth, 'u1');
      expect(deleteMany).toHaveBeenCalledTimes(1);
    });
    expect(deleteMany).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });

  test('outbox/AC-21: if the deletion fails, reinviteUser throws and nothing is sent', async () => {
    const { auth, deleteMany, send } = fixture();
    deleteMany.mockRejectedValueOnce(new Error('delete failed'));
    await expect(reinviteUser(auth, 'u1')).rejects.toThrow('delete failed');
    expect(send).not.toHaveBeenCalled();
  });

  test('outbox/AC-21: an unknown user and an active account throw without deleting anything', async () => {
    const missing = fixture({ user: false });
    await expect(reinviteUser(missing.auth, 'u1')).rejects.toBeInstanceOf(AccountNotFoundError);
    const active = fixture({ credential: true });
    await expect(reinviteUser(active.auth, 'u1')).rejects.toBeInstanceOf(AccountAlreadyActiveError);
    expect([missing.calls, active.calls]).toStrictEqual([[], []]);
  });
});
