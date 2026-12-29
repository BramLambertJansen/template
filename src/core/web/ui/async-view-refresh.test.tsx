import { uiTexts } from '../copy/ui.ts';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ApiError } from '../lib/api-client.ts';
import { AsyncView } from './async-view.tsx';
import { Button } from './button.tsx';
import { Input } from './input.tsx';

afterEach(cleanup);
function Example({ load, retain }: { load: () => Promise<string[]>; retain: boolean }) {
  const query = useQuery({
    queryKey: ['refresh'],
    queryFn: load,
    initialData: ['Anna'],
    staleTime: Infinity,
    retry: false,
  });
  return (
    <>
      <Button onClick={() => void query.refetch()}>Verversen</Button>
      <AsyncView
        query={query}
        {...(retain ? { refresh: { refreshingLabel: 'Refreshing…', staleLabel: 'May be out of date.' } } : {})}
      >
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
function show(load: () => Promise<string[]>, retain = true) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Example load={load} retain={retain} />
    </QueryClientProvider>,
  );
}

test('refreshing and an error keep the same content and input; retry replaces the data without a remount', async () => {
  let fail: (error: Error) => void = () => undefined;
  let calls = 0;
  show(() => {
    calls += 1;
    return calls === 1
      ? new Promise<string[]>((_, reject) => {
          fail = reject;
        })
      : Promise.resolve(['Bert']);
  });
  const input = screen.getByLabelText('Note');
  fireEvent.change(input, { target: { value: 'Keep' } });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await screen.findByText('Refreshing…');
  expect(screen.getByText('Anna')).toBeDefined();
  act(() => {
    fail(new Error('SELECT secret'));
  });
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('May be out of date.');
  expect(alert.textContent).not.toContain('SELECT');
  expect(screen.getByLabelText('Note')).toBe(input);
  expect(screen.getByDisplayValue('Keep')).toBe(input);
  fireEvent.click(screen.getByRole('button', { name: uiTexts.retry }));
  await screen.findByText('Bert');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByDisplayValue('Keep')).toBe(input);
});

for (const status of [401, 403, 404, 422]) {
  test(`existing data disappears on HTTP ${String(status)}, also with the keep option`, async () => {
    show(() => Promise.reject(new ApiError('FORBIDDEN', status)));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByRole('alert');
    expect(screen.queryByText('Anna')).toBeNull();
    expect(screen.queryByLabelText('Note')).toBeNull();
  });
}

test('without opt-in the data stays on a server error, with a notice above it', async () => {
  show(() => Promise.reject(new ApiError('INTERNAL_ERROR', 500)), false);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await screen.findByRole('alert');
  expect(screen.getByText('Anna')).toBeDefined();
});
