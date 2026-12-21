import { z } from 'zod';
import { CUSTOMER_NAME_MAX_LENGTH, CUSTOMER_NOTE_MAX_LENGTH, MAX_EMAIL_LENGTH } from '../limits.ts';

// Form schema of the customer dialog (spec customers, "Reuse and UX"): the same limits as the contract, Dutch messages.
// The form holds plain strings; an empty email or note becomes null in the output.
const emptyToNull = (value: string): string | null => (value === '' ? null : value);

export const customerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Vul een naam in.')
      .max(CUSTOMER_NAME_MAX_LENGTH, 'Hooguit ' + String(CUSTOMER_NAME_MAX_LENGTH) + ' tekens.'),
    email: z
      .string()
      .trim()
      .transform(emptyToNull)
      .pipe(
        z
          .email('Vul een geldig e-mailadres in.')
          .max(MAX_EMAIL_LENGTH, 'Hooguit ' + String(MAX_EMAIL_LENGTH) + ' tekens.')
          .nullable(),
      ),
    note: z
      .string()
      .max(CUSTOMER_NOTE_MAX_LENGTH, 'Hooguit ' + String(CUSTOMER_NOTE_MAX_LENGTH) + ' tekens.')
      .transform(emptyToNull),
  })
  .strict();

export type CustomerFormInput = z.input<typeof customerSchema>;
export type CustomerFormValues = z.output<typeof customerSchema>;
