import { uiTexts } from '../copy/ui.ts';
import { accountTexts } from '../copy/account.ts';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ListToolbar, type ListToolbarFilter, type ListToolbarProps } from './list-toolbar.tsx';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// Spec lijstpagina, "Reuse and UX": labels, help text, "Filters wissen", focus, 300 ms debounce.
function props(overrides: Partial<ListToolbarProps> = {}): ListToolbarProps {
  return {
    searchLabel: 'Search',
    searchHint: accountTexts.accounts.searchHint,
    query: '',
    onQueryChange: vi.fn(),
    filters: [
      {
        id: 'rol',
        label: 'Role',
        value: '',
        options: [
          { value: '', label: accountTexts.accounts.allRoles },
          { value: 'admin', label: 'Administrator' },
        ],
        onChange: vi.fn(),
      },
      {
        id: 'status',
        label: 'Status',
        value: '',
        options: [
          { value: '', label: accountTexts.accounts.allStatuses },
          { value: 'actief', label: 'Actief' },
        ],
        onChange: vi.fn(),
      },
    ],
    sortLabel: 'Sort',
    sort: 'newest',
    sortOptions: [
      { value: 'newest', label: accountTexts.accounts.sorts.newest },
      { value: 'name-asc', label: accountTexts.accounts.sorts['name-asc'] },
    ],
    onSortChange: vi.fn(),
    onClear: vi.fn(),
    ...overrides,
  };
}

function field(label: string): HTMLInputElement {
  const element = screen.getByLabelText(label);
  if (!(element instanceof HTMLInputElement)) throw new Error(`${label} is not an input field`);
  return element;
}

function select(label: string): HTMLSelectElement {
  const element = screen.getByLabelText(label);
  if (!(element instanceof HTMLSelectElement)) throw new Error(`${label} is not a select`);
  return element;
}

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function activeFilter(): readonly ListToolbarFilter[] {
  const base = props().filters ?? [];
  return base.map((filter) => (filter.id === 'rol' ? { ...filter, value: 'admin' } : filter));
}

describe('ListToolbar: labels and help text', () => {
  test('search field, filters and sorting have a label; the search field is type=search with the help text', () => {
    render(<ListToolbar {...props()} />);

    const search = screen.getByLabelText('Search');
    expect(search.getAttribute('type')).toBe('search');
    expect(search.getAttribute('maxlength')).toBe('100');
    expect(screen.getByText(accountTexts.accounts.searchHint)).toBeTruthy();
    expect(search.getAttribute('aria-describedby')).toBe(screen.getByText(accountTexts.accounts.searchHint).id);
    expect(screen.getByLabelText('Role')).toBeTruthy();
    expect(screen.getByLabelText('Status')).toBeTruthy();
    expect(screen.getByLabelText('Sort')).toBeTruthy();
  });

  test('without help text or filters it renders only what is there', () => {
    render(<ListToolbar {...props({ searchHint: undefined, filters: [] })} />);

    expect(screen.queryByText(accountTexts.accounts.searchHint)).toBeNull();
    expect(screen.queryByLabelText('Role')).toBeNull();
    expect(screen.getByLabelText('Sort')).toBeTruthy();
  });
});

describe('ListToolbar: Clear filters', () => {
  test('not visible without q or a filter', () => {
    render(<ListToolbar {...props()} />);

    expect(screen.queryByRole('button', { name: uiTexts.clearFilters })).toBeNull();
  });

  test('visible with an active q', () => {
    render(<ListToolbar {...props({ query: 'ada' })} />);

    expect(screen.getByRole('button', { name: uiTexts.clearFilters })).toBeTruthy();
  });

  test('visible with an active filter', () => {
    render(<ListToolbar {...props({ filters: activeFilter() })} />);

    expect(screen.getByRole('button', { name: uiTexts.clearFilters })).toBeTruthy();
  });

  test('a different sorting alone does not count as an active filter', () => {
    render(<ListToolbar {...props({ sort: 'name-asc' })} />);

    expect(screen.queryByRole('button', { name: uiTexts.clearFilters })).toBeNull();
  });

  test('clicking calls onClear, leaves the sorting as it is and moves the focus to the search field', () => {
    const onClear = vi.fn();
    const onSortChange = vi.fn();
    render(<ListToolbar {...props({ query: 'ada', sort: 'name-asc', onClear, onSortChange })} />);

    fireEvent.click(screen.getByRole('button', { name: uiTexts.clearFilters }));

    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onSortChange).not.toHaveBeenCalled();
    expect(select('Sort').value).toBe('name-asc');
    expect(document.activeElement).toBe(screen.getByLabelText('Search'));
  });
});

