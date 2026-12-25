import {
  AccountAlreadyActiveError,
  AccountExistsError,
  AccountNotFoundError,
  inviteUser,
  reinviteUser,
  revokeInvitation,
  sendResetLink,
  type Auth,
  type InvitationLifecycle,
} from '../auth/index.ts';
import { AppError } from '../errors.ts';

// The services of the account module (ADR 0124). `AppServices extends AccountServices`, and the app spreads
// createAccountServices(auth) into its own object.
export interface AccountServices {
  readonly invitations: {
    readonly invite: (
      input: { readonly name: string; readonly email: string },
      beforeMail: (userId: string) => Promise<void>,
      lifecycle?: Pick<InvitationLifecycle, 'afterRollback'>,
    ) => Promise<{ userId: string }>;
    // Erases the old links right away (before the commit); the route then puts the row in the mail outbox
    // (spec mail-outbox, part B).
    readonly reinvite: (userId: string) => Promise<void>;
    // Revoke as auth_service in its own transaction (spec accountbeheer-uitbreiding); the route checks app.accounts
    // first.
    readonly revoke: (userId: string) => Promise<void>;
    // Reset link for an active account: erases the old links right away (before the commit); the route then puts the
    // row in the mail outbox (spec mail-outbox, part D) and checks the status in app.accounts first.
    readonly sendResetLink: (userId: string) => Promise<void>;
  };
  readonly sessions: {
    // All sessions of an account, after blocking (ADR 0043); cleanup as auth_service, the guarantee is in getSession.
    readonly revokeAll: (userId: string) => Promise<void>;
  };
}

function translate(error: unknown): unknown {
  if (error instanceof AccountExistsError) return new AppError('ALREADY_EXISTS', { cause: error });
  if (error instanceof AccountNotFoundError) return new AppError('NOT_FOUND', { cause: error });
  if (error instanceof AccountAlreadyActiveError) return new AppError('ALREADY_ACTIVE', { cause: error });
  return error;
}

// Turns an error of core into an error code from the registry; the handler catches nothing.
function translated<T>(work: Promise<T>): Promise<T> {
  return work.catch((error: unknown) => {
    throw translate(error);
  });
}

export function createAccountServices(auth: Auth): AccountServices {
  return {
    invitations: {
      invite: (input, beforeMail, lifecycle) =>
        inviteUser(auth, input, { beforeMail, ...lifecycle }).catch((error: unknown) => {
          throw translate(error);
        }),
      reinvite: (userId) =>
        reinviteUser(auth, userId).catch((error: unknown) => {
          throw translate(error);
        }),
      revoke: (userId) => translated(revokeInvitation(auth, userId)),
      sendResetLink: (userId) => translated(sendResetLink(auth, userId)),
    },
    sessions: {
      revokeAll: async (userId) => {
        await (await auth.$context).internalAdapter.deleteUserSessions(userId);
      },
    },
  };
}
