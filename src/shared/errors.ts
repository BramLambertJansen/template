import { defineErrorCodes, type ErrorCodeOf } from '#core/shared/errors.ts';

// Foutcodes van de app (spec accountbeheer, eigen-account). Teksten: src/web/copy/errors.ts.
export const errors = defineErrorCodes([
  'INVALID_CREDENTIALS',
  'INVALID_TOTP',
  'INVITATION_INVALID',
  'ALREADY_ACTIVE',
  'LAST_ADMIN',
  // Spec accountbeheer-uitbreiding, ADR 0043.
  'OWN_ACCOUNT',
  'ACCOUNT_INVITED',
  'ACCOUNT_BLOCKED',
  'ACCOUNT_DEACTIVATED',
  // Resetlink van een beheerder: verlopen of al gebruikt (web, stap resetPassword van authErrorCode).
  'RESET_LINK_INVALID',
  // Herstelcodes (ADR 0113).
  'INVALID_BACKUP_CODE',
  // Spec eigen-account.
  'WRONG_PASSWORD',
  'SESSION_NOT_FRESH',
  'EMAIL_LINK_INVALID',
  // Spec bestandsopslag (deel B; ADR 0040 punt 10 en 13): getoetst in de handler tegen FILE_LIMITS en met stat bij complete.
  'FILE_TYPE_NOT_ALLOWED',
  'FILE_TOO_LARGE',
  'FILE_UPLOAD_INCOMPLETE',
  'FILE_LIMIT_REACHED',
]);

export type ErrorCode = ErrorCodeOf<typeof errors>;
