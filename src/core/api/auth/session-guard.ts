import { type createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';
import { sessionRejection } from './session-policy.ts';
import type { LongSessionRules } from './stay-signed-in.ts';

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

// These actions do not use the old session as authorization and must allow recovery with an old cookie.
export const SESSION_RECOVERY_PATHS: ReadonlySet<string> = new Set(['/sign-in/email', '/reset-password', '/sign-out']);

// rules: for a session with the mark (spec stay-signed-in). Stub: not used yet.
export async function dropRejectedSession(ctx: HookContext, now: number, rules?: LongSessionRules): Promise<boolean> {
  Boolean(rules); // stub: not used yet
  // get-session has already run in the after hook. Other endpoints are checked before their action.
  const found = ctx.path === '/get-session' ? ctx.context.session : await getSessionFromCtx(ctx);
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
