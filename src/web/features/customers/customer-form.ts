import { z } from 'zod';
import { customerCreateInput } from '#shared/contracts/customers.ts';

// The form schema is the contract input with text for email and note: an empty value (after trim) becomes null before
// the request (spec customers, "Reuse and UX"); the messages come from the contract.
const textOrNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

export const customerForm = z.object({
  name: customerCreateInput.shape.name,
  email: z.string().transform(textOrNull).pipe(customerCreateInput.shape.email),
  note: z.string().transform(textOrNull).pipe(customerCreateInput.shape.note),
});

export interface CustomerFormValues {
  readonly name: string;
  readonly email: string;
  readonly note: string;
}
