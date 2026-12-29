import { copy } from '#web/copy/ui.ts';
import { uiTexts } from '#core/web/copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { accountPaths } from '#shared/account.ts';

// Spec eigen-account: the profile menu in the layout of the app; the API is mocked here (the real flow is in
// e2e/start-screens.spec.ts). The layout and its menu are of the app.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(path: string, name: string) {
  let currentName = name;
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    if (url.startsWith('/api/me/sessions')) return Promise.resolve(new Response(JSON.stringify({ items: [] })));
    if (init.method === 'PATCH' && typeof body === 'object' && body !== null && 'name' in body) {
      currentName = String(body.name);
      return Promise.resolve(new Response('null'));
    }
    return Promise.resolve(
      new Response(JSON.stringify({ id: 'u1', name: currentName, email: 'anna@example.test', role: 'user' })),
    );
  });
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
  return { router };
}

describe('the profile menu (spec eigen-account)', () => {
  test('AC-1: the profile menu has "My account" above "Sign out" and opens /account', async () => {
    const { router } = show('/', 'Anna de Vries');

    // Radix opens the menu on keyboard or pointer, not on a bare click.
    fireEvent.keyDown(await screen.findByRole('button', { name: uiTexts.profileMenuLabel('AV') }), { key: 'Enter' });
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toStrictEqual([copy.menu.account, copy.menu.logout]);
    fireEvent.click(screen.getByRole('menuitem', { name: copy.menu.account }));

    expect(await screen.findByRole('heading', { level: 1, name: copy.account.title })).toBeTruthy();
    expect(router.state.location.pathname).toBe(accountPaths.account);
  });

  test('AC-2: a saved name gives new initials in the profile menu', async () => {
    show(accountPaths.account, 'Anna de Vries');

    fireEvent.change(await screen.findByRole('textbox', { name: copy.account.name.label }), {
      target: { value: 'New Name' },
    });
    fireEvent.click(screen.getByRole('button', { name: copy.account.name.submit }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: uiTexts.profileMenuLabel('NN') }).textContent).toBe('NN');
    });
  });
});
