import { useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { assert } from '#core/shared/assert.ts';
import { Button } from './button.tsx';
import { Checkbox } from './checkbox.tsx';
import { Field } from './field.tsx';
import { Select } from './select.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from './table.tsx';
import { useUiTexts } from './ui-language.tsx';

export interface DataTableColumn<Row> {
  readonly id: string;
  readonly header: string;
  readonly cell: (row: Row) => ReactNode;
  readonly sortable?: boolean;
}
export interface DataTableSort {
  readonly columnId: string;
  readonly direction: 'asc' | 'desc';
}
export interface DataTableSelection<Row> {
  readonly selectedIds: readonly string[];
  readonly onSelectionChange: (ids: readonly string[]) => void;
  readonly selectionLabel: (row: Row) => string;
  readonly selectAllLabel: string;
}
export interface DataTableLoadMore {
  readonly hasMore: boolean;
  readonly loading: boolean;
  readonly onLoadMore: () => void;
  readonly label: string;
  readonly loadingLabel: string;
}
type Sorting =
  | { readonly sort: DataTableSort | null; readonly onSortChange: (sort: DataTableSort) => void }
  | { readonly sort?: never; readonly onSortChange?: never };
type Actions<Row> =
  | { readonly rowActions: (row: Row) => ReactNode; readonly actionsLabel: string }
  | { readonly rowActions?: never; readonly actionsLabel?: never };
export type DataTableProps<Row> = Sorting &
  Actions<Row> & {
    readonly rows: readonly Row[];
    readonly getRowId: (row: Row) => string;
    readonly columns: readonly DataTableColumn<Row>[];
    readonly label: string;
    readonly caption?: string;
    readonly emptyContent?: ReactNode;
    readonly busy?: boolean;
    readonly selection?: DataTableSelection<Row>;
    readonly loadMore?: DataTableLoadMore;
    // false keeps the table that scrolls sideways on a phone, for columns that people compare.
    readonly cards?: boolean;
  };

// Only the visible page changes; the selection from other pages stays with the parent.
function selectVisible<Row>(props: DataTableProps<Row>, checked: boolean) {
  const selection = props.selection;
  if (selection === undefined || props.busy === true) return;
  const visible = new Set(props.rows.map(props.getRowId));
  const retained = selection.selectedIds.filter((id) => !visible.has(id));
  selection.onSelectionChange(checked ? [...retained, ...visible] : retained);
}

// Whether a card shows its tick box. Ticked ids switch the boxes on and keep them on, until "Cancel"; that hides them
// once the parent has emptied the ids, which may be later. Who ticks or unticks after a "Cancel" that the parent refused
// goes on: then they stay, as the box with the focus would go.
function useTickBoxes(ids: readonly string[]) {
  const [mode, setMode] = useState<'off' | 'on' | 'leaving'>('off');
  const ticked = ids.length > 0;
  if (ticked && mode === 'off') setMode('on');
  if (!ticked && mode === 'leaving') setMode('off');
  return {
    shown: ticked || mode === 'on',
    show: () => {
      setMode('on');
    },
    leave: () => {
      setMode('leaving');
    },
  };
}

// What a card list has instead of the headings: sorting and ticking, in one row above the region, only on a phone.
// A render function, not a component: the catalogue lists every component, and this is no part of its own.
function cardControls<Row>(props: {
  readonly table: DataTableProps<Row>;
  readonly boxes: ReturnType<typeof useTickBoxes>;
  readonly region: RefObject<HTMLDivElement | null>;
  readonly id: string;
  readonly texts: ReturnType<typeof useUiTexts>;
}) {
  const { table, boxes, region, id, texts: uiTexts } = props;
  const { selection, onSortChange } = table;
  const empty = table.rows.length === 0;
  const choices =
    empty || onSortChange === undefined
      ? []
      : table.columns
          .filter((column) => column.sortable === true)
          .flatMap((column) => [
            { columnId: column.id, direction: 'asc' as const, label: uiTexts.sortAscending(column.header) },
            { columnId: column.id, direction: 'desc' as const, label: uiTexts.sortDescending(column.header) },
          ]);
  const chosen = choices.findIndex(
    (choice) => choice.columnId === table.sort?.columnId && choice.direction === table.sort.direction,
  );
  const ticking = selection !== undefined && (!empty || selection.selectedIds.length > 0);
  if (choices.length === 0 && !ticking) return null;
  return (
    <div className="hidden flex-wrap items-end gap-2 phone-cards:flex">
      {choices.length === 0 ? null : (
        <div className="min-w-0 grow basis-40">
          <Field id={id} label={uiTexts.sort}>
            <Select
              id={id}
              value={chosen === -1 ? '' : String(chosen)}
              // Not disabled: sorting makes the table busy itself, and a disabled field loses the focus.
              aria-disabled={table.busy === true ? true : undefined}
              options={[
                ...(chosen === -1 ? [{ value: '', label: uiTexts.notSorted, disabled: true }] : []),
                ...choices.map((choice, index) => ({ value: String(index), label: choice.label })),
              ]}
              onChange={(event) => {
                const choice = choices[Number(event.target.value)];
                if (table.busy === true || choice === undefined) return;
                onSortChange?.({ columnId: choice.columnId, direction: choice.direction });
              }}
            />
          </Field>
        </div>
      )}
      {ticking ? (
        <Button
          variant="outline"
          busy={table.busy === true}
          onClick={() => {
            if (!boxes.shown) {
              boxes.show();
              return;
            }
            boxes.leave();
            // Without rows the button goes with the ticks.
            if (empty) region.current?.focus();
            selection.onSelectionChange([]);
          }}
        >
          {boxes.shown ? uiTexts.cancel : uiTexts.select}
        </Button>
      ) : null}
    </div>
  );
}

function DataTableHeading<Row>({
  table,
  onTick,
}: {
  readonly table: DataTableProps<Row>;
  readonly onTick: () => void;
}) {
  const selection = table.selection;
  const selected = table.rows.filter((row) => selection?.selectedIds.includes(table.getRowId(row))).length;
  return (
    <TableHeader>
      <TableRow>
        {selection === undefined ? null : (
          <TableHead data-tick="">
            <Checkbox
              label={selection.selectAllLabel}
              checked={table.rows.length > 0 && selected === table.rows.length}
              disabled={table.busy === true || table.rows.length === 0}
              ref={(input) => {
                if (input !== null) input.indeterminate = selected > 0 && selected < table.rows.length;
              }}
              onChange={(event) => {
                onTick();
                selectVisible(table, event.target.checked);
              }}
            />
          </TableHead>
        )}
        {table.columns.map((column) => {
          const active = column.sortable === true && table.sort?.columnId === column.id;
          return (
            <TableHead
              key={column.id}
              aria-sort={active ? (table.sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
            >
              {column.sortable === true && table.onSortChange !== undefined ? (
                <Button
                  variant="ghost"
                  disabled={table.busy}
                  onClick={() => {
                    table.onSortChange({
                      columnId: column.id,
                      direction: active && table.sort.direction === 'asc' ? 'desc' : 'asc',
                    });
                  }}
                >
                  {column.header}
                  {active ? (table.sort.direction === 'asc' ? ' ↑' : ' ↓') : ''}
                </Button>
              ) : (
                column.header
              )}
            </TableHead>
          );
        })}
        {table.rowActions === undefined ? null : <TableHead>{table.actionsLabel}</TableHead>}
      </TableRow>
    </TableHeader>
  );
}

function loadMoreButton(more: DataTableLoadMore, busy: boolean) {
  return (
    <Button
      variant="outline"
      // busy, not disabled: a disabled button loses the focus.
      busy={busy || more.loading}
      onClick={() => {
        if (!busy && !more.loading) more.onLoadMore();
      }}
    >
      {more.loading ? more.loadingLabel : more.label}
    </Button>
  );
}

/** @purpose Lists records in columns with sorting, row selection, row actions and loading more. Also: grid, overview, pagination. */
export function DataTable<Row>(props: DataTableProps<Row>) {
  const uiTexts = useUiTexts();
  const ids = props.rows.map(props.getRowId);
  assert(ids.every((id) => id !== '') && new Set(ids).size === ids.length, 'DataTable rows need unique non-empty ids');
  const columnIds = props.columns.map((column) => column.id);
  assert(
    columnIds.length > 0 && columnIds.every((id) => id !== '') && new Set(columnIds).size === columnIds.length,
    'DataTable columns need unique non-empty ids',
  );
  const colspan = props.columns.length + Number(props.selection !== undefined) + Number(props.rowActions !== undefined);
  const cards = props.cards !== false;
  const boxes = useTickBoxes(props.selection?.selectedIds ?? []);
  const region = useRef<HTMLDivElement>(null);
  const sortId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {cards ? cardControls({ table: props, boxes, region, id: sortId, texts: uiTexts }) : null}
      <Table
        cards={cards}
        regionRef={region}
        label={props.label}
        aria-busy={props.busy}
        data-ticks={boxes.shown && props.rows.length > 0 ? true : undefined}
      >
        {props.caption === undefined ? null : <caption className="p-3 text-start">{props.caption}</caption>}
        <DataTableHeading table={props} onTick={boxes.show} />
        <TableBody>
          {props.rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={colspan}>{props.emptyContent ?? uiTexts.noResults}</TableCell>
            </TableRow>
          ) : (
            props.rows.map((row) => {
              const id = props.getRowId(row);
              const selection = props.selection;
              return (
                <TableRow key={id}>
                  {selection === undefined ? null : (
                    <TableCell data-tick="">
                      <Checkbox
                        // On a card the title says it; screen readers still hear it.
                        label={<span className="phone-cards:sr-only">{selection.selectionLabel(row)}</span>}
                        checked={selection.selectedIds.includes(id)}
                        disabled={props.busy}
                        onChange={(event) => {
                          if (props.busy === true) return;
                          boxes.show();
                          selection.onSelectionChange(
                            event.target.checked
                              ? [...new Set([...selection.selectedIds, id])]
                              : selection.selectedIds.filter((selected) => selected !== id),
                          );
                        }}
                      />
                    </TableCell>
                  )}
                  {props.columns.map((column, index) => (
                    <TableCell key={column.id} label={index === 0 ? undefined : column.header}>
                      {column.cell(row)}
                    </TableCell>
                  ))}
                  {props.rowActions === undefined ? null : <TableCell>{props.rowActions(row)}</TableCell>}
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
      {props.loadMore?.hasMore === true ? loadMoreButton(props.loadMore, props.busy === true) : null}
    </div>
  );
}
