import { uiTexts } from '#core/web/copy/ui.ts';
import { copy } from '#web/copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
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
// jsdom has no scrollIntoView, which a chosen page calls.
beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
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

// deleteWorks: a DELETE takes that file away; without it a DELETE fails with a server error. hold: there are two pages,
// and page 2 and a download wait until release() is called with that part of their address. listGate: the list waits for it.
function show({
  address = '/bestanden',
  files = [A, B],
  deleteWorks = false,
  hold = false,
  listGate = Promise.resolve(),
} = {}) {
  const calls: string[] = [];
  const held = new Map<string, (response: Promise<Response>) => void>();
  const release = async (part: 'page=2' | '/download', response: Promise<Response>) => {
    await waitFor(() => {
      expect([...held.keys()]).toContain(part);
    });
    await act(async () => {
      held.get(part)?.(response);
      await response;
    });
  };
  let left = files;
  let me = { id: 'u1', name: 'Anna Vaughan', email: 'a@x.test', role: 'user' };
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    calls.push(`${method} ${input}`);
    if (hold) {
      const part = ['page=2', '/download'].find((text) => input.includes(text));
      // Only the first request waits: a failed download asks the list again.
      if (part !== undefined && held.has(part)) return answer([B], 2, 26);
      if (part !== undefined) return new Promise<Response>((resolve) => held.set(part, resolve));
      if (input.startsWith('/api/files')) return answer(left, 1, 26);
    }
    if (input.endsWith('/api/me')) return reply(200, me);
    if (method === 'DELETE') {
      if (!deleteWorks) return reply(500, { code: 'INTERNAL_ERROR', requestId: 'req-del' });
      left = left.filter((item) => !input.endsWith(item.id));
      return reply(200, null);
    }
    // Page 2 is asked: 26 files, so that it exists.
    if (input.includes('page=2')) return answer(left, 2, 26);
    return listGate.then(() => answer(left));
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
  const switchUser = async () => {
    me = { ...me, id: 'u2', name: 'Bert' };
    await act(() => queryClient.refetchQueries({ queryKey: ['me'], exact: true }));
    await screen.findByRole('button', { name: uiTexts.profileMenuLabel('B') });
  };
  return { calls, history, release, switchUser };
}

async function rowOf(name: string) {
  const cell = await screen.findByText(name);
  const row = cell.closest('tr');
  if (row === null) throw new Error(`no row for ${name}`);
  return within(row);
}

// The button with the three dots of a row, and its menu, which Radix renders outside the row.
const dotsOf = async (name: string) => (await rowOf(name)).getByRole('button', { name: copy.files.rowActions(name) });

async function openMenu(button: HTMLElement): Promise<HTMLElement[]> {
  fireEvent.keyDown(button, { key: 'Enter' });
  await screen.findByRole('menu');
  return screen.getAllByRole('menuitem');
}

async function chooseDelete(name: string): Promise<void> {
  await openMenu(await dotsOf(name));
  fireEvent.click(screen.getByRole('menuitem', { name: copy.files.delete }));
}

