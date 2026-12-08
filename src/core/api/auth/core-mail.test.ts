import type { Pool } from 'pg';
import { describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Auth } from './auth.ts';
import { sendCoreMail } from './core-mail.ts';
import { AccountAlreadyActiveError, AccountNotFoundError } from './invitations.ts';
import type { Mailing } from './mailing.ts';
import { createSendResetPassword } from './reset-password.ts';

// sendCoreMail (spec mail-outbox, part B, review finding 3): between the check "no credential yet" and the Better Auth
// callback the user can set a password. The callback then takes the credential branch; for a core.invitation row no
// reset mail may go out. Simulated: the check sees no credential, the callback (the real createSendResetPassword)
// does; requestPasswordReset calls that callback, as Better Auth does.
const USER = { id: 'u1', email: 'rita@example.test', name: 'Rita' };

// Default (part B): the check sees no credential, the callback does. `vanishing` reverses that (part D, AC-41): the check
// sees a credential, then it disappears and the callback no longer sees one.
function fixture({ vanishing = false }: { vanishing?: boolean } = {}) {
  const sendInvitation = vi.fn<(invitation: { url: string }) => Promise<void>>(() => Promise.resolve());
  const resetPassword = vi.fn<Mailing['resetPassword']>(() => Promise.resolve());
  const pool = unsafeCast<Pool>(
    { query: () => Promise.resolve(vanishing ? { rows: [], rowCount: 0 } : { rows: [{}], rowCount: 1 }) },
    'test: alleen query wordt gebruikt; de callback ziet wel of geen credential en tokenrij',
  );
  const mailing = unsafeCast<Mailing>({ resetPassword }, 'test: alleen resetPassword wordt gebruikt');
  const callback = createSendResetPassword({
    database: pool,
    mailing,
    linkFor: (token) => `https://app.example.test/uitnodiging?token=${token}`,
    sendInvitation,
  });
  const auth = unsafeCast<Auth>(
    {
      $context: Promise.resolve({
        internalAdapter: {
          findUserById: () => Promise.resolve(USER),
          findCredentialAccount: () => Promise.resolve(vanishing ? { id: 'a1' } : null),
        },
        adapter: { deleteMany: () => Promise.resolve(0) },
      }),
      api: { requestPasswordReset: () => callback({ user: USER, token: 'tok' }).then(() => ({ status: true })) },
    },
    'test: alleen de stappen van sendCoreMail worden gebruikt',
  );
  return { auth, sendInvitation, resetPassword };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe('sendCoreMail: wachtwoord ingesteld tussen controle en verzenden', () => {
  test('outbox/AC-24: een core.invitation voor een account dat intussen een credential kreeg, geeft AccountAlreadyActiveError', async () => {
    const { auth } = fixture();

    const error = await rejectionOf(sendCoreMail(auth, { kind: 'core.invitation', userId: 'u1' }));

    expect(error).toBeInstanceOf(AccountAlreadyActiveError);
  });

  test('outbox/AC-24: en er gaat geen mail uit (geen uitnodiging, geen resetmail)', async () => {
    const { auth, sendInvitation, resetPassword } = fixture();

    await rejectionOf(sendCoreMail(auth, { kind: 'core.invitation', userId: 'u1' }));

    expect(sendInvitation).not.toHaveBeenCalled();
    expect(resetPassword).not.toHaveBeenCalled();
  });
});

// Part D, AC-41: the reverse race. The pre-check of sendResetMail sees a credential, then it disappears; the
// callback (the real createSendResetPassword) then picks the invitation, skips the mail and runWithMailOutcome returns
// `skipped`. Expected: AccountNotFoundError and no mail at all, not even an invitation.
describe('sendCoreMail: credential verdwijnt tussen controle en verzenden (core.password_reset)', () => {
  test('outbox/AC-41: een core.password_reset zonder credential in de callback geeft AccountNotFoundError', async () => {
    const { auth } = fixture({ vanishing: true });

    const error = await rejectionOf(sendCoreMail(auth, { kind: 'core.password_reset', userId: 'u1' }));

    expect(error).toBeInstanceOf(AccountNotFoundError);
  });

  test('outbox/AC-41: en er gaat nooit een uitnodiging of resetmail uit', async () => {
    const { auth, sendInvitation, resetPassword } = fixture({ vanishing: true });

    await rejectionOf(sendCoreMail(auth, { kind: 'core.password_reset', userId: 'u1' }));

    expect(sendInvitation).not.toHaveBeenCalled();
    expect(resetPassword).not.toHaveBeenCalled();
  });
});
