// The texts of the error codes the template adds (src/shared/errors.ts); errors.ts picks the set of APP_LANGUAGE. The
// English set is the source of the keys (spec ui-language).
export const appErrorTextsEn = {
  FILE_TYPE_NOT_ALLOWED: 'This file type is not allowed.',
  FILE_TOO_LARGE: 'This file is too large.',
  FILE_UPLOAD_INCOMPLETE: 'The upload did not finish. Try again.',
  FILE_LIMIT_REACHED: 'You have reached the maximum number of files.',
} as const;
