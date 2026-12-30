import { useRef, useState } from 'react';
import { Button } from './button.tsx';
import { useUiTexts } from './ui-language.tsx';

export interface CopyButtonProps {
  readonly value: string;
  readonly label?: string;
  readonly copiedLabel?: string;
  readonly errorLabel?: string;
  readonly disabled?: boolean;
}

/** @purpose Copies a text to the clipboard on click and confirms it. Also: copy link, copy code, paste, share. */
export function CopyButton({ value, label, copiedLabel, errorLabel, disabled = false }: CopyButtonProps) {
  const uiTexts = useUiTexts();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ value: string; ok: boolean } | null>(null);
  const copy = async () => {
    if (pending.current || disabled) return;
    pending.current = true;
    setBusy(true);
    setResult(null);
    try {
      await navigator.clipboard.writeText(value);
      setResult({ value, ok: true });
    } catch {
      setResult({ value, ok: false });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const current = result?.value === value ? result : null;
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        busy={busy}
        busyLabel={uiTexts.busy}
        onClick={() => {
          void copy();
        }}
      >
        {label ?? uiTexts.copy}
      </Button>
      <p role="status">{current?.ok === true ? (copiedLabel ?? uiTexts.copied) : ''}</p>
      <p role="alert">{current?.ok === false ? (errorLabel ?? uiTexts.copyFailed) : ''}</p>
    </div>
  );
}
