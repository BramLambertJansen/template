import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec bestandsopslag, part D (files/AC-39 to AC-41): search and sort on /bestanden with a mocked API; the real flow is
// in e2e. jsdom does not know showModal and close; the stubs only open and close.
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

const NO_FILES = 'Je hebt nog geen bestanden.';
const NO_MATCH = 'Geen bestanden gevonden. Pas je zoekopdracht aan.';
const LOADING = 'Bezig met laden…';
const WAIT = { timeout: 2000 };

interface FakeFile {
  readonly id: string;
  readonly filename: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly createdAt: string;
}

// Newest first, like the API without sort.
const files = (...names: string[]): FakeFile[] =>
  names.map((filename, index) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    filename,
    contentType: 'application/pdf',
    sizeBytes: 1024,
    createdAt: '2026-11-30T10:00:00Z',
  }));

const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

interface Options {
  readonly url?: string;
  readonly stored?: FakeFile[];
  readonly pageSize?: number;
}

// The fake list filters, sorts and pages like the API. `hold` keeps every list answer back until `release`.
function show({ url = '/bestanden', stored = files('offerte.pdf', 'factuur.pdf'), pageSize = 25 }: Options = {}) {
  let rows = stored;
  const lists: URLSearchParams[] = [];
  let gate = Promise.resolve();
  let open = () => {};
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const request = new URL(input, 'http://localhost');
    if (request.pathname === '/api/me') return reply({ id: 'u1', name: 'Anna', email: 'a@x.test', role: 'user' });
    if (init.method === 'DELETE') {
      rows = rows.filter((row) => !request.pathname.endsWith(row.id));
      return reply(null);
    }
    const params = request.searchParams;
    lists.push(params);
    await gate;
    const q = (params.get('q') ?? '').toLowerCase();
    const found = rows.filter((row) => row.filename.toLowerCase().includes(q));
    if (params.get('sort') === 'name-asc') found.sort((a, b) => a.filename.localeCompare(b.filename));
    const from = Number(params.get('cursor') ?? 0);
    const next = from + pageSize;
    return reply({ items: found.slice(from, next), nextCursor: next < found.length ? String(next) : null });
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
  return {
    lists,
    history,
    urlParams: () => new URLSearchParams(history.location.search),
    hold: () => {
      gate = new Promise<void>((resolve) => {
        open = resolve;
      });
    },
    release: () => {
      open();
    },
  };
}

const searchField = () => screen.findByLabelText<HTMLInputElement>('Zoeken', {}, WAIT);
const sortField = () => screen.getByLabelText<HTMLSelectElement>('Sorteren');
const search = async (value: string) => {
  fireEvent.change(await searchField(), { target: { value } });
};
const sortBy = (value: string) => {
  fireEvent.change(sortField(), { target: { value } });
};
// First cell of every body row.
const shownNames = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[0]?.textContent);
const expectNames = (names: string[]) =>
  waitFor(() => {
    expect(shownNames()).toStrictEqual(names);
  }, WAIT);

async function deleteRow(filename: string): Promise<void> {
  const row = screen.getByText(filename).closest('tr');
  if (row === null) throw new Error(`no row for ${filename}`);
  within(row).getByRole('button', { name: 'Verwijderen' }).click();
  const dialog = await screen.findByRole('alertdialog', { name: 'Bestand verwijderen?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Verwijderen' }));
}

describe('files/AC-39: search and sort in the URL', () => {
  test('files/AC-39: searching and sorting show the result and put q and sort in the URL; back undoes the sort', async () => {
    const page = show({ stored: files('offerte b.pdf', 'factuur.pdf', 'offerte a.pdf') });
    await search('offerte');
    await expectNames(['offerte b.pdf', 'offerte a.pdf']);
    expect(page.urlParams().get('q')).toBe('offerte');
    expect(page.urlParams().get('sort')).toBeNull();
    // A search replaces the history entry.
    expect(page.history.length).toBe(1);

    sortBy('name-asc');
    await expectNames(['offerte a.pdf', 'offerte b.pdf']);
    expect(page.urlParams().get('sort')).toBe('name-asc');
    expect(page.history.length).toBe(2);

    page.history.back();
    await expectNames(['offerte b.pdf', 'offerte a.pdf']);
    expect(sortField().value).toBe('newest');
    expect(page.urlParams().get('q')).toBe('offerte');
  });

  test('files/AC-39: opening a URL with q and sort gives the same field values and list', async () => {
    const page = show({ url: '/bestanden?q=offerte&sort=name-asc', stored: files('offerte b.pdf', 'offerte a.pdf') });
    await screen.findByText('offerte a.pdf', {}, WAIT);

    expect((await searchField()).value).toBe('offerte');
    expect(sortField().value).toBe('name-asc');
    expect([...sortField().options].map((option) => option.textContent)).toStrictEqual(['Nieuwste eerst', 'Naam A–Z']);
    expect(screen.getByText('Zoek op bestandsnaam.')).toBeTruthy();
    expect(shownNames()).toStrictEqual(['offerte a.pdf', 'offerte b.pdf']);
    expect(Object.fromEntries(page.lists[0] ?? [])).toStrictEqual({ q: 'offerte', sort: 'name-asc' });
  });

  test('files/AC-39: an unknown sort in the URL gives the default order without an error', async () => {
    const page = show({ url: '/bestanden?sort=nieuwste' });
    await screen.findByText('offerte.pdf', {}, WAIT);

    expect(sortField().value).toBe('newest');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(page.lists.filter((params) => params.has('sort'))).toStrictEqual([]);
  });

  test('files/AC-39: "Meer laden" continues within the same search and sort, without a cursor in the URL', async () => {
    const page = show({ url: '/bestanden?q=pdf&sort=name-asc', stored: files('b.pdf', 'c.pdf', 'a.pdf'), pageSize: 2 });
    await expectNamesWhenLoaded(['a.pdf', 'b.pdf']);

    fireEvent.click(screen.getByRole('button', { name: 'Meer laden' }));
    await expectNames(['a.pdf', 'b.pdf', 'c.pdf']);
    expect(Object.fromEntries(page.lists.at(-1) ?? [])).toStrictEqual({ q: 'pdf', sort: 'name-asc', cursor: '2' });
    expect(page.urlParams().get('cursor')).toBeNull();
  });

  test('files/AC-39: "Filters wissen" removes q, keeps the sort and puts the focus on the search field', async () => {
    const page = show({ url: '/bestanden?q=offerte&sort=name-asc' });
    await screen.findByText('offerte.pdf', {}, WAIT);

    fireEvent.click(screen.getByRole('button', { name: 'Filters wissen' }));
    await expectNames(['factuur.pdf', 'offerte.pdf']);
    expect(page.urlParams().get('q')).toBeNull();
    expect(page.urlParams().get('sort')).toBe('name-asc');
    expect(document.activeElement).toBe(await searchField());
    expect(screen.queryByRole('button', { name: 'Filters wissen' })).toBeNull();
  });
});

