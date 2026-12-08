import type { Auth } from './auth.ts';
import { AccountAlreadyActiveError, AccountNotFoundError, deleteResetTokens } from './invitations.ts';
import { accountRejection } from './session-policy.ts';
import { MailSendError, runWithMailOutcome } from './mail-outcome.ts';

// The sending of a core mail by the worker of the mail outbox (spec mail-outbox, part B and D; job core.mail in
// src/core/api/jobs/mail-job.ts). The row in app.mail_outbox holds only { kind, userId }: the link is only made here.
// Kinds: core.invitation (account without a credential) and core.password_reset (active account). Outcomes:
// AccountNotFoundError (NOT_FOUND; also a non-active account with a reset link, OV-15), AccountAlreadyActiveError
// (ALREADY_ACTIVE, invitation only) or MailSendError (SMTP_ERROR); in those cases no mail goes out. Every other error
// is INTERNAL_ERROR for the worker. An unknown kind fails closed.

export interface CoreMail {
  readonly kind: string;
  readonly userId: string;
}

class UnsupportedMailKindError extends Error {
  constructor() {
    super('Onbekende soort core-mail');
  }
}

export async function sendCoreMail(auth: Auth, mail: CoreMail): Promise<void> {
  if (mail.kind === 'core.invitation') return sendInvitationMail(auth, mail.userId);
  if (mail.kind === 'core.password_reset') return sendResetMail(auth, mail.userId);
  throw new UnsupportedMailKindError();
}

async function sendInvitationMail(auth: Auth, userId: string): Promise<void> {
  const context = await auth.$context;
  const user = await context.internalAdapter.findUserById(userId);
  if (user === null) throw new AccountNotFoundError();
  if ((await context.internalAdapter.findCredentialAccount(userId)) !== null) throw new AccountAlreadyActiveError();
  // Only the newest link works (also on a second send of the same row, at-least-once).
  await deleteResetTokens(auth, user.id);
  // sendResetPassword (reset-password.ts) catches an SMTP error and records it in this context (OV-1 a, OV-13).
  const outcome = await runWithMailOutcome(
    () => auth.api.requestPasswordReset({ body: { email: user.email } }),
    'invitation',
  );
  if (outcome.failed) throw new MailSendError();
  // A password was set in the meantime: the callback chose the reset mail and sent nothing.
  if (outcome.skipped) throw new AccountAlreadyActiveError();
}

// Only an active account (user, credential, not blocked or deactivated; equal to status 'active' in
// app.accounts) gets a reset mail. Another account gives NOT_FOUND (OV-15 a): no mail, no token, and never an
// invitation.
async function sendResetMail(auth: Auth, userId: string): Promise<void> {
  const context = await auth.$context;
  const user = await context.internalAdapter.findUserById(userId);
  if (user === null) throw new AccountNotFoundError();
  if (accountRejection(user) !== null) throw new AccountNotFoundError();
  if ((await context.internalAdapter.findCredentialAccount(userId)) === null) throw new AccountNotFoundError();
  await deleteResetTokens(auth, user.id);
  const outcome = await runWithMailOutcome(
    () => auth.api.requestPasswordReset({ body: { email: user.email } }),
    'reset',
  );
  if (outcome.failed) throw new MailSendError();
  // Without a credential in the meantime: the callback chose the invitation and sent nothing.
  if (outcome.skipped) throw new AccountNotFoundError();
}
