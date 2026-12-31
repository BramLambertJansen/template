import { useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { defineTableSearch, tableTotal } from '#core/shared/table-search.ts';
import {
  BulkActions,
  Card,
  CardContent,
  Checkbox,
  DataTable,
  ExportCsvButton,
  PagedView,
  Section,
  Text,
  type CsvColumn,
  type DataTableColumn,
  type DataTableSelection,
} from '#web/ui/kit.ts';

// Spec page-buttons: the shape of a table or data gallery with page numbers. The rows are local, so there is no query;
// a real screen gets `data` from useTablePage and gives `busy={query.isPlaceholderData}`.
const PAGE_SIZE = 4;
const search = defineTableSearch({ sorts: ['name'], filters: {}, pageSize: PAGE_SIZE });

const names = [
  'Ada Brooks',
  'Ben Carter',
  'Cleo Diaz',
  'Dana Ellis',
  'Eli Fisher',
  'Fay Grant',
  'Gus Harper',
  'Hana Ito',
  'Ivo Jansen',
  'June Keller',
  'Kai Lopez',
  'Lena Moreau',
  'Milo Novak',
  'Nora Olsen',
  'Omar Petit',
  'Pia Quinn',
  'Ravi Rossi',
  'Sara Silva',
  'Timo Tanaka',
  'Uma Usman',
  'Vera Vos',
  'Wim Weber',
  'Xara Xu',
  'Yuri Young',
  'Zoe Zimmer',
  'Arno Bakker',
  'Bo Claes',
  'Cato de Wit',
  'Dries Evers',
  'Elin Frank',
];
const rows = names.map((name, index) => ({ id: String(index + 1), name, team: index % 2 === 0 ? 'North' : 'South' }));
type Row = (typeof rows)[number];

const columns: readonly DataTableColumn<Row>[] = [
  { id: 'name', header: 'Name', cell: (row) => row.name },
  { id: 'team', header: 'Team', cell: (row) => row.team },
];
const csvColumns: readonly CsvColumn<Row>[] = [
  { header: 'Name', value: (row) => row.name },
  { header: 'Team', value: (row) => row.team },
];

// The answer as the API gives it: a page past the end is the last one.
function answerFor(asked: number) {
  const page = Math.min(asked, Math.ceil(rows.length / PAGE_SIZE));
  return {
    items: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    page,
    pageSize: PAGE_SIZE,
    total: tableTotal.parse({ count: rows.length, more: false }),
  };
}

function Blocks({ items, selection }: { readonly items: readonly Row[]; readonly selection: DataTableSelection<Row> }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {items.map((row) => (
        <Card key={row.id}>
          <CardContent className="flex flex-col gap-1">
            <Text>{row.name}</Text>
            <Text size="sm" tone="muted">
              {row.team}
            </Text>
            <Checkbox
              label={selection.selectionLabel(row)}
              checked={selection.selectedIds.includes(row.id)}
              onChange={(event) => {
                const others = selection.selectedIds.filter((id) => id !== row.id);
                selection.onSelectionChange(event.target.checked ? [...others, row.id] : others);
              }}
            />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function PagedViewExample() {
  // The ticked rows of all pages live above PagedView.
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [blocks, setBlocks] = useState(false);
  const route = search.web.parse(useSearch({ strict: false }));
  const data = answerFor(route.page ?? 1);
  const selection: DataTableSelection<Row> = {
    selectedIds: selected,
    onSelectionChange: setSelected,
    selectionLabel: (row) => `Select ${row.name}`,
    selectAllLabel: 'Select all rows of this page',
  };
  return (
    <Section
      id="example-paged-view"
      title="PagedView"
      description="Page numbers under a table or under blocks, with the page in the address."
      framed
    >
      <Checkbox
        label="Show as blocks"
        checked={blocks}
        onChange={(event) => {
          setBlocks(event.target.checked);
        }}
      />
      <BulkActions
        label="Actions for selected example rows"
        selectedCount={selected.length}
        summary={`${String(selected.length)} selected`}
        clearLabel="Clear selection"
        onClear={() => {
          setSelected([]);
        }}
      >
        {null}
      </BulkActions>
      <ExportCsvButton rows={data.items} columns={csvColumns} filename="example-page" label="Export this page" />
      <PagedView label="Example people" result={data} busy={false}>
        {blocks ? (
          <Blocks items={data.items} selection={selection} />
        ) : (
          <DataTable
            label="Example people"
            rows={data.items}
            columns={columns}
            getRowId={(row) => row.id}
            selection={selection}
          />
        )}
      </PagedView>
    </Section>
  );
}
