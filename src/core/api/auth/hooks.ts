import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { z } from 'zod';
import { MAX_EMAIL_LENGTH, SESSION_FRESH_SECONDS } from '../../shared/limits.ts';
import type { Mailing } from './mailing.ts';
import { type AccountLifecycle, SECOND_FACTOR_PATHS } from './account-lifecycle.ts';
import type { ClaimOnce } from './one-time-use.ts';
import { claimBackupCode } from './backup-code-claim.ts';
import type { ResetSessionBump } from './reset-password.ts';
import { claimTotpCode } from './totp-claim.ts';
import { dropRejectedSession, SESSION_RECOVERY_PATHS } from './session-guard.ts';

// Hooks around Better Auth (ADR 0043, ADR 0051; spec eigen-account). Every rule has an integration test
// (test/auth/*.int.test.ts, test/api/eigen-account*.int.test.ts). session_strength: 'password' on login; 'mfa' after
// TOTP; on /change-password the new session takes over strength and createdAt from the old one (OV-8).

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

// Paths for which a user with TOTP needs an MFA session (spec eigen-account, AC-14).
const MFA_PATHS: ReadonlySet<string> = new Set(['/change-password', '/change-email']);

const sessionFacts = z.object({
  session: z.object({ sessionStrength: z.enum(['password', 'mfa']), createdAt: z.date() }),
  user: z.object({
    name: z.string(),
    email: z.string(),
    twoFactorEnabled: z.boolean().nullish(),
  }),
});

type SessionFacts = z.infer<typeof sessionFacts>;

// The old session of a running /change-password (the after hook no longer sees it: Better Auth has deleted it by then).
// Key: the AuthContext object of this one call, which before and after hooks share.
const previousSession = new WeakMap<object, SessionFacts['session']>();

function fail(status: 'BAD_REQUEST' | 'FORBIDDEN' | 'UNAUTHORIZED', code: string, message: string): never {
  throw new APIError(status, { code, message });
}

function isFlagRequested(body: unknown, flag: 'trustDevice' | 'disableSession'): boolean {
  if (typeof body !== 'object' || body === null || !(flag in body)) return false;
  return Reflect.get(body, flag) !== false;
}

// Login with a backup code follows the rules of TOTP (ADR 0113 point 3): only half logged in (with a full session the
// plugin counts no attempts), no trustDevice and no disableSession; all three VALIDATION.
async function rejectBackupCodeOptions(ctx: HookContext): Promise<void> {
  if (ctx.path !== '/two-factor/verify-backup-code') return;
  if ((await getSessionFromCtx(ctx)) !== null) fail('BAD_REQUEST', 'VALIDATION', 'Alleen tijdens het inloggen');
  if (isFlagRequested(ctx.body, 'trustDevice') || isFlagRequested(ctx.body, 'disableSession')) {
    fail('BAD_REQUEST', 'VALIDATION', 'trustDevice en disableSession staan uit (ADR 0113)');
  }
}

// New backup codes require an mfa session (ADR 0113 point 5); Better Auth only demands a session and password. Not via
// MFA_PATHS: those demand revokeOtherSessions. Without a session the endpoint refuses by itself.
async function requireMfaForBackupCodes(ctx: HookContext): Promise<void> {
  if (ctx.path !== '/two-factor/generate-backup-codes') return;
  const facts = await currentSession(ctx);
  if (facts !== null) requireMfaWhenEnabled(facts);
}

function isRevokeRequested(body: unknown): boolean {
  return (
    typeof body === 'object' && body !== null && 'revokeOtherSessions' in body && body.revokeOtherSessions === true
  );
}

// The session of the caller, or null (then the endpoint refuses by itself with 401).
async function currentSession(ctx: HookContext): Promise<SessionFacts | null> {
  const found = await getSessionFromCtx(ctx);
  if (found === null) return null;
  return sessionFacts.parse(found);
}

function requireMfaWhenEnabled(facts: SessionFacts): void {
  if (facts.user.twoFactorEnabled === true && facts.session.sessionStrength !== 'mfa') {
    fail('FORBIDDEN', 'MFA_REQUIRED', 'Deze actie vraagt een sessie met tweestapsverificatie');
  }
}

// Better Auth uses sensitiveSessionMiddleware here and no freshAge (OV-4): an email change demands a fresh session.
// createdAt, because a password change takes it over from the old session (OV-8).
function requireFreshSession(facts: SessionFacts, now: number): void {
  if (now - facts.session.createdAt.getTime() > SESSION_FRESH_SECONDS * 1000) {
    fail('FORBIDDEN', 'SESSION_NOT_FRESH', 'Log opnieuw in om dit te wijzigen');
  }
}

const changeEmailBody = z.object({ newEmail: z.email() });
const changeEmailString = z.object({ newEmail: z.string() });

// Better Auth does not limit the length of the new address (spec e-maillengte). The hook refuses only a too long
// string; a missing, non-string or invalid value it leaves to the endpoint (400).
function rejectTooLongEmail(body: unknown): void {
  const parsed = changeEmailString.safeParse(body);
  if (parsed.success && parsed.data.newEmail.length > MAX_EMAIL_LENGTH) {
    fail('BAD_REQUEST', 'VALIDATION', `Hooguit ${String(MAX_EMAIL_LENGTH)} tekens`);
  }
}

