import { type AccountServices, createAccountServices } from '#core/api/account/services.ts';
import {
  confirmEmail,
  CurrentSessionError,
  EmailLinkInvalidError,
  listOwnSessions,
  renameUser,
  revokeOtherSessions,
  revokeOwnSession,
  SessionNotFoundError,
  type Auth,
  type OwnSession,
  type SessionOwner,
} from '#core/api/auth/index.ts';
import { AppError } from '#core/api/errors.ts';
import { createFileService, type FileService } from '#core/api/storage/index.ts';

// What handlers get via ctx.services (ADR 0040): those of the account module (inviting and revoking all sessions) plus
// the app's own. The errors of core become error codes from the registry in the services; the handler catches nothing.
export interface AppServices extends AccountServices {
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
  readonly sessions: AccountServices['sessions'] & {
    readonly list: (who: SessionOwner) => Promise<OwnSession[]>;
    readonly revoke: (who: SessionOwner, id: string) => Promise<void>;
    readonly revokeOthers: (who: SessionOwner) => Promise<void>;
  };
  // File storage (spec bestandsopslag): the service from createFileService; that one already translates every adapter
  // error to STORAGE_UNAVAILABLE, so no second translation here. runServer passes it via
  // createServices(auth, { files }).
  readonly files: FileService;
}

function translate(error: unknown): unknown {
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
  const account = createAccountServices(auth);
  return {
    ...account,
    files: deps.files ?? createFileService(undefined),
    profile: {
      rename: (userId, name) => renameUser(auth, userId, name),
      confirmEmail: (who, token, headers) => translated(confirmEmail(auth, { ...who, token, headers })),
    },
    sessions: {
      ...account.sessions,
      list: (who) => listOwnSessions(auth, who),
      revoke: (who, id) => translated(revokeOwnSession(auth, who, id)),
      revokeOthers: (who) => revokeOtherSessions(auth, who),
    },
  };
}
