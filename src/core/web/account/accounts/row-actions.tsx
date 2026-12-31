import { useRef } from 'react';
import type { AccountItem } from '../../../shared/account/contracts.ts';
import { accountTexts } from '../../copy/account.ts';
import type { MenuItem } from '../../ui/dropdown-menu.tsx';
import { useErrorText } from '../../ui/error-texts.tsx';
import { RowActions } from '../../ui/row-actions.tsx';
import type { AccountTexts } from '../types.ts';
import { useAccount } from '../provider.tsx';
import { useActivate, useReinvite, useUnblock } from './queries.ts';
import { useStatusHost } from './account-status-dialog.tsx';
import { useResetLinkDialog } from './reset-link-dialog.tsx';
import { useDeleteHost } from './delete-account-dialog.tsx';
import { useRevokeHost } from './revoke-invitation-dialog.tsx';

type Account = AccountItem;
export type AccountMessage = { readonly tone: 'info' | 'error'; readonly text: string } | null;

export interface AccountHandlers {
  readonly unblock: () => void;
  readonly activate: () => void;
  readonly askBlock: () => void;
  readonly askDeactivate: () => void;
  readonly reinvite: () => void;
  readonly askRevoke: () => void;
  // Optional: a caller without a reset link (e.g. a test of the other measures) leaves it out; the item stays.
  readonly askResetLink?: (() => void) | undefined;
  // Optional: without a DeleteAccountHost above the row (e.g. a test of the other measures) "Verwijderen" is missing.
  readonly askDelete?: (() => void) | undefined;
}

// Spec accountbeheer-uitbreiding: active "Resetlink sturen", "Blokkeren", "Deactiveren" (in that order); invited
// "Opnieuw uitnodigen" and "Uitnodiging intrekken"; the own row no disabling actions and no reset link (own password
// via /account). Spec privacy, part C (privacy/AC-18): "Verwijderen" as the last item for every account except the own.
export function itemsIn(texts: AccountTexts['accounts']) {
  return (account: Account, isOwn: boolean, handlers: AccountHandlers): readonly MenuItem[] => {
    const remove: readonly MenuItem[] =
      handlers.askDelete === undefined ? [] : [{ label: texts.delete, onSelect: handlers.askDelete }];
    if (account.status === 'invited') {
      return [
        { label: texts.reinvite, onSelect: handlers.reinvite },
        { label: texts.revoke, onSelect: handlers.askRevoke },
        ...(isOwn ? [] : remove),
      ];
    }
    if (isOwn) return [];
    const resetLink: readonly MenuItem[] =
      account.status === 'active' ? [{ label: texts.resetLink, onSelect: () => handlers.askResetLink?.() }] : [];
    return [
      ...resetLink,
      account.blocked
        ? { label: texts.unblock, onSelect: handlers.unblock }
        : { label: texts.block, onSelect: handlers.askBlock },
      account.deactivated
        ? { label: texts.activate, onSelect: handlers.activate }
        : { label: texts.deactivate, onSelect: handlers.askDeactivate },
      ...remove,
    ];
  };
}

// With the kit texts, for tests; the row uses the texts in force.
export const itemsFor = itemsIn(accountTexts.accounts);

export function AccountActions({
  account,
  isOwn,
  busy,
  onMessage,
}: {
  account: Account;
  isOwn: boolean;
  busy: boolean;
  onMessage: (message: AccountMessage) => void;
}) {
  const { texts } = useAccount();
  const unblock = useUnblock();
  const activate = useActivate();
  const reinvite = useReinvite();
  // The menu button: after closing any dialog of this row the focus returns here (spec accountbeheer-uitbreiding).
  const trigger = useRef<HTMLButtonElement>(null);
  // The revoke dialog is with the host (AccountsPage), separate from the rows (spec accountbeheer-uitbreiding, focus
  // order).
  const revokeHost = useRevokeHost();
  // The block and deactivate dialog too: a status filter can remove the row while it is open.
  const statusHost = useStatusHost();
  // The delete dialog is also with a host (spec privacy, part C); without a host no "Verwijderen" item.
  const deleteHost = useDeleteHost();
  const errorText = useErrorText();
  const pending = unblock.isPending || activate.isPending || reinvite.isPending;
  const succeed = (text: string) => {
    onMessage({ tone: 'info', text });
  };
  const fail = (error: unknown) => {
    onMessage({ tone: 'error', text: errorText(error) });
  };
  const ask = (action: 'block' | 'deactivate') => {
    onMessage(null);
    statusHost.ask(account, action, trigger);
  };
  const resetLink = useResetLinkDialog(account, trigger, succeed);
  const run = (work: () => Promise<unknown>, text: string) => {
    onMessage(null);
    const since = Date.now();
    work().then(() => {
      succeed(text);
      statusHost.changed(account.id, since);
    }, fail);
  };
  const items = itemsIn(texts.accounts)(account, isOwn, {
    unblock: () => {
      run(() => unblock.mutateAsync(account.id), texts.accounts.unblocked(account.name));
    },
    activate: () => {
      run(() => activate.mutateAsync(account.id), texts.accounts.activated(account.name));
    },
    reinvite: () => {
      run(() => reinvite.mutateAsync(account.id), texts.inviteDialog.sent(account.email));
    },
    askBlock: () => {
      ask('block');
    },
    askDeactivate: () => {
      ask('deactivate');
    },
    askResetLink: () => {
      onMessage(null);
      resetLink.ask();
    },
    askRevoke: () => {
      onMessage(null);
      revokeHost(account, trigger);
    },
    askDelete:
      deleteHost === null
        ? undefined
        : () => {
            onMessage(null);
            deleteHost(account, trigger);
          },
  });
  if (items.length === 0) return null;
  return (
    <>
      <RowActions
        label={texts.accounts.rowActions(account.name)}
        menu={items}
        busy={busy || pending}
        menuButtonRef={trigger}
      />
      {/* The other dialogs live in their host, not in the row (spec accountbeheer-uitbreiding, privacy). */}
      {resetLink.dialog}
    </>
  );
}
