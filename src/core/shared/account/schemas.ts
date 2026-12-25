import { z } from 'zod';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../limits.ts';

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
