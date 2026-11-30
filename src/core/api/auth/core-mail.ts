import type { Auth } from './auth.ts';
import { AccountAlreadyActiveError, AccountNotFoundError, deleteResetTokens } from './invitations.ts';
import { MailSendError, runWithMailOutcome } from './mail-outcome.ts';

// De verzending van een core-mail door de worker van de mail-outbox (spec mail-outbox, deel B; taak core.mail in
// src/core/api/jobs/mail-job.ts). De rij in app.mail_outbox bevat alleen { kind, userId }: de link ontstaat pas hier.
// Uitkomsten: AccountNotFoundError (NOT_FOUND), AccountAlreadyActiveError (ALREADY_ACTIVE) of MailSendError (SMTP_ERROR); in
// die gevallen gaat er geen mail. Elke andere fout is voor de worker INTERNAL_ERROR.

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
  // core.password_reset volgt in deel D van de spec; tot dan verstuurt de worker alleen uitnodigingen (fail-closed).
  if (mail.kind !== 'core.invitation') throw new UnsupportedMailKindError();
  const context = await auth.$context;
  const user = await context.internalAdapter.findUserById(mail.userId);
  if (user === null) throw new AccountNotFoundError();
  if ((await context.internalAdapter.findCredentialAccount(mail.userId)) !== null)
    throw new AccountAlreadyActiveError();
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
