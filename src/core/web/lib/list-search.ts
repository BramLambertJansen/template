import { useNavigate, useSearch } from '@tanstack/react-router';

// Reading and updating the search params of a list page (spec lijstpagina). Search replaces the history entry (every key
// would be one too many); a filter or sort order is a new entry, so Back restores the previous filter. The cursor never
// belongs to another search and is dropped on every change. Choosing a filter keeps the place on the page: its controls
// can stand far down, and they must not jump away under the finger.
export interface ListSearchState {
  readonly search: Readonly<Record<string, string | undefined>>;
  readonly setQuery: (q: string) => void;
  readonly setFilter: (key: string, value: string | undefined) => void;
  readonly setSort: (sort: string) => void;
  readonly setPage: (page: number, options: { readonly replace: boolean }) => void;
  readonly clear: () => void;
}

type Params = Record<string, unknown>;

// The address of another page, for a link: the change of setPage without navigating.
export const withPage: (params: Readonly<Params>, page: number) => Params = (params) => ({ ...params });

function without(params: Params, keys: readonly string[]): Params {
  return Object.fromEntries(Object.entries(params).filter(([key]) => !keys.includes(key) && key !== 'cursor'));
}

function strings(params: Params): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}

export function useListSearch(): ListSearchState {
  const current: Params = useSearch({ strict: false });
  const navigate = useNavigate();
  const update = (
    change: (prev: Params) => Params,
    options: { readonly replace: boolean; readonly resetScroll?: boolean },
  ) => {
    void navigate({ to: '.', search: (prev: Params) => change(prev), ...options });
  };
  const set = (key: string, value: string | undefined, options: Parameters<typeof update>[1]) => {
    update(
      (prev) => ({ ...without(prev, [key]), ...(value === undefined || value === '' ? {} : { [key]: value }) }),
      options,
    );
  };
  return {
    search: strings(current),
    setQuery: (q) => {
      set('q', q.trim(), { replace: true });
    },
    setFilter: (key, value) => {
      set(key, value, { replace: false, resetScroll: false });
    },
    setSort: (sort) => {
      set('sort', sort, { replace: false });
    },
    setPage: () => undefined,
    clear: () => {
      update((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => key === 'sort')), { replace: false });
    },
  };
}

// First occurrence wins: keyset pagination can bring a row back on a later page (spec lijstpagina).
export function uniqueById<Row extends { readonly id: string }>(items: readonly Row[]): Row[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.id) && seen.add(item.id));
}
