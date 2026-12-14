import { defineErrorCodes, type ErrorCodeOf } from '#core/shared/errors.ts';

// Error codes of the app (spec accountbeheer, eigen-account). Texts: src/web/copy/errors.ts.
export const errors = defineErrorCodes([
  'INVALID_CREDENTIALS',
  'INVALID_TOTP',
  'AUTH_BUSY',
  'INVITATION_INVALID',
  'ALREADY_ACTIVE',
  'LAST_ADMIN',
  // Spec accountbeheer-uitbreiding, ADR 0043.
  'OWN_ACCOUNT',
  'ACCOUNT_INVITED',
  'ACCOUNT_BLOCKED',
  'ACCOUNT_DEACTIVATED',
  // Reset link from an administrator: expired or already used (web, step resetPassword of authErrorCode).
  'RESET_LINK_INVALID',
  // Backup codes (ADR 0113).
  'INVALID_BACKUP_CODE',
  // From spec eigen-account.
  'WRONG_PASSWORD',
  'SESSION_NOT_FRESH',
  'EMAIL_LINK_INVALID',
  // Spec bestandsopslag (part B; ADR 0040 point 10 and 13): checked in the handler against FILE_LIMITS and with stat on
  // complete.
  'FILE_TYPE_NOT_ALLOWED',
  'FILE_TOO_LARGE',
  'FILE_UPLOAD_INCOMPLETE',
  'FILE_LIMIT_REACHED',
]);

export type ErrorCode = ErrorCodeOf<typeof errors>;
