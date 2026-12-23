import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec bestandsopslag, part D: search and sort on /bestanden with a mocked API (the real flow is in e2e).
const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  if (original === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  else Object.defineProperty(HTMLDialogElement.prototype, 'showModal', original);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const EMPTY = 'Je hebt nog geen bestanden.';
const NOTHING = 'Geen bestanden gevonden. Pas je zoekopdracht aan.';
const LOADING = 'Bezig met laden…';

const file = (id: string, filename: string) => ({
  id: `00000000-0000-4000-8000-00000000000${id}`,
  filename,
  contentType: 'application/pdf',
  sizeBytes: 1024,
  createdAt: '2026-11-30T10:00:00Z',
});
// In the order "newest first".
const FILES = [file('a', 'offerte.pdf'), file('b', 'factuur.pdf'), file('c', 'offerte-oud.pdf')];

const reply = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status });

interface Options {
  readonly url?: string;
  readonly files?: typeof FILES;
  // The answer to this search waits until release() is called.
  readonly hold?: string;
  readonly more?: boolean;
}

function show({ url = '/bestanden', files = FILES, hold, more = false }: Options = {}) {
  const calls: URLSearchParams[] = [];
  let stored = [...files];
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const { pathname, searchParams } = new URL(input, 'http://app.test');
    if (pathname === '/api/me') return reply(200, { id: 'u1', name: 'Anna', email: 'a@x.test', role: 'user' });
    if (init.method === 'DELETE') {
      stored = stored.filter((item) => !pathname.endsWith(item.id));
      return reply(200, null);
    }
    calls.push(searchParams);
    const q = searchParams.get('q');
    if (q !== null && q === hold) await held;
    const found = stored.filter((item) => q === null || item.filename.includes(q));
    if (searchParams.get('sort') === 'name-asc') found.sort((a, b) => a.filename.localeCompare(b.filename));
    return reply(200, { items: found, nextCursor: more && !searchParams.has('cursor') ? 'c2' : null });
  });
  const queryClient = createQueryClient();
  const history = createMemoryHistory({ initialEntries: [url] });
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={createAppRouter(queryClient, history)} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  return { calls, history, release };
}

const searchField = () => screen.findByLabelText<HTMLInputElement>('Zoeken');
const sortField = () => screen.getByLabelText<HTMLSelectElement>('Sorteren');
const type = async (text: string) => fireEvent.change(await searchField(), { target: { value: text } });
const names = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.querySelector('td')?.textContent);

describe('files/AC-37: search and sort in the URL', () => {
  test('files/AC-37: typing puts q in the URL after a pause and only matching files show', async () => {
    const { history } = show();
    await screen.findByText('factuur.pdf');
    expect(screen.getByText('Zoek op bestandsnaam.')).toBeTruthy();

    await type('offerte');
    expect(history.location.search).toBe('');

    await waitFor(() => {
      expect(history.location.search).toContain('q=offerte');
    });
    await waitFor(() => {
      expect(screen.queryByText('factuur.pdf')).toBeNull();
    });
    expect(names()).toStrictEqual(['offerte.pdf', 'offerte-oud.pdf']);
  });

  test('files/AC-37: "Naam A–Z" is in the URL, starts at the first page, and Back restores the order', async () => {
    const { calls, history } = show({ more: true });
    await screen.findByText('factuur.pdf');
    expect([...sortField().options].map((option) => option.text)).toStrictEqual(['Nieuwste eerst', 'Naam A–Z']);

    fireEvent.change(sortField(), { target: { value: 'name-asc' } });

    await waitFor(() => {
      expect(names()).toStrictEqual(['factuur.pdf', 'offerte-oud.pdf', 'offerte.pdf']);
    });
    expect(history.location.search).toContain('sort=name-asc');
    const sorted = calls.find((params) => params.get('sort') === 'name-asc');
    expect(sorted?.has('cursor')).toBe(false);

    history.back();
    await waitFor(() => {
      expect(sortField().value).toBe('nieuwste');
    });
    await waitFor(() => {
      expect(names()).toStrictEqual(['offerte.pdf', 'factuur.pdf', 'offerte-oud.pdf']);
    });
  });

  test('files/AC-37: opening a URL with search and sort fills the fields and the list', async () => {
    show({ url: '/bestanden?q=offerte&sort=name-asc' });
    await screen.findByText('offerte.pdf');

    expect((await searchField()).value).toBe('offerte');
    expect(sortField().value).toBe('name-asc');
    expect(names()).toStrictEqual(['offerte-oud.pdf', 'offerte.pdf']);
  });

  test('files/AC-37: ?sort=onzin shows the list with "Nieuwste eerst", without an error', async () => {
    const { calls } = show({ url: '/bestanden?sort=onzin' });
    await screen.findByText('factuur.pdf');

    expect(sortField().value).toBe('nieuwste');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(calls[0]?.get('sort')).not.toBe('onzin');
  });
});

