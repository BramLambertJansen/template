import { supportReference } from '../lib/api-client.ts';
import { CopyButton } from './copy-button.tsx';
import { useUiTexts } from './ui-language.tsx';

export interface ErrorReferenceProps {
  readonly error: unknown;
}

// Spec foutreferentie: "Referentie: <id>" with a copy button on a server error with a valid requestId, otherwise
// nothing (no empty line). Never shows code, status, message or anything else of the error; the id is selectable text
// if copying fails.
/** @purpose Shows the support code of a server error, to copy and report. Also: request id, trace, reference number, help desk. */
export function ErrorReference({ error }: ErrorReferenceProps) {
  const uiTexts = useUiTexts();
  const id = supportReference(error);
  if (id === null) return null;
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <p className="text-sm text-muted-foreground">
        {uiTexts.errorReference} <span className="font-mono break-all">{id}</span>
      </p>
      <CopyButton value={id} label={uiTexts.copyErrorReference} copiedLabel={uiTexts.errorReferenceCopied} />
    </div>
  );
}
