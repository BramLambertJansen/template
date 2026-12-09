import { createHash } from 'node:crypto';
import type { Pool } from 'pg';

// One-time use (ADR 0075, spec inloggat-dichten): a TOTP code and a link of the email change work once.
// The claim goes via app.claim_one_time_use (security definer, only for auth_service); the primary key makes it
// atomic. A key never holds the code or the token itself, only a sha256 hash.

// true: the claim is new; false: this key has already been used. A database error passes on (fail-closed).
export type ClaimOnce = (key: string, ttlSeconds: number) => Promise<boolean>;

export function createClaimOnce(database: Pool): ClaimOnce {
  return async (key, ttlSeconds) => {
    const result = await database.query<{ claimed: boolean }>('select app.claim_one_time_use($1, $2) as claimed', [
      key,
      ttlSeconds,
    ]);
    return result.rows[0]?.claimed === true;
  };
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

const TOTP_CODE = /^\d{6}$/;

// The key of a TOTP code of this user, or null when the input is not a six-digit code (then the hook does not claim
// and Better Auth refuses by itself).
export function totpKey(userId: string, code: unknown): string | null {
  if (typeof code !== 'string' || !TOTP_CODE.test(code)) return null;
  return `totp:${sha256(`${userId}:${code}`)}`;
}

const BACKUP_CODE = /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/;

// The key of a backup code of this user (ADR 0113), or null when the input does not have the shape of a backup code of
// the plugin (then the hook does not claim and the plugin refuses by itself). No trimming: the plugin compares the code
// literally.
export function backupCodeKey(userId: string, code: unknown): string | null {
  if (typeof code !== 'string' || !BACKUP_CODE.test(code)) return null;
  return `backup-code:${sha256(`${userId}:${code}`)}`;
}

// An HS256 signature is 32 bytes: in base64url without padding exactly 43 characters.
const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/;

// The signed content (header.payload) of a JWT with the shape of an HS256 token, or null. Without the signature: it has
// more than one valid spelling in base64url (the last two bits of the last character do not count), and this way all
// spellings give the same key. A truncated token does not have this shape and so is not claimed.
export function signedPart(token: string): string | null {
  if (!JWT_SHAPE.test(token)) return null;
  return token.slice(0, token.lastIndexOf('.'));
}

// The key of a link of the email change: actor plus signed content. The claim happens before the check of the
// signature, so a forged token can only occupy a key of the actor itself.
export function emailLinkKey(userId: string, signed: string): string {
  return `email-link:${sha256(`${userId}:${signed}`)}`;
}
