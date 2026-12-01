import type { z } from 'zod';
import type { accountItem } from '#shared/contracts/accounts.ts';
import { copy } from '#web/copy/ui.ts';
import { ConfirmDialog, Notice, useErrorText } from '#web/ui/index.ts';
import { useDeleteAccount } from './queries.ts';

type Account = z.output<typeof accountItem>;

// Account verwijderen (spec privacy, deel C, privacy/AC-18): ConfirmDialog (destructief), de fout blijft in de dialoog als
// Notice met toon error. De lijst ververst in onSettled van de mutatie; onDeleted krijgt de tekst voor de statusregel.
// STUB: de rijactie in het menu, de host en de focus na verwijderen volgen in de bouw (zoals RevokeInvitationHost).
export function DeleteAccountDialog({
  account,
  open,
  onClose,
  onDeleted,
}: {
  account: Account;
  open: boolean;
  onClose: () => void;
  onDeleted: (text: string) => void;
}) {
  const remove = useDeleteAccount();
  const errorText = useErrorText();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          remove.reset();
          onClose();
        }
      }}
      title={copy.accounts.deleteDialog.title(account.naam)}
      description={copy.accounts.deleteDialog.description}
      confirmLabel={copy.accounts.deleteDialog.confirm}
      busy={remove.isPending}
      onConfirm={() => {
        remove.mutateAsync(account.id).then(
          () => {
            onDeleted(copy.accounts.deleted(account.naam));
          },
          () => undefined,
        );
      }}
    >
      {remove.isError ? <Notice tone="error">{errorText(remove.error)}</Notice> : null}
    </ConfirmDialog>
  );
}
