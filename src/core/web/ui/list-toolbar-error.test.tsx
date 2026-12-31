import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ListToolbar } from './list-toolbar.tsx';

afterEach(cleanup);

function show(extra: { searchHint?: string; searchError?: string }) {
  render(
    <ListToolbar
      searchLabel="Search"
      query=""
      onQueryChange={vi.fn()}
      sortLabel="Sort"
      sort="newest"
      sortOptions={[{ value: 'newest', label: 'Recent' }]}
      onSortChange={vi.fn()}
      onClear={vi.fn()}
      {...extra}
    />,
  );
  return screen.getByLabelText('Search');
}

const described = (field: HTMLElement) =>
  (field.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter((id) => id !== '')
    .map((id) => document.getElementById(id)?.textContent);

describe('searchError stands below the search field, is linked to it beside the hint and marks it invalid', () => {
  test('searchError stands below the search field, is linked to it beside the hint and marks it invalid', () => {
    const field = show({ searchHint: 'By name.', searchError: 'Type more.' });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(described(field)).toStrictEqual(['By name.', 'Type more.']);
    const error = screen.getByText('Type more.');
    expect(field.compareDocumentPosition(error)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  test('searchError stands below the search field, is linked to it beside the hint and marks it invalid (without a hint)', () => {
    const field = show({ searchError: 'Type more.' });
    expect(described(field)).toStrictEqual(['Type more.']);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    cleanup();

    const valid = show({ searchHint: 'By name.' });
    expect(described(valid)).toStrictEqual(['By name.']);
    expect(valid.getAttribute('aria-invalid')).toBeNull();
  });
});
