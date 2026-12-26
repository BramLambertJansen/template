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
  type InvitationLifecycle,
  type OwnSession,
  type SessionOwner,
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
  readonly sessions: {
    // All sessions of an account, after blocking (ADR 0043); cleanup as auth_service, the guarantee is in getSession.
    readonly revokeAll: (userId: string) => Promise<void>;
    // The own sessions (spec eigen-account); who always comes from ctx.actor. Never tokens or IP to the outside.
    readonly list: (who: SessionOwner) => Promise<OwnSession[]>;
    readonly revoke: (who: SessionOwner, id: string) => Promise<void>;
    readonly revokeOthers: (who: SessionOwner) => Promise<void>;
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

function translateOwn(error: unknown): unknown {
  if (error instanceof SessionNotFoundError) return new AppError('NOT_FOUND', { cause: error });
  if (error instanceof CurrentSessionError) return new AppError('VALIDATION', { cause: error });
  if (error instanceof EmailLinkInvalidError) return new AppError('EMAIL_LINK_INVALID', { cause: error });
  return error;
}

// Only for sessions.revoke and profile.confirmEmail; the other functions of the own account translate nothing.
function translatedOwn<T>(work: Promise<T>): Promise<T> {
  return work.catch((error: unknown) => {
    throw translateOwn(error);
  });
}

// The groups that createAccountServices made. It only remembers objects of core, no input of an app.
const made = new WeakSet<object>();

// Frozen, so no function of a kit group can be replaced after the fact.
function kitGroup<Group extends object>(group: Group): Group {
  made.add(Object.freeze(group));
  return group;
}

function invitationServices(auth: Auth): AccountServices['invitations'] {
  return kitGroup({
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
  });
}

function profileServices(auth: Auth): AccountServices['profile'] {
  return kitGroup({
    rename: (userId, name) => renameUser(auth, userId, name),
    confirmEmail: (who, token, headers) => translatedOwn(confirmEmail(auth, { ...who, token, headers })),
  });
}

function sessionServices(auth: Auth): AccountServices['sessions'] {
  return kitGroup({
    list: (who) => listOwnSessions(auth, who),
    revoke: (who, id) => translatedOwn(revokeOwnSession(auth, who, id)),
    revokeOthers: (who) => revokeOtherSessions(auth, who),
    revokeAll: async (userId) => {
      await (await auth.$context).internalAdapter.deleteUserSessions(userId);
    },
  });
}

export function createAccountServices(auth: Auth): AccountServices {
  return { invitations: invitationServices(auth), profile: profileServices(auth), sessions: sessionServices(auth) };
}

// `satisfies`, so a new group cannot be forgotten.
const KIT_GROUPS = { invitations: true, profile: true, sessions: true } satisfies Record<keyof AccountServices, true>;

// Refuses services in which an app put something of its own under a name of the kit (by identity of the group).
export function requireKitAccountServices<Services>(services: Services): Services {
  if (typeof services !== 'object' || services === null) return services;
  for (const name of Object.keys(KIT_GROUPS)) {
    if (!(name in services)) continue;
    const group: unknown = Reflect.get(services, name);
    if (typeof group === 'object' && group !== null && made.has(group)) continue;
    throw new Error(
      `createServices replaces the account service '${name}' of the kit: spread createAccountServices(auth) ` +
        'unchanged and give an own service a name of its own',
    );
  }
  return services;
}
