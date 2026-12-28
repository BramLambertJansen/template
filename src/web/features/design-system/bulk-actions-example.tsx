import { useRef, useState } from 'react';
import { BulkActions, Button, DataTable, Notice, Section } from '#web/ui/kit.ts';

const rows = [
  { id: 'anna', name: 'Anna de Vries' },
  { id: 'bert', name: 'Bert Jansen' },
];
const columns = [{ id: 'name', header: 'Name', cell: (row: { name: string }) => row.name }];

export function BulkActionsExample() {
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [failed, setFailed] = useState(false);
  const pending = useRef<readonly string[] | null>(null);
  const failedOnce = useRef(false);
  const finish = () => {
    const ids = pending.current;
    if (ids === null) return;
    pending.current = null;
    const failures = ids.includes('bert') && !failedOnce.current ? ['bert'] : [];
    if (failures.length > 0) failedOnce.current = true;
    setResult(`${String(ids.length - failures.length)} processed; ${String(failures.length)} failed.`);
    setSelected(failures);
    setFailed(failures.length > 0);
    setBusy(false);
  };
  return (
    <Section
      id="example-bulk-actions"
      title="Selection and bulk actions"
      description="Choose several rows and process them in one go."
      framed
    >
      <p>
        Select rows and choose Process. Finish ends the local example action. Bert fails the first time and stays
        selected.
      </p>
      <DataTable
        label="Selecteer voorbeeldaccounts"
        rows={rows}
        columns={columns}
        getRowId={(row) => row.id}
        busy={busy}
        selection={{
          selectedIds: selected,
          onSelectionChange: setSelected,
          selectionLabel: (row) => `Select ${row.name}`,
          selectAllLabel: 'Select all visible example accounts',
        }}
      />
      <BulkActions
        label="Actions for selected accounts"
        selectedCount={selected.length}
        summary={`${String(selected.length)} selected`}
        clearLabel="Clear selection"
        busy={busy}
        onClear={() => {
          setSelected([]);
        }}
      >
        <Button
          onClick={() => {
            if (pending.current !== null || selected.length === 0) return;
            pending.current = [...selected];
            setResult('');
            setBusy(true);
          }}
        >
          Process
        </Button>
      </BulkActions>
      <Button variant="outline" disabled={!busy} onClick={finish}>
        Finish
      </Button>
      {result === '' ? null : <Notice tone={failed ? 'error' : 'info'}>{result}</Notice>}
    </Section>
  );
}