describe('ListToolbar: searching with debounce', () => {
  test('onQueryChange comes only after 300 ms of silence, once, with the last value', async () => {
    const onQueryChange = vi.fn();
    render(<ListToolbar {...props({ onQueryChange })} />);
    const search = screen.getByLabelText('Search');

    fireEvent.change(search, { target: { value: 'a' } });
    await wait(299);
    expect(onQueryChange).not.toHaveBeenCalled();

    fireEvent.change(search, { target: { value: 'ad' } });
    await wait(299);
    expect(onQueryChange).not.toHaveBeenCalled();

    await wait(1);
    expect(onQueryChange).toHaveBeenCalledTimes(1);
    expect(onQueryChange).toHaveBeenCalledWith('ad');
  });

  test('typing does not move the focus', async () => {
    render(<ListToolbar {...props()} />);
    const search = screen.getByLabelText('Search');
    search.focus();

    fireEvent.change(search, { target: { value: 'ada' } });
    await wait(300);

    expect(document.activeElement).toBe(search);
  });

  test('the field shows what the user types, also before the debounce ends', () => {
    render(<ListToolbar {...props()} />);
    const search = screen.getByLabelText('Search');

    fireEvent.change(search, { target: { value: 'ada' } });

    expect(field('Search').value).toBe('ada');
  });

  test('the start value comes from query', () => {
    render(<ListToolbar {...props({ query: 'ada' })} />);

    expect(field('Search').value).toBe('ada');
  });

  test('after "Clear filters" with a new query prop the field is empty', () => {
    const { rerender } = render(<ListToolbar {...props({ query: 'ada' })} />);

    rerender(<ListToolbar {...props({ query: '' })} />);

    expect(field('Search').value).toBe('');
  });
});

describe('ListToolbar: filters and sorting', () => {
  test('a filter reports its new value directly, without debounce', () => {
    const onChange = vi.fn();
    const filters = (props().filters ?? []).map((filter) => (filter.id === 'rol' ? { ...filter, onChange } : filter));
    render(<ListToolbar {...props({ filters })} />);

    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'admin' } });

    expect(onChange).toHaveBeenCalledWith('admin');
  });

  test('sorting reports the new sorting directly', () => {
    const onSortChange = vi.fn();
    render(<ListToolbar {...props({ onSortChange })} />);

    fireEvent.change(screen.getByLabelText('Sort'), { target: { value: 'name-asc' } });

    expect(onSortChange).toHaveBeenCalledWith('name-asc');
  });
});

describe('ListToolbar: keyboard order', () => {
  test('DOM order of the focusable elements: search field, filters, sorting, clear', () => {
    render(<ListToolbar {...props({ query: 'ada' })} />);

    const focusable = Array.from(document.querySelectorAll('input, select, button'));
    const positions = [
      screen.getByLabelText('Search'),
      screen.getByLabelText('Role'),
      screen.getByLabelText('Status'),
      screen.getByLabelText('Sort'),
      screen.getByRole('button', { name: uiTexts.clearFilters }),
    ].map((element) => focusable.indexOf(element));

    expect(positions).toStrictEqual([0, 1, 2, 3, 4]);
    expect(focusable.every((element) => element.getAttribute('tabindex') === null)).toBe(true);
  });
});

describe('ListToolbar: review PR 1', () => {
  test('B2: the trimmed feedback from the parent leaves "ada " as it is; typing on is correct', async () => {
    const onQueryChange = vi.fn();
    const { rerender } = render(<ListToolbar {...props({ onQueryChange })} />);
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'ada ' } });
    await wait(300);
    expect(onQueryChange).toHaveBeenCalledWith('ada ');

    rerender(<ListToolbar {...props({ onQueryChange, query: 'ada' })} />);

    expect(field('Search').value).toBe('ada ');
    fireEvent.change(field('Search'), { target: { value: 'ada l' } });
    expect(field('Search').value).toBe('ada l');
  });

  test('"Clear filters" within 300 ms cancels the debounce and empties the field', async () => {
    const onQueryChange = vi.fn();
    render(<ListToolbar {...props({ onQueryChange })} />);
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'ada' } });

    fireEvent.click(screen.getByRole('button', { name: uiTexts.clearFilters }));
    await wait(1000);

    expect(onQueryChange).not.toHaveBeenCalled();
    expect(field('Search').value).toBe('');
  });

  test('two toolbars have unique ids and every label belongs to its own field', () => {
    render(
      <div>
        <ListToolbar {...props()} />
        <ListToolbar {...props()} />
      </div>,
    );

    const fields = screen.getAllByLabelText('Search');
    expect(fields).toHaveLength(2);
    expect(fields[0]?.id).not.toBe(fields[1]?.id);
    const labels = Array.from(document.querySelectorAll('label')).filter((label) => label.textContent === 'Search');
    expect(labels.map((label) => label.htmlFor)).toStrictEqual(fields.map((element) => element.id));
    const ids = Array.from(document.querySelectorAll('[id]')).map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
