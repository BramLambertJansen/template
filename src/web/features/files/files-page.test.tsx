import { uiTexts } from '#core/web/copy/ui.ts';
import { copy } from '#web/copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Specs web-kit-correctheid and page-buttons: /bestanden with a mocked API (the real flow is in e2e). jsdom does not know showModal and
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
const A = file('00000000-0000-4000-8000-00000000000a', 'quote.pdf');
const B = file('00000000-0000-4000-8000-00000000000b', 'invoice.pdf');

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

const answer = (items: readonly unknown[], page = 1, count = items.length) =>
  reply(200, { items, page, pageSize: 25, total: { count, more: false } });

// deleteWorks: a DELETE takes that file away; without it a DELETE fails with a server error.
function show({ address = '/bestanden', files = [A, B], deleteWorks = false } = {}) {
  const calls: string[] = [];
  let left = files;
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    calls.push(`${method} ${input}`);
    if (input.endsWith('/api/me'))
      return reply(200, { id: 'u1', name: 'Anna Vaughan', email: 'a@x.test', role: 'user' });
    if (method === 'DELETE') {
      if (!deleteWorks) return reply(500, { code: 'INTERNAL_ERROR', requestId: 'req-del' });
      left = left.filter((item) => !input.endsWith(item.id));
      return reply(200, null);
    }
    // Page 2 is asked: 26 files, so that it exists.
    if (input.includes('page=2')) return answer(left, 2, 26);
    return answer(left);
  });
  const queryClient = createQueryClient();
  const history = createMemoryHistory({ initialEntries: [address] });
  const router = createAppRouter(queryClient, history);
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  return { calls, history };
}

async function rowOf(name: string) {
  const cell = await screen.findByText(name);
  const row = cell.closest('tr');
  if (row === null) throw new Error(`no row for ${name}`);
  return within(row);
}

test('web-kit-correctheid/AC-7: a failed deletion is shown in the dialog; for another file that error is gone', async () => {
  show();
  (await rowOf('quote.pdf')).getByRole('button', { name: copy.files.delete }).click();
  const dialog = await screen.findByRole('alertdialog', { name: copy.files.deleteDialog.title });
  fireEvent.click(within(dialog).getByRole('button', { name: copy.files.delete }));

  expect(await within(dialog).findByText('req-del')).toBeTruthy();
  expect(within(dialog).getByText(errorTexts.INTERNAL_ERROR).getAttribute('role')).toBe('alert');

  fireEvent.click(within(dialog).getByRole('button', { name: uiTexts.cancel }));
  (await rowOf('invoice.pdf')).getByRole('button', { name: copy.files.delete }).click();
  const again = await screen.findByRole('alertdialog', { name: copy.files.deleteDialog.title });
  expect(within(again).queryByText(errorTexts.INTERNAL_ERROR)).toBeNull();
  expect(within(again).queryByText('req-del')).toBeNull();
});

// The screen has no search field, so a q in the address must not hide files without saying so.
test('page-buttons/AC-38: /bestanden?q=x&page=2 asks page 2 without q', async () => {
  const { calls, history } = show({ address: '/bestanden?q=x&page=2' });
  await rowOf('quote.pdf');

  expect(calls.filter((call) => call.startsWith('GET /api/files'))).toStrictEqual(['GET /api/files?page=2']);
  expect(history.location.search).toBe('?q=x&page=2');
});

test('page-buttons/AC-39: after deleting the only file the empty state shows and has the focus', async () => {
  show({ files: [A], deleteWorks: true });
  (await rowOf('quote.pdf')).getByRole('button', { name: copy.files.delete }).click();
  const dialog = await screen.findByRole('alertdialog', { name: copy.files.deleteDialog.title });

  fireEvent.click(within(dialog).getByRole('button', { name: copy.files.delete }));

  const empty = await screen.findByText(copy.files.empty);
  await waitFor(() => {
    expect(document.activeElement).toBe(empty.closest('[tabindex="-1"]'));
  });
  expect(screen.queryByRole('table')).toBeNull();
});
