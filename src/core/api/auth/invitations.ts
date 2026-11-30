import type { Auth } from './auth.ts';

// Uitnodigen via de reset-flow van Better Auth (ADR 0043): de gebruiker bestaat meteen, zonder credential-account
// (status "uitgenodigd"), en krijgt via de mail-outbox (spec mail-outbox) een eenmalige link om zijn wachtwoord in te stellen.

export class AccountAlreadyActiveError extends Error {
  constructor() {
    super('Dit account is al actief');
  }
}

export class AccountExistsError extends Error {
  constructor() {
    super('Er bestaat al een account met dit e-mailadres');
  }
}

export class AccountNotFoundError extends Error {
  constructor() {
    super('Account bestaat niet');
  }
}

export interface InvitationLifecycle {
  readonly afterCommit: (effect: () => Promise<unknown>) => void;
  readonly afterRollback: (effect: () => Promise<unknown>) => void;
}

interface InvitationSetup extends Partial<Pick<InvitationLifecycle, 'afterRollback'>> {
  readonly beforeMail: (userId: string) => Promise<void>;
}

// Maakt het account (status "uitgenodigd") en roept beforeMail aan: de route zet daar rol, auditregel en de rij in de
// mail-outbox (spec mail-outbox, deel B). Geen link en geen mail meer: die maakt de worker met sendCoreMail (core-mail.ts).
// Een route registreert de compensatie na rollback (geen delete die op zijn eigen FK-lock wacht); zonder app-transactie
// ruimt een fout in beforeMail het account direct op.
export async function inviteUser(
  auth: Auth,
  input: { name: string; email: string },
  setup: InvitationSetup | ((userId: string) => Promise<void>) = () => Promise.resolve(),
): Promise<{ userId: string }> {
  const steps: InvitationSetup = typeof setup === 'function' ? { beforeMail: setup } : setup;
  const context = await auth.$context;
  const email = input.email.toLowerCase();
  if ((await context.internalAdapter.findUserByEmail(email)) !== null) throw new AccountExistsError();
  // Uniek op e-mail in de database: van twee gelijktijdige uitnodigingen slaagt er één (23505 → ALREADY_EXISTS).
  const user = await context.internalAdapter.createUser(
    { name: input.name, email, emailVerified: false },
    { method: 'admin' },
  );
  const cleanup = () => context.internalAdapter.deleteUser(user.id);
  steps.afterRollback?.(cleanup);
  try {
    await steps.beforeMail(user.id);
  } catch (error) {
    if (steps.afterRollback === undefined) await cleanup();
    throw error;
  }
  return { userId: user.id };
}

// Opnieuw uitnodigen (spec mail-outbox, deel B, outbox/AC-21): na de controles gaan de oude reset-tokens direct weg, vóór de
// commit van de route. Na de commit kan de worker de nieuwe rij al geclaimd en een token gemaakt hebben; een delete na de
// commit zou dat nieuwe token wissen. De route zet daarna de rij in de outbox; de worker maakt de link en verstuurt.
export async function reinviteUser(auth: Auth, userId: string): Promise<void> {
  const context = await auth.$context;
  const user = await context.internalAdapter.findUserById(userId);
  if (user === null) throw new AccountNotFoundError();
  if ((await context.internalAdapter.findCredentialAccount(userId)) !== null) throw new AccountAlreadyActiveError();
  await deleteResetTokens(auth, userId);
}

// Alleen de nieuwste link werkt: de reset-tokens (uitnodiging of resetlink) van deze gebruiker gaan weg.
export async function deleteResetTokens(auth: Auth, userId: string): Promise<void> {
  const context = await auth.$context;
  await context.adapter.deleteMany({
    model: 'verification',
    where: [
      { field: 'value', value: userId },
      { field: 'identifier', operator: 'starts_with', value: 'reset-password:' },
    ],
  });
}

// Oude tokens weg en een nieuwe via de reset-flow (synchroon pad van de resetlink tot deel D van spec mail-outbox).
async function replaceResetToken(auth: Auth, user: { readonly id: string; readonly email: string }): Promise<void> {
  await deleteResetTokens(auth, user.id);
  await auth.api.requestPasswordReset({ body: { email: user.email } });
}

// Resetlink voor een actief account (spec accountbeheer-uitbreiding, accounts/AC-16): de route toetst eerst de status in
// app.accounts. Nog synchroon (tot deel D van spec mail-outbox): tokens weg, aanmaken en mail na commit van de route;
// sendResetPassword (reset-password.ts) kiest de resetmail met de korte TTL omdat het account een credential heeft.
export async function sendResetLink(
  auth: Auth,
  userId: string,
  lifecycle?: Pick<InvitationLifecycle, 'afterCommit'>,
): Promise<void> {
  const context = await auth.$context;
  const user = await context.internalAdapter.findUserById(userId);
  if (user === null) throw new AccountNotFoundError();
  const send = () => replaceResetToken(auth, user);
  if (lifecycle === undefined) await send();
  else lifecycle.afterCommit(send);
}

// Uitnodiging intrekken (spec accountbeheer-uitbreiding, accounts/AC-15): de transactie staat in revoke-invitation.ts. Een
// account dat inmiddels een wachtwoord heeft, blijft staan (ALREADY_ACTIVE); een onbekend account geeft NOT_FOUND.
export async function revokeInvitation(auth: Pick<Auth, 'revokeInvitation'>, userId: string): Promise<void> {
  const outcome = await auth.revokeInvitation(userId);
  if (outcome === 'not-found') throw new AccountNotFoundError();
  if (outcome === 'active') throw new AccountAlreadyActiveError();
}
