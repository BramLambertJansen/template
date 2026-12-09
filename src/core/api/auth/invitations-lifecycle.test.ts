import { expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Auth } from './auth.ts';
import { inviteUser } from './invitations.ts';
import { createRouteEffects } from '../http/route-effects.ts';

function fixture() {
  const deleteUser = vi.fn(() => Promise.resolve());
  const send = vi.fn(() => Promise.resolve({ status: true }));
  const auth = unsafeCast<Auth>(
    {
      $context: Promise.resolve({
        internalAdapter: {
          findUserByEmail: () => Promise.resolve(null),
          createUser: () => Promise.resolve({ id: 'new', email: 'new@example.test' }),
          deleteUser,
        },
      }),
      api: { requestPasswordReset: send },
    },
    'test: only the internal invitation steps are used',
  );
  return { auth, deleteUser, send };
}

// Changed by the task: a commit error proves no rollback. Only an explicitly confirmed rollback compensates.
test.each(['rolledBack', 'unknown'] as const)(
  'outcome %s decides whether the auth account is cleaned up',
  async (outcome) => {
    const { auth, deleteUser, send } = fixture();
    const effects = createRouteEffects();
    await expect(
      effects.run(async () => {
        await inviteUser(
          auth,
          { name: 'New', email: 'new@example.test' },
          { ...effects, beforeMail: () => Promise.resolve() },
        );
        expect(deleteUser).not.toHaveBeenCalled();
        expect(send).not.toHaveBeenCalled();
        effects.onTransactionOutcome(outcome);
        throw new Error('commit failed');
      }),
    ).rejects.toThrow('commit failed');
    if (outcome === 'rolledBack') expect(deleteUser).toHaveBeenCalledWith('new');
    else expect(deleteUser).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  },
);

// Changed by spec mail-outbox (part B, outbox/AC-23): inviteUser no longer makes a link and sends no mail; an error after
// creation comes from beforeMail (role, audit row, enqueue). An error there with a route transaction leaves the account in
// place until the rollback is confirmed; without an app transaction it cleans up the account right away.
test('outbox/AC-23: an error from beforeMail after commit registration cleans up nothing itself: only a confirmed rollback compensates', async () => {
  const { auth, deleteUser, send } = fixture();
  const effects = createRouteEffects();
  const beforeMail = vi.fn(() => Promise.reject(new Error('enqueue failed')));
  await expect(
    effects.run(async () => {
      await inviteUser(auth, { name: 'New', email: 'new@example.test' }, { ...effects, beforeMail });
    }),
  ).rejects.toThrow('enqueue failed');
  expect(beforeMail).toHaveBeenCalledWith('new');
  expect(deleteUser).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

test('outbox/AC-15: inviteUser calls beforeMail and makes no reset token or mail itself, not even after commit', async () => {
  const { auth, deleteUser, send } = fixture();
  const effects = createRouteEffects();
  const beforeMail = vi.fn(() => Promise.resolve());
  const afterCommit = vi.spyOn(effects, 'afterCommit');
  await effects.run(async () => {
    await inviteUser(auth, { name: 'New', email: 'new@example.test' }, { ...effects, beforeMail });
  });
  expect(beforeMail).toHaveBeenCalledWith('new');
  expect(afterCommit).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  expect(deleteUser).not.toHaveBeenCalled();
});

test('outbox/AC-23: inviting directly without a transaction also cleans up an error after beforeMail', async () => {
  const { auth, deleteUser, send } = fixture();
  const beforeMail = () => Promise.reject(new Error('enqueue failed'));
  await expect(inviteUser(auth, { name: 'New', email: 'new@example.test' }, { beforeMail })).rejects.toThrow(
    'enqueue failed',
  );
  expect(deleteUser).toHaveBeenCalledWith('new');
  expect(send).not.toHaveBeenCalled();
});

test('outbox/AC-15: inviting directly without a transaction no longer sends mail (the worker does that with sendCoreMail)', async () => {
  const { auth, send } = fixture();
  await expect(inviteUser(auth, { name: 'New', email: 'new@example.test' })).resolves.toStrictEqual({ userId: 'new' });
  expect(send).not.toHaveBeenCalled();
});
