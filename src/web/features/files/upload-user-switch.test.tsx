import { uiTexts } from '#core/web/copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { expireSession } from '#web/lib/session.ts';

// The end of an upload is reported to the user who started it, to nobody else (#1657).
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

const ANNA = { id: 'u1', name: 'Anna', email: 'a@x.test', role: 'user', twoFactor: false };
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

// The PUT to the signed URL stays pending until finish() is called.
async function startUpload() {
  let me = ANNA;
  let signedOut = false;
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
    if (url.startsWith('/api/me')) return signedOut ? json(401, { code: 'UNAUTHENTICATED' }) : json(200, me);
    if (url.startsWith('/api/files') && init.method !== 'POST')
      return json(200, { items: [], page: 1, pageSize: 25, total: { count: 0, more: false } });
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
  const [opener] = await screen.findAllByRole('button', { name: copy.files.upload });
  if (opener === undefined) throw new Error('no upload button');
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog', { name: copy.files.uploadDialog.title });
  const input = within(dialog).getByLabelText(copy.files.uploadDialog.field);
  fireEvent.change(input, { target: { files: [new File(['x'], 'quote.pdf', { type: 'application/pdf' })] } });
  fireEvent.click(within(dialog).getByRole('button', { name: copy.files.uploadDialog.submit }));
  await within(dialog).findByRole('button', { name: uiTexts.busy });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return {
    switchUser: async () => {
      me = { ...ANNA, id: 'u2', name: 'Bert' };
      await act(() => queryClient.refetchQueries({ queryKey: ['me'], exact: true }));
      await screen.findByRole('button', { name: uiTexts.profileMenuLabel('B') });
    },
    clearSession: async () => {
      signedOut = true;
      await act(async () => {
        expireSession(queryClient);
        await router.navigate({ to: '/login', search: { sessie: 'verlopen' } });
      });
    },
    finish: (status: number) =>
      act(async () => {
        finish(status);
        await settle();
      }),
  };
}

function expectNoMessage() {
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText(copy.files.uploaded)).toBeNull();
  expect(document.body.textContent).not.toContain('quote.pdf');
}

test('An upload that fails after the user switched shows no message', async () => {
  const upload = await startUpload();
  await upload.switchUser();
  await upload.finish(500);
  expectNoMessage();
});

test('An upload that succeeds after the user switched shows no message', async () => {
  const upload = await startUpload();
  await upload.switchUser();
  await upload.finish(200);
  expectNoMessage();
});

test('An upload that ends after the session was cleared shows no message', async () => {
  for (const status of [500, 200]) {
    const upload = await startUpload();
    await upload.clearSession();
    await upload.finish(status);
    expectNoMessage();
    cleanup();
  }
});