describe('files/AC-38: two empty states', () => {
  test('files/AC-38: without files and without a search, "no files yet"', async () => {
    show({ files: [] });

    expect(await screen.findByText(EMPTY)).toBeTruthy();
    expect(screen.queryByText(NOTHING)).toBeNull();
    expect(await searchField()).toBeTruthy();
  });

  test('files/AC-38: "Filters wissen" empties the search, keeps the order and focuses the search field', async () => {
    const { history } = show({ url: '/bestanden?q=nietbestaand&sort=name-asc' });
    expect(await screen.findByText(NOTHING)).toBeTruthy();
    expect(screen.queryByText(EMPTY)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Filters wissen' }));

    await screen.findByText('factuur.pdf');
    const field = await searchField();
    expect(field.value).toBe('');
    expect(document.activeElement).toBe(field);
    expect(sortField().value).toBe('name-asc');
    expect(history.location.search).toBe('?sort=name-asc');
  });

  test('files/AC-38: after an empty result, a changed search shows only the loading text', async () => {
    const { release } = show({ url: '/bestanden?q=nietbestaand', hold: 'factuur' });
    await screen.findByText(NOTHING);

    await type('factuur');

    expect(await screen.findByText(LOADING)).toBeTruthy();
    expect(screen.queryByText(NOTHING)).toBeNull();
    expect(screen.queryByText(EMPTY)).toBeNull();
    release();
    expect(await screen.findByText('factuur.pdf')).toBeTruthy();
    expect(screen.queryByText(LOADING)).toBeNull();
  });

  test('files/AC-38: deleting the last match shows the empty state after a search and focuses it', async () => {
    show({ url: '/bestanden?q=factuur' });
    fireEvent.click(await screen.findByRole('button', { name: 'Verwijderen' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Bestand verwijderen?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Verwijderen' }));

    const nothing = await screen.findByText(NOTHING);
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.contains(nothing)).toBe(true);
    });
  });
});

describe('files/AC-39: the line above the table', () => {
  test('files/AC-39: one file is singular', async () => {
    show({ url: '/bestanden?q=factuur' });

    const line = await screen.findByText('1 bestand getoond.');
    expect(line.getAttribute('aria-live')).toBe('polite');
  });

  test('files/AC-39: the number of rows, with "Er zijn er meer." if there is a next page', async () => {
    show({ more: true, files: FILES.slice(0, 2) });

    expect(await screen.findByText('2 bestanden getoond. Er zijn er meer.')).toBeTruthy();
  });

  test('files/AC-39: while the rows belong to the previous search: loading text and busy rows', async () => {
    const { release } = show({ hold: 'factuur' });
    await screen.findByText('3 bestanden getoond.');

    await type('factuur');

    expect(await screen.findByText(LOADING)).toBeTruthy();
    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
    for (const button of screen.getAllByRole('button', { name: 'Verwijderen' })) {
      expect(button.getAttribute('aria-disabled')).toBe('true');
    }
    release();
    expect(await screen.findByText('1 bestand getoond.')).toBeTruthy();
  });
});
