import { useNavigate, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { createAuthApi } from '../../lib/auth.ts';
import { CenteredCard } from '../../ui/centered-card.tsx';
import { useErrorText } from '../../ui/error-texts.tsx';
import { Form, FormField, useZodForm } from '../../ui/form.tsx';
import { Notice } from '../../ui/notice.tsx';
import { PasswordInput } from '../../ui/password-input.tsx';
import { useAccount } from '../provider.tsx';
import { invitationSearch } from './search.ts';
import { useAccountSchemas } from '../use-account-schemas.ts';

// Accept invitation (spec accounts/AC-6): set a password with the token from the mail, then to the login screen with the
// confirmation. Expired, used or unknown token: one message (INVITATION_INVALID). Through a reset link (kind 'reset',
// spec accountbeheer-uitbreiding) the same fields with their own title, error code (RESET_LINK_INVALID) and message
// after success. No props: the input comes from the address and useAccount().
export function InvitationPage(): ReactNode {
  const { token, soort = 'uitnodiging' } = invitationSearch.parse(useSearch({ strict: false }));
  const { texts, loginHref } = useAccount();
  const errorText = useErrorText();
  const navigate = useNavigate();
  const { newPasswordInput } = useAccountSchemas();
  const form = useZodForm(newPasswordInput, { wachtwoord: '', herhaal: '' });
  const reset = soort === 'reset';
  const title = reset ? texts.invitation.resetTitle : texts.invitation.title;

  if (token === undefined) {
    return (
      <CenteredCard title={title}>
        <Notice tone="error">{errorText({ code: reset ? 'RESET_LINK_INVALID' : 'INVITATION_INVALID' })}</Notice>
      </CenteredCard>
    );
  }
  const submit = async ({ wachtwoord }: { wachtwoord: string }) => {
    await createAuthApi(window.location.origin).setPassword(token, wachtwoord, soort);
    await navigate({ href: loginHref(reset ? { gewijzigd: true } : { ingesteld: true }) });
  };
  return (
    <CenteredCard title={title}>
      <Form form={form} onSubmit={submit} submitLabel={texts.invitation.submit}>
        <FormField
          form={form}
          name="wachtwoord"
          label={texts.invitation.passwordLabel}
          description={texts.invitation.help}
        >
          {(field) => (
            <PasswordInput
              {...field}
              autoComplete="new-password"
              autoFocus
              visibilityLabel={texts.login.visibilityLabel}
            />
          )}
        </FormField>
        <FormField form={form} name="herhaal" label={texts.invitation.repeat}>
          {(field) => (
            <PasswordInput {...field} autoComplete="new-password" visibilityLabel={texts.login.visibilityLabel} />
          )}
        </FormField>
      </Form>
    </CenteredCard>
  );
}
