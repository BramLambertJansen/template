import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  isRedirect,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createAccountContracts } from '../../shared/account/contracts.ts';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { definePermissions } from '../../shared/can.ts';
import { defineRoles } from '../../shared/roles.ts';
import { accountTexts } from '../copy/account.ts';
// Loaded up front, so the first load of the client does not run inside the `waitFor` of AC-19.
import '../lib/auth.ts';
import { createGuard } from '../lib/guard.ts';
import { createQueryClient } from '../lib/query.ts';
import { Button } from '../ui/button.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { createAccountWeb } from './create-account-web.ts';
import { AccountProvider } from './provider.tsx';
import { meQuery, useLogout } from './queries.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const roles = defineRoles({});
const permissions = definePermissions(roles, {});
const ME = { id: 'a1', name: 'Bea', email: 'bea@example.test', role: 'admin', twoFactor: true };

function changed(login = '/aanmelden') {
  return createAccountWeb({
    permissions,
    contracts: createAccountContracts(roles),
    paths: defineAccountPaths({ login, home: '/start', adminHome: '/beheer' }),
    texts: accountTexts,
    roleLabels: { user: 'Gebruiker', admin: 'Beheerder' },
  });
}

function serverSays(status: number, body: unknown) {
  const server = vi.fn<(input: unknown) => Promise<Response>>(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );
  vi.stubGlobal('fetch', server);
  return server;
}

// Where the guard of the app sends the visitor of /beheer: 'ok' or the redirect target.
async function guarded(queryClient: ReturnType<typeof createQueryClient>): Promise<unknown> {
  const guard = createGuard({ permissions, ...changed().guardConfig });
  try {
    // A kit permission that only an admin has; which one does not matter for the redirect.
    await guard('design-system:read')({ context: { queryClient }, location: { href: '/beheer' } });
    return 'ok';
  } catch (error) {
    return isRedirect(error) ? error.options.href : error;
  }
}

describe('paths in force in the session', () => {
  test('account-module/AC-19: the guard sends a visitor without a session to the chosen login path', async () => {
    serverSays(401, { code: 'UNAUTHENTICATED', requestId: 'r1' });

    expect(await guarded(createQueryClient())).toBe('/aanmelden?redirect=%2Fbeheer');
  });

  test('account-module/AC-19: after an expired session the guard says so on the chosen login path', async () => {
    serverSays(401, { code: 'UNAUTHENTICATED', requestId: 'r1' });
    const queryClient = createQueryClient();
    queryClient.setQueryData(meQuery.queryKey, ME, { updatedAt: 0 });

    expect(await guarded(queryClient)).toBe('/aanmelden?redirect=%2Fbeheer&sessie=verlopen');
  });

  test('account-module/AC-19: an admin without two-step verification who took over the session goes to the chosen login path, without the return path', async () => {
    serverSays(403, { code: 'MFA_REQUIRED', requestId: 'r1' });
    const queryClient = createQueryClient();
    queryClient.setQueryData(meQuery.queryKey, ME, { updatedAt: 0 });

    expect(await guarded(queryClient)).toBe('/aanmelden?sessie=verlopen');
  });

  test('account-module/AC-19: homeFor gives the chosen start per role', () => {
    const account = changed();

    expect(account.homeFor(account.actorFromMe({ role: 'admin' }))).toBe('/beheer');
    expect(account.homeFor(account.actorFromMe({ role: 'user' }))).toBe('/start');
  });

  test('account-module/AC-19: the login link goes to the chosen login path', () => {
    const link = new URL(changed().loginHref({ redirect: '/account', sessie: 'verlopen' }), 'https://app.test');

    expect(link.pathname).toBe('/aanmelden');
    expect(Object.fromEntries(link.searchParams)).toStrictEqual({ redirect: '/account', sessie: 'verlopen' });
  });

  test.each(['/aanmelden', '/aanmelden?redirect=%2Fx', '/aanmelden#formulier', '/account/../aanmelden'])(
    'account-module/AC-19: the return path is never the chosen login path (%s)',
    (target) => {
      expect(changed().safeRedirect(target)).toBeNull();
    },
  );

  test.each(['/login', '/account'])('account-module/AC-19: %s is an ordinary return path then', (target) => {
    expect(changed().safeRedirect(target)).toBe(target);
  });

  test.each([
    ['/in', '/instellingen'],
    ['/login', '/login-hulp'],
    ['/login', '/login%2Fx'],
    ['/auth/in', '/auth/instellingen'],
    ['/auth/in', '/auth'],
  ])('account-module/AC-39: with login path %s the return path %s is kept unchanged', (login, target) => {
    expect(changed(login).safeRedirect(target)).toBe(target);
  });

  test.each([
    ['/in', '/in'],
    ['/in', '/in/'],
    ['/in', '/in/stap'],
    ['/in', '/in?x=1'],
    ['/in', '/in#a'],
    ['/in', '/x/../in'],
    ['/auth/in', '/auth/in'],
    ['/auth/in', '/auth/in/stap'],
  ])('account-module/AC-39a: with login path %s the return path %s is refused', (login, target) => {
    expect(changed(login).safeRedirect(target)).toBeNull();
  });

  test('account-module/AC-19: logging out goes to the chosen login path', async () => {
    const server = serverSays(200, { success: true });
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
    const start = createRoute({ getParentRoute: () => root, path: '/start', component: Leave });
    const login = createRoute({
      getParentRoute: () => root,
      path: '/aanmelden',
      component: () => <p>aanmeldscherm</p>,
    });
    const router = createRouter({
      routeTree: root.addChildren([start, login]),
      history: createMemoryHistory({ initialEntries: ['/start'] }),
    });
    render(
      <AccountProvider account={changed()}>
        <QueryClientProvider client={createQueryClient()}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </QueryClientProvider>
      </AccountProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'weg' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aanmelden');
    });
    expect(server.mock.calls.map(([input]) => String(input)).join(' ')).toContain('/api/auth/sign-out');
  });
});
