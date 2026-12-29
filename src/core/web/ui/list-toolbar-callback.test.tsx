import { accountTexts } from '../copy/account.ts';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ListToolbar, type ListToolbarProps } from './list-toolbar.tsx';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function props(overrides: Partial<ListToolbarProps> = {}): ListToolbarProps {
  return {
    searchLabel: 'Search',
    query: '',
    onQueryChange: vi.fn(),
    sortLabel: 'Sort',
    sort: 'nieuwste',
    sortOptions: [
      { value: 'nieuwste', label: accountTexts.accounts.sorts.newest },
      { value: 'naam-az', label: accountTexts.accounts.sorts['name-asc'] },
    ],
    onSortChange: vi.fn(),
    onClear: vi.fn(),
    ...overrides,
  };
}

async function advance(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

// The parent owns the list state; callbacks keep the other values from their render.
function ControlledList() {
  const [search, setSearch] = useState({ query: '', sort: 'nieuwste' });
  return (
    <>
      <ListToolbar
        {...props()}
        {...search}
        onQueryChange={(query) => {
          setSearch({ ...search, query });
        }}
        onSortChange={(sort) => {
          setSearch({ ...search, sort });
        }}
      />
      <output aria-label="List status">{`${search.query} | ${search.sort}`}</output>
    </>
  );
}

test('searching keeps the sorting that the parent changed during the debounce', async () => {
  render(<ControlledList />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Ada' } });
  await advance(250);
  fireEvent.change(screen.getByLabelText('Sort'), { target: { value: 'naam-az' } });
  expect(screen.getByLabelText('List status').textContent).toBe(' | naam-az');

  await advance(50);

  expect(screen.getByLabelText('List status').textContent).toBe('Ada | naam-az');
  expect(screen.getByDisplayValue(accountTexts.accounts.sorts['name-asc'])).toBe(screen.getByLabelText('Sort'));
});

test('the last callback gets the input at the original deadline of 300 ms', async () => {
  const previous = vi.fn();
  const latest = vi.fn();
  const view = render(<ListToolbar {...props({ onQueryChange: previous })} />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Ada ' } });
  await advance(250);
  view.rerender(<ListToolbar {...props({ onQueryChange: latest })} />);
  await advance(49);
  expect(previous).not.toHaveBeenCalled();
  expect(latest).not.toHaveBeenCalled();

  await advance(1);
  expect(latest).toHaveBeenCalledExactlyOnceWith('Ada ');
  await advance(1000);
  expect(previous).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledTimes(1);
});

test('typing on sends only the last input to the last callback', async () => {
  const previous = vi.fn();
  const latest = vi.fn();
  const view = render(<ListToolbar {...props({ onQueryChange: previous })} />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'A' } });
  await advance(200);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Ada' } });
  await advance(250);
  view.rerender(<ListToolbar {...props({ onQueryChange: latest })} />);
  await advance(49);
  expect(previous).not.toHaveBeenCalled();
  expect(latest).not.toHaveBeenCalled();

  await advance(1);
  expect(latest).toHaveBeenCalledExactlyOnceWith('Ada');
  expect(previous).not.toHaveBeenCalled();
});

test('an external query change cancels the input also with a new callback', async () => {
  const previous = vi.fn();
  const latest = vi.fn();
  const view = render(<ListToolbar {...props({ onQueryChange: previous })} />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Ada' } });
  await advance(250);
  view.rerender(<ListToolbar {...props({ query: 'Back', onQueryChange: latest })} />);
  await advance(1000);

  expect(screen.getByDisplayValue('Back')).toBe(screen.getByRole('searchbox'));
  expect(previous).not.toHaveBeenCalled();
  expect(latest).not.toHaveBeenCalled();
});

test('unmount cancels the input after a callback change', async () => {
  const previous = vi.fn();
  const latest = vi.fn();
  const view = render(<ListToolbar {...props({ onQueryChange: previous })} />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Ada' } });
  await advance(250);
  view.rerender(<ListToolbar {...props({ onQueryChange: latest })} />);
  view.unmount();
  await advance(1000);

  expect(previous).not.toHaveBeenCalled();
  expect(latest).not.toHaveBeenCalled();
});

test('a callback change alone sends no search', async () => {
  const previous = vi.fn();
  const latest = vi.fn();
  const view = render(<ListToolbar {...props({ query: 'Ada', onQueryChange: previous })} />);
  await advance(250);
  view.rerender(<ListToolbar {...props({ query: 'Ada', onQueryChange: latest })} />);
  await advance(1000);

  expect(screen.getByDisplayValue('Ada')).toBe(screen.getByRole('searchbox'));
  expect(previous).not.toHaveBeenCalled();
  expect(latest).not.toHaveBeenCalled();
});
