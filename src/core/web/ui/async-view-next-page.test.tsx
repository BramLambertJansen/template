import { uiTexts } from '../copy/ui.ts';
import { accountTexts } from '../copy/account.ts';
import { QueryClient, QueryClientProvider, useInfiniteQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ApiError } from '../lib/api-client.ts';
import { AsyncView } from './async-view.tsx';
import { Button } from './button.tsx';
import { ErrorTextsProvider } from './error-texts.tsx';

// Spec web-kit-correctheid: a failed next page keeps the loaded list; "Opnieuw proberen" fetches only that page again
// (fetchNextPage), not the whole list.
afterEach(cleanup);

interface Page {
  readonly items: readonly string[];
  readonly next: number | null;
}

const PAGES: readonly Page[] = [
  { items: ['Anna', 'Bert'], next: 1 },
  { items: ['Cor'], next: null },
];

const REFRESH = { refreshingLabel: 'Lijst bijwerken…', staleLabel: 'De lijst is mogelijk niet bijgewerkt.' };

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
          {query.hasNextPage ? (
            <Button onClick={() => void query.fetchNextPage()}>{accountTexts.accounts.more}</Button>
          ) : null}
        </>
      )}
    </AsyncView>
  );
}

function show(load: (page: number) => Promise<Page>, withRefresh = false) {
  render(
    <ErrorTextsProvider texts={{ INTERNAL_ERROR: 'Er ging iets mis.' }}>
      <QueryClientProvider client={new QueryClient()}>
        <List load={load} withRefresh={withRefresh} />
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
}

async function names() {
  return (await screen.findAllByRole('listitem')).map((item) => item.textContent);
}

test('web-kit-correctheid/AC-6: een mislukte volgende pagina laat de lijst staan; opnieuw proberen haalt alleen die pagina', async () => {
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

  fireEvent.click(screen.getByRole('button', { name: accountTexts.accounts.more }));

  const alert = await screen.findByText(`${uiTexts.loadMoreFailed} Er ging iets mis.`);
  expect(alert.closest('[role="alert"]')).not.toBeNull();
  expect(screen.getByText('req-9')).toBeTruthy();
  expect(await names()).toStrictEqual(['Anna', 'Bert']);
  expect(screen.getByRole('button', { name: accountTexts.accounts.more })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: uiTexts.retry }));

  await screen.findByText('Cor');
  expect(await names()).toStrictEqual(['Anna', 'Bert', 'Cor']);
  expect(screen.queryByText(new RegExp(uiTexts.loadMoreFailed.replace(/\.$/, '')))).toBeNull();
  expect(calls).toStrictEqual([0, 1, 1]);
});

test('web-kit-correctheid/AC-6: faalt de eerste pagina, dan blijft de gewone foutweergave', async () => {
  show(() => Promise.reject(new ApiError('INTERNAL_ERROR', 500)));

  expect((await screen.findByRole('alert')).textContent).toContain('Er ging iets mis.');
  expect(screen.queryByRole('list')).toBeNull();
});

test('web-kit-correctheid/AC-6: met refresh toont de verouderd-melding de fout; opnieuw proberen haalt alleen de volgende pagina', async () => {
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

  fireEvent.click(screen.getByRole('button', { name: accountTexts.accounts.more }));

  expect((await screen.findByRole('alert')).textContent).toContain(REFRESH.staleLabel);
  expect(screen.getAllByRole('button', { name: uiTexts.retry })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: uiTexts.retry }));

  await screen.findByText('Cor');
  expect(calls).toStrictEqual([0, 1, 1]);
});
