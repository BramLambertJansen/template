import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec bestandsopslag, part D (files/AC-36, files/AC-37, component part): search and sort on /bestanden with the real
// router and a mocked API (the real flow is in e2e/files-search.spec.ts). The search value goes through the debounce of
// the toolbar, so the waits are real (no fake timers: the router and the query client use timers of their own).
// Real timers (debounce of 300 ms, router, query client): more than the default 5 s per test on a slow runner.
vi.setConfig({ testTimeout: 20_000 });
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
const ALL = [A, B];

const WAIT = { timeout: 5000 };

interface Mock {
  readonly calls: URL[];
  readonly router: ReturnType<typeof createAppRouter>;
  // Holds the answer for this q until release() is called.
  readonly hold: (q: string) => () => void;
}

function show(url = '/bestanden', { files = ALL }: { files?: typeof ALL } = {}): Mock {
  const calls: URL[] = [];
  const gates = new Map<string, Promise<void>>();
  vi.stubGlobal('fetch', async (input: string) => {
    if (input.endsWith('/api/me')) {
      return new Response(JSON.stringify({ id: 'u1', name: 'Anna de Vries', email: 'a@x.test', role: 'user' }));
    }
    const target = new URL(input, 'http://localhost');
    calls.push(target);
    const q = target.searchParams.get('q');
    if (q !== null) await gates.get(q);
    const items = q === null ? files : files.filter((item) => item.filename.includes(q));
    return new Response(JSON.stringify({ items, nextCursor: q === null && items.length > 0 ? 'c2' : null }));
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [url] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  return {
    calls,
    router,
    hold: (q) => {
      let release = () => {};
      gates.set(
        q,
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      );
      return release;
    },
  };
}

const listCalls = (mock: Mock) => mock.calls.filter((url) => url.pathname === '/api/files');
const lastCall = (mock: Mock) => listCalls(mock).at(-1);
const search = (mock: Mock): unknown => mock.router.state.location.search;
function field(): HTMLInputElement {
  const element = screen.getByLabelText('Zoeken');
  if (!(element instanceof HTMLInputElement)) throw new Error('the search field "Zoeken" is not an input');
  return element;
}
function sortSelect(): HTMLSelectElement {
  const element = screen.getByLabelText('Sorteren');
  if (!(element instanceof HTMLSelectElement)) throw new Error('the sort field "Sorteren" is not a select');
  return element;
}

test('files/AC-36: opening a URL with q and sort=name-asc fills the field and the select and asks the API with those values from the first page', async () => {
  const mock = show('/bestanden?q=fact&sort=name-asc');

  expect(await screen.findByText('factuur.pdf', {}, WAIT)).toBeTruthy();
  expect(screen.queryByText('offerte.pdf')).toBeNull();
  expect(field().value).toBe('fact');
  expect(sortSelect().value).toBe('name-asc');
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toStrictEqual([
    'Nieuwste eerst',
    'Naam A–Z',
  ]);
  const first = listCalls(mock)[0];
  expect(first?.searchParams.get('q')).toBe('fact');
  expect(first?.searchParams.get('sort')).toBe('name-asc');
  expect(first?.searchParams.has('cursor')).toBe(false);
});

test('files/AC-36: typing in "Zoeken" and choosing "Naam A–Z" put q and sort in the URL (the default sort stays out) and the list asks again from the first page', async () => {
  const mock = show();
  await screen.findByText('offerte.pdf', {}, WAIT);
  expect(lastCall(mock)?.searchParams.has('sort')).toBe(false);

  fireEvent.change(field(), { target: { value: 'offerte' } });
  await waitFor(() => {
    expect(search(mock)).toEqual({ q: 'offerte' });
  }, WAIT);
  await waitFor(() => {
    expect(lastCall(mock)?.searchParams.get('q')).toBe('offerte');
  }, WAIT);
  expect(lastCall(mock)?.searchParams.has('cursor')).toBe(false);

  fireEvent.change(sortSelect(), { target: { value: 'name-asc' } });
  await waitFor(() => {
    expect(search(mock)).toEqual({ q: 'offerte', sort: 'name-asc' });
  }, WAIT);
  await waitFor(() => {
    expect(lastCall(mock)?.searchParams.get('sort')).toBe('name-asc');
  }, WAIT);
  expect(lastCall(mock)?.searchParams.get('q')).toBe('offerte');
  expect(lastCall(mock)?.searchParams.has('cursor')).toBe(false);

  fireEvent.change(sortSelect(), { target: { value: 'newest' } });
  // Back to the default: the select shows it and the API calls never carry it (the web schema drops it; the list for
  // this search may come from the query cache, so no new call is needed).
  await waitFor(() => {
    expect(sortSelect().value).toBe('newest');
  }, WAIT);
  expect(listCalls(mock).filter((url) => url.searchParams.get('sort') === 'newest')).toStrictEqual([]);
});

test('files/AC-36: an invalid sort in the URL (also the old nieuwste) becomes the default without an error page', async () => {
  for (const sort of ['nieuwste', 'bogus']) {
    const mock = show(`/bestanden?sort=${sort}`);

    expect(await screen.findByText('offerte.pdf', {}, WAIT)).toBeTruthy();
    expect(sortSelect().value).toBe('newest');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(listCalls(mock)[0]?.searchParams.has('sort')).toBe(false);
    cleanup();
  }
});

test('files/AC-36: "Filters wissen" empties the search and puts the URL back', async () => {
  const mock = show('/bestanden?q=fact');
  await screen.findByText('factuur.pdf', {}, WAIT);

  fireEvent.click(screen.getByRole('button', { name: 'Filters wissen' }));

  await waitFor(() => {
    expect(search(mock)).toEqual({});
  }, WAIT);
  expect(field().value).toBe('');
  expect(await screen.findByText('offerte.pdf', {}, WAIT)).toBeTruthy();
  expect(lastCall(mock)?.searchParams.has('q')).toBe(false);
});

test('files/AC-36: while the answer for a new search loads, the previous rows stay with the table aria-busy and the status line "Bezig met laden…", after it "{n} bestanden getoond."', async () => {
  const mock = show();
  expect(await screen.findByText('2 bestanden getoond. Er zijn er meer.', {}, WAIT)).toBeTruthy();
  const release = mock.hold('offerte');

  fireEvent.change(field(), { target: { value: 'offerte' } });

  const loading = await screen.findByText('Bezig met laden…', {}, WAIT);
  expect(loading.getAttribute('aria-live')).toBe('polite');
  expect(screen.getByText('offerte.pdf').closest('[aria-busy="true"]')).not.toBeNull();
  expect(screen.getByText('factuur.pdf')).toBeTruthy();

  release();

  expect(await screen.findByText('1 bestanden getoond.', {}, WAIT)).toBeTruthy();
  expect(screen.queryByText('factuur.pdf')).toBeNull();
  expect(screen.queryByText('Bezig met laden…')).toBeNull();
  expect(screen.getByText('offerte.pdf').closest('[aria-busy="true"]')).toBeNull();
});

test('files/AC-37: a search term without results shows "Geen bestanden gevonden. Pas je zoekopdracht aan." and not the empty state without a search', async () => {
  show('/bestanden?q=zzz');

  expect(await screen.findByText('Geen bestanden gevonden. Pas je zoekopdracht aan.', {}, WAIT)).toBeTruthy();
  expect(screen.queryByText('Je hebt nog geen bestanden.')).toBeNull();
});

test('files/AC-37: without files and without a search term the page shows "Je hebt nog geen bestanden."', async () => {
  show('/bestanden', { files: [] });

  expect(await screen.findByText('Je hebt nog geen bestanden.', {}, WAIT)).toBeTruthy();
  expect(screen.queryByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toBeNull();
  // The toolbar stays: with a search field the user can still search.
  expect(within(document.body).getByLabelText('Zoeken')).toBeTruthy();
});

test('files/AC-37: the search field and the sort select are reachable by label and keep the keyboard focus while typing', async () => {
  show();
  await screen.findByText('offerte.pdf', {}, WAIT);

  field().focus();
  fireEvent.change(field(), { target: { value: 'fact' } });

  await screen.findByText('1 bestanden getoond.', {}, WAIT);
  expect(document.activeElement).toBe(field());
  expect(screen.getByText('Zoek op bestandsnaam.')).toBeTruthy();
});