test('tabs-and-row-actions/AC-36: a row has the icon button Download and the dots with only Delete in their menu', async () => {
  show();
  const buttons = (await rowOf('quote.pdf')).getAllByRole('button');
  const download = (await rowOf('quote.pdf')).getByRole('button', { name: copy.files.download });
  const dots = await dotsOf('quote.pdf');

  expect(buttons).toStrictEqual([download, dots]);
  expect(buttons.map((button) => button.textContent)).toStrictEqual(['', '']);
  expect(download.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
  expect(dots.getAttribute('aria-haspopup')).toBe('menu');
  expect((await openMenu(dots)).map((item) => item.textContent)).toStrictEqual([copy.files.delete]);
});

test('tabs-and-row-actions/AC-38: while a download runs only its icon is busy and Delete can still be chosen', async () => {
  const { release } = show({ hold: true });
  const download = (await rowOf('quote.pdf')).getByRole('button', { name: copy.files.download });
  fireEvent.click(download);

  await waitFor(() => {
    expect(download.getAttribute('aria-disabled')).toBe('true');
  });
  expect((await dotsOf('quote.pdf')).getAttribute('aria-disabled')).toBeNull();
  const other = (await rowOf('invoice.pdf')).getByRole('button', { name: copy.files.download });
  expect(other.getAttribute('aria-disabled')).toBeNull();
  await chooseDelete('quote.pdf');
  expect(await screen.findByRole('alertdialog', { name: copy.files.deleteDialog.title })).toBeTruthy();
  await release('/download', reply(503, { code: 'STORAGE_UNAVAILABLE', requestId: 'req-dl' }));
});

test('web-kit-correctheid/AC-7: a failed deletion is shown in the dialog; for another file that error is gone', async () => {
  show();
  await chooseDelete('quote.pdf');
  const dialog = await screen.findByRole('alertdialog', { name: copy.files.deleteDialog.title });
  fireEvent.click(within(dialog).getByRole('button', { name: copy.files.delete }));

  expect(await within(dialog).findByText('req-del')).toBeTruthy();
  expect(within(dialog).getByText(errorTexts.INTERNAL_ERROR).getAttribute('role')).toBe('alert');

  fireEvent.click(within(dialog).getByRole('button', { name: uiTexts.cancel }));
  await chooseDelete('invoice.pdf');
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
  await chooseDelete('quote.pdf');
  const dialog = await screen.findByRole('alertdialog', { name: copy.files.deleteDialog.title });

  fireEvent.click(within(dialog).getByRole('button', { name: copy.files.delete }));

  const empty = await screen.findByText(copy.files.empty);
  await waitFor(() => {
    expect(document.activeElement).toBe(empty.closest('[tabindex="-1"]'));
  });
  expect(screen.queryByRole('table')).toBeNull();
});

test('page-buttons/AC-49: a download that fails after its row left the page still gives a message', async () => {
  const { release } = show({ files: [A], hold: true });
  fireEvent.click((await rowOf('quote.pdf')).getByRole('button', { name: copy.files.download }));
  fireEvent.click(screen.getByRole('link', { name: uiTexts.nextPage }));
  await release('page=2', answer([B], 2, 26));
  await rowOf('invoice.pdf');
  expect(screen.queryByText('quote.pdf')).toBeNull();

  await release('/download', reply(503, { code: 'STORAGE_UNAVAILABLE', requestId: 'req-dl' }));

  expect(await screen.findByText(errorTexts.STORAGE_UNAVAILABLE)).toBeTruthy();
});

test('page-buttons/AC-49: a download that fails after another user signed in gives no message', async () => {
  const { release, switchUser } = show({ files: [A], hold: true });
  fireEvent.click((await rowOf('quote.pdf')).getByRole('button', { name: copy.files.download }));
  await switchUser();

  await release('/download', reply(503, { code: 'STORAGE_UNAVAILABLE', requestId: 'req-dl' }));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

  expect(screen.queryByText(errorTexts.STORAGE_UNAVAILABLE)).toBeNull();
});

test('page-buttons/AC-50: while a chosen page loads the buttons in the rows are busy, and work again after it', async () => {
  const { calls, release } = show({ files: [A], hold: true });
  const row = await rowOf('quote.pdf');
  const buttons = [copy.files.download, copy.files.rowActions('quote.pdf')].map((name) =>
    row.getByRole('button', { name }),
  );
  fireEvent.click(screen.getByRole('link', { name: uiTexts.nextPage }));

  await waitFor(() => {
    expect(buttons.map((button) => button.getAttribute('aria-disabled'))).toStrictEqual(['true', 'true']);
  });
  // Busy, not disabled: a disabled button would lose the focus.
  expect(buttons.map((button) => button.hasAttribute('disabled'))).toStrictEqual([false, false]);
  for (const button of buttons) {
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: 'Enter' });
  }
  expect(screen.queryByRole('menu')).toBeNull();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(calls.filter((call) => call.includes('/download'))).toStrictEqual([]);

  await release('page=2', answer([B], 2, 26));
  const after = await rowOf('invoice.pdf');
  fireEvent.click(after.getByRole('button', { name: copy.files.download }));
  await waitFor(() => {
    expect(calls).toContain(`GET /api/files/${B.id}/download`);
  });
  await chooseDelete('invoice.pdf');
  expect(await screen.findByRole('alertdialog', { name: copy.files.deleteDialog.title })).toBeTruthy();
});

test('loading-and-messages/AC-26: the skeleton of the file list has as many columns as the table that follows', async () => {
  let open: () => void = () => undefined;
  const listGate = new Promise<void>((resolve) => {
    open = resolve;
  });
  show({ listGate });
  const skeleton = (await screen.findByRole('status')).nextElementSibling;
  const columns = skeleton?.querySelectorAll('thead th').length;

  expect(skeleton?.getAttribute('aria-hidden')).toBe('true');
  open();
  await rowOf('quote.pdf');
  const real = screen.getAllByRole('columnheader').length;
  expect(real).toBeGreaterThan(3);
  expect(columns).toBe(real);
});
