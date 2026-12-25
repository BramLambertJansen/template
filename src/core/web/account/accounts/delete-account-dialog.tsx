import { createContext, useContext, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AccountItem } from '../../../shared/account/contracts.ts';
import { ConfirmDialog } from '../../ui/confirm-dialog.tsx';
import { useErrorText } from '../../ui/error-texts.tsx';
import { Notice } from '../../ui/notice.tsx';
import { useAccount } from '../provider.tsx';
import { focusAfterDialog } from './focus-after-dialog.ts';
import { useDeleteAccount } from './queries.ts';

type Account = AccountItem;

// Delete account (spec privacy, part C, privacy/AC-18): ConfirmDialog (destructive), the error stays in the dialog as a
// Notice with tone error. The list refreshes in onSettled of the mutation; onDeleted gets the text for the status line.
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
  const { texts } = useAccount();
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
      title={texts.accounts.deleteDialog.title(account.naam)}
      description={texts.accounts.deleteDialog.description}
      confirmLabel={texts.accounts.deleteDialog.confirm}
      busy={remove.isPending}
      onConfirm={() => {
        remove.mutateAsync(account.id).then(
          () => {
            onDeleted(texts.accounts.deleted(account.naam));
          },
          () => undefined,
        );
      }}
    >
      {remove.isError ? <Notice tone="error">{errorText(remove.error)}</Notice> : null}
    </ConfirmDialog>
  );
}

// `opener`: the menu button of the row; cancelling (button, Esc) puts the focus back on it.
type AskDelete = (account: Account, opener: RefObject<HTMLElement | null>) => void;
const DeleteHostContext = createContext<AskDelete | null>(null);

// The row asks the host for the dialog; without a host (null) the row offers no "Verwijderen".
export function useDeleteHost(): AskDelete | null {
  return useContext(DeleteHostContext);
}

// Host of the delete dialog (spec privacy, part C, focus order), like RevokeInvitationHost: the dialog and its mutation
// state do not hang on the row, which disappears after deleting. The account is a snapshot at opening. Cancelling
// (button, Esc) puts the focus back on the menu button of the row (focusAfterDialog). After a successful delete the
// dialog goes away without a close animation; the parent puts the focus on the status line in onDeleted.
export function DeleteAccountHost({
  children,
  onDeleted,
}: {
  children: ReactNode;
  onDeleted: (account: Account, text: string) => void;
}) {
  const [target, setTarget] = useState<Account | null>(null);
  const [open, setOpen] = useState(false);
  const opener = useRef<RefObject<HTMLElement | null> | null>(null);
  const ask: AskDelete = (account, from) => {
    opener.current = from;
    setTarget(account);
    setOpen(true);
  };
  return (
    <DeleteHostContext.Provider value={ask}>
      {children}
      {target === null ? null : (
        <DeleteAccountDialog
          key={target.id}
          account={target}
          open={open}
          onClose={() => {
            setOpen(false);
            if (opener.current !== null) focusAfterDialog(opener.current);
          }}
          onDeleted={(text) => {
            setTarget(null);
            setOpen(false);
            onDeleted(target, text);
          }}
        />
      )}
    </DeleteHostContext.Provider>
  );
}
