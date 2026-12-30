import { useState } from 'react';
import { assert } from '#core/shared/assert.ts';
import { Button } from './button.tsx';
import { downloadBlob } from './download.ts';
import { useErrorText } from './error-texts.tsx';

// Spec privacy, part B (AC-10, OV-3): loads the data only on a click and downloads it as a JSON file. Busy via `busy`
// on the button, done in a status (announced), an error as an alert with the text of the error code (useErrorText).
// Status and alert appear only with content, like Notice: a page with its own notices thus keeps one status.
export interface DownloadJsonButtonProps {
  readonly load: () => Promise<unknown>;
  readonly filename: string;
  readonly label: string;
  readonly busyLabel: string;
  readonly doneLabel: string;
}

type Result = { readonly kind: 'done' } | { readonly kind: 'failed'; readonly error: unknown } | null;

function jsonFilename(filename: string): string {
  const name = filename.trim();
  assert(name !== '', 'DownloadJsonButton needs a non-empty filename');
  return name.toLowerCase().endsWith('.json') ? name : `${name}.json`;
}

/** @purpose Fetches data and saves it as a JSON file on the device. Also: export, backup, download my data. */
export function DownloadJsonButton({ load, filename, label, busyLabel, doneLabel }: DownloadJsonButtonProps) {
  const name = jsonFilename(filename);
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      const data = await load();
      downloadBlob(JSON.stringify(data, null, 2), name, 'application/json;charset=utf-8');
      setResult({ kind: 'done' });
    } catch (error) {
      setResult({ kind: 'failed', error });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <Button type="button" variant="outline" busy={busy} busyLabel={busyLabel} onClick={() => void run()}>
        {label}
      </Button>
      {result?.kind === 'done' ? <p role="status">{doneLabel}</p> : null}
      {result?.kind === 'failed' ? <p role="alert">{errorText(result.error)}</p> : null}
    </div>
  );
}
