import type { Pool } from 'pg';
import { describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Auth } from './auth.ts';
import { sendCoreMail } from './core-mail.ts';
import { AccountAlreadyActiveError, AccountNotFoundError } from './invitations.ts';
import type { Mailing } from './mailing.ts';
import { createSendResetPassword } from './reset-password.ts';

// sendCoreMail (spec mail-outbox, deel B, review-bevinding 3): tussen de controle "nog geen credential" en de callback van
// Better Auth kan de gebruiker een wachtwoord instellen. De callback kiest dan de credential-tak; voor een core.invitation-rij
// mag er geen resetmail uit. Nagebootst: de controle ziet geen credential, de callback (het echte createSendResetPassword)
// wel; requestPasswordReset roept die callback aan, zoals Better Auth doet.
const USER = { id: 'u1', email: 'rita@example.test', name: 'Rita' };

function fixture() {
  const sendInvitation = vi.fn<(invitation: { url: string }) => Promise<void>>(() => Promise.resolve());
  const resetPassword = vi.fn<Mailing['resetPassword']>(() => Promise.resolve());
  const pool = unsafeCast<Pool>(
    { query: () => Promise.resolve({ rows: [{}], rowCount: 1 }) },
    'test: alleen query wordt gebruikt; elke query ziet een credential en een tokenrij',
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
          findCredentialAccount: () => Promise.resolve(null),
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

// Deel D, AC-41: de omgekeerde race. De voorcontrole van sendResetMail ziet een credential, daarna verdwijnt hij; de
// callback (het echte createSendResetPassword) kiest dan de uitnodiging, slaat de mail over en runWithMailOutcome geeft
// `skipped`. Verwacht: AccountNotFoundError en geen enkele mail, ook geen uitnodiging.
function vanishingCredentialFixture() {
  const sendInvitation = vi.fn<(invitation: { url: string }) => Promise<void>>(() => Promise.resolve());
  const resetPassword = vi.fn<Mailing['resetPassword']>(() => Promise.resolve());
  const pool = unsafeCast<Pool>(
    { query: () => Promise.resolve({ rows: [], rowCount: 0 }) },
    'test: alleen query wordt gebruikt; de callback ziet geen credential meer',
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
          findCredentialAccount: () => Promise.resolve({ id: 'a1' }),
        },
        adapter: { deleteMany: () => Promise.resolve(0) },
      }),
      api: { requestPasswordReset: () => callback({ user: USER, token: 'tok' }).then(() => ({ status: true })) },
    },
    'test: alleen de stappen van sendCoreMail worden gebruikt',
  );
  return { auth, sendInvitation, resetPassword };
}

describe('sendCoreMail: credential verdwijnt tussen controle en verzenden (core.password_reset)', () => {
  test('outbox/AC-41: een core.password_reset zonder credential in de callback geeft AccountNotFoundError', async () => {
    const { auth } = vanishingCredentialFixture();

    const error = await rejectionOf(sendCoreMail(auth, { kind: 'core.password_reset', userId: 'u1' }));

    expect(error).toBeInstanceOf(AccountNotFoundError);
  });

  test('outbox/AC-41: en er gaat nooit een uitnodiging of resetmail uit', async () => {
    const { auth, sendInvitation, resetPassword } = vanishingCredentialFixture();

    await rejectionOf(sendCoreMail(auth, { kind: 'core.password_reset', userId: 'u1' }));

    expect(sendInvitation).not.toHaveBeenCalled();
    expect(resetPassword).not.toHaveBeenCalled();
  });
});
