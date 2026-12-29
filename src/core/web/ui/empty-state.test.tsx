import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { AsyncView } from './async-view.tsx';
import { Button } from './button.tsx';
import { EmptyState } from './empty-state.tsx';
import { ErrorTextsProvider } from './error-texts.tsx';
import { StatusBadge, type StatusBadgeProps } from './status-badge.tsx';

afterEach(cleanup);

function Example({ action, custom }: { action: () => void; custom: boolean }) {
  const query = useQuery({ queryKey: ['empty'], queryFn: () => Promise.resolve<string[]>([]) });
  return (
    <AsyncView
      query={query}
      isEmpty={(items) => items.length === 0}
      emptyText="No data."
      emptyContent={
        custom ? (
          <EmptyState title="Empty" description="Explanation" action={<Button onClick={action}>Versturen</Button>} />
        ) : undefined
      }
    >
      {(items) => <p>{items.join(',')}</p>}
    </AsyncView>
  );
}

// ui-kit-basics/AC-7
test('AC-7: a custom EmptyState replaces only the empty outcome and runs only the supplied action', async () => {
  const action = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ErrorTextsProvider texts={{}}>
        <Example action={action} custom />
      </ErrorTextsProvider>
    </QueryClientProvider>,
  );
  expect(action).not.toHaveBeenCalled();
  expect(await screen.findByText('Empty')).toBeDefined();
  expect(screen.getByText('Explanation')).toBeDefined();
  expect(screen.queryByText('No data.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(action).toHaveBeenCalledTimes(1);
});

// ui-kit-basics/AC-7
test('AC-7: the existing empty text stays available without custom content', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ErrorTextsProvider texts={{}}>
        <Example action={() => undefined} custom={false} />
      </ErrorTextsProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('No data.')).toBeDefined();
  expect(screen.queryByRole('button')).toBeNull();
});

test('EmptyState without an action or explanation invents no text or control', () => {
  const view = render(<EmptyState title="No data." />);
  expect(view.container.textContent).toBe('No data.');
  expect(screen.queryByRole('button')).toBeNull();
});

test.each<NonNullable<StatusBadgeProps['tone']>>(['neutral', 'accent', 'destructive'])(
  'AC-6: badge %s has supplied text without a meaning that depends on color',
  (tone) => {
    render(<StatusBadge tone={tone}>Aangeleverde status</StatusBadge>);
    expect(screen.getByText('Supplied status').tagName).toBe('SPAN');
    expect(screen.queryByRole('button')).toBeNull();
  },
);
