import { defineErrorCodes, type ErrorCodeOf } from '#core/shared/errors.ts';

// Error codes of the app; those of the account module are in core. Texts: src/web/copy/errors.ts.
export const errors = defineErrorCodes([
  // Spec bestandsopslag (part B; ADR 0040 point 10 and 13): checked in the handler against FILE_LIMITS and with stat on
  // complete.
  'FILE_TYPE_NOT_ALLOWED',
  'FILE_TOO_LARGE',
  'FILE_UPLOAD_INCOMPLETE',
  'FILE_LIMIT_REACHED',
]);

export type ErrorCode = ErrorCodeOf<typeof errors>;
