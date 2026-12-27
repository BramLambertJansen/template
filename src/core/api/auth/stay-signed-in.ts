import type { createAuthMiddleware } from 'better-auth/api';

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

export function createStaySignedIn(rules: LongSessionRules): StaySignedIn {
  Boolean(rules); // stub: not used yet
  throw new Error('not implemented');
}
