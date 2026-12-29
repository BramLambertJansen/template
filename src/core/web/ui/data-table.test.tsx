import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { DataTable, type DataTableColumn } from './data-table.tsx';

const rows = [
  { id: '__proto__', name: 'Anna' },
  { id: 'constructor', name: 'Bert' },
];
const columns: readonly DataTableColumn<(typeof rows)[number]>[] = [
  { id: 'name', header: 'Name', cell: (row) => row.name, sortable: true },
];
const base = { rows, columns, getRowId: (row: (typeof rows)[number]) => row.id, label: 'Personen' };
afterEach(cleanup);

// ui-data-display/AC-2, ui-data-display/AC-8
test('sorting reports the direction without local reordering and marks only the active header', () => {
  const onSortChange = vi.fn();
  const { rerender } = render(<DataTable {...base} sort={null} onSortChange={onSortChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Name' }));
  expect(onSortChange).toHaveBeenLastCalledWith({ columnId: 'name', direction: 'asc' });
  rerender(<DataTable {...base} sort={{ columnId: 'name', direction: 'asc' }} onSortChange={onSortChange} />);
  expect(screen.getByRole('columnheader').getAttribute('aria-sort')).toBe('ascending');
  fireEvent.click(screen.getByRole('button', { name: /Name/ }));
  expect(onSortChange).toHaveBeenLastCalledWith({ columnId: 'name', direction: 'desc' });
  expect(screen.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Anna', 'Bert']);
  rerender(<DataTable {...base} sort={{ columnId: 'missing', direction: 'asc' }} onSortChange={onSortChange} />);
  expect(screen.getByRole('columnheader').hasAttribute('aria-sort')).toBe(false);
});

// ui-data-display/AC-3
test('select-all is partial and keeps the selection outside the visible page', () => {
  const onSelectionChange = vi.fn();
  const selection = {
    selectedIds: ['elsewhere', '__proto__'],
    onSelectionChange,
    selectionLabel: (row: (typeof rows)[number]) => `Select ${row.name}`,
    selectAllLabel: 'All',
  };
  const { rerender } = render(<DataTable {...base} selection={selection} />);
  const all = screen.getByRole('checkbox', { name: 'All' });
  expect(all instanceof HTMLInputElement && all.indeterminate).toBe(true);
  fireEvent.click(all);
  expect(onSelectionChange).toHaveBeenLastCalledWith(['elsewhere', '__proto__', 'constructor']);
  rerender(
    <DataTable {...base} selection={{ ...selection, selectedIds: ['elsewhere', '__proto__', 'constructor'] }} />,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'All' }));
  expect(onSelectionChange).toHaveBeenLastCalledWith(['elsewhere']);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Anna' }));
  expect(onSelectionChange).toHaveBeenLastCalledWith(['elsewhere', 'constructor']);
});

// ui-data-display/AC-3
test('busy and loading block actions; an empty table has the correct colspan and a disabled selection', () => {
  const onSortChange = vi.fn();
  const onLoadMore = vi.fn();
  const selection = {
    selectedIds: [],
    onSelectionChange: vi.fn(),
    selectionLabel: () => 'Row',
    selectAllLabel: 'All',
  };
  const loadMore = { hasMore: true, loading: false, onLoadMore, label: 'More', loadingLabel: 'Loading' };
  const { rerender } = render(
    <DataTable {...base} busy selection={selection} sort={null} onSortChange={onSortChange} loadMore={loadMore} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Name' }));
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  expect(onSortChange).not.toHaveBeenCalled();
  expect(onLoadMore).not.toHaveBeenCalled();
  rerender(<DataTable {...base} loadMore={loadMore} />);
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  expect(onLoadMore).toHaveBeenCalledTimes(1);
  rerender(
    <DataTable
      {...base}
      rows={[]}
      selection={selection}
      rowActions={() => null}
      actionsLabel="Actions"
      emptyContent="Empty"
      loadMore={{ ...loadMore, loading: true }}
    />,
  );
  expect(screen.getByRole('cell').getAttribute('colspan')).toBe('3');
  expect(screen.getByRole('checkbox', { name: 'All' }).hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Loading' }));
  expect(onLoadMore).toHaveBeenCalledTimes(1);
});

// ui-data-display/AC-2, ui-data-display/AC-8
test('empty and duplicate row and column ids are refused', () => {
  expect(() => render(<DataTable {...base} rows={[...rows.slice(0, 1), ...rows.slice(0, 1)]} />)).toThrow();
  expect(() => render(<DataTable {...base} rows={[{ id: '', name: 'Empty' }]} />)).toThrow();
  expect(() => render(<DataTable {...base} columns={[...columns, ...columns]} />)).toThrow();
  expect(() => render(<DataTable {...base} columns={[{ id: '', header: 'Name', cell: () => null }]} />)).toThrow();
});
