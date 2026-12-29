import { uiTexts } from '#core/web/copy/ui.ts';
import { copy } from '#web/copy/ui.ts';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import {
  DataTable,
  Gallery,
  ListToolbar,
  Tabs,
  type DataTableColumn,
  type GalleryItem,
  type ListToolbarFilter,
  type TabItem,
} from './index.ts';

afterEach(cleanup);

type Row = { readonly id: string; readonly name: string };
const columns: readonly DataTableColumn<Row>[] = [{ id: 'name', header: 'Name', cell: (row) => row.name }];
const tabs: readonly TabItem[] = [{ id: 'a', label: 'Overview', content: 'Content' }];
const images: readonly GalleryItem[] = [{ id: 'a', src: '/land.svg', alt: 'Mountains' }];

// ui-data-display/AC-1
test('components and types come from the app barrel and work without optional props', () => {
  render(
    <DataTable rows={[{ id: 'a', name: 'Anna' }]} getRowId={(row) => row.id} columns={columns} label="Personen" />,
  );
  expect(screen.getByRole('table')).toBeTruthy();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  render(<Tabs label="Voorbeeld" items={tabs} />);
  expect(screen.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')).toBe('true');
  render(<Gallery label="Photos" items={images} unavailableText="Not available" />);
  expect(screen.getByRole('list', { name: 'Photos' })).toBeTruthy();
});

// ui-data-display/AC-1
test('ListToolbar without new options keeps the existing Select filters and shows no chips', () => {
  const filter: ListToolbarFilter = {
    id: 'rol',
    label: 'Role',
    value: '',
    onChange: vi.fn(),
    options: [
      { value: '', label: copy.accounts.allRoles },
      { value: 'admin', label: 'Administrator' },
    ],
  };
  render(
    <ListToolbar
      searchLabel="Search"
      query="anna"
      onQueryChange={vi.fn()}
      sortLabel="Sort"
      sort="naam"
      sortOptions={[{ value: 'naam', label: 'Name' }]}
      onSortChange={vi.fn()}
      onClear={vi.fn()}
      filters={[filter]}
    />,
  );
  expect(screen.getByRole('combobox', { name: 'Role' }).tagName).toBe('SELECT');
  expect(screen.queryByRole('list', { name: uiTexts.activeFilters })).toBeNull();
});
