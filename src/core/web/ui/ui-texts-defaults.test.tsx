import { cleanup, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { DataTable } from './data-table.tsx';
import { Dialog } from './dialog.tsx';
import { Gallery } from './gallery.tsx';
import { ListToolbar } from './list-toolbar.tsx';

// Spec web-kit-correctheid: the kit's default texts come from uiTexts (R-WEB-05), not from the component itself. The
// test compares with uiTexts, not with literal text: an app may replace the words.
const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
});
afterAll(() => {
  if (original === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  else Object.defineProperty(HTMLDialogElement.prototype, 'showModal', original);
});
afterEach(cleanup);

test('web-kit-correctheid/AC-9: an empty DataTable and Gallery without emptyContent show uiTexts.noResults', () => {
  render(
    <>
      <DataTable
        label="Personen"
        rows={[]}
        getRowId={() => ''}
        columns={[{ id: 'naam', header: 'Name', cell: () => '' }]}
      />
      <Gallery label="Photos" items={[]} unavailableText="Not available." />
    </>,
  );

  expect(screen.getAllByText(uiTexts.noResults)).toHaveLength(2);
});

test('web-kit-correctheid/AC-9: Dialog without closeLabel and ListToolbar use uiTexts.close and uiTexts.clearFilters', () => {
  render(
    <>
      <Dialog open onOpenChange={() => undefined} title="Title">
        content
      </Dialog>
      <ListToolbar
        searchLabel="Search"
        searchHint="Search by name."
        query="anna"
        onQueryChange={vi.fn()}
        filters={[]}
        sortLabel="Sort"
        sort="naam"
        sortOptions={[{ value: 'naam', label: 'Name' }]}
        onSortChange={vi.fn()}
        onClear={vi.fn()}
      />
    </>,
  );

  expect(screen.getByRole('button', { name: uiTexts.close })).toBeTruthy();
  expect(screen.getByRole('button', { name: uiTexts.clearFilters })).toBeTruthy();
});
