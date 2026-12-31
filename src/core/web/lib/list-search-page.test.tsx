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
import { useListSearch, withPage } from './list-search.ts';

afterEach(cleanup);

// Spec page-buttons, AC-11: the page in the address. A real memory router; validateSearch passes everything through, so
// that a number under `page` stays a number as the schema of a table leaves it.
function Probe() {
  const { setQuery, setFilter, setSort, setPage, clear } = useListSearch();
  const actions: readonly (readonly [string, () => void])[] = [
    [
      'search',
      () => {
        setQuery('ada');
      },
    ],
    [
      'filter on',
      () => {
        setFilter('rol', 'user');
      },
    ],
    [
      'filter off',
      () => {
        setFilter('rol', undefined);
      },
    ],
    [
      'sort',
      () => {
        setSort('name-asc');
      },
    ],
    ['clear', clear],
    [
      'page 1',
      () => {
        setPage(1, { replace: false });
      },
    ],
    [
      'page 3',
      () => {
        setPage(3, { replace: false });
      },
    ],
    [
      'page 3 in place',
      () => {
        setPage(3, { replace: true });
      },
    ],
  ];
  return (
    <div>
      {actions.map(([name, run]) => (
        <Button key={name} onClick={run}>
          {name}
        </Button>
      ))}
    </div>
  );
}

async function show(url: string) {
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: '/lijst',
    validateSearch: (raw: Record<string, unknown>) => raw,
    component: Probe,
  });
  const history = createMemoryHistory({ initialEntries: [url] });
  const router = createRouter({ routeTree: root.addChildren([route]), history });
  render(<RouterProvider router={router} />);
  await screen.findByRole('button', { name: 'search' });
  return { router, history };
}

// Turns of the event loop and not one wait: on a busy machine they get longer, but not fewer.
async function click(name: string): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name }));
  for (let turn = 0; turn < 10; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

describe('useListSearch: a numeric page', () => {
  const START = '/lijst?page=3&q=eva&rol=admin&sort=name-desc';

  test.each([
    ['search', { q: 'ada', rol: 'admin', sort: 'name-desc' }],
    ['filter on', { q: 'eva', rol: 'user', sort: 'name-desc' }],
    ['filter off', { q: 'eva', sort: 'name-desc' }],
    ['sort', { q: 'eva', rol: 'admin', sort: 'name-asc' }],
    ['clear', { sort: 'name-desc' }],
  ])('page-buttons/AC-11: %s drops a numeric page', async (name, expected) => {
    const { router } = await show(START);

    await click(name);

    expect(router.state.location.search).toEqual(expected);
  });

  test.each([
    ['search', { page: 'abc', q: 'ada', rol: 'admin' }],
    ['filter on', { page: 'abc', q: 'eva', rol: 'user' }],
    ['filter off', { page: 'abc', q: 'eva' }],
    ['sort', { page: 'abc', q: 'eva', rol: 'admin', sort: 'name-asc' }],
  ])('page-buttons/AC-11: a text under page survives %s', async (name, expected) => {
    const { router } = await show('/lijst?page=abc&q=eva&rol=admin');

    await click(name);

    expect(router.state.location.search).toEqual(expected);
  });

  test('page-buttons/AC-11: setPage(1) leaves page out and keeps everything else', async () => {
    const { router } = await show(START);

    await click('page 1');

    expect(router.state.location.search).toEqual({ q: 'eva', rol: 'admin', sort: 'name-desc' });
  });

  test.each([
    ['page 3', 1],
    ['page 3 in place', 0],
  ])('page-buttons/AC-11: %s sets the page, keeps the rest and adds %i history entries', async (name, added) => {
    const { router, history } = await show('/lijst?q=eva&sort=name-desc');
    const before = history.length;

    await click(name);

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ q: 'eva', sort: 'name-desc', page: 3 });
    });
    expect(history.length).toBe(before + added);
  });

  test('page-buttons/AC-11: withPage gives the same change without navigating', () => {
    expect(withPage({ q: 'eva', page: 2 }, 4)).toStrictEqual({ q: 'eva', page: 4 });
    expect(withPage({ q: 'eva', page: 2 }, 1)).toStrictEqual({ q: 'eva' });
  });
});
