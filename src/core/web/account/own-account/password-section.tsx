import { useState } from 'react';
import { useAccount } from '../provider.tsx';
import { Card, CardContent } from '../../ui/card.tsx';
import { Form, FormField, useZodForm } from '../../ui/form.tsx';
import { Notice } from '../../ui/notice.tsx';
import { PasswordInput } from '../../ui/password-input.tsx';
import { Section } from '../../ui/section.tsx';
import { useChangePassword } from './queries.ts';
import { useAccountSchemas } from '../use-account-schemas.ts';

const empty = { current: '', newPassword: '', repeat: '' };

// Spec eigen-account, AC-3 through AC-5: the current password is required; the other sessions are always ended.
export function PasswordSection() {
  const { account, login } = useAccount().texts;
  const change = useChangePassword();
  const [changed, setChanged] = useState(false);
  const { changePasswordInput } = useAccountSchemas();
  const form = useZodForm(changePasswordInput, empty);
  const submit = async (values: { current: string; newPassword: string }) => {
    setChanged(false);
    await change.mutateAsync(values);
    form.reset(empty);
    setChanged(true);
  };
  const texts = account.password;
  return (
    <Section title={texts.title}>
      <Card>
        <CardContent className="flex flex-col gap-4">
          {changed ? <Notice>{texts.changed}</Notice> : null}
          <Form form={form} onSubmit={submit} submitLabel={texts.submit}>
            <FormField form={form} name="current" label={texts.current}>
              {(field) => (
                <PasswordInput {...field} autoComplete="current-password" visibilityLabel={login.visibilityLabel} />
              )}
            </FormField>
            <FormField form={form} name="newPassword" label={texts.new} description={texts.help}>
              {(field) => (
                <PasswordInput {...field} autoComplete="new-password" visibilityLabel={login.visibilityLabel} />
              )}
            </FormField>
            <FormField form={form} name="repeat" label={texts.repeat}>
              {(field) => (
                <PasswordInput {...field} autoComplete="new-password" visibilityLabel={login.visibilityLabel} />
              )}
            </FormField>
          </Form>
        </CardContent>
      </Card>
    </Section>
  );
}
