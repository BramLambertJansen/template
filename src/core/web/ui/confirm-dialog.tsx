import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './button.tsx';
import { Dialog } from './dialog.tsx';
import { ErrorReference } from './error-reference.tsx';
import { useErrorText } from './error-texts.tsx';
import { Notice } from './notice.tsx';
import { useUiTexts } from './ui-language.tsx';

// Confirmation before an action that is not easily undone: blocking, deleting, ending sessions. On open
// the focus is on "Annuleren", so Enter or a double click breaks nothing. onConfirm fires at most once per open, until
// `busy` turns false again (after an error: try again). While `busy`, Esc, the close button and "Annuleren" close
// nothing and the confirm button shows "Bezig…" (aria-disabled, so the focus stays on it). The parent closes it after
// success (e.g. in onSuccess of the mutation). The parent passes an error as `error` (mutation.error): the dialog shows
// it itself, in the dialog, as a Notice with the text for the error code and the error reference. After close that
// error is gone: on reopening it no longer shows, even if the parent does not reset the mutation; only a new error
// shows.

interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description: string;
  // Verb of the action ("Blokkeren"), not "OK" or "Ja".
  readonly confirmLabel: string;
  readonly onConfirm: () => void;
  // Red for deleting and blocking; on by default, since that is what this dialog is for.
  readonly destructive?: boolean;
  readonly busy?: boolean;
  // The error of the last attempt (e.g. mutation.error); null or undefined: no error.
  readonly error?: unknown;
  // Custom text for an expected error (e.g. a specific error code); otherwise the text for the error code.
  readonly errorMessage?: (error: unknown) => string | undefined;
  readonly children?: ReactNode;
}

// A fast double click arrives before the parent sets `busy` (TanStack Query sets isPending only after a tick). So
// onConfirm fires once, and may fire again after busy → not busy (an error), or after RETRY_AFTER_MS if busy never
// became true (a parent without busy, or a mutation that failed before isPending rendered): the button never goes
// silently dead.
const RETRY_AFTER_MS = 500;

function useConfirmOnce(open: boolean, busy: boolean) {
  const confirmed = useRef(false);
  const busyNow = useRef(busy);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (open) confirmed.current = false;
    return () => {
      clearTimeout(retryTimer.current);
    };
  }, [open]);
  useEffect(() => {
    if (busyNow.current && !busy) confirmed.current = false;
    busyNow.current = busy;
  }, [busy]);
  return (onConfirm: () => void) => {
    if (busyNow.current || confirmed.current) return;
    confirmed.current = true;
    clearTimeout(retryTimer.current);
    retryTimer.current = setTimeout(() => {
      if (!busyNow.current) confirmed.current = false;
    }, RETRY_AFTER_MS);
    onConfirm();
  };
}

// Every error that was visible while the dialog was open no longer counts after close, even if the error source changes
// meanwhile (AccountStatusDialog: blocking or deactivating) and the parent does not reset the mutation. A new attempt
// gives a new error object (TanStack sets error to null on mutate). Remember at most MAX_DISMISSED: only the last error
// per mutation can come back, and a dialog has a few of them.
const MAX_DISMISSED = 10;

function useVisibleError(open: boolean, error: unknown): unknown {
  const [dismissed, setDismissed] = useState<readonly unknown[]>([]);
  const [shown, setShown] = useState<readonly unknown[]>([]);
  const [wasOpen, setWasOpen] = useState(open);
  const present = error !== null && error !== undefined;
  const visible = present && open && !dismissed.includes(error);
  if (visible && !shown.includes(error)) setShown([...shown, error]);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setDismissed([...dismissed, ...shown, ...(present ? [error] : [])].slice(-MAX_DISMISSED));
      setShown([]);
    }
  }
  return present && !dismissed.includes(error) ? error : null;
}

function ConfirmError({
  error,
  errorMessage,
}: {
  readonly error: unknown;
  readonly errorMessage: ((error: unknown) => string | undefined) | undefined;
}) {
  const errorText = useErrorText();
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <Notice tone="error">{errorMessage?.(error) ?? errorText(error)}</Notice>
      <ErrorReference error={error} />
    </div>
  );
}

/** @purpose Asks for a yes before something is deleted or cannot be undone. Also: are you sure, confirmation, warning modal, remove. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  destructive = true,
  busy = false,
  error,
  errorMessage,
  children,
}: ConfirmDialogProps) {
  const confirmOnce = useConfirmOnce(open, busy);
  const visibleError = useVisibleError(open, error);
  const uiTexts = useUiTexts();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      dismissible={!busy}
      role="alertdialog"
      title={title}
      description={description}
      closeLabel={uiTexts.close}
      footer={
        <>
          <Button
            variant="outline"
            data-autofocus=""
            disabled={busy}
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {uiTexts.cancel}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            aria-disabled={busy}
            onClick={() => {
              confirmOnce(onConfirm);
            }}
          >
            {busy ? uiTexts.busy : confirmLabel}
          </Button>
        </>
      }
    >
      {visibleError === null ? null : <ConfirmError error={visibleError} errorMessage={errorMessage} />}
      {children}
    </Dialog>
  );
}
