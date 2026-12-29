import { useState } from 'react';
import { useAccount } from '../provider.tsx';
import { Card, CardContent } from '../../ui/card.tsx';
import { Form, FormField, useZodForm } from '../../ui/form.tsx';
import { Input } from '../../ui/input.tsx';
import { Notice } from '../../ui/notice.tsx';
import { Section } from '../../ui/section.tsx';
import { useChangeEmail } from './queries.ts';
import { useAccountSchemas } from '../use-account-schemas.ts';

const empty = { email: '' };

// Spec eigen-account, AC-8 through AC-10: step 1 requests the change (mail to the current address); the address only
// changes after both links are confirmed. For a free and a taken address the answer is the same (no enumeration).
export function EmailSection({ email }: { readonly email: string }) {
  const { account } = useAccount().texts;
  const change = useChangeEmail();
  const [requested, setRequested] = useState(false);
  const { changeEmailInput } = useAccountSchemas();
  const form = useZodForm(changeEmailInput, empty);
  const texts = account.email;
  const submit = async (values: { email: string }) => {
    setRequested(false);
    if (values.email.trim().toLowerCase() === email.toLowerCase()) {
      form.setError('email', { type: 'validate', message: texts.same }, { shouldFocus: true });
      return;
    }
    await change.mutateAsync(values.email);
    form.reset(empty);
    setRequested(true);
  };
  return (
    <Section title={texts.title}>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <p>{texts.current(email)}</p>
          {requested ? <Notice>{texts.requested(email)}</Notice> : null}
          <Form form={form} onSubmit={submit} submitLabel={texts.submit}>
            <FormField form={form} name="email" label={texts.label}>
              {(field) => <Input {...field} type="email" autoComplete="email" />}
            </FormField>
          </Form>
        </CardContent>
      </Card>
    </Section>
  );
}
