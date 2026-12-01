import { createContext, useContext, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { z } from 'zod';
import type { accountItem } from '#shared/contracts/accounts.ts';
import { copy } from '#web/copy/ui.ts';
import { ConfirmDialog, Notice, useErrorText } from '#web/ui/index.ts';
import { focusAfterDialog } from './focus-after-dialog.ts';
import { useDeleteAccount } from './queries.ts';

type Account = z.output<typeof accountItem>;

// Account verwijderen (spec privacy, deel C, privacy/AC-18): ConfirmDialog (destructief), de fout blijft in de dialoog als
// Notice met toon error. De lijst ververst in onSettled van de mutatie; onDeleted krijgt de tekst voor de statusregel.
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

// `opener`: de menuknop van de rij; annuleren (knop, Esc) zet de focus daarop terug.
type AskDelete = (account: Account, opener: RefObject<HTMLElement | null>) => void;
const DeleteHostContext = createContext<AskDelete | null>(null);

// De rij vraagt de host om de dialoog; zonder host (null) biedt de rij geen "Verwijderen" aan.
export function useDeleteHost(): AskDelete | null {
  return useContext(DeleteHostContext);
}

// Host van de verwijderdialoog (spec privacy, deel C, focusvolgorde), zoals RevokeInvitationHost: de dialoog en zijn
// mutatiestatus hangen niet aan de rij, die na het verwijderen verdwijnt. Het account is een momentopname bij het openen.
// Annuleren (knop, Esc) zet de focus terug op de menuknop van de rij (focusAfterDialog). Na een geslaagde verwijdering gaat de
// dialoog weg zonder sluitanimatie; de focus op de statusregel zet de ouder in onDeleted.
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
