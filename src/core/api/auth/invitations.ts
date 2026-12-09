import type { Auth } from './auth.ts';

// Inviting via the reset flow of Better Auth (ADR 0043): the user exists at once, without a credential account
// (status "uitgenodigd"), and gets via the mail outbox (spec mail-outbox) a one-time link to set their password.

export class AccountAlreadyActiveError extends Error {
  constructor() {
    super('This account is already active');
  }
}

export class AccountExistsError extends Error {
  constructor() {
    super('An account with this email address already exists');
  }
}

export class AccountNotFoundError extends Error {
  constructor() {
    super('Account does not exist');
  }
}

export interface InvitationLifecycle {
  readonly afterCommit: (effect: () => Promise<unknown>) => void;
  readonly afterRollback: (effect: () => Promise<unknown>) => void;
}

interface InvitationSetup extends Partial<Pick<InvitationLifecycle, 'afterRollback'>> {
  readonly beforeMail: (userId: string) => Promise<void>;
}

// Creates the account (status "uitgenodigd") and calls beforeMail: there the route sets role, audit row and the row in
// the mail outbox (spec mail-outbox, part B). No link and no mail anymore: the worker makes those with sendCoreMail
// (core-mail.ts). A route registers the compensation after rollback (no delete that waits on its own FK lock); without
// an app transaction an error in beforeMail cleans up the account at once.
export async function inviteUser(
  auth: Auth,
  input: { name: string; email: string },
  setup: InvitationSetup | ((userId: string) => Promise<void>) = () => Promise.resolve(),
): Promise<{ userId: string }> {
  const steps: InvitationSetup = typeof setup === 'function' ? { beforeMail: setup } : setup;
  const context = await auth.$context;
  const email = input.email.toLowerCase();
  if ((await context.internalAdapter.findUserByEmail(email)) !== null) throw new AccountExistsError();
  // Unique on email in the database: of two concurrent invitations one succeeds (23505 → ALREADY_EXISTS).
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

// Reinvite (spec mail-outbox, part B, outbox/AC-21): after the checks the old reset tokens go away at once, before the
// commit of the route. After the commit the worker may already have claimed the new row and made a token; a delete
// after the commit would erase that new token. The route then puts the row in the outbox; the worker makes the link and
// sends.
export async function reinviteUser(auth: Auth, userId: string): Promise<void> {
  const context = await auth.$context;
  const user = await context.internalAdapter.findUserById(userId);
  if (user === null) throw new AccountNotFoundError();
  if ((await context.internalAdapter.findCredentialAccount(userId)) !== null) throw new AccountAlreadyActiveError();
  await deleteResetTokens(auth, userId);
}

// Only the newest link works: the reset tokens (invitation or reset link) of this user go away.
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

// Reset link for an active account (spec accountbeheer-uitbreiding, accounts/AC-16; spec mail-outbox, part D): the
// route first checks the status in app.accounts. Here only the existence and removing the old reset tokens, right
// before the commit of the route: a delete after the commit could erase the token the worker just made. The route then
// puts the row in the mail outbox; the worker makes the link and sends the reset mail (sendCoreMail in core-mail.ts).
export async function sendResetLink(auth: Auth, userId: string): Promise<void> {
  const context = await auth.$context;
  const user = await context.internalAdapter.findUserById(userId);
  if (user === null) throw new AccountNotFoundError();
  await deleteResetTokens(auth, userId);
}

// Revoke an invitation (spec accountbeheer-uitbreiding, accounts/AC-15): the transaction is in revoke-invitation.ts. An
// account that has a password by now stays (ALREADY_ACTIVE); an unknown account gives NOT_FOUND.
export async function revokeInvitation(auth: Pick<Auth, 'revokeInvitation'>, userId: string): Promise<void> {
  const outcome = await auth.revokeInvitation(userId);
  if (outcome === 'not-found') throw new AccountNotFoundError();
  if (outcome === 'active') throw new AccountAlreadyActiveError();
}
