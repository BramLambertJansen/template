import { Button } from './button.tsx';

// Spec privacy, deel B (AC-10): laadt de data bij een klik en downloadt die als JSON-bestand, met bezig- en klaarstatus.
// STUB: toont alleen de knop; de downloadhulp uit export-csv-button.tsx verhuist bij de bouw naar download.ts (OV-3).
export interface DownloadJsonButtonProps {
  readonly load: () => Promise<unknown>;
  readonly filename: string;
  readonly label: string;
  readonly busyLabel: string;
  readonly doneLabel: string;
}

export function DownloadJsonButton({ label }: DownloadJsonButtonProps) {
  return (
    <Button type="button" variant="outline">
      {label}
    </Button>
  );
}
