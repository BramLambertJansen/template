import { devTexts } from '#web/dev/texts.ts';
import { roleLabels } from '#web/copy/ui.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { roles } from '#shared/roles.ts';
import { meQuery } from '#web/lib/session.ts';
import { DevRoleSwitcher } from './role-switcher.tsx';

// The dev role switcher with an app registry (spec rollenregister, AC-15): one button per role from the registry, so
// also the roles the app adds itself. The registry and the names here are those of the spec (planner, eigenaar,
// toezicht).
vi.mock('#shared/roles.ts', async () => {
  const { defineRoles } = await import('#core/shared/roles.ts');
  return { roles: defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true }, toezicht: { beheer: true } }) };
});
// Without the grants of the app: a grant to a role that the test registry does not have throws.
vi.mock('#shared/permissions.ts', async () => {
  const { definePermissions } = await import('#core/shared/can.ts');
  const { defineRoles } = await import('#core/shared/roles.ts');
  const roles = defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true }, toezicht: { beheer: true } });
  const permissions = definePermissions(roles, {});
  return { permissions, can: permissions.can, check: permissions.check };
});
vi.mock('#web/copy/ui.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#web/copy/ui.ts')>();
  return {
    ...actual,
    roleLabels: {
      user: actual.roleLabels.user,
      admin: actual.roleLabels.admin,
      planner: 'Planner',
      eigenaar: 'Eigenaar',
      toezicht: 'Toezicht',
    },
  };
});

afterEach(cleanup);

async function show(current: string) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(meQuery.queryKey, { id: 'x', name: 'X', email: 'x@x', role: current, twoFactor: false });
  const root = createRootRoute({ component: DevRoleSwitcher });
  const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return screen.findByRole('button', { name: devTexts.open });
}

describe('DevRoleSwitcher met een rollenregister', () => {
  test('rollenregister/AC-15: het paneel toont een knop per rol uit het register, ook de rollen van de app', async () => {
    fireEvent.click(await show('eigenaar'));

    const labels = [roleLabels.user, roleLabels.admin, 'Planner', 'Eigenaar', 'Toezicht'];
    expect(roles.names).toHaveLength(labels.length);
    const buttons = labels.map((name) => screen.getByRole('button', { name }));
    expect(buttons).toHaveLength(roles.names.length);
  });

  test('rollenregister/AC-15: alleen de huidige rol is gemarkeerd', async () => {
    fireEvent.click(await show('toezicht'));

    const pressed = screen
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-pressed') === 'true')
      .map((button) => button.textContent);
    expect(pressed).toStrictEqual(['Toezicht']);
  });
});
