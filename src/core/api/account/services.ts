import type { Auth, InvitationLifecycle } from '../auth/index.ts';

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

export function createAccountServices(auth: Auth): AccountServices {
  // The stub names `auth` so that the final signature passes lint before the build uses it.
  const notBuilt = (): Promise<never> => Promise.reject(new Error(`not built (auth: ${typeof auth})`));
  return {
    invitations: { invite: notBuilt, reinvite: notBuilt, revoke: notBuilt, sendResetLink: notBuilt },
    sessions: { revokeAll: notBuilt },
  };
}
