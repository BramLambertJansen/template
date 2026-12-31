import { uiTexts } from '../copy/ui.ts';
import { QueryClient, QueryClientProvider, useInfiniteQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ApiError } from '../lib/api-client.ts';
import { AsyncView } from './async-view.tsx';
import { Button } from './button.tsx';
import { DataTable } from './data-table.tsx';
import { ErrorTextsProvider } from './error-texts.tsx';

// Spec web-kit-correctheid: a failed next page keeps the loaded list; "Opnieuw proberen" fetches only that page again
// (fetchNextPage), not the whole list.
afterEach(cleanup);

interface Page {
  readonly items: readonly string[];
  readonly next: number | null;
}

// The label of the sample button; the list brings its own.
const MORE = 'More names';

const PAGES: readonly Page[] = [
  { items: ['Anna', 'Bert'], next: 1 },
  { items: ['Cor'], next: null },
];

const REFRESH = { refreshingLabel: 'Updating list…', staleLabel: 'The list may not be up to date.' };

function List({ load, withRefresh }: { load: (page: number) => Promise<Page>; withRefresh: boolean }) {
  const query = useInfiniteQuery({
    queryKey: ['lijst'],
    queryFn: ({ pageParam }) => load(pageParam),
    initialPageParam: 0,
    getNextPageParam: (page) => page.next,
    retry: false,
  });
  return (
    <AsyncView query={query} {...(withRefresh ? { refresh: REFRESH } : {})}>
      {(data) => (
        <>
          <ul>
            {data.pages
              .flatMap((page) => page.items)
              .map((item) => (
                <li key={item}>{item}</li>
              ))}
          </ul>
          {query.hasNextPage ? <Button onClick={() => void query.fetchNextPage()}>{MORE}</Button> : null}
        </>
      )}
    </AsyncView>
  );
}

function show(load: (page: number) => Promise<Page>, withRefresh = false) {
  render(
    <ErrorTextsProvider texts={{ INTERNAL_ERROR: 'That failed here.' }}>
      <QueryClientProvider client={new QueryClient()}>
        <List load={load} withRefresh={withRefresh} />
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
}

async function names() {
  return (await screen.findAllByRole('listitem')).map((item) => item.textContent);
}

function Table({ load }: { load: (page: number) => Promise<Page> }) {
  const query = useInfiniteQuery({
    queryKey: ['table'],
    queryFn: ({ pageParam }) => load(pageParam),
    initialPageParam: 0,
    getNextPageParam: (page) => page.next,
    retry: false,
  });
  return (
    <AsyncView query={query}>
      {(data) => (
        <DataTable
          label="Names"
          rows={data.pages.flatMap((page) => page.items)}
          getRowId={(name) => name}
          columns={[{ id: 'name', header: 'Name', cell: (name: string) => name }]}
          loadMore={{
            hasMore: query.hasNextPage,
            loading: query.isFetchingNextPage,
            onLoadMore: () => void query.fetchNextPage(),
            label: MORE,
            loadingLabel: 'Fetching names…',
          }}
        />
      )}
    </AsyncView>
  );
}

test('web-kit-correctheid/AC-8: a failed next page keeps the table in place; trying again fetches only the next page', async () => {
  const calls: number[] = [];
  let failNext = true;
  render(
    <ErrorTextsProvider texts={{ INTERNAL_ERROR: 'That failed here.' }}>
      <QueryClientProvider client={new QueryClient()}>
        <Table
          load={(page) => {
            calls.push(page);
            if (page === 1 && failNext) {
              failNext = false;
              return Promise.reject(new ApiError('INTERNAL_ERROR', 500, 'req-page'));
            }
            return Promise.resolve(PAGES[page] ?? { items: [], next: null });
          }}
        />
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  await screen.findByRole('cell', { name: 'Anna' });

  fireEvent.click(screen.getByRole('button', { name: MORE }));

  expect(await screen.findByText('req-page')).toBeTruthy();
  expect(screen.getByRole('table')).toBeTruthy();
  expect(screen.getAllByRole('cell').map((cell) => cell.textContent)).toStrictEqual(['Anna', 'Bert']);

  fireEvent.click(screen.getByRole('button', { name: uiTexts.retry }));

  await screen.findByRole('cell', { name: 'Cor' });
  expect(screen.getAllByRole('cell').map((cell) => cell.textContent)).toStrictEqual(['Anna', 'Bert', 'Cor']);
  expect(calls).toStrictEqual([0, 1, 1]);
});

test('web-kit-correctheid/AC-6: a failed next page leaves the list in place; trying again fetches only that page', async () => {
  const calls: number[] = [];
  let failNext = true;
  show((page) => {
    calls.push(page);
    if (page === 1 && failNext) {
      failNext = false;
      return Promise.reject(new ApiError('INTERNAL_ERROR', 500, 'req-9'));
    }
    return Promise.resolve(PAGES[page] ?? { items: [], next: null });
  });
  expect(await names()).toStrictEqual(['Anna', 'Bert']);

  fireEvent.click(screen.getByRole('button', { name: MORE }));

  const alert = await screen.findByText(`${uiTexts.loadMoreFailed} That failed here.`);
  expect(alert.closest('[role="alert"]')).not.toBeNull();
  expect(screen.getByText('req-9')).toBeTruthy();
  expect(await names()).toStrictEqual(['Anna', 'Bert']);
  expect(screen.getByRole('button', { name: MORE })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: uiTexts.retry }));

  await screen.findByText('Cor');
  expect(await names()).toStrictEqual(['Anna', 'Bert', 'Cor']);
  expect(screen.queryByText(new RegExp(uiTexts.loadMoreFailed.replace(/\.$/, '')))).toBeNull();
  expect(calls).toStrictEqual([0, 1, 1]);
});

test('web-kit-correctheid/AC-6: if the first page fails, the normal error view stays', async () => {
  show(() => Promise.reject(new ApiError('INTERNAL_ERROR', 500)));

  expect((await screen.findByRole('alert')).textContent).toContain('That failed here.');
  expect(screen.queryByRole('list')).toBeNull();
});

test('web-kit-correctheid/AC-6: with refresh the stale notice shows the error; trying again fetches only the next page', async () => {
  const calls: number[] = [];
  let failNext = true;
  show((page) => {
    calls.push(page);
    if (page === 1 && failNext) {
      failNext = false;
      return Promise.reject(new ApiError('INTERNAL_ERROR', 500));
    }
    return Promise.resolve(PAGES[page] ?? { items: [], next: null });
  }, true);
  expect(await names()).toStrictEqual(['Anna', 'Bert']);

  fireEvent.click(screen.getByRole('button', { name: MORE }));

  expect((await screen.findByRole('alert')).textContent).toContain(REFRESH.staleLabel);
  expect(screen.getAllByRole('button', { name: uiTexts.retry })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: uiTexts.retry }));

  await screen.findByText('Cor');
  expect(calls).toStrictEqual([0, 1, 1]);
});
