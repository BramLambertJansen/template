import { createContext, useContext, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AccountItem } from '../../../shared/account/contracts.ts';
import { assert } from '../../../shared/assert.ts';
import { ApiError } from '../../lib/api-client.ts';
import { ConfirmDialog } from '../../ui/confirm-dialog.tsx';
import { useAccount } from '../provider.tsx';
import { focusAfterDialog } from './focus-after-dialog.ts';
import { useRevokeInvitation } from './queries.ts';

type Account = AccountItem;

// Revoke invitation (spec accountbeheer-uitbreiding, accounts/AC-15): the error stays in the dialog; ALREADY_ACTIVE
// with its own text (the invitee accepted in the meantime). The list refreshes in onSettled of the mutation.
export function RevokeInvitationDialog({
  account,
  open,
  onClose,
  onRevoked,
}: {
  account: Account;
  open: boolean;
  onClose: () => void;
  onRevoked: (text: string) => void;
}) {
  const { texts } = useAccount();
  const revoke = useRevokeInvitation();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={texts.accounts.revokeDialog.title}
      description={texts.accounts.revokeDialog.description(account.email)}
      confirmLabel={texts.accounts.revokeDialog.confirm}
      busy={revoke.isPending}
      error={revoke.error}
      errorMessage={(error) =>
        error instanceof ApiError && error.code === 'ALREADY_ACTIVE'
          ? texts.accounts.revokeDialog.alreadyActive
          : undefined
      }
      onConfirm={() => {
        revoke.mutateAsync(account.id).then(
          () => {
            onRevoked(texts.accounts.revoked(account.email));
          },
          () => undefined,
        );
      }}
    />
  );
}

// `opener`: the menu button of the row; cancelling (button, Esc) puts the focus back on it.
type AskRevoke = (account: Account, opener: RefObject<HTMLElement | null>) => void;
const RevokeHostContext = createContext<AskRevoke | null>(null);

// The row asks the host for the dialog; the host is mandatory (one path: the dialog lives in RevokeInvitationHost).
export function useRevokeHost(): AskRevoke {
  const ask = useContext(RevokeHostContext);
  assert(ask !== null, 'useRevokeHost vraagt een RevokeInvitationHost boven de rij');
  return ask;
}

// Host of the revoke dialog (spec accountbeheer-uitbreiding, focus order): the dialog and its mutation state do not
// hang on the row. The account is a snapshot at opening, so the dialog stays with its error if a status filter removes
// the row after the refetch or the list becomes empty. At every opening the dialog is usable again, even if the row
// stays after a successful revoke (refetch failed). After a successful revoke the dialog goes away without a close
// animation; the parent puts the focus in onRevoked (with the account). The refetch is not done yet then: onSettled
// starts it without waiting for it, so the parent itself waits for the next dataUpdatedAt/errorUpdatedAt
// (useFocusAfterRowChange). Closing by the user closes the dialog and puts the focus back on the menu button of the row
// (focusAfterDialog: the dialog does not know itself who opened it, and the native dialog would put the focus back on
// the removed menu item). If that row is gone in the meantime, nothing happens.
export function RevokeInvitationHost({
  children,
  onRevoked,
}: {
  children: ReactNode;
  onRevoked: (account: Account, text: string) => void;
}) {
  const [target, setTarget] = useState<Account | null>(null);
  const [open, setOpen] = useState(false);
  const opener = useRef<RefObject<HTMLElement | null> | null>(null);
  const ask: AskRevoke = (account, from) => {
    opener.current = from;
    setTarget(account);
    setOpen(true);
  };
  return (
    <RevokeHostContext.Provider value={ask}>
      {children}
      {target === null ? null : (
        <RevokeInvitationDialog
          key={target.id}
          account={target}
          open={open}
          onClose={() => {
            setOpen(false);
            if (opener.current !== null) focusAfterDialog(opener.current);
          }}
          onRevoked={(text) => {
            setTarget(null);
            setOpen(false);
            onRevoked(target, text);
          }}
        />
      )}
    </RevokeHostContext.Provider>
  );
}
