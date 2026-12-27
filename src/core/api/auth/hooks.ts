import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from 'better-auth/api';
import { z } from 'zod';
import { MAX_EMAIL_LENGTH, SESSION_FRESH_SECONDS } from '../../shared/limits.ts';
import { captureMailError } from './mail-outcome.ts';
import type { Mailing } from './mailing.ts';
import { type AccountLifecycle, SECOND_FACTOR_PATHS } from './account-lifecycle.ts';
import type { ClaimOnce } from './one-time-use.ts';
import { claimBackupCode } from './backup-code-claim.ts';
import type { EndOpenAccess } from './end-open-access.ts';
import type { ResetOwner } from './reset-password.ts';
import { claimTotpCode } from './totp-claim.ts';
import { dropRejectedSession, SESSION_RECOVERY_PATHS } from './session-guard.ts';
import { createStaySignedIn, type LongSessionRules, type StaySignedIn } from './stay-signed-in.ts';

// Hooks around Better Auth (ADR 0043, ADR 0051; spec eigen-account). Every rule has an integration test (test/auth; in
// test/api: eigen-account*, end-open-access* and second-factor-strength). session_strength: 'password' on login; 'mfa'
// after TOTP; on /change-password the new session takes over strength and createdAt from the old one (OV-8). A change of
// the second factor, the password or a reset ends what was open (end-open-access.ts), always last in the after hook.

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

// Paths for which a user with TOTP needs an MFA session (spec eigen-account, AC-14).
const MFA_PATHS: ReadonlySet<string> = new Set(['/change-password', '/change-email']);
// The same without the revokeOtherSessions demand: new backup codes (ADR 0113 point 5), reading the TOTP secret and
// turning TOTP off. Better Auth only asks a session and the password.
const MFA_SETTINGS_PATHS: ReadonlySet<string> = new Set([
  '/two-factor/generate-backup-codes',
  '/two-factor/get-totp-uri',
  '/two-factor/disable',
]);
// The paths on which the after hook needs the session from the start of the request.
const START_SESSION_PATHS: ReadonlySet<string> = new Set([
  '/change-password',
  '/two-factor/disable',
  ...SECOND_FACTOR_PATHS,
]);

const sessionFacts = z.object({
  session: z.object({
    token: z.string(),
    sessionStrength: z.enum(['password', 'mfa']),
    createdAt: z.date(),
    staySignedIn: z.boolean().nullish(),
  }),
  user: z.object({
    name: z.string(),
    email: z.string(),
    twoFactorEnabled: z.boolean().nullish(),
  }),
});

type SessionFacts = z.infer<typeof sessionFacts>;

// What the before hook saw at the start of the request: the after hook can no longer read it (Better Auth replaces or
// deletes the session and consumes the reset link). Key: the AuthContext object of this one call, which before and after
// hooks share.
interface Starts {
  readonly session: WeakMap<object, SessionFacts>;
  readonly resetOwner: WeakMap<object, string>;
}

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
  if ((await getSessionFromCtx(ctx)) !== null) fail('BAD_REQUEST', 'VALIDATION', 'Only during sign-in');
  if (isFlagRequested(ctx.body, 'trustDevice') || isFlagRequested(ctx.body, 'disableSession')) {
    fail('BAD_REQUEST', 'VALIDATION', 'trustDevice and disableSession are off (ADR 0113)');
  }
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
    fail('FORBIDDEN', 'MFA_REQUIRED', 'This action requires a session with two-step verification');
  }
}

