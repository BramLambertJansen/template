import { devTexts } from '#web/dev/texts.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { roles } from '#shared/roles.ts';
import { roleLabels } from '#web/copy/ui.ts';
import { meQuery } from '#web/lib/session.ts';
import { DevRoleSwitcher } from './role-switcher.tsx';

afterEach(cleanup);

// The dev role switcher (owner decision 2026-10-10): tab on the right, panel with one button per role from ROLES.
async function show(current: 'user' | 'admin' | null) {
  const queryClient = new QueryClient();
  if (current !== null)
    queryClient.setQueryData(meQuery.queryKey, {
      id: 'x',
      name: 'X',
      email: 'x@x',
      role: current,
      twoFactor: false,
    });
  const root = createRootRoute({ component: DevRoleSwitcher });
  const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return screen.findByRole('button', { name: devTexts.open });
}

describe('DevRoleSwitcher', () => {
  test('closed: only the tab; the panel is unreachable (inert)', async () => {
    const tab = await show('user');

    expect(tab.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('complementary', { hidden: true }).hasAttribute('inert')).toBe(true);
  });

  test('open: a button per role from ROLES, with the name from roleLabels; the current role is marked', async () => {
    fireEvent.click(await show('admin'));

    const labels = new Map(Object.entries(roleLabels));
    const label = (role: string) => {
      const name = labels.get(role);
      if (name === undefined) throw new Error(`no label for role ${role}`);
      return name;
    };
    const buttons = roles.names.map((role) => screen.getByRole('button', { name: label(role) }));
    expect(buttons).toHaveLength(roles.names.length);
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toStrictEqual(
      roles.names.map((role) => String(role === 'admin')),
    );
    expect(document.activeElement).toBe(buttons[0]);
  });

  test('Esc closes the panel and puts the focus back on the tab', async () => {
    const tab = await show(null);
    fireEvent.click(tab);
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(tab.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(tab);
  });
});
