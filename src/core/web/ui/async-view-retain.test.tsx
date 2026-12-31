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
      <Button onClick={() => void query.refetch()}>Refresh</Button>
      <AsyncView query={query}>
        {(data) => (
          <div>
            <p>{data.join(', ')}</p>
            <Input aria-label="Note" defaultValue="" />
          </div>
        )}
      </AsyncView>
    </>
  );
}

const failures = [
  ['a 500', new ApiError('INTERNAL_ERROR', 500, 'req-500')],
  ['a network error', new TypeError('fetch failed')],
  ['a 429', new ApiError('RATE_LIMITED', 429)],
] as const;

for (const [name, error] of failures) {
  test(`${name} keeps the same input with typed text; trying again clears the notice`, async () => {
    let fails = true;
    render(
      <QueryClientProvider client={client()}>
        <Example load={() => (fails ? Promise.reject(error) : Promise.resolve(['Bert']))} />
      </QueryClientProvider>,
    );
    const input = screen.getByLabelText('Note');
    fireEvent.change(input, { target: { value: 'Keep' } });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

    const message = await screen.findByText(new RegExp(uiTexts.refreshFailed.replaceAll('.', String.raw`\.`)));
    const alert = message.closest('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(screen.getByLabelText('Note')).toBe(input);
    expect(screen.getByDisplayValue('Keep')).toBe(input);
    // The only status element comes from the copy button of the error reference.
    if (error instanceof ApiError && error.requestId !== null) expect(alert?.textContent).toContain(error.requestId);
    else expect(screen.queryByRole('status')).toBeNull();

    fails = false;
    fireEvent.click(screen.getByRole('button', { name: uiTexts.retry }));
    await screen.findByText('Bert');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Note')).toBe(input);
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
      <Button onClick={() => void query.fetchNextPage()}>Fetch more rows</Button>
      <AsyncView query={query}>{(data) => <p>{data.pages.map((page) => page.item).join(', ')}</p>}</AsyncView>
    </>
  );
}

test('a failed next page shows only its own notice', async () => {
  const load = (page: number) =>
    page === 0 ? Promise.resolve({ item: 'Anna', next: 1 }) : Promise.reject(new ApiError('INTERNAL_ERROR', 500));
  render(
    <QueryClientProvider client={client()}>
      <Pages load={load} />
    </QueryClientProvider>,
  );
  await screen.findByText('Anna');
  fireEvent.click(screen.getByRole('button', { name: 'Fetch more rows' }));

  await waitFor(() => {
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
  expect(screen.getByRole('alert').textContent).toContain(uiTexts.loadMoreFailed);
});
