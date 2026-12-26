import { z } from 'zod';
import { MAX_PASSWORD_LENGTH } from '#core/shared/limits.ts';
import { MAX_EMAIL_LENGTH } from '../limits.ts';

// Forms around login (spec accountbeheer). The server checks again (Better Auth, ADR 0043); the same limits
// from limits.ts (test in auth.test.ts).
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

// Moved to core (spec account-module, PR 5); passed on until the screens of the app move too.
export { changeEmailInput, changePasswordInput, generateBackupCodesInput } from '#core/shared/account/schemas.ts';
