import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec bestandsopslag, deel D (files/AC-37 en het unit-deel van files/AC-38): zoeken en sorteren op /bestanden met een
// gemockte API door de app-router (de echte stack staat in e2e/files-search-sort.spec.ts).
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
const NEW = file('00000000-0000-4000-8000-00000000000c', 'nieuw.pdf');

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

interface Options {
  readonly url?: string;
  // The items per search; a `hold` search stays pending until release() is called.
  readonly answer?: (params: URLSearchParams) => unknown[];
  readonly hold?: (params: URLSearchParams) => boolean;
}

function show({ url = '/bestanden', answer = () => [A, B], hold = () => false }: Options = {}) {
  const calls: URLSearchParams[] = [];
  const release: (() => void)[] = [];
  vi.stubGlobal('fetch', (input: string) => {
    if (input.endsWith('/api/me'))
      return reply(200, { id: 'u1', name: 'Anna de Vries', email: 'a@x.test', role: 'user' });
    const url = new URL(input, 'http://localhost');
    if (url.pathname !== '/api/files') return reply(200, {});
    const params = url.searchParams;
    calls.push(params);
    const response = () => reply(200, { items: answer(params), nextCursor: null });
    if (!hold(params)) return response();
    return new Promise<Response>((resolve) => {
      release.push(() => {
        resolve(new Response(JSON.stringify({ items: answer(params), nextCursor: null }), { status: 200 }));
      });
    });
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
  return { calls, release, router };
}

const search = (router: ReturnType<typeof show>['router']) => new URLSearchParams(router.state.location.searchStr);
const field = () => screen.getByLabelText('Zoeken');
const sort = () => screen.getByLabelText('Sorteren');

test('files/AC-37: typen in "Zoeken" zet q in de URL en de lijst wordt met q opgevraagd', async () => {
  const { calls, router } = show();
  await screen.findByText('offerte.pdf');

  fireEvent.change(field(), { target: { value: 'offerte' } });

  await waitFor(() => {
    expect(search(router).get('q')).toBe('offerte');
  });
  await waitFor(() => {
    expect(calls.some((params) => params.get('q') === 'offerte')).toBe(true);
  });
  expect(screen.getByText('Zoek op bestandsnaam.')).toBeTruthy();
});

test('files/AC-37: "Naam A–Z" onder "Sorteren" zet sort=name-asc in de URL en de lijst wordt met die sortering opgevraagd', async () => {
  const { calls, router } = show();
  await screen.findByText('offerte.pdf');

  fireEvent.change(sort(), { target: { value: 'name-asc' } });

  await waitFor(() => {
    expect(search(router).get('sort')).toBe('name-asc');
  });
  await waitFor(() => {
    expect(calls.some((params) => params.get('sort') === 'name-asc')).toBe(true);
  });
  expect(screen.getByRole('option', { name: 'Nieuwste eerst' })).toBeTruthy();
  expect(screen.getByRole('option', { name: 'Naam A–Z' })).toBeTruthy();
});

test('files/AC-37: /bestanden?q=offerte&sort=name-asc toont beide waarden in de werkbalk en vraagt de lijst met beide op', async () => {
  const { calls } = show({ url: '/bestanden?q=offerte&sort=name-asc' });
  await screen.findByText('offerte.pdf');

  expect(field()).toHaveProperty('value', 'offerte');
  expect(sort()).toHaveProperty('value', 'name-asc');
  expect(calls.length).toBeGreaterThan(0);
  for (const params of calls) {
    expect(params.get('q')).toBe('offerte');
    expect(params.get('sort')).toBe('name-asc');
  }
});

test('files/AC-37: terwijl de nieuwe lijst laadt blijven de oude rijen staan met aria-busy="true" op de tabel', async () => {
  const { release } = show({
    answer: (params) => (params.get('sort') === 'name-asc' ? [NEW] : [A, B]),
    hold: (params) => params.get('sort') === 'name-asc',
  });
  await screen.findByText('offerte.pdf');
  expect(screen.getByRole('table').getAttribute('aria-busy')).not.toBe('true');

  fireEvent.change(sort(), { target: { value: 'name-asc' } });

  await waitFor(() => {
    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
  });
  expect(screen.getByText('offerte.pdf')).toBeTruthy();
  expect(screen.getByText('factuur.pdf')).toBeTruthy();

  release.forEach((done) => {
    done();
  });
  expect(await screen.findByText('nieuw.pdf')).toBeTruthy();
  expect(screen.queryByText('offerte.pdf')).toBeNull();
  expect(screen.getByRole('table').getAttribute('aria-busy')).not.toBe('true');
});

test('files/AC-37: "Nieuwste eerst" haalt sort uit de URL en "Filters wissen" haalt q weg en houdt sort', async () => {
  const { router } = show({ url: '/bestanden?q=offerte&sort=name-asc' });
  await screen.findByText('offerte.pdf');

  fireEvent.click(screen.getByRole('button', { name: 'Filters wissen' }));
  await waitFor(() => {
    expect(search(router).has('q')).toBe(false);
  });
  expect(search(router).get('sort')).toBe('name-asc');
  expect(field()).toHaveProperty('value', '');

  fireEvent.change(sort(), { target: { value: 'nieuwste' } });
  await waitFor(() => {
    expect(search(router).has('sort')).toBe(false);
  });
});

test('files/AC-38: een zoekopdracht zonder resultaat toont "Geen bestanden gevonden. Pas je zoekopdracht aan." en niet "Je hebt nog geen bestanden."', async () => {
  show({ url: '/bestanden?q=zzz', answer: () => [] });

  expect(await screen.findByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toBeTruthy();
  expect(screen.queryByText('Je hebt nog geen bestanden.')).toBeNull();
});

test('files/AC-38: zonder bestanden en zonder q toont de pagina "Je hebt nog geen bestanden."', async () => {
  show({ answer: () => [] });

  expect(await screen.findByText('Je hebt nog geen bestanden.')).toBeTruthy();
  expect(screen.queryByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toBeNull();
});
