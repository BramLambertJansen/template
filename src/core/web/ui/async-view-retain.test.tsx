import { QueryClient, QueryClientProvider, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { uiTexts } from '../copy/ui.ts';
import { ApiError } from '../lib/api-client.ts';
import { AsyncView } from './async-view.tsx';
import { Button } from './button.tsx';
import { Input } from './input.tsx';

// A failed background refresh keeps the content by default (without the prop refresh).
afterEach(cleanup);

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });

function Example({ load }: { load: () => Promise<string[]> }) {
  const query = useQuery({ queryKey: ['retain'], queryFn: load, initialData: ['Anna'] });
  return (
    <>
      <Button onClick={() => void query.refetch()}>Verversen</Button>
      <AsyncView query={query}>
        {(data) => (
          <div>
            <p>{data.join(', ')}</p>
            <Input aria-label="Notitie" defaultValue="" />
          </div>
        )}
      </AsyncView>
    </>
  );
}

const failures = [
  ['een 500', new ApiError('INTERNAL_ERROR', 500, 'req-500')],
  ['een netwerkfout', new TypeError('fetch failed')],
  ['een 429', new ApiError('RATE_LIMITED', 429)],
] as const;

for (const [name, error] of failures) {
  test(`${name} houdt dezelfde invoer met getypte tekst; opnieuw proberen wist de melding`, async () => {
    let fails = true;
    render(
      <QueryClientProvider client={client()}>
        <Example load={() => (fails ? Promise.reject(error) : Promise.resolve(['Bert']))} />
      </QueryClientProvider>,
    );
    const input = screen.getByLabelText('Notitie');
    fireEvent.change(input, { target: { value: 'Bewaren' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verversen' }));

    const message = await screen.findByText(new RegExp(uiTexts.refreshFailed.replaceAll('.', String.raw`\.`)));
    const alert = message.closest('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(screen.getByLabelText('Notitie')).toBe(input);
    expect(screen.getByDisplayValue('Bewaren')).toBe(input);
    // The only status element comes from the copy button of the error reference.
    if (error instanceof ApiError && error.requestId !== null) expect(alert?.textContent).toContain(error.requestId);
    else expect(screen.queryByRole('status')).toBeNull();

    fails = false;
    fireEvent.click(screen.getByRole('button', { name: uiTexts.retry }));
    await screen.findByText('Bert');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Notitie')).toBe(input);
  });
}

function Pages({ load }: { load: (page: number) => Promise<{ item: string; next: number | null }> }) {
  const query = useInfiniteQuery({
    queryKey: ['retain-pages'],
    queryFn: ({ pageParam }) => load(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last) => last.next,
  });
  return (
    <>
      <Button onClick={() => void query.fetchNextPage()}>Volgende pagina</Button>
      <AsyncView query={query}>{(data) => <p>{data.pages.map((page) => page.item).join(', ')}</p>}</AsyncView>
    </>
  );
}

test('een mislukte volgende pagina toont alleen de eigen melding', async () => {
  const load = (page: number) =>
    page === 0 ? Promise.resolve({ item: 'Anna', next: 1 }) : Promise.reject(new ApiError('INTERNAL_ERROR', 500));
  render(
    <QueryClientProvider client={client()}>
      <Pages load={load} />
    </QueryClientProvider>,
  );
  await screen.findByText('Anna');
  fireEvent.click(screen.getByRole('button', { name: 'Volgende pagina' }));

  await waitFor(() => {
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
  expect(screen.getByRole('alert').textContent).toContain(uiTexts.loadMoreFailed);
});
