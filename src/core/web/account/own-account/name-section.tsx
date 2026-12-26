import { useState } from 'react';
import { renameInput } from '../../../shared/account/contracts.ts';
import { useAccount } from '../provider.tsx';
import { Card, CardContent } from '../../ui/card.tsx';
import { Form, FormField, useZodForm } from '../../ui/form.tsx';
import { Input } from '../../ui/input.tsx';
import { Notice } from '../../ui/notice.tsx';
import { Section } from '../../ui/section.tsx';
import { useRename } from './queries.ts';

// Spec eigen-account, AC-2: your own name; afterwards the profile menu and /api/me show the new name.
export function NameSection({ name }: { readonly name: string }) {
  const texts = useAccount().texts.account.name;
  const rename = useRename();
  const [saved, setSaved] = useState(false);
  const form = useZodForm(renameInput, { name });
  const submit = async (values: { name: string }) => {
    setSaved(false);
    await rename.mutateAsync(values.name);
    setSaved(true);
  };
  return (
    <Section title={texts.title}>
      <Card>
        <CardContent className="flex flex-col gap-4">
          {saved ? <Notice>{texts.saved}</Notice> : null}
          <Form form={form} onSubmit={submit} submitLabel={texts.submit}>
            <FormField form={form} name="name" label={texts.label}>
              {(field) => <Input {...field} autoComplete="name" />}
            </FormField>
          </Form>
        </CardContent>
      </Card>
    </Section>
  );
}
