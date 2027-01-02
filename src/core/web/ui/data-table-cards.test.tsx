import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { uiTexts } from '#core/web/copy/ui.ts';
import { DataTable, type DataTableColumn, type DataTableSort } from './data-table.tsx';

// Spec ui-data-display, "Cards on the phone": the controls above the region. jsdom has no media queries, so they are
// here at every width; where they show is for the browser.
const rows = [{ id: 'anna', name: 'Anna', role: 'User', team: 'North' }];
type Row = (typeof rows)[number];
const columns: readonly DataTableColumn<Row>[] = [
  { id: 'name', header: 'Name', cell: (row) => row.name, sortable: true },
  { id: 'team', header: 'Team', cell: (row) => row.team },
  { id: 'role', header: 'Role', cell: (row) => row.role, sortable: true },
];
const base = { rows, columns, getRowId: (row: Row) => row.id, label: 'People' };
const selectionOf = (selectedIds: readonly string[], onSelectionChange = vi.fn()) => ({
  selectedIds,
  onSelectionChange,
  selectionLabel: (row: Row) => `Select ${row.name}`,
  selectAllLabel: 'All',
});

afterEach(cleanup);

const sortSelect = () => {
  const found = screen.getByRole('combobox', { name: 'Sort' });
  if (!(found instanceof HTMLSelectElement)) throw new Error('not a select');
  return found;
};
const options = () => [...sortSelect().options].map((option) => option.text);
const shownOption = () => sortSelect().selectedOptions[0]?.text;

function choose(text: string): void {
  const option = [...sortSelect().options].find((candidate) => candidate.text === text);
  if (option === undefined) throw new Error(`no option ${text}`);
  fireEvent.change(sortSelect(), { target: { value: option.value } });
}

test('ui-data-display/AC-25: one option per sortable column and direction, and the chosen one is passed on', () => {
  const onSortChange = vi.fn();
  render(<DataTable {...base} sort={{ columnId: 'name', direction: 'asc' }} onSortChange={onSortChange} />);
  expect(options()).toStrictEqual(['Name, ascending', 'Name, descending', 'Role, ascending', 'Role, descending']);
  choose('Role, descending');
  expect(onSortChange.mock.calls).toStrictEqual([[{ columnId: 'role', direction: 'desc' }]]);
});

test('ui-data-display/AC-25: no select without a sortable column, without onSortChange or with cards={false}', () => {
  const sorting = { sort: null, onSortChange: vi.fn() };
  const fixed = columns.map((column) => ({ ...column, sortable: false }));
  const { rerender } = render(<DataTable {...base} columns={fixed} {...sorting} />);
  expect(screen.queryByRole('combobox')).toBeNull();
  rerender(<DataTable {...base} />);
  expect(screen.queryByRole('combobox')).toBeNull();
  rerender(<DataTable {...base} {...sorting} cards={false} />);
  expect(screen.queryByRole('combobox')).toBeNull();
  rerender(<DataTable {...base} {...sorting} />);
  expect(screen.queryByRole('combobox')).not.toBeNull();
});

test.each<DataTableSort | null>([null, { columnId: 'team', direction: 'asc' }, { columnId: 'x', direction: 'desc' }])(
  'ui-data-display/AC-26: with sort %j the select shows "Not sorted", which cannot be chosen',
  (sort) => {
    render(<DataTable {...base} sort={sort} onSortChange={vi.fn()} />);
    expect(shownOption()).toBe(uiTexts.notSorted);
    expect(sortSelect().selectedOptions[0]?.disabled).toBe(true);
    expect(options()).toHaveLength(5);
  },
);

test('ui-data-display/AC-26: with a known column there is no "Not sorted"', () => {
  render(<DataTable {...base} sort={{ columnId: 'role', direction: 'desc' }} onSortChange={vi.fn()} />);
  expect(shownOption()).toBe('Role, descending');
  expect(options()).not.toContain(uiTexts.notSorted);
});

test('ui-data-display/AC-27: while busy the select is not disabled, and a choice calls nothing', () => {
  const onSortChange = vi.fn();
  render(<DataTable {...base} busy sort={{ columnId: 'name', direction: 'asc' }} onSortChange={onSortChange} />);
  expect(sortSelect().disabled).toBe(false);
  expect(sortSelect().getAttribute('aria-disabled')).toBe('true');
  choose('Role, ascending');
  expect(onSortChange).not.toHaveBeenCalled();
  expect(shownOption()).toBe('Name, ascending');
});

