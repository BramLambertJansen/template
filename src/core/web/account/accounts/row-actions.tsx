import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { AccountItem } from '../../../shared/account/contracts.ts';
import { accountTexts } from '../../copy/account.ts';
import { Button } from '../../ui/button.tsx';
import { DropdownMenu, type MenuItem } from '../../ui/dropdown-menu.tsx';
import { useErrorText } from '../../ui/error-texts.tsx';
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
    if (account.status === 'uitgenodigd') {
      return [
        { label: texts.reinvite, onSelect: handlers.reinvite },
        { label: texts.revoke, onSelect: handlers.askRevoke },
        ...(isOwn ? [] : remove),
      ];
    }
    if (isOwn) return [];
    const resetLink: readonly MenuItem[] =
      account.status === 'actief' ? [{ label: texts.resetLink, onSelect: () => handlers.askResetLink?.() }] : [];
    return [
      ...resetLink,
      account.geblokkeerd
        ? { label: texts.unblock, onSelect: handlers.unblock }
        : { label: texts.block, onSelect: handlers.askBlock },
      account.gedeactiveerd
        ? { label: texts.activate, onSelect: handlers.activate }
        : { label: texts.deactivate, onSelect: handlers.askDeactivate },
      ...remove,
    ];
  };
}

// With the kit texts, for tests; the row uses the texts in force.
export const itemsFor = itemsIn(accountTexts.accounts);

// The menu button is busy while the list refreshes (search, filter, after a mutation) or an action is running, not
// `disabled`: a disabled button loses focus in the browser (focus fixup), and it does not return when it is enabled
// again. That is how the focus sometimes fell on body after closing a dialog (accounts/AC-16, focus order). Button
// `busy` sets aria-disabled and stops click, Enter and space; Radix also opens the menu on pointerdown and arrow down:
// a preventDefault in the child's own handler skips that of Radix (composeEventHandlers).
function keepMenuShut(blocked: boolean) {
  return {
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (blocked) event.preventDefault();
    },
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (blocked && event.key === 'ArrowDown') event.preventDefault();
    },
  };
}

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
      run(() => unblock.mutateAsync(account.id), texts.accounts.unblocked(account.naam));
    },
    activate: () => {
      run(() => activate.mutateAsync(account.id), texts.accounts.activated(account.naam));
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
      <DropdownMenu
        trigger={
          <Button ref={trigger} variant="outline" busy={busy || pending} {...keepMenuShut(busy || pending)}>
            {texts.accounts.rowActions(account.naam)}
          </Button>
        }
        items={items.map((item) => ({ ...item, disabled: busy || pending }))}
      />
      {/* The other dialogs live in their host, not in the row (spec accountbeheer-uitbreiding, privacy). */}
      {resetLink.dialog}
    </>
  );
}
