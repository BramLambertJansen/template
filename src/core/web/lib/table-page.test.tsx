import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useSearch,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineTableSearch, tablePageSchema, tableTotal } from '../../shared/table-search.ts';
import { uiTextSets } from '../copy/ui.ts';
import { AsyncView } from '../ui/async-view.tsx';
import { Button } from '../ui/button.tsx';
import { PagedView } from '../ui/paged-view.tsx';
import { ApiError } from './api-client.ts';
import { useListSearch } from './list-search.ts';
import { createQueryClient } from './query.ts';
import { useTablePage } from './table-page.ts';

// Spec page-buttons, AC-40 to AC-44: useTablePage with the query client of the app (its own staleTime of 30 s), a real
// router and a whole screen. Only the API is a stub, which can hold an answer back.

const answerSchema = tablePageSchema(z.string());
type Answer = z.output<typeof answerSchema>;
type Search = z.output<typeof things.web>;

const things = defineTableSearch({ sorts: ['newest', 'oldest'], filters: {}, pageSize: 25 });

interface Pending {
  readonly search: Search;
  readonly answer: (answer?: Answer) => Promise<void>;
}

// A click goes through the router, the query and the correction of the address, each with a timer or task of its own.
// Turns of the event loop and not one wait: on a busy machine they get longer, but not fewer.
async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

// `count` rows named "row 1" and on; every request is written down.
function createServer(count: number) {
  const requests: Search[] = [];
  const pending: Pending[] = [];
  const state = { count, hold: false, failing: false };
  const answerOf = (page: number, prefix = 'row'): Answer => {
    const last = Math.max(1, Math.ceil(state.count / 25));
    const shown = Math.min(Math.max(page, 1), last);
    const start = (shown - 1) * 25;
    const items = Array.from(
      { length: Math.max(0, Math.min(25, state.count - start)) },
      (_, index) => `${prefix} ${String(start + index + 1)}`,
    );
    return answerSchema.parse({
      items,
      page: shown,
      pageSize: 25,
      total: tableTotal.parse({ count: state.count, more: false }),
    });
  };
  const failure = () => new ApiError('INTERNAL', 500);
  const fetchPage = (search: Search): Promise<Answer> => {
    requests.push(search);
    if (state.failing) return Promise.reject(failure());
    if (!state.hold) return Promise.resolve(answerOf(search.page ?? 1));
    const held = Promise.withResolvers<Answer>();
    // Resolves once the request is answered and what awaited it has run: that registered its reaction first.
    const deliver = async (run: () => void) => {
      await act(async () => {
        run();
        await held.promise;
      });
      await settle();
    };
    pending.push({
      search,
      answer: (answer) =>
        deliver(() => {
          held.resolve(answer ?? answerOf(search.page ?? 1));
        }),
    });
    return held.promise;
  };
  return { state, requests, pending, answerOf, fetchPage };
}

type Server = ReturnType<typeof createServer>;

const keys = { list: (search: Search) => ['things', 'list', search] as const };

function Screen({ server, committed }: { readonly server: Server; readonly committed: () => void }) {
  const search = things.web.parse(useSearch({ strict: false }));
  const list = useListSearch();
  const query = useQuery(useTablePage({ search, queryKey: keys.list, fetchPage: server.fetchPage }));
  return (
    <Profiler id="screen" onRender={committed}>
      <Button
        onClick={() => {
          list.setPage(2, { replace: false });
        }}
      >
        go to page 2
      </Button>
      <AsyncView query={query} isEmpty={(data) => data.items.length === 0} emptyText="No things.">
        {(data) => (
          <PagedView label="Things" result={data} busy={query.isPlaceholderData}>
            <ul>
              {z
                .array(z.string())
                .parse(data.items)
                .map((item) => (
                  <li key={item}>{item}</li>
                ))}
            </ul>
          </PagedView>
        )}
      </AsyncView>
    </Profiler>
  );
}

