import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { expireSession } from '#web/lib/session.ts';

// An error message stays until it is closed; it must not stay for the next user or on the sign-in screen (#1657).
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ANNA = { id: 'u1', name: 'Anna', email: 'anna@x.test', role: 'user', twoFactor: false };
const FILE = { id: 'f1', filename: 'offerte.pdf', sizeBytes: 1, createdAt: '2026-10-21T08:00:00Z' };

// /bestanden with an error message on screen: the download of the only file fails.
async function showWithMessage() {
  let me: { status: number; body: unknown } = { status: 200, body: ANNA };
  vi.stubGlobal('fetch', (url: string) => {
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (url.startsWith('/api/me')) return json(me.status, me.body);
    if (url.includes('/download')) return json(500, { code: 'INTERNAL_ERROR' });
    if (url.startsWith('/api/files')) return json(200, { items: [FILE], nextCursor: null });
    return json(200, {});
  });
  // The wiring of main.tsx for a 401.
  const queryClient = createQueryClient({
    onUnauthenticated: () => {
      if (!expireSession(queryClient)) return;
      void router.navigate({ to: '/login', search: { redirect: router.state.location.href, sessie: 'verlopen' } });
    },
  });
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
  fireEvent.click(await screen.findByRole('button', { name: copy.files.download }));
  expect((await screen.findByRole('alert')).textContent).toContain(errorTexts.INTERNAL_ERROR);
  return {
    become: async (status: number, body: unknown) => {
      me = { status, body };
      await act(() => queryClient.refetchQueries({ queryKey: ['me'], exact: true }));
    },
  };
}

const messageGone = () =>
  waitFor(() => {
    expect(screen.queryByText(errorTexts.INTERNAL_ERROR)).toBeNull();
  });

test('An error message on screen disappears when another user turns out to be signed in', async () => {
  const tab = await showWithMessage();

  await tab.become(200, { ...ANNA, id: 'u2', name: 'Bert' });

  await screen.findByRole('button', { name: 'Profielmenu B' });
  await messageGone();
});

test('An error message on screen disappears when the tab leaves for the sign-in screen, after a 401 and after MFA_REQUIRED', async () => {
  for (const [status, code] of [
    [401, 'UNAUTHENTICATED'],
    [403, 'MFA_REQUIRED'],
  ] as const) {
    const tab = await showWithMessage();

    await tab.become(status, { code, requestId: 'r1' });

    await screen.findByRole('button', { name: 'Inloggen' });
    await messageGone();
    cleanup();
  }
});
