import { APIError, type createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { TOTP_REUSE_BLOCK_SECONDS } from '../../shared/limits.ts';
import { type ClaimOnce, totpKey } from './one-time-use.ts';

// A TOTP code works once (ADR 0075, spec inloggat-dichten; RFC 6238 §5.2). Better Auth accepts a code for about
// 90 s (window ±1 step of 30 s) and does not remember that it has been used. This before step claims user plus code
// before the check, also with a wrong code: only this way exactly one of two concurrent requests with the same code
// wins.

export type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

// The field `code` from the body of verify-totp and verify-backup-code (backup-code-claim.ts).
export function codeFrom(body: unknown): unknown {
  return typeof body === 'object' && body !== null && 'code' in body ? body.code : undefined;
}

// The user of this attempt: with a session the one of the session (step-up, enabling TOTP), on login the one of the
// two_factor challenge (the signed cookie, as Better Auth itself does in verifyTwoFactor). Null without a valid
// challenge: then Better Auth refuses the request by itself.
export async function attemptUserId(ctx: HookContext): Promise<string | null> {
  const session = await getSessionFromCtx(ctx);
  if (session !== null) return session.user.id;
  const identifier = await ctx.getSignedCookie(ctx.context.createAuthCookie('two_factor').name, ctx.context.secret);
  if (!identifier) return null;
  const challenge = await ctx.context.internalAdapter.findVerificationValue(identifier);
  if (challenge === null || challenge.expiresAt.getTime() <= Date.now()) return null;
  return challenge.value;
}

export async function claimTotpCode(ctx: HookContext, claim: ClaimOnce): Promise<void> {
  if (ctx.path !== '/two-factor/verify-totp') return;
  // An internal call (auth.api.verifyTOTP without an HTTP request) is only the local dev login, which already bypasses
  // TOTP with a fixed secret (spec OV-3; src/core/api/auth/totp-claim.test.ts guards that no other caller is added).
  if (ctx.request === undefined) return;
  const userId = await attemptUserId(ctx);
  if (userId === null) return;
  const key = totpKey(userId, codeFrom(ctx.body));
  if (key === null) return;
  // Same answer as a wrong code from Better Auth: no oracle "this code has already been used".
  if (!(await claim(key, TOTP_REUSE_BLOCK_SECONDS)))
    throw new APIError('UNAUTHORIZED', { code: 'INVALID_CODE', message: 'Invalid code' });
}
