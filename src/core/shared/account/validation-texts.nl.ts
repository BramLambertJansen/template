import type { TextsOf } from '../override-texts.ts';
import type { validationTextsEn } from './validation-texts.en.ts';

// The Dutch set; what a key is for stands in validation-texts.en.ts.
export const validationTextsNl = {
  email: 'Vul een geldig e-mailadres in.',
  passwordMissing: 'Vul je wachtwoord in.',
  currentPasswordMissing: 'Vul je huidige wachtwoord in.',
  totpCode: 'Vul de 6 cijfers in.',
  backupCode: 'Vul een herstelcode in.',
  name: 'Vul een naam in.',
  passwordsDiffer: 'De wachtwoorden zijn niet gelijk.',
  minLength: (min: number) => `Minstens ${String(min)} tekens.`,
  maxLength: (max: number) => `Hooguit ${String(max)} tekens.`,
} as const satisfies TextsOf<typeof validationTextsEn>;
