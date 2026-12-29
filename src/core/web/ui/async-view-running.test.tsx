import { uiTexts } from '../copy/ui.ts';
import { QueryClient, QueryClientProvider, useInfiniteQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ApiError } from '../lib/api-client.ts';
import { AsyncView } from './async-view.tsx';
import { Button } from './button.tsx';

// The notice of a failed fetch must not change while the next fetch is still running (#1657).
afterEach(cleanup);

interface Page {
  readonly item: string;
  readonly next: number | null;
}

function Pages({ load }: { load: (page: number) => Promise<Page> }) {
  const query = useInfiniteQuery({
    queryKey: ['running'],
    queryFn: ({ pageParam }) => load(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last) => last.next,
    retry: false,
  });
  return (
    <>
      <Button onClick={() => void query.refetch()}>Verversen</Button>
      <Button onClick={() => void query.fetchNextPage()}>Volgende pagina</Button>
      <p>{query.isFetching ? 'fetching' : 'idle'}</p>
      <AsyncView query={query}>{(data) => <p>{data.pages.map((page) => page.item).join(', ')}</p>}</AsyncView>
    </>
  );
}

const FIRST: Page = { item: 'Anna', next: 1 };
const never = () => new Promise<Page>(() => undefined);

async function show(load: (page: number) => Promise<Page>) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Pages load={load} />
    </QueryClientProvider>,
  );
  await screen.findByText('Anna');
}

async function startFetch(button: string) {
  fireEvent.click(screen.getByRole('button', { name: button }));
  await screen.findByText('fetching');
}

test('A refresh that runs after a next page failed with a 4xx keeps the list and "Meer laden is niet gelukt."', async () => {
  let refreshing = false;
  await show((page) => {
    if (page !== 0) return Promise.reject(new ApiError('FORBIDDEN', 403));
    return refreshing ? never() : Promise.resolve(FIRST);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Volgende pagina' }));
  await screen.findByText(new RegExp(uiTexts.loadMoreFailed.replaceAll('.', String.raw`\.`)));

  refreshing = true;
  await startFetch('Verversen');

  expect(screen.getByText('Anna')).toBeDefined();
  expect(screen.getByRole('alert').textContent).toContain(uiTexts.loadMoreFailed);
  // Trying again now would cancel the refresh.
  expect(screen.getByRole('button', { name: uiTexts.retry }).getAttribute('aria-disabled')).toBe('true');
});

test('A next page that loads after a failed refresh keeps "Verversen is niet gelukt."', async () => {
  let fails = false;
  await show((page) => {
    if (page !== 0) return never();
    return fails ? Promise.reject(new ApiError('INTERNAL_ERROR', 500)) : Promise.resolve(FIRST);
  });
  fails = true;
  fireEvent.click(screen.getByRole('button', { name: 'Verversen' }));
  await screen.findByText(new RegExp(uiTexts.refreshFailed.replaceAll('.', String.raw`\.`)));
  await waitFor(() => {
    expect(screen.getByText('idle')).toBeDefined();
  });

  await startFetch('Volgende pagina');

  expect(screen.getByText('Anna')).toBeDefined();
  expect(screen.getByRole('alert').textContent).toContain(uiTexts.refreshFailed);
});