async function expectNamesWhenLoaded(names: string[]): Promise<void> {
  await screen.findByRole('table', {}, WAIT);
  await expectNames(names);
}

describe('files/AC-40: the empty states', () => {
  test('files/AC-40: a search without results shows the search text, not the text for no files', async () => {
    show({ url: '/bestanden?q=niets' });

    expect(await screen.findByText(NO_MATCH, {}, WAIT)).toBeTruthy();
    expect(screen.queryByText(NO_FILES)).toBeNull();
    expect(await searchField()).toBeTruthy();
  });

  test('files/AC-40: without a search and without files it is the other way round, with the toolbar visible', async () => {
    show({ stored: [] });

    expect(await screen.findByText(NO_FILES, {}, WAIT)).toBeTruthy();
    expect(screen.queryByText(NO_MATCH)).toBeNull();
    expect(screen.getByLabelText('Zoeken')).toBeTruthy();
    expect(sortField()).toBeTruthy();
  });

  test('files/AC-40: while the next result loads after an empty result, only the loading text shows', async () => {
    const page = show({ url: '/bestanden?q=niets' });
    await screen.findByText(NO_MATCH, {}, WAIT);

    page.hold();
    await search('offerte');
    expect(await screen.findByText(LOADING, {}, WAIT)).toBeTruthy();
    expect(screen.queryByText(NO_MATCH)).toBeNull();
    expect(screen.queryByText(NO_FILES)).toBeNull();

    page.release();
    await expectNamesWhenLoaded(['offerte.pdf']);
  });
});

describe('files/AC-41: delete, loading and status line', () => {
  test('files/AC-41: deleting the only match keeps the search and focuses the empty state', async () => {
    const page = show({ url: '/bestanden?q=offerte' });
    await screen.findByText('offerte.pdf', {}, WAIT);

    await deleteRow('offerte.pdf');

    const title = await screen.findByText(NO_MATCH, {}, WAIT);
    await waitFor(() => {
      expect(document.activeElement?.contains(title)).toBe(true);
    }, WAIT);
    expect(page.urlParams().get('q')).toBe('offerte');
    expect((await searchField()).value).toBe('offerte');
  });

  test('files/AC-41: with rows left the focus goes to the table', async () => {
    show({ url: '/bestanden?q=pdf' });
    await screen.findByText('offerte.pdf', {}, WAIT);

    await deleteRow('offerte.pdf');

    await waitFor(() => {
      expect(screen.queryByText('offerte.pdf')).toBeNull();
      expect(document.activeElement?.getAttribute('role')).toBe('region');
    }, WAIT);
  });

  test('files/AC-41: the previous rows stay, busy, with the loading text, until the new result is there', async () => {
    const page = show();
    const line = await screen.findByText('2 bestanden getoond.', {}, WAIT);
    expect(line.getAttribute('aria-live')).toBe('polite');

    page.hold();
    await search('offerte');
    await waitFor(() => {
      expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
    }, WAIT);
    expect(screen.getByText(LOADING).getAttribute('aria-live')).toBe('polite');
    expect(shownNames()).toStrictEqual(['offerte.pdf', 'factuur.pdf']);

    page.release();
    expect(await screen.findByText('1 bestand getoond.', {}, WAIT)).toBeTruthy();
    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('false');
  });

  test('files/AC-41: with a next page the status line says there are more', async () => {
    show({ stored: files('a.pdf', 'b.pdf', 'c.pdf'), pageSize: 2 });

    expect(await screen.findByText('2 bestanden getoond. Er zijn er meer.', {}, WAIT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Meer laden' }));
    expect(await screen.findByText('3 bestanden getoond.', {}, WAIT)).toBeTruthy();
  });
});
