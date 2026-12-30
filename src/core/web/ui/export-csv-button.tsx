import { useState } from 'react';
import { assert } from '#core/shared/assert.ts';
import { Button } from './button.tsx';
import { assertCsvColumns, toCsv, type CsvColumn } from './csv.ts';
import { downloadBlob } from './download.ts';
import { useUiTexts } from './ui-language.tsx';

export interface ExportCsvButtonProps<Row> {
  readonly rows: readonly Row[];
  readonly columns: readonly CsvColumn<Row>[];
  readonly filename: string;
  readonly label?: string;
  readonly doneLabel?: string;
  readonly errorLabel?: string;
  readonly disabled?: boolean;
}

function csvFilename(filename: string): string {
  const name = filename.trim();
  assert(name !== '', 'ExportCsvButton needs a non-empty filename');
  return name.toLowerCase().endsWith('.csv') ? name : `${name}.csv`;
}

/** @purpose Saves the rows of a list as a CSV file for Excel. Also: download, export, spreadsheet. */
export function ExportCsvButton<Row>({
  rows,
  columns,
  filename,
  label,
  doneLabel,
  errorLabel,
  disabled = false,
}: ExportCsvButtonProps<Row>) {
  const uiTexts = useUiTexts();
  const name = csvFilename(filename);
  assertCsvColumns(columns);
  const [result, setResult] = useState<'done' | 'failed' | null>(null);
  const exportRows = () => {
    if (disabled) return;
    try {
      downloadBlob(toCsv(rows, columns), name, 'text/csv;charset=utf-8');
      setResult('done');
    } catch {
      setResult('failed');
    }
  };
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <Button type="button" variant="outline" disabled={disabled} onClick={exportRows}>
        {label ?? uiTexts.exportCsv}
      </Button>
      <p role="status">{result === 'done' ? (doneLabel ?? uiTexts.exportCsvDone) : ''}</p>
      <p role="alert">{result === 'failed' ? (errorLabel ?? uiTexts.exportCsvFailed) : ''}</p>
    </div>
  );
}
