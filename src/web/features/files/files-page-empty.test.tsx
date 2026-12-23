import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// The empty state of /bestanden with a mocked API (the real flow is in e2e). jsdom does not know showModal and close;
// the stubs only open and close, so they never move the focus back to the opener.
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

function reply(body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
}

async function showEmpty() {
  vi.stubGlobal('fetch', (input: string) =>
    input.endsWith('/api/me')
      ? reply({ id: 'u1', name: 'Anna de Vries', email: 'a@x.test', role: 'user' })
      : reply({ items: [], nextCursor: null }),
  );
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
  await screen.findByText('Je hebt nog geen bestanden.');
  // The header button comes first in the DOM, the one in the empty state second.
  const buttons = screen.getAllByRole('button', { name: 'Bestand uploaden' });
  expect(buttons).toHaveLength(2);
  const [header, empty] = buttons;
  if (header === undefined || empty === undefined) throw new Error('two upload buttons expected');
  return { header, empty };
}

test('files/AC-7: zonder bestanden staat er ook in de lege staat een knop "Bestand uploaden" die de dialoog opent', async () => {
  const { header, empty } = await showEmpty();
  expect(empty.parentElement?.textContent).toContain('Je hebt nog geen bestanden.');
  expect(document.activeElement).not.toBe(header);

  fireEvent.click(empty);

  expect(await screen.findByRole('dialog', { name: 'Bestand uploaden' })).toBeTruthy();
});

test.each([
  ['Annuleren', 'Annuleren'],
  ['de sluitknop', 'Sluiten'],
])(
  'files/AC-22: na sluiten met %s van de dialoog uit de lege staat krijgt de uploadknop in de paginakop de focus',
  async (_, button) => {
    const { header, empty } = await showEmpty();
    empty.focus();
    fireEvent.click(empty);
    const dialog = await screen.findByRole('dialog', { name: 'Bestand uploaden' });

    fireEvent.click(within(dialog).getByRole('button', { name: button }));

    await waitFor(() => {
      expect(document.activeElement).toBe(header);
    });
  },
);
