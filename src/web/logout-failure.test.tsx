import { copy } from '#web/copy/ui.ts';
import { uiTexts } from '#core/web/copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { meQuery } from '#web/lib/session.ts';
import { accountPaths } from '#shared/account.ts';

// Logging out: only a successful sign-out clears the cache and leaves the page.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function logOut(signOutStatus: number) {
  let signedIn = true;
  vi.stubGlobal('fetch', (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (url.endsWith('/api/auth/sign-out')) {
      signedIn = signOutStatus !== 200;
      return json(signOutStatus, { success: signOutStatus === 200 });
    }
    if (url.startsWith('/api/me/sessions')) return json(200, { items: [] });
    if (url.startsWith('/api/health')) return json(200, {});
    return signedIn
      ? json(200, { id: 'u1', name: 'Anna de Vries', email: 'a@x.test', role: 'user', twoFactor: false })
      : json(401, { code: 'UNAUTHENTICATED' });
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [accountPaths.account] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  fireEvent.keyDown(await screen.findByRole('button', { name: uiTexts.profileMenuLabel('AV') }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: copy.menu.logout }));
  return { router, queryClient };
}

test('a failed sign-out shows the error and leaves the page and the cache in place', async () => {
  const { router, queryClient } = await logOut(500);

  expect((await screen.findByRole('alert')).textContent).toContain(errorTexts.INTERNAL_ERROR);
  expect(router.state.location.pathname).toBe(accountPaths.account);
  expect(queryClient.getQueryData(meQuery.queryKey)?.id).toBe('u1');
  expect(screen.getByRole('textbox', { name: copy.account.name.label })).toBeDefined();
});

test('a successful sign-out goes to /login and clears the cache', async () => {
  const { router, queryClient } = await logOut(200);

  await waitFor(() => {
    expect(router.state.location.pathname).toBe(accountPaths.login);
  });
  expect(queryClient.getQueryData(meQuery.queryKey)).toBeUndefined();
});
