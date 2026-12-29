import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { Button } from '../ui/button.tsx';
import { uniqueById, useListSearch } from './list-search.ts';

afterEach(cleanup);

// Real memory router, no fake API. validateSearch is a bare pass-through here: list-search.test.ts tests the schema.
function Probe() {
  const { search, setQuery, setFilter, setSort, clear } = useListSearch();
  return (
    <div>
      <output aria-label="search">{JSON.stringify(search)}</output>
      <Button
        onClick={() => {
          setQuery('ada');
        }}
      >
        search
      </Button>
      <Button
        onClick={() => {
          setQuery('');
        }}
      >
        search empty
      </Button>
      <Button
        onClick={() => {
          setFilter('rol', 'admin');
        }}
      >
        filter admin
      </Button>
      <Button
        onClick={() => {
          setFilter('rol', undefined);
        }}
      >
        filter off
      </Button>
      <Button
        onClick={() => {
          setSort('name-asc');
        }}
      >
        sort
      </Button>
      <Button
        onClick={() => {
          setQuery('  ada  ');
        }}
      >
        search spaces
      </Button>
      <Button onClick={clear}>clear</Button>
    </div>
  );
}

async function show(initial: string) {
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: '/lijst',
    validateSearch: (raw: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(raw).filter(([, value]) => typeof value === 'string')),
    component: Probe,
  });
  const history = createMemoryHistory({ initialEntries: [initial] });
  const router = createRouter({ routeTree: root.addChildren([route]), history });
  render(<RouterProvider router={router} />);
  await screen.findByRole('button', { name: 'search' });
  return { router, history };
}

function shown(): unknown {
  return JSON.parse(screen.getByLabelText('search').textContent);
}

async function click(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await Promise.resolve();
  });
}

describe('useListSearch', () => {
  test('reads the search params of the route', async () => {
    await show('/lijst?q=ada&rol=admin');

    expect(shown()).toStrictEqual({ q: 'ada', rol: 'admin' });
  });

  test('searching replaces the history step (replace)', async () => {
    const { history, router } = await show('/lijst');
    const before = history.length;

    await click('search');

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ q: 'ada' });
    });
    expect(history.length).toBe(before);
  });

  test('an empty search field removes q from the URL', async () => {
    const { router } = await show('/lijst?q=ada&sort=name-asc');

    await click('search empty');

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ sort: 'name-asc' });
    });
  });

  test.each([
    ['filter admin', { rol: 'admin' }],
    ['sort', { sort: 'name-asc' }],
  ])('%s makes a new history step (AC-4)', async (name, expected) => {
    const { history, router } = await show('/lijst');
    const before = history.length;

    await click(name);

    await waitFor(() => {
      expect(router.state.location.search).toEqual(expected);
    });
    expect(history.length).toBe(before + 1);

    await act(async () => {
      history.back();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({});
    });
  });

  test('a filter set to undefined removes the key from the URL', async () => {
    const { router } = await show('/lijst?rol=admin&q=ada');

    await click('filter off');

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ q: 'ada' });
    });
  });

  test('clear wipes q and filters, the sort order stays (AC-5)', async () => {
    const { router } = await show('/lijst?q=niets&rol=admin&status=actief&sort=name-asc');

    await click('clear');

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ sort: 'name-asc' });
    });
  });
});

describe('useListSearch: review PR 1', () => {
  test('setQuery trims: q=ada', async () => {
    const { router } = await show('/lijst');

    await click('search spaces');

    await waitFor(() => {
      expect(router.state.location.searchStr).toBe('?q=ada');
    });
  });

  test.each(['search', 'filter admin', 'filter off', 'sort', 'clear'])(
    '%s removes an existing cursor from the URL',
    async (name) => {
      const { router } = await show('/lijst?cursor=abc&q=x&rol=user');

      await click(name);

      await waitFor(() => {
        expect(router.state.location.searchStr).not.toContain('cursor');
      });
    },
  );
});

describe('uniqueById', () => {
  test('keeps the first occurrence and the order', () => {
    const rows = [
      { id: 'a', n: 1 },
      { id: 'b', n: 2 },
      { id: 'a', n: 3 },
    ];

    expect(uniqueById(rows)).toEqual([
      { id: 'a', n: 1 },
      { id: 'b', n: 2 },
    ]);
  });

  test('returns an empty list for empty input', () => {
    expect(uniqueById([])).toEqual([]);
  });
});
