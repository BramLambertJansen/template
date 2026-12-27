import type { createAuthMiddleware } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { SESSION_ABSOLUTE_SECONDS } from '../../shared/limits.ts';
import { logUnexpectedError } from '../http/safe-error-log.ts';
import { SECOND_FACTOR_PATHS } from './account-lifecycle.ts';

// "Stay signed in on this device" (spec stay-signed-in): the only code that sets the mark on a session.

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

export interface LongSessionRules {
  readonly enabled: boolean; // the switch
  readonly loginRequiresMfa: (userId: string) => Promise<boolean>;
}

export interface StaySignedIn {
  readonly noteChoice: (ctx: HookContext) => void; // before hook, from the raw body
  readonly chosen: (ctx: HookContext) => boolean;
  // For ctx.context.newSession; createdAt: of the original sign-in, when it replaces a session. Never rejects.
  readonly makeLong: (ctx: HookContext, now: number, createdAt?: Date) => Promise<void>;
}

// Only the value true counts. With rememberMe: false in the same request the shorter choice wins.
function isChosen(ctx: HookContext): boolean {
  if (ctx.path !== '/sign-in/email' && !SECOND_FACTOR_PATHS.has(ctx.path)) return false;
  const body: unknown = ctx.body;
  if (typeof body !== 'object' || body === null) return false;
  if ('rememberMe' in body && body.rememberMe === false) return false;
  return 'staySignedIn' in body && body.staySignedIn === true;
}

// The role is asked before anything is written, so an error there leaves a normal session.
async function writeLong(
  ctx: HookContext,
  rules: LongSessionRules,
  { now, createdAt }: { now: number; createdAt?: Date | undefined },
) {
  const created = ctx.context.newSession;
  if (!rules.enabled || created === null || (await rules.loginRequiresMfa(created.user.id))) return;
  const expiresAt = new Date((createdAt ?? created.session.createdAt).getTime() + SESSION_ABSOLUTE_SECONDS * 1000);
  const session = await ctx.context.internalAdapter.updateSession(created.session.token, {
    staySignedIn: true,
    expiresAt,
  });
  if (session === null) return;
  const maxAge = Math.floor((expiresAt.getTime() - now) / 1000);
  // false: not a "do not remember" session, which also clears that cookie.
  await setSessionCookie(ctx, { session, user: created.user }, false, { maxAge });
}

export function createStaySignedIn(rules: LongSessionRules): StaySignedIn {
  // Key: the AuthContext object of this one call, which before and after hooks share. Better Auth drops the field from
  // the body before the after hooks run.
  const choices = new WeakSet<object>();
  return {
    noteChoice: (ctx) => {
      if (isChosen(ctx)) choices.add(ctx.context);
    },
    chosen: (ctx) => choices.has(ctx.context),
    makeLong: async (ctx, now, createdAt) => {
      try {
        await writeLong(ctx, rules, { now, createdAt });
      } catch (error) {
        // Only the class and code of the error: its text can hold an address or a token.
        logUnexpectedError({ label: 'auth: staying signed in failed' }, error, console.warn.bind(console));
      }
    },
  };
}