// Better Auth uses sensitiveSessionMiddleware here and no freshAge (OV-4): an email change demands a fresh session.
// createdAt, because a password change takes it over from the old session (OV-8).
function requireFreshSession(facts: SessionFacts, now: number): void {
  if (now - facts.session.createdAt.getTime() > SESSION_FRESH_SECONDS * 1000) {
    fail('FORBIDDEN', 'SESSION_NOT_FRESH', 'Sign in again to change this');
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
  await captureMailError(() => mailing.taken(facts.user, newEmail));
  return ctx.json({ status: true });
}

// The session behind an MFA check. The guard (session-guard.ts) already refuses a failed read; this is the second net.
// Null is a refusal here and not left to the endpoint: its own second read could succeed and would skip the check.
// Same 401 as Better Auth.
async function requiredSession(ctx: HookContext): Promise<SessionFacts> {
  return (await currentSession(ctx)) ?? fail('UNAUTHORIZED', 'UNAUTHORIZED', 'Unauthorized');
}

async function requireMfaForSettings(ctx: HookContext): Promise<void> {
  if (MFA_SETTINGS_PATHS.has(ctx.path)) requireMfaWhenEnabled(await requiredSession(ctx));
}

async function guardAccountPaths(ctx: HookContext, mailing: Mailing | null, now: () => number) {
  if (ctx.path === '/verify-email') {
    // Safety net next to disabledPaths: without a session Better Auth creates a session itself at step 2.
    if ((await currentSession(ctx)) === null) fail('UNAUTHORIZED', 'UNAUTHENTICATED', 'No session');
    return undefined;
  }
  if (!MFA_PATHS.has(ctx.path)) return undefined;
  const facts = await requiredSession(ctx);
  requireMfaWhenEnabled(facts);
  if (ctx.path === '/change-email') {
    requireFreshSession(facts, now());
    rejectTooLongEmail(ctx.body);
    return answerTakenAddress(ctx, facts, mailing);
  }
  // Revoking other sessions is mandatory (framework §6); the field comes from the body.
  if (!isRevokeRequested(ctx.body)) fail('BAD_REQUEST', 'VALIDATION', 'revokeOtherSessions must be true');
  return undefined;
}

// lifecycle: login and session rules (ADR 0052); claimOnce: one-time TOTP codes (ADR 0075); resetOwner and
// endOpenAccess: spec eigen-account, "Ending what was open". createAuthOptions always passes them.
export interface HookParts {
  readonly lifecycle?: AccountLifecycle | undefined;
  readonly claimOnce: ClaimOnce;
  readonly resetOwner: ResetOwner;
  readonly endOpenAccess: EndOpenAccess;
  // The switch of "stay signed in" and the login policy (spec stay-signed-in); without it off.
  readonly longSessions?: LongSessionRules | undefined;
}

async function recordStart(ctx: HookContext, starts: Starts, resetOwner: ResetOwner): Promise<void> {
  if (ctx.path === '/reset-password') {
    const userId = await resetOwner(ctx.body);
    if (userId !== null) starts.resetOwner.set(ctx.context, userId);
  } else if (START_SESSION_PATHS.has(ctx.path)) {
    const facts = await currentSession(ctx);
    if (facts !== null) starts.session.set(ctx.context, facts);
  }
}

// Better Auth runs after hooks on an error too; ctx.context.returned is then the APIError.
function succeeded(ctx: HookContext): boolean {
  return !isAPIError(ctx.context.returned);
}

// The session this endpoint made itself, or null: on an error, without a new session, or when newSession is only the
// session from the start, which Better Auth puts there when it refreshes it.
function createdSession(ctx: HookContext, start: SessionFacts | undefined) {
  const created = ctx.context.newSession?.session;
  if (!succeeded(ctx) || created === undefined || created.token === start?.session.token) return null;
  return created;
}

// TOTP on: verify-totp with a session whose user had it off. TOTP off: disable while it was on. A login step (no
// session at the start) changes nothing.
function changesFactor(path: string, start: SessionFacts | undefined): boolean {
  if (start === undefined) return false;
  const wasOn = start.user.twoFactorEnabled === true;
  return path === '/two-factor/disable' ? wasOn : path === '/two-factor/verify-totp' && !wasOn;
}

interface AfterState {
  readonly parts: HookParts;
  readonly starts: Starts;
  readonly staySigned: StaySignedIn;
}

// The second factor paths. An existing session is never raised or lowered (ADR 0043 point 4). Order: strength, then the
// login registration (ADR 0052, compares with the version from the start), then ending what was open.
async function afterSecondFactor(ctx: HookContext, { parts, starts, staySigned }: AfterState, now: number) {
  const start = starts.session.get(ctx.context);
  const created = createdSession(ctx, start);
  if (created === null) return;
  const sessionStrength = ctx.path === '/two-factor/disable' ? 'password' : 'mfa';
  await ctx.context.internalAdapter.updateSession(created.token, { sessionStrength });
  const signedIn = (await parts.lifecycle?.afterEndpoint(ctx, now)) === true;
  const changed = changesFactor(ctx.path, start);
  if (signedIn && staySigned.chosen(ctx)) await staySigned.makeLong(ctx, now);
  // A replaced long session stays long, with the original end.
  else if (changed && start?.session.staySignedIn === true) {
    await staySigned.makeLong(ctx, now, start.session.createdAt);
  }
  if (changed) await parts.endOpenAccess(created.userId, created.id);
}

const changedPassword = z.object({ user: z.record(z.string(), z.unknown()) });

async function afterChangePassword(ctx: HookContext, { parts, starts, staySigned }: AfterState, now: number) {
  const previous = starts.session.get(ctx.context);
  const created = createdSession(ctx, previous);
  if (created !== null) {
    if (previous !== undefined) {
      // OV-8: no new TOTP step, but also no extension of the absolute lifetime or of freshAge.
      const { sessionStrength, createdAt } = previous.session;
      await ctx.context.internalAdapter.updateSession(created.token, { sessionStrength, createdAt });
      if (previous.session.staySignedIn === true) await staySigned.makeLong(ctx, now, createdAt);
    }
    await parts.endOpenAccess(created.userId, created.id);
  }
  // Without a token in the JSON (it is already in the cookie); on an error the answer stays as it is.
  const result = changedPassword.safeParse(ctx.context.returned);
  return result.success ? ctx.json({ user: result.data.user }) : undefined;
}

async function afterReset(ctx: HookContext, { parts, starts }: AfterState): Promise<void> {
  const userId = starts.resetOwner.get(ctx.context);
  if (userId !== undefined && succeeded(ctx)) await parts.endOpenAccess(userId, null);
}

export function createHooks(mailing: Mailing | null, now: () => number = Date.now, parts: HookParts) {
  const { lifecycle, claimOnce, resetOwner } = parts;
  const starts: Starts = { session: new WeakMap(), resetOwner: new WeakMap() };
  const rules = parts.longSessions;
  const staySigned = createStaySignedIn(rules ?? { enabled: false, loginRequiresMfa: () => Promise.resolve(true) });
  const state: AfterState = { parts, starts, staySigned };
  const before = createAuthMiddleware(async (ctx) => {
    if (ctx.path !== '/get-session' && !SESSION_RECOVERY_PATHS.has(ctx.path)) {
      if (await dropRejectedSession(ctx, now(), rules)) {
        // An error from a before hook carries Set-Cookie only when the headers are on the APIError.
        throw new APIError('UNAUTHORIZED', { code: 'UNAUTHENTICATED', message: 'No session' }, ctx.responseHeaders);
      }
    }
    await lifecycle?.beforeEndpoint(ctx);
    if (ctx.path === '/two-factor/verify-totp' && isFlagRequested(ctx.body, 'trustDevice')) {
      fail('BAD_REQUEST', 'TRUST_DEVICE_DISABLED', 'trustDevice is off (ADR 0043)');
    }
    await claimTotpCode(ctx, claimOnce);
    await requireMfaForSettings(ctx);
    await rejectBackupCodeOptions(ctx);
    await claimBackupCode(ctx, claimOnce);
    staySigned.noteChoice(ctx);
    await recordStart(ctx, starts, resetOwner);
    return guardAccountPaths(ctx, mailing, now);
  });

  const after = createAuthMiddleware(async (ctx) => {
    if (ctx.path === '/get-session' && (await dropRejectedSession(ctx, now(), rules))) return ctx.json(null);
    if (ctx.path === '/change-password') return afterChangePassword(ctx, state, now());
    if (ctx.path === '/reset-password') return afterReset(ctx, state);
    if (ctx.path === '/two-factor/disable' || SECOND_FACTOR_PATHS.has(ctx.path)) {
      return afterSecondFactor(ctx, state, now());
    }
    const signedIn = (await lifecycle?.afterEndpoint(ctx, now())) === true;
    if (signedIn && staySigned.chosen(ctx)) await staySigned.makeLong(ctx, now());
  });

  return { before, after };
}
