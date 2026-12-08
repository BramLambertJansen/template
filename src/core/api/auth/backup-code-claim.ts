import { APIError } from 'better-auth/api';
import { TOTP_REUSE_BLOCK_SECONDS } from '../../shared/limits.ts';
import { backupCodeKey, type ClaimOnce } from './one-time-use.ts';
import { attemptUserId, codeFrom, type HookContext } from './totp-claim.ts';

// A backup code works once, also with two concurrent requests (ADR 0113 point 4, spec accountbeheer-uitbreiding,
// AC-25). The lasting one-time use comes from the plugin (compare-and-swap on backupCodes); this claim only decides the
// race, before the check by the plugin and also with a wrong code, with TTL TOTP_REUSE_BLOCK_SECONDS.

export async function claimBackupCode(ctx: HookContext, claim: ClaimOnce): Promise<void> {
  if (ctx.path !== '/two-factor/verify-backup-code') return;
  // Only on an HTTP request: an internal call (auth.api.verifyBackupCode) does not exist.
  if (ctx.request === undefined) return;
  // The hooks already refuse a full session earlier; so here only the two_factor challenge counts.
  const userId = await attemptUserId(ctx);
  if (userId === null) return;
  const key = backupCodeKey(userId, codeFrom(ctx.body));
  if (key === null) return;
  // Same answer as a wrong code from the plugin: no oracle "this code has already been used".
  if (!(await claim(key, TOTP_REUSE_BLOCK_SECONDS)))
    throw new APIError('UNAUTHORIZED', { code: 'INVALID_BACKUP_CODE', message: 'Invalid backup code' });
}
