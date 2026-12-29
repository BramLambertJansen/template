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
  test('dicht: alleen het tabje; het paneel is onbereikbaar (inert)', async () => {
    const tab = await show('user');

    expect(tab.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('complementary', { hidden: true }).hasAttribute('inert')).toBe(true);
  });

  test('open: een knop per rol uit ROLES, met de naam uit roleLabels; de huidige rol is gemarkeerd', async () => {
    fireEvent.click(await show('admin'));

    const labels = new Map(Object.entries(roleLabels));
    const label = (role: string) => {
      const naam = labels.get(role);
      if (naam === undefined) throw new Error(`geen label voor rol ${role}`);
      return naam;
    };
    const buttons = roles.names.map((role) => screen.getByRole('button', { name: label(role) }));
    expect(buttons).toHaveLength(roles.names.length);
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toStrictEqual(
      roles.names.map((role) => String(role === 'admin')),
    );
    expect(document.activeElement).toBe(buttons[0]);
  });

  test('Esc sluit het paneel en zet de focus terug op het tabje', async () => {
    const tab = await show(null);
    fireEvent.click(tab);
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(tab.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(tab);
  });
});
