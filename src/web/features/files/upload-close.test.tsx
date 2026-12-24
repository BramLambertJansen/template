import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec bestandsopslag: closing the upload dialog during an upload is allowed; a later failure is still reported.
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

// The PUT to the signed URL stays pending until finish() is called.
async function startUpload() {
  let userId = 'u1';
  let finish: (status: number) => void = () => undefined;
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (init.method === 'PUT')
      return new Promise<Response>((resolve) => {
        finish = (status) => {
          resolve(new Response(JSON.stringify({ code: 'INTERNAL_ERROR' }), { status }));
        };
      });
    if (url === '/api/files' && init.method === 'POST')
      return json(200, { id: 'f1', upload: { url: '/signed', method: 'PUT', headers: {} } });
    if (url.startsWith('/api/me')) return json(200, { id: userId, name: 'Anna', email: 'a@x.test', role: 'user' });
    if (url.startsWith('/api/files') && init.method !== 'POST') return json(200, { items: [], nextCursor: null });
    return json(200, {});
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ['/bestanden'] }));
  render(
    <StrictMode>
      <ErrorTextsProvider texts={errorTexts}>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </QueryClientProvider>
      </ErrorTextsProvider>
    </StrictMode>,
  );
  const dialog = await openDialog();
  const input = within(dialog).getByLabelText(copy.files.uploadDialog.field);
  fireEvent.change(input, { target: { files: [new File(['x'], 'offerte.pdf', { type: 'application/pdf' })] } });
  fireEvent.click(within(dialog).getByRole('button', { name: copy.files.uploadDialog.submit }));
  await within(dialog).findByRole('button', { name: 'Bezig…' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return {
    dialog,
    switchUser: async () => {
      userId = 'u2';
      await act(() => queryClient.refetchQueries({ queryKey: ['me'], exact: true }));
    },
    finish: (status: number) =>
      act(async () => {
        finish(status);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }),
  };
}

async function openDialog() {
  const [opener] = await screen.findAllByRole('button', { name: copy.files.upload });
  if (opener === undefined) throw new Error('geen uploadknop');
  fireEvent.click(opener);
  return screen.findByRole('dialog', { name: copy.files.uploadDialog.title });
}

const cancel = (dialog: HTMLElement) => {
  fireEvent.click(within(dialog).getByRole('button', { name: copy.files.uploadDialog.cancel }));
};

test('een upload die na het sluiten faalt, meldt bestandsnaam en fout in een toast', async () => {
  const upload = await startUpload();
  cancel(upload.dialog);
  await upload.finish(500);

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('offerte.pdf');
  expect(alert.textContent).toContain(errorTexts.INTERNAL_ERROR);
});

for (const status of [500, 200]) {
  test(`na een wissel van gebruiker meldt een oude upload (${String(status)}) niets aan de nieuwe gebruiker`, async () => {
    const upload = await startUpload();
    cancel(upload.dialog);
    await upload.switchUser();
    await upload.finish(status);

    expect(document.body.textContent).not.toContain('offerte.pdf');
    expect(screen.queryByText(copy.files.uploaded)).toBeNull();
  });
}

test('een upload die na het sluiten slaagt, sluit de opnieuw geopende dialoog niet', async () => {
  const upload = await startUpload();
  cancel(upload.dialog);
  const again = await openDialog();
  await upload.finish(200);

  expect(await screen.findByText(copy.files.uploaded)).toBeDefined();
  expect(screen.getByRole('dialog', { name: copy.files.uploadDialog.title })).toBe(again);
});

test('een upload die slaagt terwijl de dialoog open is, sluit haar (ook in StrictMode)', async () => {
  const upload = await startUpload();
  await upload.finish(200);

  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
