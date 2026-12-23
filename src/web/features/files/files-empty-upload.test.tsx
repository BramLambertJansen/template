import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// The upload button in the empty state of /bestanden, with a mocked API (the real flow is in e2e). jsdom does not know
// showModal and does not give focus back on close, so the stub records what had focus when the dialog opened: that is
// the element the browser returns focus to.
const focusedAtOpen: (Element | null)[] = [];
const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    focusedAtOpen.push(document.activeElement);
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
  focusedAtOpen.length = 0;
  cleanup();
  vi.unstubAllGlobals();
});

const stored = {
  id: '00000000-0000-4000-8000-00000000000a',
  filename: 'offerte.pdf',
  contentType: 'application/pdf',
  sizeBytes: 1024,
  createdAt: '2026-11-30T10:00:00Z',
};

function show(items: readonly (typeof stored)[]) {
  vi.stubGlobal('fetch', (input: string) => {
    const body = input.endsWith('/api/me')
      ? { id: 'u1', name: 'Anna de Vries', email: 'a@x.test', role: 'user' }
      : { items, nextCursor: null };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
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
}

const uploadButtons = () => screen.getAllByRole('button', { name: 'Bestand uploaden' });

test('the empty state has an upload button that opens the upload dialog', async () => {
  show([]);
  const empty = await screen.findByText('Je hebt nog geen bestanden.');

  const buttons = uploadButtons();
  expect(buttons).toHaveLength(2);
  const action = buttons.at(-1);
  expect(empty.parentElement?.contains(action ?? null)).toBe(true);
  expect(screen.queryByRole('dialog', { name: 'Bestand uploaden' })).toBeNull();

  action?.focus();
  fireEvent.click(action ?? document.body);

  expect(await screen.findByRole('dialog', { name: 'Bestand uploaden' })).toBeTruthy();
});

test('opening from the empty state leaves the header upload button as the focus return target', async () => {
  show([]);
  await screen.findByText('Je hebt nog geen bestanden.');
  const [header, action] = uploadButtons();

  action?.focus();
  fireEvent.click(action ?? document.body);

  await screen.findByRole('dialog', { name: 'Bestand uploaden' });
  expect(focusedAtOpen).toHaveLength(1);
  expect(focusedAtOpen[0]).toBe(header);
});

test('with files there is only the header upload button', async () => {
  show([stored]);
  await screen.findByText('offerte.pdf');

  expect(uploadButtons()).toHaveLength(1);
});
