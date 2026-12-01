import { useEffect, useRef, useState, type ReactNode } from 'react';
import { uiTexts } from '../copy/ui.ts';
import { Button } from './button.tsx';
import { Dialog } from './dialog.tsx';
import { ErrorReference } from './error-reference.tsx';
import { useErrorText } from './error-texts.tsx';
import { Notice } from './notice.tsx';

// Bevestiging vóór een actie die je niet zomaar terugdraait (roadmap 3f): blokkeren, verwijderen, sessies beëindigen.
// De focus staat bij openen op "Annuleren", zodat Enter of een dubbele klik niets kapotmaakt. onConfirm vuurt hooguit één
// keer per openen, tot `busy` weer false wordt (na een fout: opnieuw proberen). Tijdens `busy` sluiten Esc, de sluitknop
// en Annuleren niets en toont de bevestigknop "Bezig…" (aria-disabled, zodat de focus erop blijft staan). Sluiten doet de
// ouder na succes (bijv. in onSuccess van de mutatie). Een fout geeft de ouder door als `error` (mutation.error): de dialoog
// toont hem zelf, in de dialoog, als Notice met de tekst bij de foutcode en de foutreferentie. Na sluiten is die fout weg:
// bij opnieuw openen staat hij er niet meer, ook als de ouder de mutatie niet reset; pas een nieuwe fout verschijnt weer.

interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description: string;
  // Werkwoord van de actie ("Blokkeren"), niet "OK" of "Ja".
  readonly confirmLabel: string;
  readonly onConfirm: () => void;
  // Rood voor verwijderen en blokkeren; standaard aan, want daar is deze dialoog voor.
  readonly destructive?: boolean;
  readonly busy?: boolean;
  // De fout van de laatste poging (bijv. mutation.error); null of undefined: geen fout.
  readonly error?: unknown;
  // Eigen tekst voor een verwachte fout (bijv. een specifieke foutcode); anders de tekst bij de foutcode.
  readonly errorMessage?: (error: unknown) => string | undefined;
  readonly children?: ReactNode;
}

// Een snelle dubbelklik komt binnen vóór de ouder `busy` zet (TanStack Query zet isPending pas na een tick). Daarom vuurt
// onConfirm één keer, en mag het opnieuw na busy → niet busy (een fout), of na RETRY_AFTER_MS als busy nooit true werd
// (een ouder zonder busy, of een mutatie die faalde vóór isPending gerenderd werd): de knop blijft nooit stil dood.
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

// Elke fout die zichtbaar was terwijl de dialoog open stond, telt na sluiten niet meer, ook als de foutbron intussen
// wisselt (AccountStatusDialog: blokkeren of deactiveren) en de ouder de mutatie niet reset. Een nieuwe poging geeft een
// nieuw foutobject (TanStack zet error op null bij mutate). Hooguit MAX_DISMISSED onthouden: alleen de laatste fout per
// mutatie kan terugkomen, en een dialoog heeft er een paar.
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
            className="aria-disabled:opacity-50"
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
