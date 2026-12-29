// The messages of the zod schemas of the account module (schemas.ts, contracts.ts). The English set is the source of the
// keys: every other set has the same ones (spec ui-language).
export const validationTextsEn = {
  email: 'Enter a valid email address.',
  passwordMissing: 'Enter your password.',
  currentPasswordMissing: 'Enter your current password.',
  totpCode: 'Enter the 6 digits.',
  backupCode: 'Enter a recovery code.',
  name: 'Enter a name.',
  passwordsDiffer: 'The passwords do not match.',
  minLength: (min: number) => `At least ${String(min)} characters.`,
  maxLength: (max: number) => `At most ${String(max)} characters.`,
} as const;
