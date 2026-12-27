import { z } from 'zod';
import { MAX_EMAIL_LENGTH, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../limits.ts';

// Forms around login (spec accountbeheer). The server checks again (Better Auth, ADR 0043); the same limits
// from limits.ts (test in schemas.test.ts).
export const loginInput = z
  .object({
    email: z
      .email('Vul een geldig e-mailadres in.')
      .max(MAX_EMAIL_LENGTH, `Hooguit ${String(MAX_EMAIL_LENGTH)} tekens.`),
    password: z
      .string()
      .min(1, 'Vul je wachtwoord in.')
      .max(MAX_PASSWORD_LENGTH, `Hooguit ${String(MAX_PASSWORD_LENGTH)} tekens.`),
  })
  .strict();

// The password form of the sign-in screen with the box "stay signed in on this device" (spec stay-signed-in).
export const signInInput = loginInput.extend({ staySignedIn: z.boolean() });

export const totpInput = z.object({ code: z.string().regex(/^\d{6}$/, 'Vul de 6 cijfers in.') }).strict();

// Backup code on login (ADR 0113): spaces removed, otherwise verbatim (the plugin is case-sensitive). The server
// refuses a code with another shape with INVALID_BACKUP_CODE.
export const backupCodeInput = z
  .object({
    code: z
      .string()
      .transform((value) => value.replace(/\s/g, ''))
      .pipe(z.string().min(1, 'Vul een herstelcode in.')),
  })
  .strict();

export const newPasswordInput = z
  .object({
    wachtwoord: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `Minstens ${String(MIN_PASSWORD_LENGTH)} tekens.`)
      .max(MAX_PASSWORD_LENGTH, `Hooguit ${String(MAX_PASSWORD_LENGTH)} tekens.`),
    herhaal: z.string(),
  })
  .strict()
  .refine((value) => value.wachtwoord === value.herhaal, {
    path: ['herhaal'],
    error: 'De wachtwoorden zijn niet gelijk.',
  });

// Generate new backup codes (ADR 0113 point 5): only the password; the server also demands an mfa session.
export const generateBackupCodesInput = z
  .object({
    huidig: z
      .string()
      .min(1, 'Vul je wachtwoord in.')
      .max(MAX_PASSWORD_LENGTH, `Hooguit ${String(MAX_PASSWORD_LENGTH)} tekens.`),
  })
  .strict();

// Spec eigen-account: change password. The new password follows the same limits as when setting it.
export const changePasswordInput = z
  .object({
    huidig: z
      .string()
      .min(1, 'Vul je huidige wachtwoord in.')
      .max(MAX_PASSWORD_LENGTH, `Hooguit ${String(MAX_PASSWORD_LENGTH)} tekens.`),
    nieuw: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `Minstens ${String(MIN_PASSWORD_LENGTH)} tekens.`)
      .max(MAX_PASSWORD_LENGTH, `Hooguit ${String(MAX_PASSWORD_LENGTH)} tekens.`),
    herhaal: z.string(),
  })
  .strict()
  .refine((value) => value.nieuw === value.herhaal, {
    path: ['herhaal'],
    error: 'De wachtwoorden zijn niet gelijk.',
  });

// Spec eigen-account: request an email change. Only the new address; the server checks again.
export const changeEmailInput = z
  .object({
    email: z
      .email('Vul een geldig e-mailadres in.')
      .max(MAX_EMAIL_LENGTH, `Hooguit ${String(MAX_EMAIL_LENGTH)} tekens.`),
  })
  .strict();
