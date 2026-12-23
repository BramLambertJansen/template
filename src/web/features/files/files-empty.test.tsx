import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec bestandsopslag: the empty state of /bestanden offers the upload; closing gives the focus to the header button.
// The stubs imitate the native <dialog>: close() returns the focus to the element that had it at showModal().
const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const openers = new WeakMap<HTMLDialogElement, Element | null>();
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    openers.set(this, document.activeElement);
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    const opener = openers.get(this);
    if (opener instanceof HTMLElement) opener.focus();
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

async function openFromEmptyState() {
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    if (init.method === 'PUT') return json({});
    if (url === '/api/files' && init.method === 'POST')
      return json({ id: 'f1', upload: { url: '/signed', method: 'PUT', headers: {} } });
    if (url.startsWith('/api/me')) return json({ id: 'u1', name: 'Anna', email: 'a@x.test', role: 'user' });
    if (url.startsWith('/api/files') && init.method !== 'POST') return json({ items: [], nextCursor: null });
    return json({});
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
  await screen.findByText(copy.files.empty);
  const buttons = screen.getAllByRole('button', { name: copy.files.upload });
  expect(buttons).toHaveLength(2);
  const [header, inEmptyState] = buttons;
  if (header === undefined || inEmptyState === undefined) throw new Error('unreachable');
  inEmptyState.focus();
  fireEvent.click(inEmptyState);
  const dialog = await screen.findByRole<HTMLDialogElement>('dialog', { name: copy.files.uploadDialog.title });
  return { header, dialog };
}

async function expectClosedWithFocusOn(header: HTMLElement) {
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  expect(document.activeElement).toBe(header);
}

test('bestandsopslag: cancelling an upload opened from the empty state focuses the header button', async () => {
  const { header, dialog } = await openFromEmptyState();
  fireEvent.click(within(dialog).getByRole('button', { name: copy.files.uploadDialog.cancel }));
  await expectClosedWithFocusOn(header);
});

test('bestandsopslag: a browser close (Escape) of that dialog focuses the header button', async () => {
  const { header, dialog } = await openFromEmptyState();
  dialog.close();
  await expectClosedWithFocusOn(header);
});

test('bestandsopslag: a successful upload from the empty state focuses the header button', async () => {
  const { header, dialog } = await openFromEmptyState();
  const input = within(dialog).getByLabelText(copy.files.uploadDialog.field);
  fireEvent.change(input, { target: { files: [new File(['x'], 'offerte.pdf', { type: 'application/pdf' })] } });
  fireEvent.click(within(dialog).getByRole('button', { name: copy.files.uploadDialog.submit }));
  await expectClosedWithFocusOn(header);
});