// Taken address (OV-9): Better Auth then answers without a mail, and so measurably faster. Here a neutral mail goes to
// the old address and the same answer follows as for a free address. An invalid or equal address the endpoint rejects
// by itself; a too long address has already been refused by then (rejectTooLongEmail).
async function answerTakenAddress(ctx: HookContext, facts: SessionFacts, mailing: Mailing | null) {
  const body = changeEmailBody.safeParse(ctx.body);
  if (!body.success || mailing === null) return undefined;
  const newEmail = body.data.newEmail.toLowerCase();
  if (newEmail === facts.user.email.toLowerCase()) return undefined;
  if ((await ctx.context.internalAdapter.findUserByEmail(newEmail)) === null) return undefined;
  await mailing.taken(facts.user, newEmail);
  return ctx.json({ status: true });
}

// lifecycle: login and session rules (ADR 0052); claimOnce: one-time TOTP codes (ADR 0075). createAuthOptions always
// passes them.
export interface HookParts {
  readonly lifecycle?: AccountLifecycle | undefined;
  readonly claimOnce: ClaimOnce;
  // After a reset of an account with a credential: session_version up (spec accountbeheer-uitbreiding,
  // reset-password.ts).
  readonly resetSessionBump?: ResetSessionBump | undefined;
}

export function createHooks(mailing: Mailing | null, now: () => number = Date.now, parts: HookParts) {
  const { lifecycle, claimOnce, resetSessionBump } = parts;
  const before = createAuthMiddleware(async (ctx) => {
    if (ctx.path !== '/get-session' && !SESSION_RECOVERY_PATHS.has(ctx.path)) {
      if (await dropRejectedSession(ctx, now())) {
        // An error from a before hook carries Set-Cookie only when the headers are on the APIError.
        throw new APIError('UNAUTHORIZED', { code: 'UNAUTHENTICATED', message: 'Geen sessie' }, ctx.responseHeaders);
      }
    }
    await lifecycle?.beforeEndpoint(ctx);
    if (ctx.path === '/two-factor/verify-totp' && isFlagRequested(ctx.body, 'trustDevice')) {
      fail('BAD_REQUEST', 'TRUST_DEVICE_DISABLED', 'trustDevice staat uit (ADR 0043)');
    }
    await claimTotpCode(ctx, claimOnce);
    await requireMfaForBackupCodes(ctx);
    await rejectBackupCodeOptions(ctx);
    await claimBackupCode(ctx, claimOnce);
    await resetSessionBump?.before(ctx);
    if (ctx.path === '/verify-email') {
      // Safety net next to disabledPaths: without a session Better Auth creates a session itself at step 2.
      if ((await currentSession(ctx)) === null) fail('UNAUTHORIZED', 'UNAUTHENTICATED', 'Geen sessie');
      return;
    }
    if (!MFA_PATHS.has(ctx.path)) return;
    const facts = await currentSession(ctx);
    if (facts === null) return;
    requireMfaWhenEnabled(facts);
    if (ctx.path === '/change-email') {
      requireFreshSession(facts, now());
      rejectTooLongEmail(ctx.body);
      return answerTakenAddress(ctx, facts, mailing);
    }
    // Revoking other sessions is mandatory (framework §6); the field comes from the body.
    if (!isRevokeRequested(ctx.body)) fail('BAD_REQUEST', 'VALIDATION', 'revokeOtherSessions moet true zijn');
    previousSession.set(ctx.context, facts.session);
  });

  const after = createAuthMiddleware(async (ctx) => {
    if (ctx.path === '/get-session' && (await dropRejectedSession(ctx, now()))) return ctx.json(null);
    if (ctx.path === '/change-password') return afterChangePassword(ctx);
    await resetSessionBump?.after(ctx);
    const session = ctx.context.newSession?.session;
    if (session !== undefined && SECOND_FACTOR_PATHS.has(ctx.path)) {
      await ctx.context.internalAdapter.updateSession(session.token, { sessionStrength: 'mfa' });
    } else if (session !== undefined && ctx.path === '/two-factor/disable') {
      await ctx.context.internalAdapter.updateSession(session.token, { sessionStrength: 'password' });
    }
    await lifecycle?.afterEndpoint(ctx, now());
  });

  return { before, after };
}

const changedPassword = z.object({ user: z.record(z.string(), z.unknown()) });

async function afterChangePassword(ctx: HookContext) {
  const previous = previousSession.get(ctx.context);
  previousSession.delete(ctx.context);
  const created = ctx.context.newSession?.session;
  if (previous !== undefined && created !== undefined) {
    // OV-8: no new TOTP step, but also no extension of the absolute lifetime or of freshAge.
    await ctx.context.internalAdapter.updateSession(created.token, {
      sessionStrength: previous.sessionStrength,
      createdAt: previous.createdAt,
    });
  }
  // Without a token in the JSON (it is already in the cookie); on an error the answer stays as it is.
  const result = changedPassword.safeParse(ctx.context.returned);
  return result.success ? ctx.json({ user: result.data.user }) : undefined;
}
