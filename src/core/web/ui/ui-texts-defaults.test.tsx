import { cleanup, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { DataTable } from './data-table.tsx';
import { Dialog } from './dialog.tsx';
import { Gallery } from './gallery.tsx';
import { ListToolbar } from './list-toolbar.tsx';

// Spec web-kit-correctheid: de standaardteksten van de kit komen uit uiTexts (R-WEB-05), niet uit de component zelf. De test
// vergelijkt met uiTexts, niet met letterlijke tekst: een app mag de woorden vervangen.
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

test('web-kit-correctheid/AC-9: lege DataTable en Gallery zonder emptyContent tonen uiTexts.noResults', () => {
  render(
    <>
      <DataTable
        label="Personen"
        rows={[]}
        getRowId={() => ''}
        columns={[{ id: 'naam', header: 'Naam', cell: () => '' }]}
      />
      <Gallery label="Foto's" items={[]} unavailableText="Niet beschikbaar." />
    </>,
  );

  expect(screen.getAllByText(uiTexts.noResults)).toHaveLength(2);
});

test('web-kit-correctheid/AC-9: Dialog zonder closeLabel en ListToolbar gebruiken uiTexts.close en uiTexts.clearFilters', () => {
  render(
    <>
      <Dialog open onOpenChange={() => undefined} title="Titel">
        inhoud
      </Dialog>
      <ListToolbar
        searchLabel="Zoeken"
        searchHint="Zoek op naam."
        query="anna"
        onQueryChange={vi.fn()}
        filters={[]}
        sortLabel="Sorteren"
        sort="naam"
        sortOptions={[{ value: 'naam', label: 'Naam' }]}
        onSortChange={vi.fn()}
        onClear={vi.fn()}
      />
    </>,
  );

  expect(screen.getByRole('button', { name: uiTexts.close })).toBeTruthy();
  expect(screen.getByRole('button', { name: uiTexts.clearFilters })).toBeTruthy();
});
