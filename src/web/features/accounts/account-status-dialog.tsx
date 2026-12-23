import { createContext, useContext, useState, type ReactNode, type RefObject } from 'react';
import type { z } from 'zod';
import { assert } from '#core/shared/assert.ts';
import type { accountItem } from '#shared/contracts/accounts.ts';
import { copy } from '#web/copy/ui.ts';
import { ConfirmDialog } from '#web/ui/index.ts';
import { useBlock, useDeactivate } from './queries.ts';

type Account = z.output<typeof accountItem>;
type StatusAction = 'block' | 'deactivate';

function AccountStatusDialog({
  account,
  action,
  open,
  onClose,
  onChanged,
}: {
  account: Account;
  action: StatusAction;
  open: boolean;
  onClose: () => void;
  // `since`: when the action started; the list is updated after it.
  onChanged: (text: string, since: number) => void;
}) {
  const block = useBlock();
  const deactivate = useDeactivate();
  const mutation = action === 'block' ? block : deactivate;
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={
        action === 'block'
          ? copy.accounts.blockDialog.title(account.naam)
          : copy.accounts.deactivateDialog.title(account.naam)
      }
      description={
        action === 'block'
          ? copy.accounts.blockDialog.description(account.naam)
          : copy.accounts.deactivateDialog.description
      }
      confirmLabel={action === 'block' ? copy.accounts.block : copy.accounts.deactivate}
      busy={mutation.isPending}
      error={mutation.error}
      onConfirm={() => {
        const since = Date.now();
        const text = action === 'block' ? copy.accounts.blocked(account.naam) : copy.accounts.deactivated(account.naam);
        mutation.mutateAsync(account.id).then(
          () => {
            onChanged(text, since);
          },
          () => undefined,
        );
      }}
    />
  );
}

interface StatusHost {
  // `opener`: the menu button of the row.
  readonly ask: (account: Account, action: StatusAction, opener: RefObject<HTMLElement | null>) => void;
  // An action without a dialog (unblock, activate) succeeded; its row may leave the list.
  readonly changed: (id: string, since: number) => void;
}
const StatusHostContext = createContext<StatusHost | null>(null);

// The row asks the host for the dialog. Without a host (a test of the other measures) only choosing block or deactivate
// fails.
export function useStatusHost(): StatusHost {
  const host = useContext(StatusHostContext);
  return {
    ask: (account, action, opener) => {
      assert(host !== null, 'blokkeren en deactiveren vragen een AccountStatusHost boven de rij');
      host.ask(account, action, opener);
    },
    changed: (id, since) => host?.changed(id, since),
  };
}

interface Target {
  readonly account: Account;
  readonly action: StatusAction;
  readonly opener: RefObject<HTMLElement | null>;
}

// Host of the block and deactivate dialog, like RevokeInvitationHost: the dialog and its mutation state do not hang on
// the row, which a status filter removes after the refetch. The account is a snapshot at opening. The parent sets the
// focus: after closing (onClosed) and after success (onChanged; the list is already refetched then).
export function AccountStatusHost({
  children,
  onChanged,
  onClosed,
  onRowChanged,
}: {
  children: ReactNode;
  onChanged: (change: { id: string; since: number; opener: RefObject<HTMLElement | null>; text: string }) => void;
  onClosed: (opener: RefObject<HTMLElement | null>) => void;
  onRowChanged: StatusHost['changed'];
}) {
  const [target, setTarget] = useState<Target | null>(null);
  const [open, setOpen] = useState(false);
  const host: StatusHost = {
    ask: (account, action, opener) => {
      setTarget({ account, action, opener });
      setOpen(true);
    },
    changed: onRowChanged,
  };
  return (
    <StatusHostContext.Provider value={host}>
      {children}
      {target === null ? null : (
        <AccountStatusDialog
          key={`${target.account.id}-${target.action}`}
          account={target.account}
          action={target.action}
          open={open}
          onClose={() => {
            setOpen(false);
            onClosed(target.opener);
          }}
          onChanged={(text, since) => {
            setTarget(null);
            setOpen(false);
            onChanged({ id: target.account.id, since, opener: target.opener, text });
          }}
        />
      )}
    </StatusHostContext.Provider>
  );
}
