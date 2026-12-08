import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { z } from 'zod';
import type { accountItem } from '#shared/contracts/accounts.ts';
import { copy } from '#web/copy/ui.ts';
import { Button, DropdownMenu, useErrorText, type MenuItem } from '#web/ui/index.ts';
import { useActivate, useReinvite, useUnblock } from './queries.ts';
import { AccountStatusDialog } from './account-status-dialog.tsx';
import { focusAfterDialog } from './focus-after-dialog.ts';
import { useResetLinkDialog } from './reset-link-dialog.tsx';
import { useDeleteHost } from './delete-account-dialog.tsx';
import { useRevokeHost } from './revoke-invitation-dialog.tsx';

type Account = z.output<typeof accountItem>;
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
export function itemsFor(account: Account, isOwn: boolean, handlers: AccountHandlers): readonly MenuItem[] {
  const remove: readonly MenuItem[] =
    handlers.askDelete === undefined ? [] : [{ label: copy.accounts.delete, onSelect: handlers.askDelete }];
  if (account.status === 'uitgenodigd') {
    return [
      { label: copy.accounts.reinvite, onSelect: handlers.reinvite },
      { label: copy.accounts.revoke, onSelect: handlers.askRevoke },
      ...(isOwn ? [] : remove),
    ];
  }
  if (isOwn) return [];
  const resetLink: readonly MenuItem[] =
    account.status === 'actief' ? [{ label: copy.accounts.resetLink, onSelect: () => handlers.askResetLink?.() }] : [];
  return [
    ...resetLink,
    account.geblokkeerd
      ? { label: copy.accounts.unblock, onSelect: handlers.unblock }
      : { label: copy.accounts.block, onSelect: handlers.askBlock },
    account.gedeactiveerd
      ? { label: copy.accounts.activate, onSelect: handlers.activate }
      : { label: copy.accounts.deactivate, onSelect: handlers.askDeactivate },
    ...remove,
  ];
}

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
  const unblock = useUnblock();
  const activate = useActivate();
  const reinvite = useReinvite();
  const [confirming, setConfirming] = useState<'block' | 'deactivate' | null>(null);
  // The menu button: after closing any dialog of this row the focus returns here (spec accountbeheer-uitbreiding).
  const trigger = useRef<HTMLButtonElement>(null);
  // The revoke dialog is with the host (AccountsPage), separate from the rows (spec accountbeheer-uitbreiding, focus
  // order).
  const revokeHost = useRevokeHost();
  // The delete dialog is also with a host (spec privacy, part C); without a host no "Verwijderen" item.
  const deleteHost = useDeleteHost();
  const errorText = useErrorText();
  const pending = unblock.isPending || activate.isPending || reinvite.isPending;
  const succeed = (text: string) => {
    setConfirming(null);
    onMessage({ tone: 'info', text });
  };
  const fail = (error: unknown) => {
    onMessage({ tone: 'error', text: errorText(error) });
  };
  const ask = (action: 'block' | 'deactivate') => {
    onMessage(null);
    setConfirming(action);
  };
  const resetLink = useResetLinkDialog(account, trigger, succeed);
  const run = (work: () => Promise<unknown>, text: string) => {
    onMessage(null);
    work().then(() => {
      succeed(text);
    }, fail);
  };
  const items = itemsFor(account, isOwn, {
    unblock: () => {
      run(() => unblock.mutateAsync(account.id), copy.accounts.unblocked(account.naam));
    },
    activate: () => {
      run(() => activate.mutateAsync(account.id), copy.accounts.activated(account.naam));
    },
    reinvite: () => {
      run(() => reinvite.mutateAsync(account.id), copy.inviteDialog.sent(account.email));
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
  // Also after a successful block or deactivation: the dialog then closes through its close event, which ends up here.
  const close = () => {
    setConfirming(null);
    focusAfterDialog(trigger);
  };
  return (
    <>
      <DropdownMenu
        trigger={
          <Button ref={trigger} variant="outline" busy={busy || pending} {...keepMenuShut(busy || pending)}>
            {copy.accounts.rowActions(account.naam)}
          </Button>
        }
        items={items.map((item) => ({ ...item, disabled: busy || pending }))}
      />
      {/* The revoke and delete dialog live in their host, not in the row (spec accountbeheer-uitbreiding, privacy). */}
      <AccountStatusDialog account={account} action={confirming} onClose={close} onChanged={succeed} />
      {resetLink.dialog}
    </>
  );
}
