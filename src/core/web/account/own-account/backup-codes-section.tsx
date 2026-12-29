import { useState } from 'react';
import { useAccount } from '../provider.tsx';
import { Card, CardContent } from '../../ui/card.tsx';
import { Form, FormField, useZodForm } from '../../ui/form.tsx';
import { PasswordInput } from '../../ui/password-input.tsx';
import { Section } from '../../ui/section.tsx';
import { Text } from '../../ui/text.tsx';
import { BackupCodesList } from './backup-codes-list.tsx';
import { useGenerateBackupCodes } from './queries.ts';
import { useAccountSchemas } from '../use-account-schemas.ts';

const empty = { current: '' };
// Standalone constant: Betterleaks (generic-password) reads `WRONG_PASSWORD: '…'` as a secret (as in
// src/core/web/copy/errors.ts).
const currentField = 'current';

// Spec accountbeheer-uitbreiding, accounts/AC-18 and AC-21 (ADR 0113): new recovery codes with the password; the server
// requires an MFA session. The new codes live only in the state of this component and replace the form
// until "Ik heb ze bewaard".
export function BackupCodesSection() {
  const { account, backupCodes, login } = useAccount().texts;
  const generate = useGenerateBackupCodes();
  const [codes, setCodes] = useState<readonly string[] | null>(null);
  const { generateBackupCodesInput } = useAccountSchemas();
  const form = useZodForm(generateBackupCodesInput, empty);
  const submit = async ({ current }: { current: string }) => {
    const created = await generate.mutateAsync(current);
    form.reset(empty);
    setCodes(created);
    // The codes now live only in this state: gone from the React Query MutationCache.
    generate.reset();
  };
  const texts = account.backupCodes;
  return (
    <Section title={texts.title}>
      <Card>
        <CardContent className="flex flex-col gap-4">
          {codes === null ? (
            <>
              <Text tone="muted">{texts.explanation}</Text>
              <Form
                form={form}
                onSubmit={submit}
                submitLabel={texts.submit}
                fieldForCode={{ WRONG_PASSWORD: currentField }}
              >
                <FormField form={form} name="current" label={texts.current}>
                  {(field) => (
                    <PasswordInput {...field} autoComplete="current-password" visibilityLabel={login.visibilityLabel} />
                  )}
                </FormField>
              </Form>
            </>
          ) : (
            <>
              <Text tone="muted">{backupCodes.explanation}</Text>
              <BackupCodesList
                codes={codes}
                onDone={() => {
                  setCodes(null);
                }}
              />
            </>
          )}
        </CardContent>
      </Card>
    </Section>
  );
}
