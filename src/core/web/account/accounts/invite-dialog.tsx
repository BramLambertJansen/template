import { Button } from '../../ui/button.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { ErrorTextsProvider, useErrorTexts } from '../../ui/error-texts.tsx';
import { Form, FormField, useZodForm } from '../../ui/form.tsx';
import { Input } from '../../ui/input.tsx';
import { Select } from '../../ui/select.tsx';
import { useAccount } from '../provider.tsx';
import { useInvite } from './queries.ts';

interface InviteDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onInvited: (email: string) => void;
}

function InviteForm({
  invite,
  onDone,
  onInvited,
}: {
  invite: ReturnType<typeof useInvite>;
  onDone: () => void;
  onInvited: (email: string) => void;
}) {
  const { texts, contracts, roleLabel } = useAccount();
  const errorTexts = useErrorTexts();
  const form = useZodForm(contracts.inviteInput, { name: '', email: '', role: 'user' });
  const roleOptions = contracts.roles.names.map((role) => ({ value: role, label: roleLabel(role) }));
  // In this form ALREADY_EXISTS means: this email address already has an account (spec accountbeheer).
  const inviteErrorTexts = { ...errorTexts, ALREADY_EXISTS: texts.inviteDialog.exists };
  const submit = async (values: { name: string; email: string; role: string }) => {
    await invite.mutateAsync(values);
    onInvited(values.email);
    onDone();
  };
  return (
    <ErrorTextsProvider texts={inviteErrorTexts}>
      <Form
        form={form}
        onSubmit={submit}
        submitLabel={texts.inviteDialog.submit}
        fieldForCode={{ ALREADY_EXISTS: 'email' }}
        secondaryAction={
          <Button variant="outline" busy={invite.isPending} onClick={onDone}>
            {texts.inviteDialog.cancel}
          </Button>
        }
      >
        <FormField form={form} name="name" label={texts.inviteDialog.name}>
          {(field) => <Input {...field} autoComplete="off" />}
        </FormField>
        <FormField form={form} name="email" label={texts.inviteDialog.email}>
          {(field) => <Input {...field} type="email" autoComplete="off" />}
        </FormField>
        <FormField form={form} name="role" label={texts.inviteDialog.role}>
          {(field) => <Select {...field} options={roleOptions} />}
        </FormField>
      </Form>
    </ErrorTextsProvider>
  );
}

// Invite (spec accounts/AC-5): the dialog traps the focus, Esc cancels; on opening an empty form. While the (short)
// request runs it cannot be closed, so its error is never lost.
export function InviteDialog({ open, onOpenChange, onInvited }: InviteDialogProps) {
  const { texts } = useAccount();
  const invite = useInvite();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={texts.inviteDialog.title} dismissible={!invite.isPending}>
      <InviteForm
        invite={invite}
        onInvited={onInvited}
        onDone={() => {
          onOpenChange(false);
        }}
      />
    </Dialog>
  );
}