async function show(url: string, server: Server, client = createQueryClient()) {
  // Every text of the range that was ever on the screen, one entry per commit.
  const ranges: string[] = [];
  const committed = () => {
    ranges.push(screen.queryByRole('status')?.textContent ?? '');
  };
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: '/lijst',
    validateSearch: things.web,
    component: () => <Screen server={server} committed={committed} />,
  });
  const history = createMemoryHistory({ initialEntries: [url] });
  const router = createRouter({ routeTree: root.addChildren([route]), history });
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: 'go to page 2' });
  await settle();
  return { client, router, history, ranges, unmount };
}

async function click(element: HTMLElement): Promise<void> {
  fireEvent.click(element);
  await settle();
}

const link = (name: string) => screen.getByRole('link', { name });
const range = () => screen.getByRole('status').textContent;
const rows = () => screen.queryAllByRole('listitem').flatMap((item) => (item.closest('nav') ? [] : [item.textContent]));
const pagesAsked = (server: Server) => server.requests.map((search) => search.page ?? 1);

// jsdom has no scrollIntoView, which a chosen page calls.
beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

// Page 2 is answered with page 1, because the only row on it is gone; then the row is there again.
async function pageTwoComesBack() {
  const server = createServer(26);
  const app = await show('/lijst', server);
  server.state.count = 25;
  await click(link('Page 2'));
  expect(app.router.state.location.searchStr).toBe('');
  expect(range()).toBe('1 to 25 of 25');
  expect(pagesAsked(server)).toStrictEqual([1, 2]);
  server.state.count = 26;
  return { server, ...app };
}

// The retries of the client take 3 seconds.
const RETRIES = { timeout: 20_000 };

describe('useTablePage: a page that came back', () => {
  test('page-buttons/AC-40: page 2 is asked again, "Loading…" shows until the answer and page 2 stays', async () => {
    const { server, router } = await pageTwoComesBack();
    server.state.hold = true;

    await click(screen.getByRole('button', { name: 'go to page 2' }));

    expect(pagesAsked(server)).toStrictEqual([1, 2, 2]);
    expect(range()).toBe('Loading…');
    expect(router.state.location.searchStr).toBe('?page=2');

    await server.pending[0]?.answer();

    expect(rows()).toStrictEqual(['row 26']);
    expect(range()).toBe('26 to 26 of 26');
    expect(router.state.location.searchStr).toBe('?page=2');
    expect(pagesAsked(server)).toStrictEqual([1, 2, 2]);
  });

  test('page-buttons/AC-40: when that request fails, the error view shows and page 2 stays', RETRIES, async () => {
    const { server, router } = await pageTwoComesBack();
    server.state.failing = true;

    await click(screen.getByRole('button', { name: 'go to page 2' }));

    // The client of the app tries a server error twice more, after 1 and 2 seconds.
    await screen.findByRole('button', { name: uiTextSets.en.retry }, { timeout: 10_000 });
    await settle();
    expect(screen.getByRole('alert')).toBeDefined();
    expect(rows()).toStrictEqual([]);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(router.state.location.searchStr).toBe('?page=2');
  });
});

// A list without rows keeps page=3 in the address, so the answer with page 1 stays in use under the key of page 3.
describe('useTablePage: an answer with another page leaves the cache with its key', () => {
  async function pageThreeOfNothing() {
    const server = createServer(0);
    const app = await show('/lijst?page=3', server);
    expect(screen.getByText('No things.')).toBeDefined();
    expect(server.requests).toEqual([{ page: 3 }]);
    return { server, ...app };
  }

  test('page-buttons/AC-40: after another sort order of the same page it is asked again', async () => {
    const { server, history } = await pageThreeOfNothing();

    act(() => {
      history.push('/lijst?sort=oldest&page=3');
    });
    await waitFor(() => {
      expect(server.requests).toHaveLength(2);
    });
    await settle();
    act(() => {
      history.back();
    });
    await settle();

    expect(server.requests).toEqual([{ page: 3 }, { sort: 'oldest', page: 3 }, { page: 3 }]);
  });

  test('page-buttons/AC-40: after the screen closed it is asked again', async () => {
    const { server, client, unmount } = await pageThreeOfNothing();

    unmount();
    await show('/lijst?page=3', server, client);

    expect(server.requests).toEqual([{ page: 3 }, { page: 3 }]);
  });
});

