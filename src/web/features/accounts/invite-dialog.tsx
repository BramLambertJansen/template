import { accountContracts } from '#shared/account.ts';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { Button, Dialog, ErrorTextsProvider, Form, FormField, Input, Select, useZodForm } from '#web/ui/index.ts';
import { useInvite } from './queries.ts';

const { inviteInput } = accountContracts;
const ROLLEN = accountContracts.roles.names;

const roleOptions = ROLLEN.map((role) => ({ value: role, label: copy.accounts.roleName(role) }));

// In this form ALREADY_EXISTS means: this email address already has an account (spec accountbeheer).
const inviteErrorTexts = { ...errorTexts, ALREADY_EXISTS: copy.inviteDialog.exists };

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
  const form = useZodForm(inviteInput, { naam: '', email: '', rol: 'user' });
  const submit = async (values: { naam: string; email: string; rol: string }) => {
    await invite.mutateAsync(values);
    onInvited(values.email);
    onDone();
  };
  return (
    <ErrorTextsProvider texts={inviteErrorTexts}>
      <Form
        form={form}
        onSubmit={submit}
        submitLabel={copy.inviteDialog.submit}
        fieldForCode={{ ALREADY_EXISTS: 'email' }}
        secondaryAction={
          <Button variant="outline" busy={invite.isPending} onClick={onDone}>
            {copy.inviteDialog.cancel}
          </Button>
        }
      >
        <FormField form={form} name="naam" label={copy.inviteDialog.name}>
          {(field) => <Input {...field} autoComplete="off" />}
        </FormField>
        <FormField form={form} name="email" label={copy.inviteDialog.email}>
          {(field) => <Input {...field} type="email" autoComplete="off" />}
        </FormField>
        <FormField form={form} name="rol" label={copy.inviteDialog.role}>
          {(field) => <Select {...field} options={roleOptions} />}
        </FormField>
      </Form>
    </ErrorTextsProvider>
  );
}

// Invite (spec accounts/AC-5): the dialog traps the focus, Esc cancels; on opening an empty form. While the (short)
// request runs it cannot be closed, so its error is never lost.
export function InviteDialog({ open, onOpenChange, onInvited }: InviteDialogProps) {
  const invite = useInvite();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={copy.inviteDialog.title} dismissible={!invite.isPending}>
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
