import {
  AccountAlreadyActiveError,
  AccountExistsError,
  AccountNotFoundError,
  confirmEmail,
  CurrentSessionError,
  EmailLinkInvalidError,
  inviteUser,
  listOwnSessions,
  reinviteUser,
  renameUser,
  revokeInvitation,
  revokeOtherSessions,
  revokeOwnSession,
  sendResetLink,
  SessionNotFoundError,
  type Auth,
  type OwnSession,
  type SessionOwner,
  type InvitationLifecycle,
} from '#core/api/auth/index.ts';
import { AppError } from '#core/api/errors.ts';
import { createFileService, type FileService } from '#core/api/storage/index.ts';

// What handlers get via ctx.services (ADR 0040): inviting via Better Auth (ADR 0043). The errors of core become error
// codes from the registry here; the handler catches nothing.
export interface AppServices {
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
  // The own account (spec eigen-account); userId always comes from ctx.actor.
  readonly profile: {
    readonly rename: (userId: string, name: string) => Promise<void>;
    // Step 1 or 2 of an email change; headers: those of the request (Better Auth reads the session from them).
    readonly confirmEmail: (
      who: SessionOwner & { readonly name: string },
      token: string,
      headers: Headers,
    ) => Promise<'oud' | 'nieuw'>;
  };
  // The own sessions (spec eigen-account); who always comes from ctx.actor. Never tokens or IP to the outside.
  readonly sessions: {
    readonly list: (who: SessionOwner) => Promise<OwnSession[]>;
    readonly revoke: (who: SessionOwner, id: string) => Promise<void>;
    readonly revokeOthers: (who: SessionOwner) => Promise<void>;
    // All sessions of an account, after blocking (ADR 0043); cleanup as auth_service, the guarantee is in getSession.
    readonly revokeAll: (userId: string) => Promise<void>;
  };
  // File storage (spec bestandsopslag): the service from createFileService; that one already translates every adapter
  // error to STORAGE_UNAVAILABLE, so no second translation here. runServer passes it via
  // createServices(auth, { files }).
  readonly files: FileService;
}

function translate(error: unknown): unknown {
  if (error instanceof AccountExistsError) return new AppError('ALREADY_EXISTS', { cause: error });
  if (error instanceof AccountNotFoundError) return new AppError('NOT_FOUND', { cause: error });
  if (error instanceof AccountAlreadyActiveError) return new AppError('ALREADY_ACTIVE', { cause: error });
  if (error instanceof SessionNotFoundError) return new AppError('NOT_FOUND', { cause: error });
  if (error instanceof CurrentSessionError) return new AppError('VALIDATION', { cause: error });
  if (error instanceof EmailLinkInvalidError) return new AppError('EMAIL_LINK_INVALID', { cause: error });
  return error;
}

// Turns an error of core into an error code from the registry; the handler catches nothing.
function translated<T>(work: Promise<T>): Promise<T> {
  return work.catch((error: unknown) => {
    throw translate(error);
  });
}

// deps.files: the service that runServer composes from config.files (spec create-server, AC-13); without it, a service
// without an adapter (STORAGE_UNAVAILABLE).
export function createServices(auth: Auth, deps: { readonly files?: FileService } = {}): AppServices {
  return {
    files: deps.files ?? createFileService(undefined),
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
    profile: {
      rename: (userId, name) => renameUser(auth, userId, name),
      confirmEmail: (who, token, headers) => translated(confirmEmail(auth, { ...who, token, headers })),
    },
    sessions: {
      list: (who) => listOwnSessions(auth, who),
      revoke: (who, id) => translated(revokeOwnSession(auth, who, id)),
      revokeOthers: (who) => revokeOtherSessions(auth, who),
      revokeAll: async (userId) => {
        await (await auth.$context).internalAdapter.deleteUserSessions(userId);
      },
    },
  };
}
