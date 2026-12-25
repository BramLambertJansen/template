import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createAccountContracts } from '../../shared/account/contracts.ts';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { definePermissions } from '../../shared/can.ts';
import { defineRoles } from '../../shared/roles.ts';
import { accountTexts } from '../copy/account.ts';
import { coreErrorTexts } from '../copy/errors.ts';
// Loaded up front, so the first load of the client does not run inside a `findBy` (AC-37).
import '../lib/auth.ts';
import { createQueryClient } from '../lib/query.ts';
import { Button } from '../ui/button.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { createAccountWeb } from './create-account-web.ts';
import { AccountProvider } from './provider.tsx';
import { meQuery, useLogout } from './queries.ts';
import type { AccountTexts } from './types.ts';

afterEach(() => {
  cleanup();
  vi.doUnmock('../lib/auth.ts');
  vi.unstubAllGlobals();
});

const NOT_LOADED = 'Uitloggen is niet gelukt. Vernieuw de pagina en probeer het opnieuw.';
const ME = { id: 'a1', name: 'Bea', email: 'bea@example.test', role: 'user' as const, twoFactor: false };
// What an app that overrides the text registers.
const OWN_TEXTS = { ...accountTexts, signOut: { notLoaded: 'Afmelden lukte niet. Laad de pagina opnieuw.' } };

// The sign-out button on /account. The server refuses every sign-out with a 500.
async function logOut(texts: AccountTexts) {
  const server = vi.fn<(input: unknown) => Promise<Response>>(() =>
    Promise.resolve(new Response(JSON.stringify({ message: 'boom' }), { status: 500 })),
  );
  vi.stubGlobal('fetch', server);
  const roles = defineRoles({});
  const account = createAccountWeb({
    permissions: definePermissions(roles, {}),
    contracts: createAccountContracts(roles),
    paths: defineAccountPaths({}),
    texts,
    roleLabels: { user: 'Gebruiker', admin: 'Beheerder' },
  });
  function Leave() {
    const logout = useLogout();
    return (
      <Button
        onClick={() => {
          logout.mutate();
        }}
      >
        weg
      </Button>
    );
  }
  const root = createRootRoute();
  const own = createRoute({ getParentRoute: () => root, path: '/account', component: Leave });
  const login = createRoute({ getParentRoute: () => root, path: '/login', component: () => <p>aanmeldscherm</p> });
  const router = createRouter({
    routeTree: root.addChildren([own, login]),
    history: createMemoryHistory({ initialEntries: ['/account'] }),
  });
  const queryClient = createQueryClient();
  queryClient.setQueryData(meQuery.queryKey, ME);
  render(
    <AccountProvider account={account}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </AccountProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'weg' }));
  const toast = await screen.findByRole('alert');
  const requests = () => server.mock.calls.map(([input]) => (input instanceof Request ? input.url : String(input)));
  return { toast, router, queryClient, requests };
}

describe('logout when the sign-in client does not load', () => {
  test.each([
    { source: 'the kit text', texts: accountTexts, expected: NOT_LOADED },
    { source: 'the text of the app', texts: OWN_TEXTS, expected: OWN_TEXTS.signOut.notLoaded },
  ])(
    'account-module/AC-36: a failed import of the client shows $source, sends no sign-out and keeps page and cache',
    async ({ texts, expected }) => {
      vi.doMock('../lib/auth.ts', () => {
        throw new Error('Failed to fetch dynamically imported module');
      });

      const { toast, router, queryClient, requests } = await logOut(texts);

      expect(toast.textContent).toBe(expected);
      expect(requests()).toStrictEqual([]);
      expect(router.state.location.pathname).toBe('/account');
      expect(queryClient.getQueryData(meQuery.queryKey)).toStrictEqual(ME);
      expect(screen.getByRole('button', { name: 'weg' })).toBeDefined();
    },
  );
});

describe('logout that the server refuses', () => {
  test('account-module/AC-37: a 500 on sign-out shows the text of INTERNAL_ERROR, not that of a failed import, and keeps page and cache', async () => {
    const { toast, router, queryClient, requests } = await logOut(accountTexts);

    expect(toast.textContent).toBe(coreErrorTexts.INTERNAL_ERROR);
    expect(screen.queryByText(NOT_LOADED)).toBeNull();
    // Proof that the client did load: the request went out.
    expect(requests().join(' ')).toContain('/api/auth/sign-out');
    expect(router.state.location.pathname).toBe('/account');
    expect(queryClient.getQueryData(meQuery.queryKey)).toStrictEqual(ME);
    expect(screen.getByRole('button', { name: 'weg' })).toBeDefined();
  });
});
