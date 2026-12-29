import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ListToolbar } from './list-toolbar.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function toolbar(query: string, onQueryChange: (query: string) => void) {
  return (
    <ListToolbar
      searchLabel="Search"
      query={query}
      onQueryChange={onQueryChange}
      sortLabel="Sorting"
      sort="naam"
      sortOptions={[{ value: 'naam', label: 'Name' }]}
      onSortChange={vi.fn()}
      onClear={vi.fn()}
    />
  );
}

test('Back during the debounce restores the query and cancels outdated input', async () => {
  vi.useFakeTimers();
  const change = vi.fn();
  const view = render(toolbar('first', change));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'second' } });
  view.rerender(toolbar('back', change));
  await act(() => vi.advanceTimersByTimeAsync(300));
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('back')).toBeTruthy();
});

test('confirmation of the previous input does not cancel typing on', async () => {
  vi.useFakeTimers();
  const change = vi.fn();
  const view = render(toolbar('', change));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ada ' } });
  await act(() => vi.advanceTimersByTimeAsync(300));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ada l' } });
  view.rerender(toolbar('ada', change));
  await act(() => vi.advanceTimersByTimeAsync(300));
  expect(change.mock.calls).toEqual([['ada '], ['ada l']]);
  expect(screen.getByDisplayValue('ada l')).toBeTruthy();
});
