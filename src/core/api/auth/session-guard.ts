import { APIError, type createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';
import { sessionRejection } from './session-policy.ts';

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

export async function dropRejectedSession(ctx: HookContext, now: number): Promise<boolean> {
  // get-session has already run in the after hook. Other endpoints are checked before their action.
  const found = ctx.path === '/get-session' ? ctx.context.session : await getSessionFromCtx(ctx);
  if (found === null && ctx.path !== '/get-session') await refuseUnreadableSession(ctx);
  if (found === null) return false;
  const reason = sessionRejection(found, now);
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
