import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec bestandsopslag, part D (files/AC-36, files/AC-37): search and sort on /bestanden with the real app router (memory
// history) and a stubbed API; the real flow is in e2e/files-search-sort.spec.ts.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const file = (id: string, filename: string) => ({
  id,
  filename,
  contentType: 'application/pdf',
  sizeBytes: 1024,
  createdAt: '2026-11-30T10:00:00Z',
});
const A = file('00000000-0000-4000-8000-00000000000a', 'offerte.pdf');
const B = file('00000000-0000-4000-8000-00000000000b', 'factuur.pdf');

interface Setup {
  readonly entry?: string;
  readonly items?: readonly ReturnType<typeof file>[];
  readonly nextCursor?: string | null;
}

function show({ entry = '/bestanden', items = [A, B], nextCursor = null }: Setup = {}) {
  const lists: URL[] = [];
  vi.stubGlobal('fetch', (input: string) => {
    if (input.endsWith('/api/me')) {
      return Promise.resolve(
        new Response(JSON.stringify({ id: 'u1', name: 'Anna de Vries', email: 'a@x.test', role: 'user' })),
      );
    }
    lists.push(new URL(input, 'http://localhost'));
    return Promise.resolve(new Response(JSON.stringify({ items, nextCursor })));
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [entry] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  return { lists, router };
}

const searchField = () => screen.findByLabelText('Zoeken');
const sortSelect = () => screen.findByLabelText('Sorteren');
const expectSort = async (value: string) => {
  expect(await sortSelect()).toHaveProperty('value', value);
};

test('files/AC-36: typing in "Zoeken" puts q in the URL and in the list call', async () => {
  const { lists, router } = show();
  await screen.findByText('offerte.pdf');

  fireEvent.change(await searchField(), { target: { value: 'off' } });

  await waitFor(() => {
    expect(router.state.location.search).toMatchObject({ q: 'off' });
  });
  await waitFor(() => {
    expect(lists.some((url) => url.searchParams.get('q') === 'off')).toBe(true);
  });
});

test('files/AC-36: picking "Naam A–Z" under "Sorteren" puts sort=name-asc in the URL and in the list call', async () => {
  const { lists, router } = show();
  await screen.findByText('offerte.pdf');
  await expectSort('newest');
  expect(router.state.location.search).not.toHaveProperty('sort');

  fireEvent.change(await sortSelect(), { target: { value: 'name-asc' } });

  await waitFor(() => {
    expect(router.state.location.search).toMatchObject({ sort: 'name-asc' });
  });
  await waitFor(() => {
    expect(lists.some((url) => url.searchParams.get('sort') === 'name-asc')).toBe(true);
  });
  expect(screen.getByRole('option', { name: 'Nieuwste eerst' })).toBeTruthy();
  expect(screen.getByRole('option', { name: 'Naam A–Z' })).toBeTruthy();
  expect(screen.getByText('Zoek op bestandsnaam.')).toBeTruthy();
});

test('files/AC-36: opening /bestanden?q=x&sort=name-asc shows the field and the select with those values and calls the API with them', async () => {
  const { lists } = show({ entry: '/bestanden?q=x&sort=name-asc' });

  expect(await searchField()).toHaveProperty('value', 'x');
  await expectSort('name-asc');
  await screen.findByText('offerte.pdf');
  expect(lists.some((url) => url.searchParams.get('q') === 'x' && url.searchParams.get('sort') === 'name-asc')).toBe(
    true,
  );
});

test('files/AC-36: an invalid sort in the URL shows the default "Nieuwste eerst" without an error page', async () => {
  const { lists } = show({ entry: '/bestanden?sort=nieuwste' });

  await screen.findByText('offerte.pdf');
  await expectSort('newest');
  expect(screen.getByRole('heading', { level: 1, name: 'Bestanden' })).toBeTruthy();
  expect(lists.every((url) => !url.searchParams.has('sort'))).toBe(true);
});

test('files/AC-36: "Filters wissen" is shown while q is set and removes q but keeps sort', async () => {
  const { router } = show({ entry: '/bestanden?q=x&sort=name-asc' });
  await screen.findByText('offerte.pdf');

  fireEvent.click(screen.getByRole('button', { name: 'Filters wissen' }));

  await waitFor(() => {
    expect({ ...router.state.location.search }).toStrictEqual({ sort: 'name-asc' });
  });
  expect(await searchField()).toHaveProperty('value', '');
  expect(screen.queryByRole('button', { name: 'Filters wissen' })).toBeNull();
});

test('files/AC-36: "Filters wissen" is not shown without a search', async () => {
  show();
  await screen.findByText('offerte.pdf');
  expect(screen.queryByRole('button', { name: 'Filters wissen' })).toBeNull();
});

test.each([
  [null, '2 bestanden getoond.'],
  ['volgende', '2 bestanden getoond. Er zijn er meer.'],
])('files/AC-36: after the answer the polite live line reads the count (cursor %s)', async (nextCursor, text) => {
  show({ nextCursor });

  const line = await screen.findByText(text);
  expect(line.getAttribute('aria-live')).toBe('polite');
});

test('files/AC-37: a search without results shows "Geen bestanden gevonden. Pas je zoekopdracht aan." and not the first-use text', async () => {
  show({ entry: '/bestanden?q=zzz', items: [] });

  expect(await screen.findByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toBeTruthy();
  expect(screen.queryByText('Je hebt nog geen bestanden.')).toBeNull();
});

test('files/AC-37: no search and no files keeps "Je hebt nog geen bestanden."', async () => {
  show({ items: [] });

  expect(await screen.findByText('Je hebt nog geen bestanden.')).toBeTruthy();
  expect(screen.queryByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toBeNull();
});
