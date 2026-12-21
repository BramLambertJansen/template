import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec bestandsopslag part D (files/AC-37, files/AC-38): search and sort on /bestanden with a mocked API and a memory
// history; the real flow is in e2e/files-search-sort.spec.ts.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const file = {
  id: '00000000-0000-4000-8000-00000000000a',
  filename: 'offerte.pdf',
  contentType: 'application/pdf',
  sizeBytes: 1024,
  createdAt: '2026-11-30T10:00:00Z',
};

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

// `empty`: the list answers without rows. Returns the list requests (as URLSearchParams) and the router.
function show(url: string, { empty = false } = {}) {
  const requests: URLSearchParams[] = [];
  vi.stubGlobal('fetch', (input: string) => {
    if (input.endsWith('/api/me'))
      return reply(200, { id: 'u1', name: 'Anna de Vries', email: 'a@x.test', role: 'user' });
    if (input.startsWith('/api/files')) requests.push(new URL(input, 'http://localhost').searchParams);
    return reply(200, { items: empty ? [] : [file], nextCursor: null });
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
  return { requests, router };
}

const lastRequest = (requests: readonly URLSearchParams[]) => requests.at(-1);

test('files/AC-37: typen in "Zoeken" zet q in de URL en de lijst vraagt GET /api/files met q', async () => {
  const { requests, router } = show('/bestanden');
  await screen.findByText('offerte.pdf');

  fireEvent.change(screen.getByLabelText('Zoeken'), { target: { value: 'offerte' } });

  await waitFor(() => {
    expect(router.state.location.search).toMatchObject({ q: 'offerte' });
    expect(lastRequest(requests)?.get('q')).toBe('offerte');
  });
});

test('files/AC-37: "Naam A–Z" in "Sorteren" zet sort in de URL en de lijst vraagt GET /api/files met sort=name-asc', async () => {
  const { requests, router } = show('/bestanden');
  await screen.findByText('offerte.pdf');

  fireEvent.change(screen.getByLabelText('Sorteren'), { target: { value: 'name-asc' } });

  await waitFor(() => {
    expect(router.state.location.search).toMatchObject({ sort: 'name-asc' });
    expect(lastRequest(requests)?.get('sort')).toBe('name-asc');
  });
});

test('files/AC-37: /bestanden?q=x&sort=name-asc vult beide velden en de lijst vraagt met beide', async () => {
  const { requests } = show('/bestanden?q=x&sort=name-asc');
  await screen.findByText('offerte.pdf');

  expect(screen.getByLabelText('Zoeken')).toHaveProperty('value', 'x');
  expect(screen.getByLabelText('Sorteren')).toHaveProperty('value', 'name-asc');
  expect(lastRequest(requests)?.get('q')).toBe('x');
  expect(lastRequest(requests)?.get('sort')).toBe('name-asc');
});

test('files/AC-37: een onbekende sort in de URL wordt "Nieuwste eerst" zonder foutpagina', async () => {
  show('/bestanden?sort=onzin');
  await screen.findByText('offerte.pdf');

  expect(screen.getByLabelText('Sorteren')).toHaveProperty('value', 'nieuwste');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('heading', { level: 1, name: 'Bestanden' })).toBeTruthy();
});

test('files/AC-38: een zoekopdracht zonder resultaat toont "Geen bestanden gevonden. Pas je zoekopdracht aan." en niet "Je hebt nog geen bestanden."', async () => {
  show('/bestanden?q=bestaatniet', { empty: true });

  expect(await screen.findByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toBeTruthy();
  expect(screen.queryByText('Je hebt nog geen bestanden.')).toBeNull();
});

test('files/AC-38: een lege lijst zonder zoekopdracht houdt "Je hebt nog geen bestanden."', async () => {
  show('/bestanden', { empty: true });

  expect(await screen.findByText('Je hebt nog geen bestanden.')).toBeTruthy();
  expect(screen.queryByText('Geen bestanden gevonden. Pas je zoekopdracht aan.')).toBeNull();
});
