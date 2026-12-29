import { z } from 'zod';
import { MAX_EMAIL_LENGTH, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../limits.ts';
import { validationTexts, type ValidationTexts } from './validation-texts.ts';

// Forms around login (spec accountbeheer). The server checks again (Better Auth, ADR 0043); the same limits
// from limits.ts (test in schemas.test.ts). The messages come from the given set (spec ui-language).
const emailField = (texts: ValidationTexts) =>
  z.email(texts.email).max(MAX_EMAIL_LENGTH, texts.maxLength(MAX_EMAIL_LENGTH));

// A password the user already has: any length up to the maximum.
const givenPassword = (texts: ValidationTexts, required: string) =>
  z.string().min(1, required).max(MAX_PASSWORD_LENGTH, texts.maxLength(MAX_PASSWORD_LENGTH));

const chosenPassword = (texts: ValidationTexts) =>
  z
    .string()
    .min(MIN_PASSWORD_LENGTH, texts.minLength(MIN_PASSWORD_LENGTH))
    .max(MAX_PASSWORD_LENGTH, texts.maxLength(MAX_PASSWORD_LENGTH));

function signInSchemas(texts: ValidationTexts) {
  const loginInput = z
    .object({ email: emailField(texts), password: givenPassword(texts, texts.passwordMissing) })
    .strict();
  // The password form of the sign-in screen with the box "stay signed in on this device" (spec stay-signed-in).
  const signInInput = loginInput.extend({ staySignedIn: z.boolean() });
  const totpInput = z.object({ code: z.string().regex(/^\d{6}$/, texts.totpCode) }).strict();
  // Backup code on login (ADR 0113): spaces removed, otherwise verbatim (the plugin is case-sensitive). The server
  // refuses a code with another shape with INVALID_BACKUP_CODE.
  const backupCodeInput = z
    .object({
      code: z
        .string()
        .transform((value) => value.replace(/\s/g, ''))
        .pipe(z.string().min(1, texts.backupCode)),
    })
    .strict();
  return { loginInput, signInInput, totpInput, backupCodeInput };
}

function passwordSchemas(texts: ValidationTexts) {
  const newPasswordInput = z
    .object({ password: chosenPassword(texts), repeat: z.string() })
    .strict()
    .refine((value) => value.password === value.repeat, { path: ['repeat'], error: texts.passwordsDiffer });
  // Spec eigen-account: change password. The new password follows the same limits as when setting it.
  const changePasswordInput = z
    .object({
      current: givenPassword(texts, texts.currentPasswordMissing),
      newPassword: chosenPassword(texts),
      repeat: z.string(),
    })
    .strict()
    .refine((value) => value.newPassword === value.repeat, { path: ['repeat'], error: texts.passwordsDiffer });
  return { newPasswordInput, changePasswordInput };
}

// The schemas of the account forms with the messages of one set; an account screen makes its own with
// useAccountSchemas(), from the set of the registered contracts.
export function createAccountSchemas(texts: ValidationTexts) {
  return {
    ...signInSchemas(texts),
    ...passwordSchemas(texts),
    // Generate new backup codes (ADR 0113 point 5): only the password; the server also demands an mfa session.
    generateBackupCodesInput: z.object({ current: givenPassword(texts, texts.passwordMissing) }).strict(),
    // Spec eigen-account: request an email change. Only the new address; the server checks again.
    changeEmailInput: z.object({ email: emailField(texts) }).strict(),
  };
}

export const {
  loginInput,
  signInInput,
  totpInput,
  backupCodeInput,
  newPasswordInput,
  generateBackupCodesInput,
  changePasswordInput,
  changeEmailInput,
} = createAccountSchemas(validationTexts);
