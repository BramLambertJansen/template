import { APIError, type createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';
import { isMarked, sessionRejection } from './session-policy.ts';
import type { LongSessionRules } from './stay-signed-in.ts';

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

// These actions do not use the old session as authorization and must allow recovery with an old cookie.
export const SESSION_RECOVERY_PATHS: ReadonlySet<string> = new Set(['/sign-in/email', '/reset-password', '/sign-out']);

// getSessionFromCtx also answers null when reading failed: refuse when the signed cookie still finds a row (also an
// expired one, a read that works deletes it) or the lookup fails. No response headers: they can delete the cookie.
async function refuseUnreadableSession(ctx: HookContext): Promise<void> {
  const token = await ctx.getSignedCookie(ctx.context.authCookies.sessionToken.name, ctx.context.secret);
  if (typeof token !== 'string') return;
  try {
    if ((await ctx.context.internalAdapter.findSession(token)) === null) return;
  } catch {
    ctx.context.logger.warn('Reading the session failed');
  }
  throw new APIError('INTERNAL_SERVER_ERROR', { code: 'FAILED_TO_GET_SESSION', message: 'Failed to get session' });
}

// The calls the server makes itself, without a request (spec stay-signed-in): authorize judges that same request, and
// confirmEmail runs inside withUser, where a second connection of the same small pool could wait on itself.
const SERVER_CALL_PATHS: ReadonlySet<string> = new Set(['/get-session', '/verify-email']);

// A long session of someone with an admin role (spec stay-signed-in). An error of the question goes on: the request is
// refused and the session stays.
async function isAdminsLongSession(
  ctx: HookContext,
  found: { readonly session: object; readonly user: { readonly id: string } },
  rules: LongSessionRules | undefined,
): Promise<boolean> {
  if (rules === undefined || !isMarked(found.session)) return false;
  if (ctx.request === undefined && SERVER_CALL_PATHS.has(ctx.path)) return false;
  return rules.loginRequiresMfa(found.user.id);
}

// rules: for a session with the mark (spec stay-signed-in); without them such a session is refused.
export async function dropRejectedSession(ctx: HookContext, now: number, rules?: LongSessionRules): Promise<boolean> {
  // get-session has already run in the after hook. Other endpoints are checked before their action.
  const found = ctx.path === '/get-session' ? ctx.context.session : await getSessionFromCtx(ctx);
  if (found === null && ctx.path !== '/get-session') await refuseUnreadableSession(ctx);
  if (found === null) return false;
  const reason =
    sessionRejection(found, now, rules?.enabled) ?? ((await isAdminsLongSession(ctx, found, rules)) ? 'revoked' : null);
  if (reason === null) return false;
  ctx.context.session = null;
  deleteSessionCookie(ctx);
  try {
    const adapter = ctx.context.internalAdapter;
    if (reason === 'blocked' || reason === 'deactivated') await adapter.deleteUserSessions(found.user.id);
    else await adapter.deleteSession(found.session.token);
  } catch {
    // An error during cleanup may not turn the refusal established earlier into a usable session.
    ctx.context.logger.warn('Cleaning up a refused session failed');
  }
  return true;
}
