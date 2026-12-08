import { useEffect, useState, type RefObject } from 'react';
import type { z } from 'zod';
import { ApiError } from '#core/web/lib/api-client.ts';
import type { accountItem } from '#shared/contracts/accounts.ts';
import { copy } from '#web/copy/ui.ts';
import { ConfirmDialog } from '#web/ui/index.ts';
import { focusAfterDialog } from './focus-after-dialog.ts';
import { useSendResetLink } from './queries.ts';

// Send reset link (spec accountbeheer-uitbreiding, accounts/AC-16): not red (no destructive action); the error stays in
// the dialog, ACCOUNT_DEACTIVATED with its own text (the general one is the login error). The list refreshes in
// onSettled.
export function ResetLinkDialog({
  account,
  open,
  onClose,
  onSent,
}: {
  account: z.output<typeof accountItem>;
  open: boolean;
  onClose: () => void;
  onSent: (text: string) => void;
}) {
  const send = useSendResetLink();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={copy.accounts.resetLinkDialog.title}
      description={copy.accounts.resetLinkDialog.description(account.naam)}
      confirmLabel={copy.accounts.resetLinkDialog.confirm}
      destructive={false}
      busy={send.isPending}
      error={send.error}
      errorMessage={(error) =>
        error instanceof ApiError && error.code === 'ACCOUNT_DEACTIVATED'
          ? copy.accounts.resetLinkDialog.deactivated
          : undefined
      }
      onConfirm={() => {
        send.mutateAsync(account.id).then(
          () => {
            onSent(copy.accounts.resetLinkSent(account.email));
          },
          () => undefined,
        );
      }}
    />
  );
}

// The dialog of one row. After a successful send it goes away without a close animation (like the revoke dialog); after
// sending and after cancelling (button, Esc) the menu button of the row (`trigger`) gets the focus back once the dialog
// is closed (focusAfterDialog: the native dialog would otherwise put it back on the removed menu item).
export function useResetLinkDialog(
  account: z.output<typeof accountItem>,
  trigger: RefObject<HTMLElement | null>,
  onSent: (text: string) => void,
) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  // After sending, the closing comes from a promise (no discrete update): set the focus only after the commit that
  // removes the dialog.
  const [refocus, setRefocus] = useState(false);
  useEffect(() => {
    if (!refocus || mounted) return;
    setRefocus(false);
    focusAfterDialog(trigger);
  }, [refocus, mounted, trigger]);
  const dialog = mounted ? (
    <ResetLinkDialog
      account={account}
      open={open}
      onClose={() => {
        setOpen(false);
        focusAfterDialog(trigger);
      }}
      onSent={(text) => {
        setMounted(false);
        setOpen(false);
        setRefocus(true);
        onSent(text);
      }}
    />
  ) : null;
  return {
    dialog,
    ask: () => {
      setMounted(true);
      setOpen(true);
    },
  };
}
