import { uiTexts } from '../copy/ui.ts';
import { accountTexts } from '../copy/account.ts';
import { QueryClient, QueryClientProvider, useInfiniteQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ApiError } from '../lib/api-client.ts';
import { AsyncView } from './async-view.tsx';
import { Button } from './button.tsx';

// resource-generator/AC-6: protection test of existing behaviour the list template relies on. A failed "Meer laden"
// (HTTP 500) keeps the rows of the first page and shows the notice with "Opnieuw proberen".

afterEach(cleanup);

interface Page {
  readonly items: readonly string[];
  readonly next: number | null;
}

function Example({ load }: { load: (page: number) => Promise<Page> }) {
  const query = useInfiniteQuery({
    queryKey: ['meer-laden'],
    queryFn: ({ pageParam }) => load(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last) => last.next,
    retry: false,
  });
  return (
    <AsyncView
      query={query}
      refresh={{ refreshingLabel: 'Lijst bijwerken…', staleLabel: 'De lijst is mogelijk niet bijgewerkt.' }}
    >
      {(data) => (
        <div>
          <ul>
            {data.pages
              .flatMap((page) => page.items)
              .map((item) => (
                <li key={item}>{item}</li>
              ))}
          </ul>
          <Button onClick={() => void query.fetchNextPage()}>{accountTexts.accounts.more}</Button>
        </div>
      )}
    </AsyncView>
  );
}

test('resource-generator/AC-6: een 500 bij Meer laden laat de rijen van pagina 1 staan, met melding en Opnieuw proberen', async () => {
  const load = (page: number): Promise<Page> =>
    page === 0
      ? Promise.resolve({ items: ['Anna', 'Bert'], next: 1 })
      : Promise.reject(new ApiError('INTERNAL_ERROR', 500));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Example load={load} />
    </QueryClientProvider>,
  );

  await screen.findByText('Anna');
  fireEvent.click(screen.getByRole('button', { name: accountTexts.accounts.more }));

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('De lijst is mogelijk niet bijgewerkt.');
  expect(screen.getByRole('button', { name: uiTexts.retry })).toBeDefined();
  expect(screen.getByText('Anna')).toBeDefined();
  expect(screen.getByText('Bert')).toBeDefined();
});
