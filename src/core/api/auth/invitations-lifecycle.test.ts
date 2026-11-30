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
    'test: alleen de interne uitnodigingsstappen worden gebruikt',
  );
  return { auth, deleteUser, send };
}

// Gewijzigd door de opdracht: een commitfout bewijst geen rollback. Alleen expliciet bevestigde rollback compenseert.
test.each(['rolledBack', 'unknown'] as const)(
  'uitkomst %s bepaalt of het auth-account wordt opgeruimd',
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

// Gewijzigd door spec mail-outbox (deel B, outbox/AC-23): inviteUser maakt geen link meer en stuurt geen mail; een fout na het
// aanmaken komt uit beforeMail (rol, auditregel, enqueue). Een fout daar met een route-transactie laat het account staan tot de
// rollback bevestigd is; zonder app-transactie ruimt hij het account direct op.
test('outbox/AC-23: een fout uit beforeMail na commit-registratie ruimt niets zelf op: alleen een bevestigde rollback compenseert', async () => {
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

test('outbox/AC-15: inviteUser roept beforeMail aan en maakt zelf geen reset-token of mail, ook niet na commit', async () => {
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

test('outbox/AC-23: rechtstreeks uitnodigen zonder transactie ruimt ook een fout na beforeMail op', async () => {
  const { auth, deleteUser, send } = fixture();
  const beforeMail = () => Promise.reject(new Error('enqueue failed'));
  await expect(inviteUser(auth, { name: 'New', email: 'new@example.test' }, { beforeMail })).rejects.toThrow(
    'enqueue failed',
  );
  expect(deleteUser).toHaveBeenCalledWith('new');
  expect(send).not.toHaveBeenCalled();
});

test('outbox/AC-15: rechtstreeks uitnodigen zonder transactie verstuurt geen mail meer (de worker doet dat met sendCoreMail)', async () => {
  const { auth, send } = fixture();
  await expect(inviteUser(auth, { name: 'New', email: 'new@example.test' })).resolves.toStrictEqual({ userId: 'new' });
  expect(send).not.toHaveBeenCalled();
});
