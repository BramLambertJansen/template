import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// The upload button in the empty state of /bestanden, with a mocked API (the real flow is in e2e). jsdom does not know
// showModal and close and does not give focus back on close; the stubs only open and close.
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

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const closings = {
  'the cancel button': (dialog: HTMLElement) => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuleren' }));
  },
  // What Escape amounts to: the browser closes the <dialog> itself.
  'a browser-side close': (dialog: HTMLElement) => {
    act(() => {
      if (dialog instanceof HTMLDialogElement) dialog.close();
    });
  },
};

test.each(Object.entries(closings))(
  'closing the dialog opened from the empty state by %s focuses the header upload button',
  async (_name, close) => {
    show([]);
    await screen.findByText('Je hebt nog geen bestanden.');
    const [header, action] = uploadButtons();
    await act(nextFrame);
    expect(document.activeElement).not.toBe(header);

    action?.focus();
    fireEvent.click(action ?? document.body);
    close(await screen.findByRole('dialog', { name: 'Bestand uploaden' }));

    await waitFor(() => {
      expect(document.activeElement).toBe(header);
    });
  },
);

test('with files there is only the header upload button', async () => {
  show([stored]);
  await screen.findByText('offerte.pdf');

  expect(uploadButtons()).toHaveLength(1);
});
