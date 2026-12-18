import { z } from 'zod';
import { customerFields } from '#shared/contracts/customers.ts';
import { copy } from '#web/copy/ui.ts';

// The form schema of the dialog (spec customers, "Reuse and UX"): the fields are text in the form; an empty or blank
// email or note becomes null, then customerFields (the shared rules) decide. A rule that fails gets the text of the
// spec at the field; the API checks again (customers/AC-14).
const texts = copy.customers.errors;

const formValues = z.object({ name: z.string(), email: z.string(), note: z.string() });

type Field = 'name' | 'email' | 'note';

function messageFor(field: Field, code: string): string {
  if (field === 'email') return texts.emailInvalid;
  if (field === 'note') return texts.noteTooLong;
  return code === 'too_big' ? texts.nameTooLong : texts.nameEmpty;
}

function isField(key: unknown): key is Field {
  return key === 'name' || key === 'email' || key === 'note';
}

const orNull = (value: string) => (value.trim() === '' ? null : value);

export const customerSchema = formValues.transform((values, ctx) => {
  const parsed = customerFields.safeParse({
    name: values.name,
    email: orNull(values.email),
    note: orNull(values.note),
  });
  if (parsed.success) return parsed.data;
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (isField(field)) ctx.addIssue({ code: 'custom', path: [field], message: messageFor(field, issue.code) });
  }
  return z.NEVER;
});

export type CustomerFormInput = z.input<typeof customerSchema>;
export type CustomerValues = z.output<typeof customerSchema>;
