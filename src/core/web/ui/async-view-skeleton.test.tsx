import { uiTexts } from '../copy/ui.ts';
import { QueryClient, QueryClientProvider, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { AsyncView } from './async-view.tsx';

// Spec loading-and-messages: AsyncView while loading, with a skeleton and a status for a screen reader.
afterEach(cleanup);

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const never = () => new Promise<string[]>(() => undefined);

const barsAfter = (status: HTMLElement) => status.nextElementSibling?.querySelectorAll('[data-skeleton-bar]').length;

function Pending({ skeleton }: { readonly skeleton?: React.ReactNode }) {
  const [renders, setRenders] = useState(0);
  const query = useQuery({ queryKey: ['pending'], queryFn: never });
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setRenders((count) => count + 1);
        }}
      >
        {`render ${String(renders)}`}
      </button>
      <AsyncView query={query} {...(skeleton === undefined ? {} : { skeleton })}>
        {() => null}
      </AsyncView>
    </>
  );
}

const show = (node: React.ReactNode, queryClient = client()) =>
  render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>);

describe('loading-and-messages: AsyncView while loading', () => {
  test('loading-and-messages/AC-20: one status with the loading text, the same element when the parent renders again', () => {
    show(<Pending />);
    const status = screen.getByRole('status');

    expect(status.textContent).toBe(uiTexts.loading);
    expect(status.classList.contains('sr-only')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'render 0' }));
    fireEvent.click(screen.getByRole('button', { name: 'render 1' }));
    expect(screen.getByRole('button', { name: 'render 2' })).toBeDefined();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe(uiTexts.loading);
  });

  test('loading-and-messages/AC-21: without skeleton three lines show', () => {
    show(<Pending />);
    const status = screen.getByRole('status');

    expect(status.nextElementSibling?.getAttribute('aria-hidden')).toBe('true');
    expect(barsAfter(status)).toBe(3);
    expect(status.parentElement?.children).toHaveLength(2);
  });

  test('loading-and-messages/AC-21: a given skeleton shows and no lines', () => {
    const { container } = show(<Pending skeleton={<div data-own-shape="">shape of the app</div>} />);
    const status = screen.getByRole('status');

    expect(status.nextElementSibling?.getAttribute('data-own-shape')).toBe('');
    expect(status.parentElement?.children).toHaveLength(2);
    expect(container.querySelectorAll('[data-skeleton-bar]')).toHaveLength(0);
  });

  test('loading-and-messages/AC-22: a refetch shows no skeleton and keeps the content', async () => {
    let answers = 0;
    let release: (value: string[]) => void = () => undefined;
    function Refetch() {
      const query = useQuery({
        queryKey: ['list'],
        queryFn: () => {
          answers += 1;
          if (answers === 1) return Promise.resolve(['Anna']);
          return new Promise<string[]>((resolve) => {
            release = resolve;
          });
        },
      });
      return (
        <>
          <button type="button" onClick={() => void query.refetch()}>
            again
          </button>
          <AsyncView query={query} skeleton={<div data-own-shape="" />}>
            {(items) => <p>{items.join()}</p>}
          </AsyncView>
        </>
      );
    }
    const { container } = show(<Refetch />);
    const content = await screen.findByText('Anna');

    fireEvent.click(screen.getByRole('button', { name: 'again' }));
    await waitFor(() => {
      expect(answers).toBe(2);
    });
    expect(screen.getByText('Anna')).toBe(content);
    expect(container.querySelectorAll('[data-own-shape], [data-skeleton-bar]')).toHaveLength(0);
    await act(async () => {
      release(['Bert']);
      await Promise.resolve();
    });
    await screen.findByText('Bert');
    expect(content.isConnected).toBe(true);
  });

  test('loading-and-messages/AC-22: a next page that loads shows no skeleton and keeps the content', async () => {
    let asked = 0;
    function More() {
      const query = useInfiniteQuery({
        queryKey: ['pages'],
        initialPageParam: 1,
        getNextPageParam: () => 2,
        queryFn: ({ pageParam }) => {
          asked += 1;
          return pageParam === 1 ? Promise.resolve('Anna') : new Promise<string>(() => undefined);
        },
      });
      return (
        <>
          <button type="button" onClick={() => void query.fetchNextPage()}>
            more
          </button>
          <AsyncView query={query} skeleton={<div data-own-shape="" />}>
            {(data) => <p>{data.pages.join()}</p>}
          </AsyncView>
        </>
      );
    }
    const { container } = show(<More />);
    const content = await screen.findByText('Anna');

    fireEvent.click(screen.getByRole('button', { name: 'more' }));
    await waitFor(() => {
      expect(asked).toBe(2);
    });
    expect(screen.getByText('Anna')).toBe(content);
    expect(container.querySelectorAll('[data-own-shape], [data-skeleton-bar]')).toHaveLength(0);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
