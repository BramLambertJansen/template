import { uiTexts } from '../copy/ui.ts';
import { accountTexts } from '../copy/account.ts';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { ListToolbar, type ListToolbarProps } from './list-toolbar.tsx';

function props(): ListToolbarProps {
  return {
    searchLabel: 'Search',
    query: '',
    onQueryChange: vi.fn(),
    sortLabel: 'Sort',
    sort: 'naam',
    sortOptions: [{ value: 'naam', label: 'Name' }],
    onSortChange: vi.fn(),
    onClear: vi.fn(),
    showActiveFilters: true,
    filters: [
      {
        id: 'zoeken',
        label: 'Role',
        value: '',
        searchable: true,
        onChange: vi.fn(),
        options: [
          { value: '', label: accountTexts.accounts.allRoles },
          { value: 'admin', label: 'Administrator' },
          { value: 'off', label: 'Uitgeschakeld', disabled: true },
        ],
      },
    ],
  };
}
const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterAll(() => {
  if (scroll === undefined) Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  else Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scroll);
});
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// ui-data-display/AC-6
test('the searchable adapter uses the empty option as placeholder and respects disabled options', () => {
  const base = props();
  const onChange = vi.fn();
  render(<ListToolbar {...base} filters={(base.filters ?? []).map((filter) => ({ ...filter, onChange }))} />);
  const field = screen.getByRole('combobox', { name: 'Role' });
  expect(field.getAttribute('placeholder')).toBe(accountTexts.accounts.allRoles);
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  expect(screen.queryByRole('option', { name: accountTexts.accounts.allRoles })).toBeNull();
  expect(screen.getByRole('option', { name: 'Uitgeschakeld' }).getAttribute('aria-disabled')).toBe('true');
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onChange).toHaveBeenCalledWith('admin');
});

// ui-data-display/AC-6
test('a filter chip clears only its own value, unknown values stay readable and focus returns', () => {
  const base = props();
  const onChange = vi.fn();
  render(
    <ListToolbar
      {...base}
      filters={(base.filters ?? []).map((filter) => ({ ...filter, value: 'unknown', onChange }))}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: uiTexts.removeFilter('Role: unknown') }));
  expect(onChange).toHaveBeenCalledWith('');
  expect(base.onQueryChange).not.toHaveBeenCalled();
  expect(base.onSortChange).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Role' }));
});

// ui-data-display/AC-6
test('the search chip cancels the pending debounce and calls the empty value once', async () => {
  const base = props();
  const onQueryChange = vi.fn();
  const { rerender } = render(<ListToolbar {...base} query="Anna" onQueryChange={onQueryChange} />);
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'Anna new' } });
  fireEvent.click(screen.getByRole('button', { name: uiTexts.removeFilter('Search: Anna') }));
  rerender(<ListToolbar {...base} query="" onQueryChange={onQueryChange} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(onQueryChange).toHaveBeenCalledExactlyOnceWith('');
  expect(document.activeElement).toBe(screen.getByLabelText('Search'));
  const input = screen.getByLabelText('Search');
  expect(input instanceof HTMLInputElement && input.value).toBe('');
});

// ui-data-display/AC-6, ui-data-display/AC-8
test('filter ids do not clash with the search/sort field; empty/duplicate filter ids fail', () => {
  const base = props();
  const { unmount } = render(
    <ListToolbar
      {...base}
      filters={[
        { id: 'zoeken', label: 'Search filter', value: '', options: [], onChange: vi.fn() },
        { id: 'sorteren', label: 'Sort filter', value: '', options: [], onChange: vi.fn() },
      ]}
    />,
  );
  const ids = Array.from(document.querySelectorAll('[id]'), (node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(screen.getByLabelText('Search')).not.toBe(screen.getByLabelText('Search filter'));
  unmount();
  const filter = { id: '', label: 'Empty', value: '', options: [], onChange: vi.fn() };
  expect(() => render(<ListToolbar {...base} filters={[filter]} />)).toThrow();
  expect(() =>
    render(
      <ListToolbar
        {...base}
        filters={[
          { ...filter, id: 'duplicate' },
          { ...filter, id: 'duplicate' },
        ]}
      />,
    ),
  ).toThrow();
});
