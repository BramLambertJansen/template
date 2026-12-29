import { uiTexts } from '#core/web/copy/ui.ts';
import { copy } from '#web/copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec web-kit-correctheid: /bestanden with a mocked API (the real flow is in e2e). jsdom does not know showModal and
// close; the stubs only open and close.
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

const file = (id: string, filename: string) => ({
  id,
  filename,
  contentType: 'application/pdf',
  sizeBytes: 1024,
  createdAt: '2026-11-30T10:00:00Z',
});
const A = file('00000000-0000-4000-8000-00000000000a', 'offerte.pdf');
const B = file('00000000-0000-4000-8000-00000000000b', 'factuur.pdf');
const C = file('00000000-0000-4000-8000-00000000000c', 'contract.pdf');

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

// failNextPage: the second page fails once with a server error that the client does not retry (UPSTREAM_*).
function show({ failNextPage = false } = {}) {
  const calls: string[] = [];
  let nextFails = failNextPage;
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    calls.push(`${method} ${input}`);
    if (input.endsWith('/api/me'))
      return reply(200, { id: 'u1', name: 'Anna de Vries', email: 'a@x.test', role: 'user' });
    if (method === 'DELETE') return reply(500, { code: 'INTERNAL_ERROR', requestId: 'req-del' });
    if (input.includes('cursor=')) {
      if (nextFails) {
        nextFails = false;
        return reply(503, { code: 'UPSTREAM_UNAVAILABLE', requestId: 'req-page' });
      }
      return reply(200, { items: [C], nextCursor: null });
    }
    return reply(200, { items: [A, B], nextCursor: 'c2' });
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ['/bestanden'] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  return calls;
}

async function rowOf(name: string) {
  const cell = await screen.findByText(name);
  const row = cell.closest('tr');
  if (row === null) throw new Error(`geen rij voor ${name}`);
  return within(row);
}

test('web-kit-correctheid/AC-7: een mislukte verwijdering staat in de dialoog; bij een ander bestand is die fout weg', async () => {
  show();
  (await rowOf('offerte.pdf')).getByRole('button', { name: copy.accounts.delete }).click();
  const dialog = await screen.findByRole('alertdialog', { name: copy.files.deleteDialog.title });
  fireEvent.click(within(dialog).getByRole('button', { name: copy.accounts.delete }));

  expect(await within(dialog).findByText('req-del')).toBeTruthy();
  expect(within(dialog).getByText(errorTexts.INTERNAL_ERROR).getAttribute('role')).toBe('alert');

  fireEvent.click(within(dialog).getByRole('button', { name: uiTexts.cancel }));
  (await rowOf('factuur.pdf')).getByRole('button', { name: copy.accounts.delete }).click();
  const again = await screen.findByRole('alertdialog', { name: copy.files.deleteDialog.title });
  expect(within(again).queryByText(errorTexts.INTERNAL_ERROR)).toBeNull();
  expect(within(again).queryByText('req-del')).toBeNull();
});

test('web-kit-correctheid/AC-8: een mislukte "Meer laden" laat de tabel staan; opnieuw proberen haalt alleen de volgende pagina', async () => {
  const calls = show({ failNextPage: true });
  await rowOf('offerte.pdf');
  fireEvent.click(screen.getByRole('button', { name: copy.accounts.more }));

  expect(await screen.findByText('req-page')).toBeTruthy();
  expect(screen.getByText('offerte.pdf')).toBeTruthy();
  expect(screen.getByText('factuur.pdf')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: uiTexts.retry }));

  expect(await screen.findByText('contract.pdf')).toBeTruthy();
  expect(screen.getByText('offerte.pdf')).toBeTruthy();
  const lists = calls.filter((call) => call.startsWith('GET /api/files'));
  expect(lists.filter((call) => !call.includes('cursor='))).toHaveLength(1);
});