test.each([
  { text: 'Select', ids: [] },
  { text: 'Cancel', ids: ['anna'] },
])('ui-data-display/AC-32: a busy "$text" keeps the focus and its text and calls nothing', ({ text, ids }) => {
  const onSelectionChange = vi.fn();
  render(<DataTable {...base} busy selection={selectionOf(ids, onSelectionChange)} />);
  const button = screen.getByRole('button', { name: text });
  button.focus();
  fireEvent.click(button);
  expect(document.activeElement).toBe(button);
  expect(button.textContent).toBe(text);
  expect(onSelectionChange).not.toHaveBeenCalled();
});

test('ui-data-display/AC-42: the button reads "Cancel" until a parent empties the ids, also when that is later', () => {
  const onSelectionChange = vi.fn();
  const { rerender } = render(<DataTable {...base} selection={selectionOf(['anna'], onSelectionChange)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onSelectionChange.mock.calls).toStrictEqual([[[]]]);
  rerender(<DataTable {...base} selection={selectionOf(['anna'], onSelectionChange)} />);
  expect(screen.queryByRole('button', { name: 'Select' })).toBeNull();
  rerender(<DataTable {...base} selection={selectionOf([], onSelectionChange)} />);
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Select' })).not.toBeNull();
});

test('ui-data-display/AC-28: "Select" shows the boxes and "Cancel" clears the ticks and hides them', () => {
  const onSelectionChange = vi.fn();
  render(<DataTable {...base} selection={selectionOf([], onSelectionChange)} />);
  const table = screen.getByRole('table');
  expect(table.hasAttribute('data-ticks')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Select' }));
  expect(table.hasAttribute('data-ticks')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onSelectionChange.mock.calls).toStrictEqual([[[]]]);
  expect(table.hasAttribute('data-ticks')).toBe(false);
});

test('ui-data-display/AC-31: once ticked the boxes stay when the last tick goes, also after more ticks elsewhere', () => {
  const { rerender } = render(<DataTable {...base} selection={selectionOf(['on-another-page'])} />);
  expect(screen.getByRole('table').hasAttribute('data-ticks')).toBe(true);
  rerender(<DataTable {...base} selection={selectionOf([])} />);
  expect(screen.getByRole('table').hasAttribute('data-ticks')).toBe(true);
  expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeNull();
});

test('ui-data-display/AC-31: ids that come after "Cancel" make the boxes stay again', () => {
  const { rerender } = render(<DataTable {...base} selection={selectionOf(['anna'])} />);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  rerender(<DataTable {...base} selection={selectionOf([])} />);
  rerender(<DataTable {...base} selection={selectionOf(['anna'])} />);
  rerender(<DataTable {...base} selection={selectionOf([])} />);
  expect(screen.getByRole('table').hasAttribute('data-ticks')).toBe(true);
});

test.each(['Select Anna', 'All'])(
  'ui-data-display/AC-31: after a "Cancel" that the parent refused, unticking "%s" leaves the boxes',
  (name) => {
    const { rerender } = render(<DataTable {...base} selection={selectionOf(['anna'])} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('checkbox', { name }));
    rerender(<DataTable {...base} selection={selectionOf([])} />);
    expect(screen.getByRole('table').hasAttribute('data-ticks')).toBe(true);
  },
);

test('ui-data-display/AC-41: without rows only "Cancel" is there, and pressing it puts the focus on the region', () => {
  const sorting = { sort: null, onSortChange: vi.fn() };
  const { rerender } = render(<DataTable {...base} rows={[]} {...sorting} selection={selectionOf([])} />);
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByRole('button', { name: /^(Select|Cancel)$/ })).toBeNull();
  rerender(<DataTable {...base} rows={[]} {...sorting} selection={selectionOf(['gone'])} />);
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.getByRole('table').hasAttribute('data-ticks')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(document.activeElement).toBe(screen.getByRole('region', { name: 'People' }));
});

test('ui-data-display/AC-11: every cell but the first of a record carries its column name', () => {
  render(<DataTable {...base} selection={selectionOf([])} actionsLabel="Actions" rowActions={() => 'x'} />);
  const cells = [...screen.getByRole('table').querySelectorAll('tbody td')];
  expect(cells.map((cell) => cell.getAttribute('data-label'))).toStrictEqual([null, null, 'Team', 'Role', null]);
  expect(cells.map((cell) => cell.hasAttribute('data-tick'))).toStrictEqual([true, false, false, false, false]);
});
