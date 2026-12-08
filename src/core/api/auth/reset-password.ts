import type { createAuthMiddleware } from 'better-auth/api';
import type { Pool } from 'pg';
import { z } from 'zod';
import { RESET_LINK_TTL_SECONDS } from '../../shared/limits.ts';
import { captureMailError, mailMatchesExpectation } from './mail-outcome.ts';
import type { Mailing } from './mailing.ts';

// Reset link from an admin (spec accountbeheer-uitbreiding, accounts/AC-16; ADR 0043). Inviting and resetting share the
// reset flow of Better Auth; an account with a credential gets the reset mail with a short TTL, an invited account
// (no credential yet) the invitation of 7 days. Queries on the pool of auth_service (R-LAYER-05), like
// revoke-invitation.ts.

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

interface ResetUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
}

export interface ResetMailDeps {
  readonly database: Pool;
  readonly mailing: Mailing | null;
  // Builds the link to the screen in the SPA; soort 'reset' adds `&soort=reset`.
  readonly linkFor: (token: string, soort: 'uitnodiging' | 'reset') => string;
  readonly sendInvitation: (invitation: { email: string; name: string; url: string }) => Promise<void>;
}

async function hasCredential(database: Pool, userId: string): Promise<boolean> {
  const found = await database.query(
    `select 1 from better_auth.account where "userId" = $1 and "providerId" = 'credential'`,
    [userId],
  );
  return (found.rowCount ?? 0) > 0;
}

// Better Auth creates the token row with INVITATION_TTL_SECONDS and waits for sendResetPassword before the answer: here
// the row goes back to at most RESET_LINK_TTL_SECONDS, before the mail. No row or no mailer: an error and no mail
// (fail-closed), and never a fallback to the invitation. Every error (also the fail-closed errors) goes via
// captureMailError (mail-outcome.ts, spec mail-outbox OV-13): Better Auth never sees the original error, sendCoreMail
// reads the outcome from the context.
export function createSendResetPassword(deps: ResetMailDeps) {
  return ({ user, token }: { readonly user: ResetUser; readonly token: string }): Promise<void> =>
    captureMailError(() => sendResetOrInvitation(deps, user, token));
}

async function sendResetOrInvitation(deps: ResetMailDeps, user: ResetUser, token: string): Promise<void> {
  const { database, mailing, linkFor, sendInvitation } = deps;
  const credential = await hasCredential(database, user.id);
  // Inside sendCoreMail: if the account changed between check and send, no mail of the other kind.
  if (!mailMatchesExpectation(credential ? 'reset' : 'invitation')) return;
  if (!credential) {
    await sendInvitation({ email: user.email, name: user.name, url: linkFor(token, 'uitnodiging') });
    return;
  }
  const shortened = await database.query(
    `update better_auth.verification
       set "expiresAt" = least("expiresAt", now() + make_interval(secs => $2))
       where identifier = $1`,
    [`reset-password:${token}`, RESET_LINK_TTL_SECONDS],
  );
  if (shortened.rowCount !== 1) throw new Error('resetlink: tokenrij niet gevonden, geen mail');
  if (mailing === null) throw new Error('resetlink: geen mailer (sendMail) geconfigureerd, geen mail');
  await mailing.resetPassword(user, linkFor(token, 'reset'));
}

const resetBody = z.object({ token: z.string().min(1) });
const resetSucceeded = z.object({ status: z.literal(true) });

// After a reset of an account that already had a credential, session_version goes up (owner, 26 November 2026): a
// login attempt that began with the old password (snapshot of ADR 0052) lapses. The before hook reads whether there was
// a credential (after that the token row no longer exists); the after hook only increments after a successful reset.
export function createResetSessionBump(database: Pool) {
  const pending = new WeakMap<object, string>();
  return {
    before: async (ctx: HookContext): Promise<void> => {
      if (ctx.path !== '/reset-password') return;
      const body = resetBody.safeParse(ctx.body);
      if (!body.success) return;
      const found = await database.query<{ value: string }>(
        `select v.value from better_auth.verification v
           where v.identifier = $1
             and exists (select 1 from better_auth.account a where a."userId" = v.value and a."providerId" = 'credential')`,
        [`reset-password:${body.data.token}`],
      );
      const userId = found.rows[0]?.value;
      if (userId !== undefined) pending.set(ctx.context, userId);
    },
    after: async (ctx: HookContext): Promise<void> => {
      if (ctx.path !== '/reset-password') return;
      const userId = pending.get(ctx.context);
      pending.delete(ctx.context);
      if (userId === undefined || !resetSucceeded.safeParse(ctx.context.returned).success) return;
      await database.query('update better_auth."user" set session_version = session_version + 1 where id = $1', [
        userId,
      ]);
    },
  };
}

export type ResetSessionBump = ReturnType<typeof createResetSessionBump>;
