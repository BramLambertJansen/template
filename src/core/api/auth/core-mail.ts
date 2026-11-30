import type { Auth } from './auth.ts';
import { AccountAlreadyActiveError, AccountNotFoundError, deleteResetTokens } from './invitations.ts';
import { accountRejection } from './session-policy.ts';
import { MailSendError, runWithMailOutcome } from './mail-outcome.ts';

// De verzending van een core-mail door de worker van de mail-outbox (spec mail-outbox, deel B en D; taak core.mail in
// src/core/api/jobs/mail-job.ts). De rij in app.mail_outbox bevat alleen { kind, userId }: de link ontstaat pas hier.
// Soorten: core.invitation (account zonder credential) en core.password_reset (actief account). Uitkomsten:
// AccountNotFoundError (NOT_FOUND; ook een niet-actief account bij een resetlink, OV-15), AccountAlreadyActiveError
// (ALREADY_ACTIVE, alleen uitnodiging) of MailSendError (SMTP_ERROR); in die gevallen gaat er geen mail. Elke andere fout is
// voor de worker INTERNAL_ERROR. Een onbekende soort faalt gesloten.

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
  // Alleen de nieuwste link werkt (ook bij een tweede verzending van dezelfde rij, at-least-once).
  await deleteResetTokens(auth, user.id);
  // sendResetPassword (reset-password.ts) vangt een SMTP-fout af en legt hem in deze context vast (OV-1 a, OV-13).
  const outcome = await runWithMailOutcome(
    () => auth.api.requestPasswordReset({ body: { email: user.email } }),
    'invitation',
  );
  if (outcome.failed) throw new MailSendError();
  // Intussen een wachtwoord ingesteld: de callback koos de resetmail en verstuurde niets.
  if (outcome.skipped) throw new AccountAlreadyActiveError();
}

// Alleen een actief account (gebruiker, credential, niet geblokkeerd of gedeactiveerd; gelijk aan status 'active' in
// app.accounts) krijgt een resetmail. Een ander account geeft NOT_FOUND (OV-15 a): geen mail, geen token, en nooit een uitnodiging.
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
  // Intussen zonder credential: de callback koos de uitnodiging en verstuurde niets.
  if (outcome.skipped) throw new AccountNotFoundError();
}
