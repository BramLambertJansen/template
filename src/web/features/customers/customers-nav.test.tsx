import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { CanActor } from '#core/shared/can.ts';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { check, permissions } from '#shared/permissions.ts';
import { roles } from '#shared/roles.ts';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec customers, AC-14: the permissions customers:read and customers:write for user and admin and no other role, and the
// menu item "Klanten" (-> /klanten, last, after "Bestanden") with the page title "Klanten". The API is mocked here; the real
// flow is in e2e/customers.spec.ts.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ALLOWED = ['user', 'admin'];

describe('customers/AC-14: the permissions', () => {
  const names = ['customers:read', 'customers:write'] as const;
  const cases = names.flatMap((permission) =>
    roles.names.flatMap((role) =>
      (['password', 'mfa'] as const).map((sessionStrength) => ({ permission, role, sessionStrength })),
    ),
  );

  test('customers/AC-14: both permissions exist in the table', () => {
    for (const name of names) {
      expect(permissions.names.map(String)).toContain(name);
    }
  });

  test.each(cases)(
    'customers/AC-14: $permission for $role ($sessionStrength)',
    ({ permission, role, sessionStrength }) => {
      const actor: CanActor = { role, sessionStrength };
      const wanted: string = permission;
      const name = permissions.names.find((candidate) => candidate === wanted);
      expect(name, `unknown permission ${permission}`).toBeDefined();
      if (name === undefined) return;

      const decision = !ALLOWED.includes(role)
        ? { ok: false, code: 'FORBIDDEN' }
        : role === 'admin' && sessionStrength !== 'mfa'
          ? { ok: false, code: 'MFA_REQUIRED' }
          : { ok: true };
      expect(check(actor, name)).toStrictEqual(decision);
    },
  );
});

type Me = { id: string; name: string; email: string; role: 'user' | 'admin' };
const user: Me = { id: 'u1', name: 'Anna de Vries', email: 'anna@example.test', role: 'user' };
const admin: Me = { ...user, id: 'a1', name: 'Bea Beheer', role: 'admin' };

function show(path: string, me: Me) {
  vi.stubGlobal('fetch', (input: string) =>
    Promise.resolve(
      input.endsWith('/api/me')
        ? new Response(JSON.stringify(me))
        : new Response(JSON.stringify({ items: [], nextCursor: null })),
    ),
  );
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  return router;
}

describe('customers/AC-14: the menu item and the page title', () => {
  test.each([user, admin])(
    'customers/AC-14: $role: the menu item "Klanten" points to /klanten and comes directly after "Bestanden"',
    async (me) => {
      show('/', me);

      expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Home');
      const nav = screen.getAllByRole('navigation', { name: 'Hoofdmenu' })[0];
      const links = within(nav ?? document.body).getAllByRole('link');
      const labels = links.map((link) => link.textContent);
      // Relative position, not "last": an app that adds a resource puts its item after this one (check:new-resource).
      const index = labels.indexOf('Klanten');
      expect(index).toBeGreaterThan(0);
      expect(labels[index - 1]).toBe('Bestanden');
      expect(links[index]?.getAttribute('href')).toBe('/klanten');
    },
  );

  test.each([user, admin])('customers/AC-14: $role: /klanten has the page title "Klanten"', async (me) => {
    show('/klanten', me);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Klanten');
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });
});