describe('useTablePage: an answer with another page', () => {
  test('page-buttons/AC-41: it shows at once under the corrected address, without a request and without the old total', async () => {
    const server = createServer(26);
    const { client, router, history, ranges } = await show('/lijst', server);
    expect(range()).toBe('1 to 25 of 26');
    await act(() => client.invalidateQueries({ queryKey: ['things'], refetchType: 'none' }));
    server.state.count = 25;
    server.state.hold = true;
    await click(link('Page 2'));
    expect(server.pending).toHaveLength(1);
    const before = history.length;
    const commits = ranges.length;

    await server.pending[0]?.answer();

    expect(router.state.location.searchStr).toBe('');
    expect(history.length).toBe(before);
    expect(range()).toBe('1 to 25 of 25');
    expect(pagesAsked(server)).toStrictEqual([1, 2]);
    expect(ranges.length).toBeGreaterThan(commits);
    expect(ranges.slice(commits).filter((text) => text.includes('of 26'))).toStrictEqual([]);
  });
});

describe('useTablePage: an answer for a page the user has left', () => {
  test.each<[string, (server: Server) => Answer]>([
    ['holds page 2', (server) => server.answerOf(2)],
    ['holds page 3 with older rows', (server) => server.answerOf(3, 'old row')],
  ])('page-buttons/AC-42: an answer that %s is dropped, and page 2 is asked again later', async (_, late) => {
    const server = createServer(60);
    const { router } = await show('/lijst', server);
    const rangeIs = (text: string) =>
      waitFor(() => {
        expect(range()).toBe(text);
      });
    await rangeIs('1 to 25 of 60');
    server.state.hold = true;
    fireEvent.click(link('Page 2'));
    await waitFor(() => {
      expect(server.pending.map((entry) => entry.search.page)).toStrictEqual([2]);
    });
    server.state.hold = false;
    fireEvent.click(link('Page 3'));
    await rangeIs('51 to 60 of 60');

    await server.pending[0]?.answer(late(server));

    expect(router.state.location.searchStr).toBe('?page=3');
    expect(range()).toBe('51 to 60 of 60');
    expect(rows()[0]).toBe('row 51');

    fireEvent.click(link('Page 2'));

    await rangeIs('26 to 50 of 60');
    expect(pagesAsked(server)).toStrictEqual([1, 2, 3, 2]);
    expect(rows()[0]).toBe('row 26');
  });
});

describe('useTablePage: two clicks on next before the answer', () => {
  test('page-buttons/AC-43: page 2 shows, the address has page=2 and one Back gives page 1', async () => {
    const server = createServer(125);
    const { router, history } = await show('/lijst', server);
    const before = history.length;
    server.state.hold = true;

    await click(link(uiTextSets.en.nextPage));
    expect(range()).toBe('Loading…');
    await click(link(uiTextSets.en.nextPage));
    expect(pagesAsked(server)).toStrictEqual([1, 2]);

    await server.pending[0]?.answer();

    expect(range()).toBe('26 to 50 of 125');
    expect(rows()[0]).toBe('row 26');
    expect(router.state.location.searchStr).toBe('?page=2');
    expect(history.length).toBe(before + 1);

    server.state.hold = false;
    act(() => {
      history.back();
    });
    await waitFor(() => {
      expect(router.state.location.searchStr).toBe('');
      expect(range()).toBe('1 to 25 of 125');
    });
    expect(rows()[0]).toBe('row 1');
  });
});

describe('useTablePage: a page of a list without rows', () => {
  test('page-buttons/AC-44: the empty text shows, page 3 is asked once, and the first row corrects the address', async () => {
    const server = createServer(0);
    const { client, router } = await show('/lijst?page=3', server);
    await settle();

    expect(screen.getByText('No things.')).toBeDefined();
    expect(router.state.location.searchStr).toBe('?page=3');
    expect(pagesAsked(server)).toStrictEqual([3]);

    server.state.count = 1;
    await act(() => client.invalidateQueries({ queryKey: ['things'] }));
    await settle();

    expect(rows()).toStrictEqual(['row 1']);
    expect(range()).toBe('1 to 1 of 1');
    expect(router.state.location.searchStr).toBe('');
    expect(pagesAsked(server)).toStrictEqual([3, 3]);
  });
});
