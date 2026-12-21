import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, isRedirect, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '#core/shared/unsafe-cast.ts';
import { ForbiddenError } from '#core/web/lib/guard.ts';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { can } from '#shared/permissions.ts';
import { errorTexts } from '#web/copy/errors.ts';
import { navItems } from '#web/lib/nav.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { actorFromMe } from '#web/lib/session.ts';
import { visibleNavItems } from '#web/ui/index.ts';

// Spec customers, AC-18: the menu item "Klanten" is visible for user and admin, leads to /klanten, and the guard of that
// route lets both roles through. The structure test over navItems and the route tree for every role is in
// src/web/lib/nav-guard.test.tsx; the menu per role as a whole in src/web/routes.test.tsx.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROLES = ['user', 'admin'] as const;

function signedInAs(role: string): void {
  const me = { id: 'u1', name: 'Anna', email: 'anna@example.test', role };
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) =>
      Promise.resolve(
        input.endsWith('/api/me')
          ? new Response(JSON.stringify(me), { status: 200 })
          : new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200 }),
      ),
    ),
  );
}

type GuardFn = (args: {
  readonly context: { readonly queryClient: ReturnType<typeof createQueryClient> };
  readonly location: { readonly href: string };
}) => Promise<void>;

// Runs the beforeLoad of every route on the path (also the layout), as a navigation to it would.
async function guardsAllow(href: string): Promise<boolean> {
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient);
  const matches = router.matchRoutes(href);
  expect(matches.at(-1)?.pathname, `no route for ${href}`).toBe(href);
  for (const match of matches) {
    const beforeLoad = unsafeCast<GuardFn | undefined>(
      router.routesById[match.routeId].options.beforeLoad,
      'the test passes only context and location; a beforeLoad that reads more fails loudly here',
    );
    if (beforeLoad === undefined) continue;
    try {
      await beforeLoad({ context: { queryClient }, location: { href } });
    } catch (error) {
      if (error instanceof ForbiddenError || isRedirect(error)) return false;
      throw error;
    }
  }
  return true;
}

describe('customers/AC-18: the menu item "Klanten"', () => {
  test('customers/AC-18: navItems has one item "Klanten" to /klanten with the permission customers:read', () => {
    const items = navItems.filter((item) => item.href === '/klanten');

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ label: 'Klanten', href: '/klanten', permission: 'customers:read' });
  });

  test.each(ROLES)('customers/AC-18: role %s sees "Klanten" in the menu', (role) => {
    const visible = visibleNavItems(navItems, actorFromMe({ role }), can);

    expect(visible.map((item) => item.label)).toContain('Klanten');
    expect(visible.find((item) => item.label === 'Klanten')?.href).toBe('/klanten');
  });

  test.each(ROLES)('customers/AC-18: the guard of /klanten lets role %s through', async (role) => {
    signedInAs(role);

    expect(await guardsAllow('/klanten')).toBe(true);
  });

  test.each(ROLES)(
    'customers/AC-18: role %s sees the link "Klanten" in the rendered menu, pointing to /klanten',
    async (role) => {
      signedInAs(role);
      const queryClient = createQueryClient();
      const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ['/'] }));
      render(
        <ErrorTextsProvider texts={errorTexts}>
          <QueryClientProvider client={queryClient}>
            <ToastProvider>
              <RouterProvider router={router} />
            </ToastProvider>
          </QueryClientProvider>
        </ErrorTextsProvider>,
      );

      await waitFor(() => {
        expect(screen.queryByRole('heading', { level: 1 })).not.toBeNull();
      });
      const nav = screen.getAllByRole('navigation', { name: 'Hoofdmenu' })[0];
      const link = within(nav ?? document.body).getByRole('link', { name: 'Klanten' });
      expect(link.getAttribute('href')).toBe('/klanten');
    },
  );

  test('customers/AC-18: /klanten shows the page with the title "Klanten" for user and admin', async () => {
    for (const role of ROLES) {
      signedInAs(role);
      const queryClient = createQueryClient();
      const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ['/klanten'] }));
      render(
        <ErrorTextsProvider texts={errorTexts}>
          <QueryClientProvider client={queryClient}>
            <ToastProvider>
              <RouterProvider router={router} />
            </ToastProvider>
          </QueryClientProvider>
        </ErrorTextsProvider>,
      );

      await waitFor(() => {
        expect(screen.queryByRole('heading', { level: 1 })?.textContent, role).toBe('Klanten');
      });
      expect(router.state.location.pathname).toBe('/klanten');
      cleanup();
    }
  });
});
